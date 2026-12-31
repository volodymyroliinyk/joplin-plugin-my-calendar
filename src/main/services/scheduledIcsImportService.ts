// src/main/services/scheduledIcsImportService.ts

import {
    getScheduledIcsImportEntries,
    getScheduledIcsImportIntervalMinutes,
    getIcsImportAlarmRangeDays,
    getDefaultEventColor,
} from '../settings/settings';
import {getAllFolders, resolveFolderIdByTitle} from './folderService';
import {importIcsIntoNotes} from './icsImportService';
import {invalidateAllEventsCache} from './eventsCache';
import {Joplin} from '../types/joplin.interface';
import {dbg, err, log, warn} from '../utils/logger';
import {showToast} from '../utils/toast';
import {getErrorText} from '../utils/errorUtils';

type ImportSummary = {
    added: number;
    updated: number;
    skipped: number;
    errors: number;
    alarmsCreated: number;
    alarmsDeleted: number;
    alarmsUpdated: number;
    issues: number;
};

export type ScheduledIcsImportController = {
    refresh: () => Promise<void>;
    runNow: () => Promise<void>;
    stop: () => void;
};

type StartOptions = {
    onAfterImport?: (summary: ImportSummary) => Promise<void> | void;
    downloadIcs?: (url: string) => Promise<string>;
};

const REQUEST_TIMEOUT_MS = 30_000;
// Overall limit per request: the idle timeout alone never fires for a server that keeps trickling bytes.
const REQUEST_DEADLINE_MS = 120_000;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;

function emptySummary(): ImportSummary {
    return {
        added: 0,
        updated: 0,
        skipped: 0,
        errors: 0,
        alarmsCreated: 0,
        alarmsDeleted: 0,
        alarmsUpdated: 0,
        issues: 0,
    };
}

function mergeSummary(target: ImportSummary, next: ImportSummary): ImportSummary {
    target.added += next.added;
    target.updated += next.updated;
    target.skipped += next.skipped;
    target.errors += next.errors;
    target.alarmsCreated += next.alarmsCreated;
    target.alarmsDeleted += next.alarmsDeleted;
    target.alarmsUpdated += next.alarmsUpdated;
    target.issues += next.issues;
    return target;
}

function isDesktopPlatform(platform: unknown): boolean {
    return String(platform ?? '').toLowerCase() !== 'mobile';
}

function maskUrlQuery(url: string): string {
    const raw = String(url || '').trim();
    if (!raw) return raw;

    try {
        const parsed = new URL(raw);
        if (!parsed.search) return parsed.toString();

        const redacted = new URLSearchParams();
        const source = new URLSearchParams(parsed.search);
        for (const [key] of source.entries()) {
            redacted.append(key, '[redacted]');
        }
        parsed.search = redacted.toString() ? `?${redacted.toString()}` : '';
        return parsed.toString();
    } catch {
        return raw;
    }
}

function maskUrlQueryInText(text: string, url: string): string {
    if (!text || !url) return text;
    const masked = maskUrlQuery(url);
    return text.split(url).join(masked);
}

function buildImportDoneText(notebookTitle: string, result: ImportSummary): string {
    const base = `Scheduled ICS import finished for ${notebookTitle}: added=${result.added}, updated=${result.updated}, skipped=${result.skipped}, errors=${result.errors}, alarmsCreated=${result.alarmsCreated}, alarmsDeleted=${result.alarmsDeleted}`;
    if (result.issues > 0) {
        return `${base}, issues=${result.issues}`;
    }
    return base;
}

async function showScheduledImportDoneToast(notebookTitle: string, result: ImportSummary): Promise<void> {
    const text = buildImportDoneText(notebookTitle, result);
    if (result.errors > 0) {
        await showToast('warning', text, 5000);
        return;
    }
    await showToast('success', text, 5000);
}

async function showScheduledImportErrorToast(notebookTitle: string, message: string): Promise<void> {
    await showToast('error', `Scheduled ICS import failed for ${notebookTitle}: ${message}`, 5000);
}

