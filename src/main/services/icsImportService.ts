// src/main/services/icsImportService.ts

import {parseImportText} from '../parsers/icsParser';
import {IcsEvent} from '../types/icsTypes';
import {
    extractEventColorFromBody,
    makeEventKey,
    parseUidAndRecurrence,
    extractAllEventKeysFromBody,
    extractAllAlarmKeysFromBody,
    replaceEventBlockByKey
} from '../utils/joplinUtils';
import {syncAlarmsForEvents, ExistingAlarm, AlarmSyncResult, AlarmSyncWarning} from './alarmService';
import {buildMyCalBlock} from './noteBuilder';
import {Joplin} from '../types/joplin.interface';
import {createNote, getAllNotesPaged, getNoteBody, NoteItem, updateNote} from './joplinNoteService';
import {getIcsImportAlarmsEnabled} from '../settings/settings';
import {getErrorText} from '../utils/errorUtils';
import {createSafeTextReporter} from '../utils/statusNotifier';
import {dbg, err, warn} from '../utils/logger';
import {normalizeIcsEvent, normalizeRecurrenceExceptionDate, normalizeTimeZone} from './calendarEventNormalizer';
import {lastClosingFenceEnd} from '../utils/fencedBlocks';
import {runWithConcurrency} from '../utils/asyncUtils';

type ExistingEventNote = { id: string; title: string; body: string; parent_id?: string };
type ExistingEventNoteMap = Record<string, ExistingEventNote>;
type ImportedEventNote = { id: string; parent_id?: string; title: string };
type ImportedEventNotes = Record<string, ImportedEventNote>;
type ExistingAlarmsMap = Record<string, ExistingAlarm[]>;
type NoteIdToKeysMap = Record<string, string[]>;
export type DuplicateOwnershipWarning = {
    code: 'duplicate_event_ownership';
    key: string;
    existingNoteId: string;
    duplicateNoteId: string;
    message: string;
};
export type DuplicateFeedEventWarning = {
    code: 'duplicate_feed_event';
    key: string;
    keptInputIndex: number;
    discardedInputIndex: number;
    message: string;
};
export type InvalidTimezoneWarning = {
    code: 'invalid_event_timezone';
    uid: string;
    tzid: string;
    inputIndex: number;
    message: string;
};
export type UidTooLongWarning = {
    code: 'event_uid_too_long';
    inputIndex: number;
    message: string;
};
type PreparedImportWarning = DuplicateFeedEventWarning | InvalidTimezoneWarning | UidTooLongWarning;
type ImportWarning = DuplicateOwnershipWarning | PreparedImportWarning | AlarmSyncWarning;
type ExistingNoteRow = {
    id: string;
    title?: string;
    body?: string;
    parent_id?: string;
    todo_due?: number;
    todo_completed?: number;
    is_todo?: number;
};

type ImportIcsResult = {
    added: number;
    updated: number;
    skipped: number;
    errors: number;
    alarmsCreated: number;
    alarmsDeleted: number;
    alarmsUpdated: number;
    issues: number;
    warnings?: ImportWarning[];
};

type ImportColorPolicy = {
    preserveLocalColor: boolean;
    fallbackColor?: string;
};

type ImportIcsOptions = {
    targetFolderId?: string;
    preserveLocalColor: boolean;
    fallbackColor?: string;
    importAlarmRangeDays?: number;
    /**
     * Deprecated: event identity is global, so imports always scan all notes to
     * avoid duplicating an existing UID/RECURRENCE-ID in another notebook.
     */
    existingNotesFolderId?: string;
};

/**
 * Notes with calendar blocks, shared by consecutive imports so that several feeds need one scan.
 * Writes made by the imports themselves are applied to the rows.
 */
export type ImportNotesSnapshot = {
    rows: ExistingNoteRow[] | null;
    revision: number;
};

/**
 * Assigns each UID to one feed. The same event may appear in several calendars, or one calendar may be
 * listed with two notebooks. The latest import normally moves the event to its notebook, so the last feed
 * in the list wins; without an owner, all feeds would move the note back and forth in every cycle.
 */
export type FeedOwnership = {
    /** Position of the feed in the list. */
    feedIndex: number;
    ownerByUid: Map<string, number>;
};

export type ImportContext = {
    snapshot?: ImportNotesSnapshot;
    ownership?: FeedOwnership;
};

