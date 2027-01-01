// src/main/services/eventsCache.ts

import {parseEventsFromBody, EventInput} from '../parsers/eventParser';
import {log, err} from '../utils/logger';
import {runWithConcurrency} from '../utils/asyncUtils';

type JoplinLike = {
    data: {
        get: (
            path: string[],
            query?: { fields?: string[]; limit?: number; page?: number; order_by?: string; order_dir?: string }
        ) => Promise<NoteRow | NotesPage>;
    };
};

type NoteRow = {
    id?: unknown;
    title?: unknown;
    body?: unknown;
    is_todo?: unknown;
    todo_completed?: unknown;
    updated_time?: unknown;
    encryption_applied?: unknown;
};

type NotesPage = {
    items?: NoteRow[];
    has_more?: boolean;
};

const STAMP_FIELDS = ['id', 'updated_time', 'encryption_applied'] as const;
const NOTE_FIELDS = ['id', 'title', 'body', 'is_todo', 'todo_completed', 'updated_time', 'encryption_applied'] as const;
const PAGE_LIMIT = 100;
// Bounds retries when invalidations keep arriving faster than the notes can be read.
const MAX_REBUILD_ATTEMPTS = 5;
// Above this many changed notes, reading full pages is cheaper than one request per note.
const MAX_INCREMENTAL_NOTES = 200;
const NOTE_READ_CONCURRENCY = 6;

const eventCacheByNote = new Map<string, EventInput[]>();
let allEventsCache: EventInput[] | null = null;
let cacheVersion = 0;
let lastRebuildFailed = false;
// The cached events are complete but some notes may have changed since they were read.
let cacheStale = false;
// Revision of every note read so far, including notes without events.
const stampByNote = new Map<string, string>();
let nextNoteRefreshId = 0;
const latestNoteRefreshById = new Map<string, number>();

// Guard against concurrent rebuilds
let rebuildPromise: Promise<void> | null = null;

function noteStamp(n: NoteRow): string | undefined {
    if (n?.updated_time === undefined || n.updated_time === null) return undefined;
    // Decrypting a synced note changes its text but not its updated_time.
    return `${n.updated_time}:${Number(n.encryption_applied || 0)}`;
}

function rememberStamp(n: NoteRow): void {
    const noteId = String(n?.id || '');
    const stamp = noteStamp(n);
    if (noteId && stamp !== undefined) stampByNote.set(noteId, stamp);
    else stampByNote.delete(noteId);
}

/** Makes the next read check which notes changed, without dropping the events already parsed. */
export function markEventsCacheStale(): void {
    cacheVersion++;
    cacheStale = true;
}

/** Drops everything, so the next read parses all notes again. */
export function invalidateAllEventsCache(): void {
    cacheVersion++;
    lastRebuildFailed = false;
    cacheStale = false;
    stampByNote.clear();
    allEventsCache = null;
    eventCacheByNote.clear();
    latestNoteRefreshById.clear();
}

export function invalidateNote(noteId: string): void {
    cacheVersion++;
    lastRebuildFailed = false;
    eventCacheByNote.delete(noteId);
    latestNoteRefreshById.delete(noteId);
    allEventsCache = null;
}

export function getEventsCacheVersion(): number {
    return cacheVersion;
}

export async function refreshNoteCache(joplin: JoplinLike, noteId: string): Promise<void> {
    const refreshId = ++nextNoteRefreshId;
    latestNoteRefreshById.set(noteId, refreshId);

    // Avoid races with full rebuild.
    if (rebuildPromise) {
        await rebuildPromise;
    }

    // If cache isn't built yet, keep it invalidated and let the next read rebuild.
    if (!allEventsCache) {
        eventCacheByNote.delete(noteId);
        return;
    }

    const refreshVersion = cacheVersion;
    const isCurrentRefresh = (): boolean =>
        cacheVersion === refreshVersion && latestNoteRefreshById.get(noteId) === refreshId;

    try {
        const res = await joplin.data.get(['notes', noteId], {fields: [...NOTE_FIELDS]}) as NoteRow;
        // Discard a response if a cache generation changed or a newer refresh for
        // the same note started while this request was in flight.
        if (!allEventsCache || !isCurrentRefresh()) return;

        const extracted = extractEventsFromNote(res);
        rememberStamp(res);
        // Most edited notes have no events; keep the expanded month caches valid for them.
        if (!extracted && !eventCacheByNote.has(noteId)) return;

        // Update per-note cache
        if (extracted) {
            eventCacheByNote.set(noteId, extracted.events);
        } else {
            eventCacheByNote.delete(noteId);
        }

        // Rebuild aggregated cache incrementally
        const filtered = allEventsCache.filter(e => e.id !== noteId);
        allEventsCache = extracted ? filtered.concat(extracted.events) : filtered;
        cacheVersion++;
        lastRebuildFailed = false;
    } catch (error) {
        // An obsolete failure must not remove data installed by a newer refresh or rebuild.
        if (!isCurrentRefresh()) return;
        // Note could be deleted or not accessible; remove its cache entries.
        eventCacheByNote.delete(noteId);
        stampByNote.delete(noteId);
        if (allEventsCache) {
            allEventsCache = allEventsCache.filter(e => e.id !== noteId);
        }
        cacheVersion++;
        lastRebuildFailed = false;
        err('eventsCache', 'Error refreshing note cache:', error);
    }
}

async function fetchNotePages(joplin: JoplinLike, query: { fields: string[]; order_by?: string; order_dir?: string }): Promise<NoteRow[]> {
    const items: NoteRow[] = [];
    let page = 1;

    while (true) {
        const res = await joplin.data.get(['notes'], {...query, limit: PAGE_LIMIT, page}) as NotesPage;

        for (const n of res.items || []) items.push(n);
        if (!res.has_more) break;
        page++;
    }

    return items;
}

