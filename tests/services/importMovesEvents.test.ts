// tests/services/importMovesEvents.test.ts
//
// Importing the same calendar into another notebook moves its events there without duplicates,
// no matter whether each import is manual or scheduled. Uses the real import services.

import {importIcsIntoNotes} from '../../src/main/services/icsImportService';
import {startScheduledIcsImport} from '../../src/main/services/scheduledIcsImportService';

type Note = { id: string; parent_id: string; title: string; body: string };

const URL_A = 'https://example.com/a.ics';
const URL_B = 'https://example.com/b.ics';
const event = (uid: string) => `BEGIN:VEVENT\nUID:${uid}\nSUMMARY:${uid}\nDTSTART:20260110T100000Z\nEND:VEVENT\n`;
const FILE = event('e1') + event('e2');

function setup() {
    const notes: Note[] = [];
    let pairs = '';
    let moves = 0;
    const files: Record<string, string | undefined> = {[URL_A]: FILE, [URL_B]: FILE};
    const joplin = {
        settings: {value: async (key: string) => key.endsWith('ImportPairs') ? pairs : undefined},
        data: {
            get: async (path: string[]) => {
                if (path[0] === 'folders') return {items: [{id: 'nb1', title: 'NB1'}, {id: 'nb2', title: 'NB2'}], has_more: false};
                if (path.length === 2) return {...notes.find((note) => note.id === path[1])};
                return {items: notes.map((note) => ({...note})), has_more: false};
            },
            post: async (_path: string[], _query: unknown, body: Omit<Note, 'id'>) => {
                const note = {...body, id: `n${notes.length + 1}`};
                notes.push(note);
                return note;
            },
            put: async (path: string[], _query: unknown, body: Partial<Note>) => {
                if (body.parent_id) moves++;
                Object.assign(notes.find((note) => note.id === path[1])!, body);
            },
            delete: async () => undefined,
        },
    };
    let controller: Awaited<ReturnType<typeof startScheduledIcsImport>> | undefined;
    return {
        files,
        manual: (folderId: string) => importIcsIntoNotes(joplin as never, FILE, undefined, folderId),
        configure: async (value: string) => {
            pairs = value;
            if (controller) await controller.refresh();
            else {
                controller = await startScheduledIcsImport(joplin as never, {
                    downloadIcs: async (url) => {
                        const text = files[url];
                        if (text === undefined) throw new Error('offline');
                        return text;
                    },
                });
            }
        },
        cycle: () => controller!.runNow(),
        restart: () => {
            controller?.stop();
            controller = undefined;
        },
        placement: () => notes.map((note) => note.parent_id),
        takeMoves: () => {
            const count = moves;
            moves = 0;
            return count;
        },
        stop: () => controller?.stop(),
    };
}

describe('importing the same calendar into another notebook', () => {
    let app: ReturnType<typeof setup>;

    beforeEach(() => {
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        // Toasts use the global API object.
        (globalThis as any).joplin = {views: {dialogs: {showToast: async () => undefined}}};
        app = setup();
    });
    afterEach(() => {
        app.stop();
        delete (globalThis as any).joplin;
        jest.restoreAllMocks();
    });

    const importInto = async (mode: string, notebook: '1' | '2') => {
        if (mode === 'manual') {
            await app.manual(`nb${notebook}`);
        } else {
            await app.configure(`${URL_A} | NB${notebook}`);
            await app.cycle();
        }
    };

    test.each([
        ['manual', 'manual'],
        ['manual', 'scheduled'],
        ['scheduled', 'manual'],
        ['scheduled', 'scheduled'],
    ])('%s import, then %s import: events move to the second notebook', async (first, second) => {
        await importInto(first, '1');
        expect(app.placement()).toEqual(['nb1', 'nb1']);

        await importInto(second, '2');
        expect(app.placement()).toEqual(['nb2', 'nb2']);
    });

    test.each([
        ['the same URL', URL_A],
        ['another URL with the same events', URL_B],
    ])('adding %s with another notebook to the end of the list moves the events once', async (_name, secondUrl) => {
        await importInto('scheduled', '1');

        await app.configure(`${URL_A} | NB1 ;; ${secondUrl} | NB2`);
        await app.cycle();
        expect(app.placement()).toEqual(['nb2', 'nb2']);
        expect(app.takeMoves()).toBe(2);

        await app.cycle();
        app.restart();
        await app.configure(`${URL_A} | NB1 ;; ${secondUrl} | NB2`);
        await app.cycle();
        expect(app.placement()).toEqual(['nb2', 'nb2']);
        expect(app.takeMoves()).toBe(0);
    });

    test('events return to the last calendar after its download recovers', async () => {
        await app.configure(`${URL_A} | NB1 ;; ${URL_B} | NB2`);
        app.files[URL_B] = undefined;
        await app.cycle();
        expect(app.placement()).toEqual(['nb1', 'nb1']);

        app.files[URL_B] = FILE;
        await app.cycle();
        expect(app.placement()).toEqual(['nb2', 'nb2']);

        app.files[URL_B] = undefined;
        await app.cycle();
        expect(app.placement()).toEqual(['nb2', 'nb2']);
    });

    test('an event removed from the last calendar moves to the previous one', async () => {
        await app.configure(`${URL_A} | NB1 ;; ${URL_B} | NB2`);
        await app.cycle();

        app.files[URL_B] = event('e2');
        await app.cycle();
        await app.cycle();

        expect(app.placement()).toEqual(['nb1', 'nb2']);
    });
});