type PendingCreate = {
    key: string;
    desiredTitle: string;
    block: string;
};
type CancelledRecurrenceException = {
    uid: string;
    recurrence_id: string;
    exdate: string;
};
type PreparedImportEvents = {
    events: IcsEvent[];
    cancelledExceptions: CancelledRecurrenceException[];
    masterUidsInImport: Set<string>;
    warnings: PreparedImportWarning[];
};

const CREATE_NOTES_CONCURRENCY = 6;
export const MAX_IMPORT_TEXT_LENGTH = 20 * 1024 * 1024;
// Each event becomes a synced note, so an accidental huge feed is hard to undo.
export const MAX_IMPORT_EVENTS = 20_000;
// Real feeds use well under 300 characters. Truncating would break event identity, so skip instead.
const MAX_UID_LENGTH = 1024;

function pushUniqueExdate(target: IcsEvent | undefined, exdate: string | undefined): void {
    if (!target || !exdate) return;
    const normalized = exdate.trim();
    if (!normalized) return;

    if (!target.exdates) {
        target.exdates = [normalized];
        return;
    }

    if (!target.exdates.includes(normalized)) {
        target.exdates.push(normalized);
    }
}

function compareFeedRevisions(candidate: IcsEvent, current: IcsEvent): number {
    const sequenceDiff = (candidate.sequence ?? 0) - (current.sequence ?? 0);
    if (sequenceDiff !== 0) return sequenceDiff;
    return String(candidate.last_modified || '').localeCompare(String(current.last_modified || ''));
}

function prepareImportedEvents(eventsRaw: IcsEvent[]): PreparedImportEvents {
    const warnings: PreparedImportWarning[] = [];
    const normalized: Array<{ event: IcsEvent; inputIndex: number }> = [];
    eventsRaw.forEach((input, inputIndex) => {
        if (String(input.uid || '').trim().length > MAX_UID_LENGTH) {
            warnings.push({
                code: 'event_uid_too_long',
                inputIndex,
                message: `Skipped VEVENT ${inputIndex + 1}: UID is longer than ${MAX_UID_LENGTH} characters`,
            });
            return;
        }
        const rawTimezone = String(input.tz || '').trim();
        const timezone = normalizeTimeZone(rawTimezone);
        if (rawTimezone && !timezone) {
            const uid = String(input.uid || '').trim() || '(missing UID)';
            warnings.push({
                code: 'invalid_event_timezone',
                uid,
                tzid: rawTimezone,
                inputIndex,
                message: `Skipped event ${uid}: unsupported timezone identifier ${rawTimezone}`,
            });
            return;
        }
        normalized.push({event: normalizeIcsEvent({...input, tz: timezone}), inputIndex});
    });
    const winnersByKey = new Map<string, { event: IcsEvent; inputIndex: number }>();
    const unkeyed: IcsEvent[] = [];

    normalized.forEach(({event, inputIndex}) => {
        const uid = String(event.uid || '').trim();
        if (!uid) {
            unkeyed.push(event);
            return;
        }
        const key = makeEventKey(uid, event.recurrence_id);
        const current = winnersByKey.get(key);
        if (!current) {
            winnersByKey.set(key, {event, inputIndex});
            return;
        }

        // Higher SEQUENCE wins, then later LAST-MODIFIED. If revision metadata is
        // equal or absent, the later VEVENT in the input wins deterministically.
        const candidateWins = compareFeedRevisions(event, current.event) >= 0;
        const winner = candidateWins ? {event, inputIndex} : current;
        const discardedInputIndex = candidateWins ? current.inputIndex : inputIndex;
        winnersByKey.set(key, winner);
        warnings.push({
            code: 'duplicate_feed_event',
            key,
            keptInputIndex: winner.inputIndex,
            discardedInputIndex,
            message: `Duplicate event ${key} in ICS input; kept VEVENT ${winner.inputIndex + 1} and ignored VEVENT ${discardedInputIndex + 1}`,
        });
    });

    const events = [...winnersByKey.values()].map(({event}) => event).concat(unkeyed);

    const mastersByUid = new Map<string, IcsEvent>();
    const masterUidsInImport = new Set<string>();
    for (const ev of events) {
        const uid = String(ev.uid || '').trim();
        if (!uid || ev.recurrence_id) continue;
        if (!mastersByUid.has(uid)) {
            mastersByUid.set(uid, ev);
            masterUidsInImport.add(uid);
        }
    }

    const prepared: IcsEvent[] = [];
    const cancelledExceptions: CancelledRecurrenceException[] = [];
    for (const ev of events) {
        const uid = String(ev.uid || '').trim();
        const rid = String(ev.recurrence_id || '').trim();
        const status = String(ev.status || '').trim().toLowerCase();
        if (uid && rid) {
            const exdate = normalizeRecurrenceExceptionDate(rid);
            pushUniqueExdate(mastersByUid.get(uid), exdate);
            if (status === 'cancelled' && exdate) {
                cancelledExceptions.push({uid, recurrence_id: rid, exdate});
            }
        }

        if (status === 'cancelled') {
            continue;
        }

        prepared.push(ev);
    }

    return {events: prepared, cancelledExceptions, masterUidsInImport, warnings};
}