export async function downloadIcsFromUrl(url: string, redirectsLeft: number = MAX_REDIRECTS): Promise<string> {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') {
        throw new Error('Scheduled ICS import supports HTTPS URLs only');
    }

    const https = await import('https');
    const client = https;

    return new Promise<string>((resolve, reject) => {
        const abortWithTimeout = () => {
            const error = new Error('ICS request timed out');
            fail(error);
            req.destroy(error);
        };
        const deadline = setTimeout(abortWithTimeout, REQUEST_DEADLINE_MS);
        // Every path must settle: a pending promise would block all later import cycles.
        const succeed = (value: string | Promise<string>) => {
            clearTimeout(deadline);
            resolve(value);
        };
        const fail = (error: unknown) => {
            clearTimeout(deadline);
            reject(error);
        };

        const req = client.get(parsed, {
            headers: {
                Accept: 'text/calendar,text/plain;q=0.9,*/*;q=0.1',
                'User-Agent': 'MyCalendar-Joplin-Plugin/scheduled-import',
            },
        }, (res) => {
            const status = res.statusCode ?? 0;
            const location = res.headers.location;

            res.on('error', fail);
            res.on('aborted', () => fail(new Error('ICS download was interrupted')));

            if (status >= 300 && status < 400 && location) {
                res.resume();
                if (redirectsLeft <= 0) {
                    fail(new Error('Too many redirects while downloading ICS'));
                    return;
                }

                let nextUrl: string;
                try {
                    nextUrl = new URL(location, parsed).toString();
                } catch {
                    fail(new Error('Invalid redirect while downloading ICS'));
                    return;
                }
                succeed(downloadIcsFromUrl(nextUrl, redirectsLeft - 1));
                return;
            }

            if (status < 200 || status >= 300) {
                res.resume();
                fail(new Error(`HTTP ${status} while downloading ICS`));
                return;
            }

            let total = 0;
            const chunks: Buffer[] = [];

            res.on('data', (chunk: Buffer | string) => {
                const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                total += buf.length;
                if (total > MAX_RESPONSE_BYTES) {
                    const error = new Error('ICS response is too large');
                    fail(error);
                    req.destroy(error);
                    return;
                }
                chunks.push(buf);
            });

            res.on('end', () => {
                const text = Buffer.concat(chunks).toString('utf8').trim();
                if (!text) {
                    fail(new Error('ICS response is empty'));
                    return;
                }
                succeed(text);
            });
        });

        req.setTimeout(REQUEST_TIMEOUT_MS, abortWithTimeout);

        req.on('error', fail);
    });
}