function extractEventsFromNote(n: NoteRow): { noteId: string; events: EventInput[] } | null {
    const noteId = String(n?.id || '');
    const title = String(n?.title || '');
    const body = typeof n?.body === 'string' ? n.body : '';

    if (!noteId || !body) return null;

    const evs = parseEventsFromBody(noteId, title, body) || [];
    if (!evs.length) return null;

    // Ensure note metadata is present for UI.
    const isTodo = Number(n?.is_todo || 0);
    const todoCompleted = Number(n?.todo_completed || 0);
    const isCompleted = isTodo === 1 && todoCompleted > 0 ? 1 : 0;
    const withNoteId: EventInput[] = evs.map((e) => ({
        ...e,
        noteId,
        is_todo: isTodo,
        todo_completed: todoCompleted,
        is_completed: isCompleted,
    }));

    return {noteId, events: withNoteId};
}

/**
 * Brings a stale cache up to date by reading only new and changed notes.
 * Returns false when a full rebuild is needed instead.
 */
async function applyNoteChanges(joplin: JoplinLike, startVersion: number): Promise<boolean> {
    // A stable order keeps notes from shifting between pages while they are being edited.
    const current = await fetchNotePages(joplin, {fields: [...STAMP_FIELDS], order_by: 'id', order_dir: 'ASC'});
    const currentIds = new Set(current.map((n) => String(n.id || '')));
    const changedIds = current
        .filter((n) => noteStamp(n) === undefined || noteStamp(n) !== stampByNote.get(String(n.id || '')))
        .map((n) => String(n.id || ''));
    if (changedIds.length > MAX_INCREMENTAL_NOTES) return false;

    const changedNotes: NoteRow[] = [];
    await runWithConcurrency(changedIds, NOTE_READ_CONCURRENCY, async (noteId) => {
        changedNotes.push(await joplin.data.get(['notes', noteId], {fields: [...NOTE_FIELDS]}) as NoteRow);
    });
    if (cacheVersion !== startVersion) {
        log('eventsCache', 'Skipping stale events cache update');
        return true;
    }

    for (const noteId of [...stampByNote.keys(), ...eventCacheByNote.keys()]) {
        if (currentIds.has(noteId)) continue;
        stampByNote.delete(noteId);
        eventCacheByNote.delete(noteId);
    }
    for (const note of changedNotes) {
        const extracted = extractEventsFromNote(note);
        if (extracted) eventCacheByNote.set(extracted.noteId, extracted.events);
        else eventCacheByNote.delete(String(note?.id || ''));
        rememberStamp(note);
    }
    allEventsCache = [...eventCacheByNote.values()].flat();
    cacheStale = false;
    log('eventsCache', 'Events cache updated. Changed notes:', changedNotes.length);
    return true;
}

export async function rebuildAllEventsCache(joplin: JoplinLike): Promise<void> {
    // If a rebuild is already running, just await it
    if (rebuildPromise) {
        await rebuildPromise;
        return;
    }

    const rebuildVersion = cacheVersion;

    rebuildPromise = (async () => {
        try {
            if (allEventsCache && cacheStale && !lastRebuildFailed && await applyNoteChanges(joplin, rebuildVersion)) return;

            log('eventsCache', 'Rebuilding all events cache...');

            const notes = await fetchNotePages(joplin, {fields: [...NOTE_FIELDS]});

            if (cacheVersion !== rebuildVersion) {
                log('eventsCache', 'Skipping stale events cache rebuild result');
                return;
            }

            const nextByNote = new Map<string, EventInput[]>();
            const all: EventInput[] = [];

            for (const n of notes) {
                const extracted = extractEventsFromNote(n);
                if (!extracted) continue;

                nextByNote.set(extracted.noteId, extracted.events);
                all.push(...extracted.events);
            }

            if (cacheVersion !== rebuildVersion) {
                log('eventsCache', 'Skipping stale events cache rebuild result');
                return;
            }

            eventCacheByNote.clear();
            for (const [noteId, events] of nextByNote) {
                eventCacheByNote.set(noteId, events);
            }
            stampByNote.clear();
            for (const n of notes) rememberStamp(n);
            allEventsCache = all;
            cacheStale = false;
            lastRebuildFailed = false;
            log('eventsCache', 'Rebuild complete. Events found:', allEventsCache.length);
        } catch (error) {
            err('eventsCache', 'Error rebuilding events cache:', error);
            lastRebuildFailed = true;
            // Keep cache usable for the current request; ensureAllEventsCache() will retry
            // on the next request while lastRebuildFailed remains true.
            if (!allEventsCache) allEventsCache = [];
        }
    })();

    try {
        await rebuildPromise;
    } finally {
        rebuildPromise = null;
    }
}

/** False when the last read failed or was superseded, so derived results must not be cached. */
export function isEventsCacheReady(): boolean {
    return allEventsCache !== null && !lastRebuildFailed && !cacheStale;
}

export async function ensureAllEventsCache(joplin: JoplinLike): Promise<EventInput[]> {
    // A rebuild discards its result when the cache is invalidated while it runs (e.g. by a sync),
    // so keep rebuilding until a result is committed instead of reporting an empty calendar.
    for (let attempt = 0; attempt < MAX_REBUILD_ATTEMPTS && !isEventsCacheReady(); attempt++) {
        await rebuildAllEventsCache(joplin);
        if (lastRebuildFailed) break;
    }
    return allEventsCache || [];
}