function addExdateToEventBlockByKey(
    body: string,
    uid: string,
    recurrenceId: string | undefined,
    exdate: string,
): string {
    const targetKey = makeEventKey(uid, recurrenceId);
    const normalizedExdate = exdate.trim();
    if (!targetKey || !normalizedExdate) return body;

    const re =
        /(^|\r?\n)([ \t]*```mycalendar-event[ \t]*\r?\n[\s\S]*?\r?\n[ \t]*```)(?=\r?\n|$)/g;

    const fencedEnd = lastClosingFenceEnd(body);
    return body.slice(0, fencedEnd).replace(re, (fullMatch, prefixNL, wholeBlock) => {
        const innerM = wholeBlock.match(/^[ \t]*```mycalendar-event[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```$/);
        const inner = innerM?.[1] ?? '';
        const meta = parseUidAndRecurrence(inner);

        if (makeEventKey(meta.uid || '', meta.recurrence_id) !== targetKey) return fullMatch;

        const existingExdates = inner
            .split(/\r?\n/)
            .map((line: string) => line.match(/^\s*exdate\s*:\s*(.+?)\s*$/i)?.[1]?.trim())
            .filter(Boolean);
        if (existingExdates.includes(normalizedExdate)) return fullMatch;

        const updatedBlock = wholeBlock.replace(/\r?\n[ \t]*```$/, `\nexdate: ${normalizedExdate}\n\`\`\``);
        return `${prefixNL}${updatedBlock}`;
    }) + body.slice(fencedEnd);
}

function indexExistingNotes(allNotes: ExistingNoteRow[]): {
    existingByKey: ExistingEventNoteMap;
    existingAlarms: ExistingAlarmsMap;
    noteIdToKeys: NoteIdToKeysMap;
    duplicateOwnershipWarnings: DuplicateOwnershipWarning[];
} {
    const existingByKey: ExistingEventNoteMap = {};
    const existingAlarms: ExistingAlarmsMap = {};
    const noteIdToKeys: NoteIdToKeysMap = {};
    const duplicateOwnershipWarnings: DuplicateOwnershipWarning[] = [];

    for (const n of allNotes) {
        if (typeof n.body !== 'string' || !n.body) continue;

        if (n.body.includes('```mycalendar-event')) {
            const keys = extractAllEventKeysFromBody(n.body);
            if (keys.length) {
                noteIdToKeys[n.id] = (noteIdToKeys[n.id] ?? []).concat(keys);
            }
            for (const k of keys) {
                const existingOwner = existingByKey[k];
                if (existingOwner) {
                    duplicateOwnershipWarnings.push({
                        code: 'duplicate_event_ownership',
                        key: k,
                        existingNoteId: existingOwner.id,
                        duplicateNoteId: n.id,
                        message: `Duplicate event ownership for ${k}: notes ${existingOwner.id} and ${n.id}; keeping ${existingOwner.id}`,
                    });
                    continue;
                }
                existingByKey[k] = {id: n.id, title: n.title || '', body: n.body, parent_id: n.parent_id};
            }
        }

        if (n.body.includes('```mycalendar-alarm')) {
            const metas = extractAllAlarmKeysFromBody(n.body);
            for (const meta of metas) {
                (existingAlarms[meta.key] ??= []).push({
                    id: n.id,
                    todo_due: n.todo_due || 0,
                    body: n.body,
                    todo_completed: n.todo_completed || 0,
                    is_todo: n.is_todo || 0,
                    title: n.title || ''
                });
            }
        }
    }

    return {existingByKey, existingAlarms, noteIdToKeys, duplicateOwnershipWarnings};
}

