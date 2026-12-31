// tests/services/eventsCache.test.ts
//
// src/main/services/eventsCache.ts
//
// TZ=UTC npx jest tests/services/eventsCache.test.ts --runInBand --no-cache;
//
type JoplinMock = {
    data: {
        get: jest.Mock<any, any>;
    };
};

const mkJoplin = (getImpl: JoplinMock['data']['get']): JoplinMock => ({
    data: {get: getImpl},
});

describe('eventsCache.ts', () => {
    // Silence noisy logs
    beforeEach(() => {
        jest.spyOn(console, 'log').mockImplementation(() => {
        });
        jest.spyOn(console, 'error').mockImplementation(() => {
        });
    });

    afterEach(() => {
        // if restoreMocks=true, this is optional, but useful for local clarity
        (console.log as jest.Mock | any).mockRestore?.();
        (console.error as jest.Mock | any).mockRestore?.();
    });

    /**
     * Important: eventsCache has module-level state.
     * For "clean" tests, each test reloads the module.
     */
    async function loadModuleWithMockedParser(parserMock: {
        parseEventsFromBody: jest.Mock;
    }) {
        jest.resetModules();

        jest.doMock('../../src/main/parsers/eventParser', () => ({
            parseEventsFromBody: parserMock.parseEventsFromBody,
        }));

        // import after doMock
        const mod = await import('../../src/main/services/eventsCache');
        return mod;
    }

    test('ensureAllEventsCache triggers rebuild when cache is empty', async () => {
        const parseEventsFromBody = jest.fn().mockReturnValue([]);
        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const joplin = mkJoplin(
            jest.fn().mockResolvedValue({items: [], has_more: false}),
        );

        const all = await mod.ensureAllEventsCache(joplin);

        expect(joplin.data.get).toHaveBeenCalledTimes(1);
        expect(joplin.data.get).toHaveBeenCalledWith(['notes'], {
            fields: ['id', 'title', 'body', 'is_todo', 'todo_completed', 'updated_time', 'encryption_applied'],
            limit: 100,
            page: 1,
        });

        expect(all).toEqual([]);
        expect(parseEventsFromBody).not.toHaveBeenCalled(); // items = []
    });

    test('ensureAllEventsCache does NOT rebuild when cache already exists', async () => {
        const parseEventsFromBody = jest.fn().mockReturnValue([
            {id: 'note-1', title: 't', startText: '2025-01-01T00:00:00Z', startUtc: 1},
        ]);

        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const joplin = mkJoplin(
            jest.fn().mockResolvedValue({
                items: [{id: 'note-1', title: 'T', body: 'body'}],
                has_more: false,
            }),
        );

        const all1 = await mod.ensureAllEventsCache(joplin);
        const all2 = await mod.ensureAllEventsCache(joplin);

        expect(joplin.data.get).toHaveBeenCalledTimes(1);
        expect(parseEventsFromBody).toHaveBeenCalledTimes(1);

        expect(all1).toHaveLength(1);
        expect(all2).toHaveLength(1);
    });

    test('adds Joplin todo completion metadata to parsed note events', async () => {
        const parseEventsFromBody = jest.fn().mockReturnValue([
            {id: 'note-1', title: 'Completed event', startText: '2025-01-01T00:00:00Z', startUtc: 1},
        ]);

        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const joplin = mkJoplin(
            jest.fn().mockResolvedValue({
                items: [{id: 'note-1', title: 'T', body: 'body', is_todo: 1, todo_completed: 1735689600000}],
                has_more: false,
            }),
        );

        const all = await mod.ensureAllEventsCache(joplin);

        expect(all[0]).toMatchObject({
            noteId: 'note-1',
            is_todo: 1,
            todo_completed: 1735689600000,
            is_completed: 1,
        });
    });

    test('rebuildAllEventsCache paginates while has_more=true', async () => {
        const parseEventsFromBody = jest.fn().mockReturnValue([]);

        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const get = jest
            .fn()
            .mockResolvedValueOnce({
                items: [{id: '1', title: 'A', body: 'x'}],
                has_more: true,
            })
            .mockResolvedValueOnce({
                items: [{id: '2', title: 'B', body: 'y'}],
                has_more: false,
            });

        const joplin = mkJoplin(get);

        await mod.rebuildAllEventsCache(joplin);

        expect(get).toHaveBeenCalledTimes(2);
        expect(get).toHaveBeenNthCalledWith(1, ['notes'], {
            fields: ['id', 'title', 'body', 'is_todo', 'todo_completed', 'updated_time', 'encryption_applied'],
            limit: 100,
            page: 1,
        });
        expect(get).toHaveBeenNthCalledWith(2, ['notes'], {
            fields: ['id', 'title', 'body', 'is_todo', 'todo_completed', 'updated_time', 'encryption_applied'],
            limit: 100,
            page: 2,
        });
    });

    test('skips notes with missing id or missing body (does not call parser)', async () => {
        const parseEventsFromBody = jest.fn();

        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const joplin = mkJoplin(
            jest.fn().mockResolvedValue({
                items: [
                    {id: '', title: 'NoId', body: 'x'},
                    {id: 'ok', title: 'NoBody', body: ''},
                    {id: 'ok2', title: 'BodyNotString', body: 123},
                    {id: 'ok3', title: 'Good', body: 'good body'},
                ],
                has_more: false,
            }),
        );

        parseEventsFromBody.mockReturnValueOnce([]); // for ok3

        const all = await mod.ensureAllEventsCache(joplin);

        expect(parseEventsFromBody).toHaveBeenCalledTimes(1);
        expect(parseEventsFromBody).toHaveBeenCalledWith('ok3', 'Good', 'good body');
        expect(all).toEqual([]);
    });

    test('stores noteId into each returned event object', async () => {
        const parseEventsFromBody = jest.fn().mockImplementation((id: string) => [
            {id, title: 'E1', startText: '2025-01-01T00:00:00Z', startUtc: 1},
            {id, title: 'E2', startText: '2025-01-02T00:00:00Z', startUtc: 2},
        ]);

        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const joplin = mkJoplin(
            jest.fn().mockResolvedValue({
                items: [{id: 'note-77', title: 'Note', body: 'body'}],
                has_more: false,
            }),
        );

        const all = await mod.ensureAllEventsCache(joplin);

        expect(all).toHaveLength(2);
        expect((all[0] as any).noteId).toBe('note-77');
        expect((all[1] as any).noteId).toBe('note-77');
    });

    test('skips note when parser returns empty events', async () => {
        const parseEventsFromBody = jest.fn().mockReturnValue([]);

        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const joplin = mkJoplin(
            jest.fn().mockResolvedValue({
                items: [{id: 'n1', title: 'T', body: 'body'}],
                has_more: false,
            }),
        );

        const all = await mod.ensureAllEventsCache(joplin);

        expect(parseEventsFromBody).toHaveBeenCalledTimes(1);
        expect(all).toEqual([]);
    });

    test('rebuildAllEventsCache is guarded by rebuilding flag (second call returns early)', async () => {
        const parseEventsFromBody = jest.fn().mockReturnValue([]);

        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        let resolveGet!: (v: any) => void;
        const getPromise = new Promise((res) => {
            resolveGet = res;
        });

        const get = jest.fn().mockReturnValue(getPromise);
        const joplin = mkJoplin(get);

        const p1 = mod.rebuildAllEventsCache(joplin);
        const p2 = mod.rebuildAllEventsCache(joplin); // should return immediately

        // friend should not do another get
        expect(get).toHaveBeenCalledTimes(1);

        resolveGet({items: [], has_more: false});

        await Promise.all([p1, p2]);
    });

    test('refreshNoteCache updates per-note and aggregated cache without full rebuild', async () => {
        const parseEventsFromBody = jest.fn()
            .mockReturnValueOnce([
                {id: 'note-1', title: 'E1', startText: '2025-01-01T00:00:00Z', startUtc: 1},
            ])
            .mockReturnValueOnce([
                {id: 'note-1', title: 'E2', startText: '2025-01-02T00:00:00Z', startUtc: 2},
            ]);

        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const get = jest
            .fn()
            // initial full scan
            .mockResolvedValueOnce({
                items: [{id: 'note-1', title: 'Note', body: 'body'}],
                has_more: false,
            })
            // refresh single note
            .mockResolvedValueOnce({id: 'note-1', title: 'Note', body: 'body-2'});

        const joplin = mkJoplin(get);

        const all1 = await mod.ensureAllEventsCache(joplin);
        expect(all1).toHaveLength(1);
        expect(all1[0].title).toBe('E1');

        await mod.refreshNoteCache(joplin, 'note-1');

        const all2 = await mod.ensureAllEventsCache(joplin);
        expect(all2).toHaveLength(1);
        expect(all2[0].title).toBe('E2');

        // One full scan + one direct note fetch
        expect(get).toHaveBeenCalledTimes(2);
        expect(get).toHaveBeenNthCalledWith(2, ['notes', 'note-1'], {fields: ['id', 'title', 'body', 'is_todo', 'todo_completed', 'updated_time', 'encryption_applied']});
    });

    test('refreshNoteCache removes events when note is deleted or inaccessible', async () => {
        const parseEventsFromBody = jest.fn()
            .mockReturnValueOnce([
                {id: 'note-1', title: 'E1', startText: '2025-01-01T00:00:00Z', startUtc: 1},
            ]);

        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const get = jest
            .fn()
            // initial full scan
            .mockResolvedValueOnce({
                items: [{id: 'note-1', title: 'Note', body: 'body'}],
                has_more: false,
            })
            // refresh single note fails (deleted)
            .mockRejectedValueOnce(new Error('not found'));

        const joplin = mkJoplin(get);

        const all1 = await mod.ensureAllEventsCache(joplin);
        expect(all1).toHaveLength(1);

        await mod.refreshNoteCache(joplin, 'note-1');

        const all2 = await mod.ensureAllEventsCache(joplin);
        expect(all2).toEqual([]);
    });

    test('refreshNoteCache does not crash if cache is invalidated while note fetch is in-flight', async () => {
        const parseEventsFromBody = jest.fn()
            .mockReturnValueOnce([
                {id: 'note-1', title: 'E1', startText: '2025-01-01T00:00:00Z', startUtc: 1},
            ])
            .mockReturnValueOnce([
                {id: 'note-1', title: 'E2', startText: '2025-01-02T00:00:00Z', startUtc: 2},
            ]);

        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const get = jest
            .fn()
            // initial full scan
            .mockResolvedValueOnce({
                items: [{id: 'note-1', title: 'Note', body: 'body'}],
                has_more: false,
            })
            // refresh single note: invalidate cache during in-flight fetch
            .mockImplementationOnce(async () => {
                mod.invalidateAllEventsCache();
                return {id: 'note-1', title: 'Note', body: 'body-2'};
            })
            // next ensureAllEventsCache should rebuild from scratch
            .mockResolvedValueOnce({
                items: [],
                has_more: false,
            });

        const joplin = mkJoplin(get);

        const all1 = await mod.ensureAllEventsCache(joplin);
        expect(all1).toHaveLength(1);

        await expect(mod.refreshNoteCache(joplin, 'note-1')).resolves.toBeUndefined();

        const all2 = await mod.ensureAllEventsCache(joplin);
        expect(all2).toEqual([]);
        expect(get).toHaveBeenCalledTimes(3);
    });

    test('an incremental response cannot overwrite a newer full-cache rebuild', async () => {
        const parseEventsFromBody = jest.fn().mockImplementation((_id, _title, body: string) => [{
            id: 'note-1',
            title: body,
            startText: '2025-01-01T00:00:00Z',
            startUtc: 1,
        }]);
        const mod = await loadModuleWithMockedParser({parseEventsFromBody});
        let resolveOldRefresh!: (value: any) => void;
        const oldRefresh = new Promise((resolve) => {
            resolveOldRefresh = resolve;
        });
        const get = jest.fn()
            .mockResolvedValueOnce({items: [{id: 'note-1', title: 'Note', body: 'initial'}], has_more: false})
            .mockReturnValueOnce(oldRefresh)
            .mockResolvedValueOnce({items: [{id: 'note-1', title: 'Note', body: 'rebuilt'}], has_more: false});
        const joplin = mkJoplin(get);

        await mod.ensureAllEventsCache(joplin);
        const pendingRefresh = mod.refreshNoteCache(joplin, 'note-1');
        mod.invalidateAllEventsCache();
        const rebuilt = await mod.ensureAllEventsCache(joplin);
        expect(rebuilt[0].title).toBe('rebuilt');

        resolveOldRefresh({id: 'note-1', title: 'Note', body: 'stale'});
        await pendingRefresh;

        expect((await mod.ensureAllEventsCache(joplin))[0].title).toBe('rebuilt');
    });

    test('an obsolete incremental error cannot remove data from a newer rebuild', async () => {
        const parseEventsFromBody = jest.fn().mockImplementation((_id, _title, body: string) => [{
            id: 'note-1',
            title: body,
            startText: '2025-01-01T00:00:00Z',
            startUtc: 1,
        }]);
        const mod = await loadModuleWithMockedParser({parseEventsFromBody});
        let rejectOldRefresh!: (error: Error) => void;
        const oldRefresh = new Promise((_resolve, reject) => {
            rejectOldRefresh = reject;
        });
        const get = jest.fn()
            .mockResolvedValueOnce({items: [{id: 'note-1', title: 'Note', body: 'initial'}], has_more: false})
            .mockReturnValueOnce(oldRefresh)
            .mockResolvedValueOnce({items: [{id: 'note-1', title: 'Note', body: 'rebuilt'}], has_more: false});
        const joplin = mkJoplin(get);

        await mod.ensureAllEventsCache(joplin);
        const pendingRefresh = mod.refreshNoteCache(joplin, 'note-1');
        mod.invalidateAllEventsCache();
        await mod.ensureAllEventsCache(joplin);

        rejectOldRefresh(new Error('obsolete not found'));
        await pendingRefresh;

        expect((await mod.ensureAllEventsCache(joplin))[0].title).toBe('rebuilt');
    });

    test('concurrent incremental refreshes converge to the newest request', async () => {
        const parseEventsFromBody = jest.fn().mockImplementation((_id, _title, body: string) => [{
            id: 'note-1',
            title: body,
            startText: '2025-01-01T00:00:00Z',
            startUtc: 1,
        }]);
        const mod = await loadModuleWithMockedParser({parseEventsFromBody});
        let resolveFirst!: (value: any) => void;
        let resolveSecond!: (value: any) => void;
        const first = new Promise((resolve) => {
            resolveFirst = resolve;
        });
        const second = new Promise((resolve) => {
            resolveSecond = resolve;
        });
        const get = jest.fn()
            .mockResolvedValueOnce({items: [{id: 'note-1', title: 'Note', body: 'initial'}], has_more: false})
            .mockReturnValueOnce(first)
            .mockReturnValueOnce(second);
        const joplin = mkJoplin(get);

        await mod.ensureAllEventsCache(joplin);
        const firstRefresh = mod.refreshNoteCache(joplin, 'note-1');
        const secondRefresh = mod.refreshNoteCache(joplin, 'note-1');
        resolveFirst({id: 'note-1', title: 'Note', body: 'older response'});
        await firstRefresh;
        resolveSecond({id: 'note-1', title: 'Note', body: 'newest response'});
        await secondRefresh;

        expect((await mod.ensureAllEventsCache(joplin))[0].title).toBe('newest response');
    });

    test('on error: rebuild catches, keeps cache usable, releases rebuild flag, and next ensure retries', async () => {
        // 1) arrange
        const parseEventsFromBody = jest.fn().mockReturnValue([]);
        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const logger = await import('../../src/main/utils/logger');
        const errSpy = jest.spyOn(logger, 'err').mockImplementation(() => undefined);

        const getMock = jest.fn().mockRejectedValue(new Error('boom'));
        const joplin = mkJoplin(getMock);

        // 2) act + assert: rebuild should not throw further, even if joplin.data.get crashes
        await expect(mod.rebuildAllEventsCache(joplin)).resolves.toBeUndefined();

        // 3) assert: the error was logged
        expect(errSpy).toHaveBeenCalledWith('eventsCache', 'Error rebuilding events cache:', expect.any(Error));

        // 4) act + assert: after an error, the cache does not "break" - ensure returns []
        // and retries once because the last rebuild failed.
        const all = await mod.ensureAllEventsCache(joplin);
        expect(all).toEqual([]);

        // 5) act + assert: rebuilding flag released - rebuild can be called again
        await expect(mod.rebuildAllEventsCache(joplin)).resolves.toBeUndefined();

        // 6) assert: data.get is called 3 times:
        // initial rebuild + retry from ensure + explicit rebuild.
        expect(getMock).toHaveBeenCalledTimes(3);

        errSpy.mockRestore();
    });

    test('ensureAllEventsCache retries after a failed rebuild and stores later successful result', async () => {
        const parseEventsFromBody = jest.fn().mockReturnValue([
            {id: 'note-1', title: 'Recovered', startText: '2025-01-01T00:00:00Z', startUtc: 1},
        ]);
        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const get = jest
            .fn()
            .mockRejectedValueOnce(new Error('temporary'))
            .mockResolvedValueOnce({
                items: [{id: 'note-1', title: 'Note', body: 'body'}],
                has_more: false,
            });
        const joplin = mkJoplin(get);

        await expect(mod.ensureAllEventsCache(joplin)).resolves.toEqual([]);
        const recovered = await mod.ensureAllEventsCache(joplin);

        expect(get).toHaveBeenCalledTimes(2);
        expect(recovered).toHaveLength(1);
        expect(recovered[0].title).toBe('Recovered');
    });

    test('rebuildAllEventsCache does not commit stale result when cache is invalidated mid-rebuild', async () => {
        const parseEventsFromBody = jest.fn().mockReturnValue([
            {id: 'note-1', title: 'Stale', startText: '2025-01-01T00:00:00Z', startUtc: 1},
        ]);
        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        let resolveGet!: (v: any) => void;
        const get = jest.fn()
            .mockReturnValueOnce(new Promise((resolve) => {
                resolveGet = resolve;
            }))
            .mockResolvedValueOnce({
                items: [],
                has_more: false,
            });
        const joplin = mkJoplin(get);

        const rebuild = mod.rebuildAllEventsCache(joplin);
        mod.invalidateAllEventsCache();
        resolveGet({
            items: [{id: 'note-1', title: 'Note', body: 'body'}],
            has_more: false,
        });
        await rebuild;

        const all = await mod.ensureAllEventsCache(joplin);

        expect(all).toEqual([]);
        expect(get).toHaveBeenCalledTimes(2);
        expect(parseEventsFromBody).not.toHaveBeenCalled();
    });

    test('ensureAllEventsCache rebuilds again when invalidated during the rebuild', async () => {
        const parseEventsFromBody = jest.fn().mockReturnValue([
            {id: 'note-1', title: 'Fresh', startText: '2025-01-01T00:00:00Z', startUtc: 1},
        ]);
        const mod = await loadModuleWithMockedParser({parseEventsFromBody});
        const page = {items: [{id: 'note-1', title: 'Note', body: 'body'}], has_more: false};
        const get = jest.fn()
            .mockImplementationOnce(async () => {
                mod.invalidateAllEventsCache();
                return page;
            })
            .mockResolvedValue(page);

        const all = await mod.ensureAllEventsCache(mkJoplin(get));

        expect(all.map((event) => event.title)).toEqual(['Fresh']);
        expect(mod.isEventsCacheReady()).toBe(true);
        expect(get).toHaveBeenCalledTimes(2);
    });

    test('ensureAllEventsCache gives up after bounded retries and reports the cache as not ready', async () => {
        const mod = await loadModuleWithMockedParser({parseEventsFromBody: jest.fn().mockReturnValue([])});
        const get = jest.fn().mockImplementation(async () => {
            mod.invalidateAllEventsCache();
            return {items: [], has_more: false};
        });

        await expect(mod.ensureAllEventsCache(mkJoplin(get))).resolves.toEqual([]);

        expect(get).toHaveBeenCalledTimes(5);
        expect(mod.isEventsCacheReady()).toBe(false);
    });

    test('refreshNoteCache bumps cache version so range-level caches can invalidate', async () => {
        const parseEventsFromBody = jest.fn()
            .mockReturnValueOnce([
                {id: 'note-1', title: 'E1', startText: '2025-01-01T00:00:00Z', startUtc: 1},
            ])
            .mockReturnValueOnce([
                {id: 'note-1', title: 'E2', startText: '2025-01-02T00:00:00Z', startUtc: 2},
            ]);

        const mod = await loadModuleWithMockedParser({parseEventsFromBody});
        const get = jest
            .fn()
            .mockResolvedValueOnce({
                items: [{id: 'note-1', title: 'Note', body: 'body'}],
                has_more: false,
            })
            .mockResolvedValueOnce({id: 'note-1', title: 'Note', body: 'body-2'});

        const joplin = mkJoplin(get);

        const versionBefore = mod.getEventsCacheVersion();
        await mod.ensureAllEventsCache(joplin);
        expect(mod.getEventsCacheVersion()).toBe(versionBefore);

        await mod.refreshNoteCache(joplin, 'note-1');

        expect(mod.getEventsCacheVersion()).toBe(versionBefore + 1);
    });


    test('invalidateNote forces next ensureAllEventsCache to rebuild', async () => {
        const parseEventsFromBody = jest.fn().mockReturnValue([]);

        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const joplin = mkJoplin(
            jest.fn().mockResolvedValue({items: [], has_more: false}),
        );

        await mod.ensureAllEventsCache(joplin);
        expect(joplin.data.get).toHaveBeenCalledTimes(1);

        mod.invalidateNote('any-note');

        await mod.ensureAllEventsCache(joplin);
        expect(joplin.data.get).toHaveBeenCalledTimes(2);
    });

    test('invalidateAllEventsCache clears and forces rebuild', async () => {
        const parseEventsFromBody = jest.fn().mockReturnValue([]);

        const mod = await loadModuleWithMockedParser({parseEventsFromBody});

        const joplin = mkJoplin(
            jest.fn().mockResolvedValue({items: [], has_more: false}),
        );

        await mod.ensureAllEventsCache(joplin);
        expect(joplin.data.get).toHaveBeenCalledTimes(1);

        mod.invalidateAllEventsCache();

        await mod.ensureAllEventsCache(joplin);
        expect(joplin.data.get).toHaveBeenCalledTimes(2);
    });

    describe('stale cache', () => {
        type Note = { id: string; title: string; body: string; updated_time: number; encryption_applied?: number };

        async function setup(notes: Note[]) {
            const parseEventsFromBody = jest.fn().mockImplementation((id: string, title: string, body: string) =>
                body.startsWith('event') ? [{id, title, startUtc: 1, startText: ''}] : []);
            const mod = await loadModuleWithMockedParser({parseEventsFromBody});
            const get = jest.fn().mockImplementation(async (path: string[]) => {
                if (path.length === 1) return {items: notes.map((n) => ({...n})), has_more: false};
                const note = notes.find((n) => n.id === path[1]);
                if (!note) throw new Error('not found');
                return {...note};
            });
            const joplin = mkJoplin(get);
            const titles = async () => (await mod.ensureAllEventsCache(joplin)).map((e) => e.title).sort();
            await titles();
            get.mockClear();
            return {mod, joplin, get, titles};
        }

        const note = (id: string, over: Partial<Note> = {}): Note =>
            ({id, title: id, body: 'event', updated_time: 1, ...over});

        test('reads only new and changed notes and forgets deleted ones', async () => {
            const notes = [note('same'), note('changed'), note('deleted'), note('plain', {body: 'text'})];
            const {mod, get, titles} = await setup(notes);
            notes.splice(2, 1);
            Object.assign(notes[1], {title: 'changed-2', updated_time: 2});
            notes.push(note('new'));

            mod.markEventsCacheStale();

            expect(mod.isEventsCacheReady()).toBe(false);
            expect(await titles()).toEqual(['changed-2', 'new', 'same']);
            expect(mod.isEventsCacheReady()).toBe(true);
            expect(get.mock.calls.map(([path]) => path.join('/'))).toEqual(['notes', 'notes/changed', 'notes/new']);
            expect(get.mock.calls[0][1].fields).not.toContain('body');
        });

        test('rereads a note that was decrypted without a new updated_time', async () => {
            const notes = [note('secret', {body: '', encryption_applied: 1})];
            const {mod, titles} = await setup(notes);
            Object.assign(notes[0], {body: 'event', encryption_applied: 0});

            mod.markEventsCacheStale();

            expect(await titles()).toEqual(['secret']);
        });

        test('falls back to a full rebuild when many notes changed', async () => {
            const notes = Array.from({length: 201}, (_, i) => note(`n${i}`));
            const {mod, get, titles} = await setup(notes);
            notes.forEach((n) => {
                n.updated_time = 2;
            });

            mod.markEventsCacheStale();

            expect(await titles()).toHaveLength(201);
            expect(get).toHaveBeenCalledTimes(2);
        });

        test('keeps known events when the check fails and retries on the next read', async () => {
            const notes = [note('a')];
            const {mod, get, titles} = await setup(notes);
            notes.push(note('b'));
            get.mockRejectedValueOnce(new Error('offline'));

            mod.markEventsCacheStale();

            expect(await titles()).toEqual(['a']);
            expect(mod.isEventsCacheReady()).toBe(false);
            expect(await titles()).toEqual(['a', 'b']);
        });

        test('is checked again when another change arrives during the check', async () => {
            const notes = [note('a')];
            const {mod, get, titles} = await setup(notes);
            get.mockImplementationOnce(async () => {
                const items = notes.map((n) => ({...n}));
                notes.push(note('late'));
                mod.markEventsCacheStale();
                return {items, has_more: false};
            });

            mod.markEventsCacheStale();

            expect(await titles()).toEqual(['a', 'late']);
        });

        test('editing a note without events keeps the cache version', async () => {
            const {mod, joplin} = await setup([note('a'), note('plain', {body: 'text'})]);
            const version = mod.getEventsCacheVersion();

            await mod.refreshNoteCache(joplin, 'plain');

            expect(mod.getEventsCacheVersion()).toBe(version);
        });
    });
});