export async function startScheduledIcsImport(
    joplin: Joplin,
    options: StartOptions = {},
): Promise<ScheduledIcsImportController> {
    let timer: ReturnType<typeof setInterval> | undefined;
    let disposed = false;
    let running = false;
    let configVersion = 0;
    let runningCompletion: Promise<void> | null = null;
    let resolveRunningCompletion: (() => void) | null = null;

    const clearTimer = () => {
        if (!timer) return;
        clearInterval(timer);
        timer = undefined;
    };

    const isCurrentVersion = (version: number) => !disposed && version === configVersion;

    const runOnce = async (version: number) => {
        if (disposed) return;
        if (!isCurrentVersion(version)) return;
        if (running) {
            dbg('scheduledIcsImport', 'Skip cycle because a previous scheduled import is still running');
            return;
        }

        running = true;
        runningCompletion = new Promise<void>((resolve) => {
            resolveRunningCompletion = resolve;
        });
        const summary = emptySummary();
        let importedAtLeastOne = false;
        try {
            const entries = await getScheduledIcsImportEntries(joplin);
            if (!entries.length) return;

            const folders = await getAllFolders(joplin);
            const importAlarmRangeDays = await getIcsImportAlarmRangeDays(joplin);
            const defaultEventColor = await getDefaultEventColor(joplin);

            for (const entry of entries) {
                const url = entry.url;
                const safeUrl = maskUrlQuery(url);
                try {
                    if (!isCurrentVersion(version)) return;
                    const {folderId, reason} = resolveFolderIdByTitle(folders, entry.notebookTitle);
                    if (!folderId) {
                        summary.errors += 1;
                        warn('scheduledIcsImport', reason || `Notebook title "${entry.notebookTitle}" is invalid`);
                        if (isCurrentVersion(version)) {
                            const safeReason = reason || 'Notebook title is invalid';
                            warn('scheduledIcsImport', `Scheduled ICS import failed for ${entry.notebookTitle}: ${safeReason}`);
                            await showScheduledImportErrorToast(entry.notebookTitle, safeReason);
                        }
                        continue;
                    }

                    log('scheduledIcsImport', `Downloading ICS from ${safeUrl}`);
                    const ics = await (options.downloadIcs ?? downloadIcsFromUrl)(url);
                    if (!isCurrentVersion(version)) return;
                    const result = await importIcsIntoNotes(
                        joplin,
                        ics,
                        async (text: string) => {
                            dbg('scheduledIcsImport', `[${safeUrl}] ${text}`);
                        },
                        folderId,
                        true,
                        defaultEventColor || undefined,
                        importAlarmRangeDays,
                    );
                    importedAtLeastOne = true;
                    mergeSummary(summary, result);
                    log(
                        'scheduledIcsImport',
                        `Imported ${safeUrl}: added=${result.added}, updated=${result.updated}, skipped=${result.skipped}, errors=${result.errors}`,
                    );
                    if (isCurrentVersion(version)) {
                        log('scheduledIcsImport', buildImportDoneText(entry.notebookTitle, result));
                        await showScheduledImportDoneToast(entry.notebookTitle, result);
                    }
                } catch (error) {
                    summary.errors += 1;
                    const errText = getErrorText(error);
                    warn('scheduledIcsImport', `Failed to import ${safeUrl}:`, error);
                    if (isCurrentVersion(version)) {
                        const safeErrorText = maskUrlQueryInText(errText, url);
                        warn('scheduledIcsImport', `Scheduled ICS import failed for ${entry.notebookTitle}: ${safeErrorText}`);
                        await showScheduledImportErrorToast(entry.notebookTitle, safeErrorText);
                    }
                }
            }

        } catch (error) {
            err('scheduledIcsImport', 'Scheduled ICS import cycle failed:', error);
        } finally {
            if (importedAtLeastOne) {
                invalidateAllEventsCache();
                try {
                    await options.onAfterImport?.(summary);
                } catch (error) {
                    err('scheduledIcsImport', 'Scheduled ICS import finalization failed:', error);
                }
            }
            running = false;
            resolveRunningCompletion?.();
            resolveRunningCompletion = null;
            runningCompletion = null;
        }
    };

    const refresh = async () => {
        clearTimer();
        if (disposed) return;
        const activeCycle = runningCompletion;
        if (activeCycle) await activeCycle;
        if (disposed) return;
        configVersion += 1;
        const version = configVersion;

        const entries = await getScheduledIcsImportEntries(joplin);
        if (!entries.length) {
            log('scheduledIcsImport', 'Scheduled ICS import is disabled because no valid HTTPS URL + notebook title pairs are configured');
            return;
        }

        const minutes = await getScheduledIcsImportIntervalMinutes(joplin);
        timer = setInterval(() => {
            void runOnce(version);
        }, minutes * 60 * 1000);

        log('scheduledIcsImport', `Scheduled ICS import runs every ${minutes} minute(s) for ${entries.length} pair(s)`);
    };

    try {
        if (typeof joplin.versionInfo === 'function') {
            const versionInfo = await joplin.versionInfo();
            if (!isDesktopPlatform(versionInfo?.platform)) {
                log('scheduledIcsImport', 'Scheduled ICS import is disabled on mobile');
                return {
                    refresh,
                    runNow: async () => undefined,
                    stop: () => {
                        disposed = true;
                        clearTimer();
                    },
                };
            }
        }

        await refresh();
    } catch (error) {
        warn('scheduledIcsImport', 'Unable to detect platform for scheduled ICS import; assuming desktop:', error);
        await refresh();
    }

    return {
        refresh,
        runNow: () => runOnce(configVersion),
        stop: () => {
            disposed = true;
            clearTimer();
        },
    };
}