function publishCommittedNoteState(
    existing: ExistingEventNoteMap,
    noteIdToKeys: NoteIdToKeysMap,
    noteId: string,
    state: Partial<Pick<ExistingEventNote, 'body' | 'title' | 'parent_id'>>,
): void {
    for (const key of noteIdToKeys[noteId] ?? []) {
        const indexed = existing[key];
        if (indexed) Object.assign(indexed, state);
    }
}

/**
 * Applies a block edit to the note text as it is now. A large import runs for minutes after the
 * initial scan, and writing back the scanned text would silently drop anything typed since then.
 */
async function applyToLatestBody(
    joplin: Joplin,
    noteId: string,
    scannedBody: string,
    edit: (body: string) => string,
): Promise<string> {
    const latestBody = await getNoteBody(joplin, noteId);
    return edit(latestBody ?? scannedBody);
}

function compareExistingNotesForOwnership(a: ExistingNoteRow, b: ExistingNoteRow): number {
    const byId = String(a.id || '').localeCompare(String(b.id || ''));
    if (byId !== 0) return byId;
    return String(a.parent_id || '').localeCompare(String(b.parent_id || ''));
}

function buildImportOptions(
    targetFolderId?: string,
    preserveLocalColor: boolean = true,
    fallbackColor?: string,
    importAlarmRangeDays?: number,
    existingNotesFolderId?: string,
): ImportIcsOptions {
    return {
        targetFolderId,
        preserveLocalColor,
        fallbackColor,
        importAlarmRangeDays,
        existingNotesFolderId,
    };
}

function applyImportColors(
    ev: IcsEvent,
    existing: ExistingEventNoteMap,
    policy: ImportColorPolicy,
) {
    const uid = (ev.uid || '').trim();
    const rid = (ev.recurrence_id || '').trim();
    const key = makeEventKey(uid, rid);

    if (policy.preserveLocalColor && existing[key] && !ev.color) {
        const existingColor = extractEventColorFromBody(existing[key].body, uid, rid);
        if (existingColor) ev.color = existingColor;
    }
    if (!ev.color && policy.fallbackColor) {
        ev.color = policy.fallbackColor;
    }
    return key;
}

export function createImportNotesSnapshot(): ImportNotesSnapshot {
    return {rows: null, revision: 0};
}

// Changes with every import, so a snapshot notices imports that did not go through it.
let importRevision = 0;

async function loadExistingNotes(joplin: Joplin): Promise<ExistingNoteRow[]> {
    const fields = ['id', 'title', 'body', 'parent_id', 'todo_due', 'todo_completed', 'is_todo'];
    const notes: ExistingNoteRow[] = await getAllNotesPaged(joplin, fields);
    return notes.filter((note) => typeof note.body === 'string' && note.body.includes('```mycalendar-'));
}

/** Wraps the data API so that successful note writes are mirrored in the given rows. */
function trackNoteWrites(joplin: Joplin, rows: ExistingNoteRow[]): Joplin {
    const isNote = (path: string[]) => path[0] === 'notes' && path.length === 2;
    return {
        settings: joplin.settings,
        data: {
            get: (path: string[], query?: unknown) => joplin.data.get(path, query),
            post: async (path: string[], query: unknown, body: unknown) => {
                const created = await joplin.data.post(path, query, body);
                if (path[0] === 'notes' && path.length === 1 && created?.id) {
                    rows.push({...(body as Partial<ExistingNoteRow>), id: created.id});
                }
                return created;
            },
            put: async (path: string[], query: unknown, body: unknown) => {
                const result = await joplin.data.put(path, query, body);
                const row = isNote(path) ? rows.find((candidate) => candidate.id === path[1]) : undefined;
                if (row) Object.assign(row, body);
                return result;
            },
            delete: async (path: string[]) => {
                await joplin.data.delete(path);
                const index = isNote(path) ? rows.findIndex((candidate) => candidate.id === path[1]) : -1;
                if (index >= 0) rows.splice(index, 1);
            },
        },
    } as unknown as Joplin;
}

function isOwnedByAnotherFeed(ownership: FeedOwnership | undefined, uid: string): boolean {
    const owner = ownership?.ownerByUid.get(uid);
    return owner !== undefined && owner !== ownership?.feedIndex;
}

/** Claims UIDs that are free or owned by an earlier feed, and releases the ones this feed no longer contains. */
function updateFeedOwnership({feedIndex, ownerByUid}: FeedOwnership, events: IcsEvent[]): void {
    const uids = new Set(events.map((ev) => (ev.uid || '').trim()).filter(Boolean));
    for (const [uid, owner] of ownerByUid) {
        if (owner === feedIndex && !uids.has(uid)) ownerByUid.delete(uid);
    }
    for (const uid of uids) {
        if ((ownerByUid.get(uid) ?? -1) < feedIndex) ownerByUid.set(uid, feedIndex);
    }
}

let importQueue: Promise<unknown> = Promise.resolve();

/**
 * Imports ICS data into notes. Calls run strictly one after another: a manual and a scheduled import
 * running together would both miss each other's new notes and create duplicates.
 */
export function importIcsIntoNotes(...args: Parameters<typeof runIcsImport>): Promise<ImportIcsResult> {
    const run = importQueue.then(() => runIcsImport(...args));
    importQueue = run.catch(() => undefined);
    return run;
}

async function runIcsImport(
    joplinApi: Joplin,
    ics: string,
    onStatus?: (text: string) => Promise<void>,
    targetFolderId?: string,
    preserveLocalColor: boolean = true,
    fallbackColor?: string,
    importAlarmRangeDays?: number,
    existingNotesFolderId?: string,
    context: ImportContext = {},
): Promise<ImportIcsResult> {
    const say = createSafeTextReporter(onStatus);
    const options = buildImportOptions(
        targetFolderId,
        preserveLocalColor,
        fallbackColor,
        importAlarmRangeDays,
        existingNotesFolderId,
    );
    const colorPolicy: ImportColorPolicy = {
        preserveLocalColor: options.preserveLocalColor,
        fallbackColor: options.fallbackColor,
    };

    if (ics.length > MAX_IMPORT_TEXT_LENGTH) throw new Error('ICS data is too large (maximum 20 MB)');
    const eventsRaw = parseImportText(ics);
    if (eventsRaw.length > MAX_IMPORT_EVENTS) {
        throw new Error(`ICS data contains ${eventsRaw.length} events; the maximum is ${MAX_IMPORT_EVENTS}`);
    }
    const {
        events,
        cancelledExceptions,
        masterUidsInImport,
        warnings: preparationWarnings
    } = prepareImportedEvents(eventsRaw);
    await say(`Parsed ${events.length} VEVENT(s)`);

    const {snapshot, ownership} = context;
    const allNotes = snapshot?.rows && snapshot.revision === importRevision
        ? snapshot.rows
        : await loadExistingNotes(joplinApi);
    allNotes.sort(compareExistingNotesForOwnership);
    importRevision++;
    if (snapshot) {
        snapshot.rows = allNotes;
        snapshot.revision = importRevision;
    }
    const joplin = snapshot ? trackNoteWrites(joplinApi, allNotes) : joplinApi;

    const {
        existingByKey: existing,
        existingAlarms,
        noteIdToKeys,
        duplicateOwnershipWarnings,
    } = indexExistingNotes(allNotes);

    let issues = preparationWarnings.length;

    for (const warning of duplicateOwnershipWarnings) {
        issues++;
        dbg(
            'icsImportService',
            `[icsImportService] WARNING: Duplicate event ownership detected for ${warning.key} in notes ${warning.existingNoteId} and ${warning.duplicateNoteId}; keeping lexicographically smallest note id ${warning.existingNoteId}`,
        );
    }

    // Undefined means the setting is unknown. Disabled alarms are deleted, so never assume "disabled".
    let alarmsEnabled: boolean | undefined;
    try {
        alarmsEnabled = await getIcsImportAlarmsEnabled(joplin);
    } catch (e) {
        issues++;
        warn('icsImportService', `Failed to read alarms setting; reminders are left unchanged. ${getErrorText(e)}`);
    }

    let added = 0, updated = 0, skipped = 0, errors = 0;
    const importedEventNotes: ImportedEventNotes = {};
    const pendingCreates: PendingCreate[] = [];

    if (ownership) updateFeedOwnership(ownership, events);

    for (const cancellation of cancelledExceptions) {
        if (isOwnedByAnotherFeed(ownership, cancellation.uid)) {
            skipped++;
            continue;
        }

        if (masterUidsInImport.has(cancellation.uid)) {
            continue;
        }

        const masterKey = makeEventKey(cancellation.uid, undefined);
        const existingMaster = existing[masterKey];
        if (!existingMaster) {
            skipped++;
            continue;
        }

        try {
            const addExdate = (body: string) =>
                addExdateToEventBlockByKey(body, cancellation.uid, undefined, cancellation.exdate);

            if (addExdate(existingMaster.body) === existingMaster.body) {
                skipped++;
                continue;
            }

            const newBody = await applyToLatestBody(joplin, existingMaster.id, existingMaster.body, addExdate);
            await updateNote(joplin, existingMaster.id, {body: newBody});
            publishCommittedNoteState(existing, noteIdToKeys, existingMaster.id, {body: newBody});
            updated++;
        } catch (e) {
            errors++;
            issues++;
            err('icsImportService', `ERROR applying cancelled recurrence exception: ${cancellation.uid}|${cancellation.recurrence_id} - ${getErrorText(e)}`);
        }
    }

    for (const ev of events) {
        const uid = (ev.uid || '').trim();
        if (!uid) {
            skipped++;
            continue;
        }

        if (isOwnedByAnotherFeed(ownership, uid)) {
            skipped++;
            continue;
        }

        const rid = (ev.recurrence_id || '').trim();
        const key = applyImportColors(ev, existing, colorPolicy);

        if (alarmsEnabled === false) {
            ev.valarms = [];
        }

        const block = buildMyCalBlock(ev);
        const desiredTitle = ev.title || 'Event';

        if (existing[key]) {
            try {
                const {id, title, parent_id} = existing[key];
                // CRITICAL: Always use the LATEST body from our local "existing" cache
                // because multiple sequential updates to the same note might have occurred
                const currentBody = existing[key].body;

                const replaceBlock = (body: string) => replaceEventBlockByKey(body, uid, rid, block);

                const patch: Partial<Pick<NoteItem, 'body' | 'title' | 'parent_id'>> = {};
                const bodyChanged = replaceBlock(currentBody) !== currentBody;
                const titleChanged = desiredTitle !== title;
                const parentChanged = !!options.targetFolderId && parent_id !== options.targetFolderId;

                if (bodyChanged) {
                    patch.body = await applyToLatestBody(joplin, id, currentBody, replaceBlock);
                }

                if (titleChanged) {
                    patch.title = desiredTitle;
                }

                if (parentChanged) {
                    patch.parent_id = options.targetFolderId;
                }

                if (bodyChanged || titleChanged || parentChanged) {
                    await updateNote(joplin, id, patch);
                    updated++;

                    // Publish the candidate state only after Joplin confirms the note-level write.
                    publishCommittedNoteState(existing, noteIdToKeys, id, patch);
                } else {
                    skipped++;
                }

                importedEventNotes[key] = {id, parent_id: (options.targetFolderId || parent_id), title: desiredTitle};
            } catch (e) {
                errors++;
                issues++;
                err('icsImportService', `ERROR updating note: ${key} - ${getErrorText(e)}`);
            }
        } else {
            pendingCreates.push({key, desiredTitle, block});
        }
    }

    await runWithConcurrency(pendingCreates, CREATE_NOTES_CONCURRENCY, async (item) => {
        try {
            const noteBody = {title: item.desiredTitle, body: item.block, parent_id: options.targetFolderId};
            const created = await createNote(joplin, noteBody);
            added++;
            if (created?.id) {
                importedEventNotes[item.key] = {
                    id: created.id,
                    parent_id: options.targetFolderId,
                    title: item.desiredTitle
                };
            }
        } catch (e) {
            errors++;
            issues++;
            err('icsImportService', `ERROR creating note: ${item.key} - ${getErrorText(e)}`);
        }
    });

    const alarmRes: AlarmSyncResult = alarmsEnabled === undefined
        ? {alarmsCreated: 0, alarmsDeleted: 0, alarmsUpdated: 0, issues: 0, warnings: []}
        : await syncAlarmsForEvents(
            joplin, events, importedEventNotes, existingAlarms, options.targetFolderId, onStatus, {
                alarmRangeDays: options.importAlarmRangeDays,
                alarmsEnabled
            }
        );

    return {
        added,
        updated,
        skipped,
        errors,
        alarmsCreated: alarmRes.alarmsCreated,
        alarmsDeleted: alarmRes.alarmsDeleted,
        alarmsUpdated: alarmRes.alarmsUpdated,
        issues: issues + alarmRes.issues,
        ...((duplicateOwnershipWarnings.length || preparationWarnings.length || alarmRes.warnings.length)
            ? {warnings: [...duplicateOwnershipWarnings, ...preparationWarnings, ...alarmRes.warnings]}
            : {}),
    };
}
