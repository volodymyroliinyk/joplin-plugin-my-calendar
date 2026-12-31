// tests/uiBridge/panelController.test.ts
//
// src/main/uiBridge/panelController.ts
//
// TZ=UTC npx jest tests/uiBridge/panelController.test.ts --runInBand --no-cache;
//

import {registerCalendarPanelController} from '../../src/main/uiBridge/panelController';


jest.mock('../../src/main/uiBridge/uiSettings', () => ({
    pushUiSettings: jest.fn(),
}));


jest.mock('../../src/main/services/eventsCache', () => ({
    ensureAllEventsCache: jest.fn(),
    getEventsCacheVersion: jest.fn(),
    invalidateAllEventsCache: jest.fn(),
    isEventsCacheReady: jest.fn(),
}));

jest.mock('../../src/main/services/icsImportService', () => ({
    importIcsIntoNotes: jest.fn(),
}));

jest.mock('../../src/main/services/eventNoteService', () => ({
    createCalendarEventNote: jest.fn(),
}));

jest.mock('../../src/main/utils/toast', () => ({
    showToast: jest.fn(),
}));

jest.mock('../../src/main/utils/logger', () => ({
    dbg: jest.fn(),
    info: jest.fn(),
    log: jest.fn(),
    warn: jest.fn(),
    err: jest.fn(),
}));

import {
    ensureAllEventsCache,
    getEventsCacheVersion,
    invalidateAllEventsCache,
    isEventsCacheReady,
} from '../../src/main/services/eventsCache';
import {importIcsIntoNotes} from '../../src/main/services/icsImportService';
import {createCalendarEventNote} from '../../src/main/services/eventNoteService';
import {showToast} from '../../src/main/utils/toast';
import {pushUiSettings} from '../../src/main/uiBridge/uiSettings';
import {dbg, err, info, log, warn} from '../../src/main/utils/logger';
import {SETTING_DEBUG, SETTING_WEEK_START, SETTING_ICS_IMPORT_ALARM_RANGE_DAYS} from "../../src/main/settings/settings";

type AnyFn = (...args: any[]) => any;

function makeJoplinMock() {
    const onMessage = jest.fn();
    const postMessage = jest.fn();
    const dataGet = jest.fn();
    const execute = jest.fn();

    const joplin = {
        settings: {
            value: jest.fn().mockImplementation(key => {
                if (key === SETTING_WEEK_START) {
                    return Promise.resolve('sunday');
                }
                if (key === SETTING_DEBUG) {
                    return Promise.resolve(false);
                }
                if (key === SETTING_ICS_IMPORT_ALARM_RANGE_DAYS) {
                    return Promise.resolve(30);
                }
                return Promise.resolve(null);
            }),
        },
        views: {
            panels: {
                onMessage,
                postMessage,
            },
        },
        data: {
            get: dataGet,
        },
        commands: {
            execute,
        },
    };

    return {joplin, onMessage, postMessage, dataGet, execute};
}

function makeHelpers() {
    return {
        expandAllInRange: jest.fn((events: any[], _fromUtc: number, _toUtc: number) => events),
        buildICS: jest.fn((events: any[]) => `ICS(${events.length})`),
        runScheduledIcsImport: jest.fn().mockResolvedValue(undefined),
    };
}

async function setup() {
    const {joplin, onMessage, postMessage, dataGet, execute} = makeJoplinMock();
    const helpers = makeHelpers();

    // onMessage should receive a callback that we will call in the tests
    let handler: AnyFn | null = null;
    onMessage.mockImplementation(async (_panelId: string, cb: AnyFn) => {
        handler = cb;
    });

    await registerCalendarPanelController(joplin as any, 'panel-1', helpers as any);

    if (!handler) throw new Error('onMessage handler was not registered');

    return {joplin, helpers, handler: handler as AnyFn, onMessage, postMessage, dataGet, execute};
}

beforeEach(() => {
    jest.clearAllMocks();
    (getEventsCacheVersion as jest.Mock).mockReturnValue(1);
    (isEventsCacheReady as jest.Mock).mockReturnValue(true);
});

describe('panelController', () => {
    test('uiReady -> posts uiSettings and redrawMonth', async () => {
        const {handler, postMessage, joplin} = await setup();
        (pushUiSettings as jest.Mock).mockResolvedValue(undefined);
        await handler({name: 'uiReady'});

        expect(pushUiSettings).toHaveBeenCalledTimes(1);
        expect(pushUiSettings).toHaveBeenCalledWith(joplin, 'panel-1');

        expect(postMessage).not.toHaveBeenCalled();

    });

    test('uiLog -> forwards to logger with restored error', async () => {
        const {handler} = await setup();

        await handler({
            name: 'uiLog',
            source: 'calendar',
            level: 'warn',
            args: [{__error: true, message: 'boom', stack: 'STACK'}],
        });

        expect(warn).toHaveBeenCalledTimes(1);
        const [prefix, errObj] = (warn as jest.Mock).mock.calls[0];
        expect(prefix).toBe('[UI:calendar]');
        expect(errObj).toBeInstanceOf(Error);
        expect((errObj as Error).message).toBe('boom');
    });

    test('uiLog -> routes debug/info/error/default to matching logger methods', async () => {
        const {handler} = await setup();

        await handler({name: 'uiLog', level: 'debug', args: ['d']});
        await handler({name: 'uiLog', level: 'info', args: ['i']});
        await handler({name: 'uiLog', level: 'error', args: ['e']});
        await handler({name: 'uiLog', level: 'custom', args: ['x']});

        expect(dbg).toHaveBeenCalledWith('[UI]', 'd');
        expect(info).toHaveBeenCalledWith('[UI]', 'i');
        expect(err).toHaveBeenCalledWith('[UI]', 'e');
        expect(log).toHaveBeenCalledWith('[UI]', 'x');
    });

    test('requestRangeEvents -> ensures cache, expands range, posts rangeEvents', async () => {
        const {handler, postMessage, helpers} = await setup();

        (ensureAllEventsCache as jest.Mock).mockResolvedValue([{id: 1}, {id: 2}]);
        helpers.expandAllInRange.mockReturnValue([{id: 2}]);

        await handler({name: 'requestRangeEvents', fromUtc: 10, toUtc: 20});

        expect(ensureAllEventsCache).toHaveBeenCalledWith(expect.anything());
        expect(helpers.expandAllInRange).toHaveBeenCalledWith([{id: 1}, {id: 2}], 10, 20);

        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'rangeEvents',
            events: [{id: 2}],
        });
    });

    test('requestRangeEvents -> works with wrapped message payload', async () => {
        const {handler, postMessage, helpers} = await setup();

        (ensureAllEventsCache as jest.Mock).mockResolvedValue([{id: 1}]);
        helpers.expandAllInRange.mockReturnValue([{id: 1}]);

        await handler({message: {name: 'requestRangeEvents', fromUtc: 10, toUtc: 20}});

        expect(helpers.expandAllInRange).toHaveBeenCalledWith([{id: 1}], 10, 20);
        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'rangeEvents',
            events: [{id: 1}],
        });
    });

    test('requestRangeEvents -> reuses expanded range while cache version is unchanged', async () => {
        const {handler, postMessage, helpers} = await setup();

        (ensureAllEventsCache as jest.Mock).mockResolvedValue([{id: 1}]);
        helpers.expandAllInRange.mockReturnValue([{id: 'expanded'}]);

        await handler({name: 'requestRangeEvents', fromUtc: 10, toUtc: 20});
        await handler({name: 'requestRangeEvents', fromUtc: 10, toUtc: 20});

        expect(ensureAllEventsCache).toHaveBeenCalledTimes(1);
        expect(helpers.expandAllInRange).toHaveBeenCalledTimes(1);
        expect(postMessage).toHaveBeenCalledTimes(2);
        expect(postMessage).toHaveBeenLastCalledWith('panel-1', {
            name: 'rangeEvents',
            events: [{id: 'expanded'}],
        });
    });

    test('requestRangeEvents -> does not cache a range built from an unready events cache', async () => {
        const {handler, postMessage} = await setup();
        (isEventsCacheReady as jest.Mock).mockReturnValueOnce(false);
        (ensureAllEventsCache as jest.Mock)
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{id: 'recovered'}]);

        await handler({name: 'requestRangeEvents', fromUtc: 10, toUtc: 20});
        await handler({name: 'requestRangeEvents', fromUtc: 10, toUtc: 20});

        expect(postMessage).toHaveBeenLastCalledWith('panel-1', {
            name: 'rangeEvents',
            events: [{id: 'recovered'}],
        });
    });

    test('requestRangeEvents -> recomputes expanded range after cache version changes', async () => {
        const {handler, helpers} = await setup();

        (ensureAllEventsCache as jest.Mock)
            .mockResolvedValueOnce([{id: 1}])
            .mockResolvedValueOnce([{id: 2}]);
        (getEventsCacheVersion as jest.Mock)
            .mockReturnValueOnce(1)
            .mockReturnValueOnce(1)
            .mockReturnValueOnce(2)
            .mockReturnValueOnce(2);
        helpers.expandAllInRange
            .mockReturnValueOnce([{id: 'v1'}])
            .mockReturnValueOnce([{id: 'v2'}]);

        await handler({name: 'requestRangeEvents', fromUtc: 10, toUtc: 20});
        await handler({name: 'requestRangeEvents', fromUtc: 10, toUtc: 20});

        expect(ensureAllEventsCache).toHaveBeenCalledTimes(2);
        expect(helpers.expandAllInRange).toHaveBeenCalledTimes(2);
        expect(helpers.expandAllInRange).toHaveBeenNthCalledWith(2, [{id: 2}], 10, 20);
    });

    test('uiReady -> works with wrapped message payload', async () => {
        const {handler, joplin} = await setup();
        (pushUiSettings as jest.Mock).mockResolvedValue(undefined);

        await handler({message: {name: 'uiReady'}});

        expect(pushUiSettings).toHaveBeenCalledWith(joplin, 'panel-1');
    });

    test('requestRangeEvents -> ignores when from/to are missing (no-op)', async () => {
        const {handler, helpers, postMessage} = await setup();

        (ensureAllEventsCache as jest.Mock).mockResolvedValue([{id: 1}]);
        (helpers.expandAllInRange as jest.Mock).mockReturnValue([{id: 1}]);

        await handler({name: 'requestRangeEvents'} as any);

        expect(helpers.expandAllInRange).not.toHaveBeenCalled();
        expect(postMessage).not.toHaveBeenCalled();
        expect(ensureAllEventsCache).not.toHaveBeenCalled();
    });

    test('requestRangeEvents -> ignores inverted range (fromUtc > toUtc)', async () => {
        const {handler, helpers, postMessage} = await setup();

        await handler({name: 'requestRangeEvents', fromUtc: 200, toUtc: 100});

        expect(ensureAllEventsCache).not.toHaveBeenCalled();
        expect(helpers.expandAllInRange).not.toHaveBeenCalled();
        expect(postMessage).not.toHaveBeenCalled();
    });
    test('dateClick -> expands and filters the half-open day range [dayStart..dayEnd)', async () => {
        const {handler, postMessage, helpers} = await setup();

        const dayStart = Date.UTC(2025, 0, 10, 0, 0, 0, 0);
        const dayEnd = dayStart + 24 * 60 * 60 * 1000;

        (ensureAllEventsCache as jest.Mock).mockResolvedValue([{any: 'all'}]);

        helpers.expandAllInRange.mockReturnValue([
            {id: 'in1', startUtc: dayStart},
            {id: 'in2', startUtc: dayEnd - 1},
            {id: 'out1', startUtc: dayStart - 1},
            {id: 'out2', startUtc: dayEnd},
        ]);

        await handler({name: 'dateClick', dateUtc: dayStart});

        expect(helpers.expandAllInRange).toHaveBeenCalledWith([{any: 'all'}], dayStart, dayEnd);

        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'showEvents',
            dateUtc: dayStart,
            events: [
                {id: 'in1', startUtc: dayStart},
                {id: 'in2', startUtc: dayEnd - 1},
            ],
        });
    });

    test('dateClick -> keeps overnight events that overlap the clicked day even if they started before dayStart', async () => {
        const {handler, postMessage, helpers} = await setup();

        const dayStart = Date.UTC(2025, 0, 11, 0, 0, 0, 0);
        // const dayEnd = dayStart + 24 * 60 * 60 * 1000 - 1;
        const overnightStart = dayStart - 60 * 60 * 1000;
        const overnightEnd = dayStart + 2 * 60 * 60 * 1000;

        (ensureAllEventsCache as jest.Mock).mockResolvedValue([{any: 'all'}]);

        helpers.expandAllInRange.mockReturnValue([
            {id: 'overnight', startUtc: overnightStart, endUtc: overnightEnd},
            {id: 'same-day', startUtc: dayStart + 60 * 60 * 1000, endUtc: dayStart + 2 * 60 * 60 * 1000},
        ]);

        await handler({name: 'dateClick', dateUtc: dayStart});

        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'showEvents',
            dateUtc: dayStart,
            events: [
                {id: 'overnight', startUtc: overnightStart, endUtc: overnightEnd},
                {id: 'same-day', startUtc: dayStart + 60 * 60 * 1000, endUtc: dayStart + 2 * 60 * 60 * 1000},
            ],
        });
    });

    test('dateClick -> ignores when dateUtc is missing / invalid', async () => {
        const {handler, postMessage} = await setup();

        await handler({name: 'dateClick'} as any);
        await handler({name: 'dateClick', dateUtc: 'x'} as any);

        expect(postMessage).not.toHaveBeenCalled();
        expect(ensureAllEventsCache).not.toHaveBeenCalled();
    });

    test('openNote -> executes joplin command', async () => {
        const {handler, execute} = await setup();

        await handler({name: 'openNote', id: 'note-123'});

        expect(execute).toHaveBeenCalledTimes(1);
        expect(execute).toHaveBeenCalledWith('openNote', 'note-123');
    });

    test('icsImport -> missing ics posts importError and shows error toast', async () => {
        const {handler, postMessage} = await setup();

        await handler({name: 'icsImport'} as any);

        expect(postMessage).toHaveBeenCalledWith('panel-1', {name: 'importError', error: 'Missing ICS content'});
        expect(showToast).toHaveBeenCalledWith('error', 'ICS import failed: Missing ICS content', 5000);
        expect(importIcsIntoNotes).not.toHaveBeenCalled();
        expect(invalidateAllEventsCache).not.toHaveBeenCalled();
    });

    test('openNote -> ignores when id is missing', async () => {
        const {handler, execute, postMessage} = await setup();

        await handler({name: 'openNote'});

        expect(execute).not.toHaveBeenCalled();
        expect(postMessage).not.toHaveBeenCalled();
    });

    test('exportRangeIcs -> ignores when from/to are not numbers', async () => {
        const {handler, postMessage} = await setup();

        await handler({name: 'exportRangeIcs', fromUtc: '10', toUtc: 20});

        expect(postMessage).not.toHaveBeenCalled();
    });

    test('exportRangeIcs -> ignores inverted range (fromUtc > toUtc)', async () => {
        const {handler, helpers, postMessage} = await setup();

        await handler({name: 'exportRangeIcs', fromUtc: 200, toUtc: 100});

        expect(ensureAllEventsCache).not.toHaveBeenCalled();
        expect(helpers.expandAllInRange).not.toHaveBeenCalled();
        expect(helpers.buildICS).not.toHaveBeenCalled();
        expect(postMessage).not.toHaveBeenCalled();
    });

    test('exportRangeIcs -> builds ICS and posts rangeIcs with filename', async () => {
        const {handler, postMessage, helpers} = await setup();

        const fromUtc = Date.UTC(2025, 0, 2, 0, 0, 0, 0); // 2025-01-02
        const toUtc = Date.UTC(2025, 0, 5, 0, 0, 0, 0); // 2025-01-05

        (ensureAllEventsCache as jest.Mock).mockResolvedValue([{id: 1}, {id: 2}]);
        helpers.expandAllInRange.mockReturnValue([{id: 1}]);
        helpers.buildICS.mockReturnValue('BEGIN:VCALENDAR...END:VCALENDAR');

        await handler({name: 'exportRangeIcs', fromUtc, toUtc});

        expect(helpers.expandAllInRange).toHaveBeenCalledWith([{id: 1}, {id: 2}], fromUtc, toUtc);
        expect(helpers.buildICS).toHaveBeenCalledWith([{id: 1}]);

        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'rangeIcs',
            ics: 'BEGIN:VCALENDAR...END:VCALENDAR',
            filename: 'mycalendar_2025-01-02_2025-01-05.ics',
        });
    });

    test('icsImport success -> posts importStatus, importDone, invalidates cache, shows toasts', async () => {
        const {handler, postMessage} = await setup();

        (importIcsIntoNotes as jest.Mock).mockImplementation(
            async (
                _joplin: any,
                _ics: string,
                sendStatus: (t: string) => Promise<void>,
                _targetFolderId?: string,
                _preserveLocalColor?: boolean,
                _defaultColor?: string
            ) => {
                await sendStatus('Parsing...');
                await sendStatus('Saving...');
                return {added: 1, updated: 2, skipped: 3, errors: 0, alarmsCreated: 4, alarmsDeleted: 5, issues: 2};
            }
        );

        await handler({
            name: 'icsImport',
            ics: 'BEGIN:VCALENDAR...',
            // targetFolderId missing -> should go undefined
            // preserveLocalColor is not set -> default true
            defaultColor: '#AABBCC',
        });

        // 2 statuses → 2 messages + 2 toasts info
        expect(postMessage).toHaveBeenCalledWith('panel-1', {name: 'importStatus', text: 'Parsing...'});
        expect(postMessage).toHaveBeenCalledWith('panel-1', {name: 'importStatus', text: 'Saving...'});

        expect(showToast).toHaveBeenCalledWith('info', 'Parsing...', 5000);
        expect(showToast).toHaveBeenCalledWith('info', 'Saving...', 5000);

        // invalidate cache after successful import
        expect(invalidateAllEventsCache).toHaveBeenCalledTimes(1);

        // importDone
        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'importDone',
            added: 1,
            updated: 2,
            skipped: 3,
            errors: 0,
            alarmsCreated: 4,
            alarmsDeleted: 5,
            issues: 2,
        });

        // final toast success (because errors=0)
        expect(showToast).toHaveBeenCalledWith(
            'success',
            'ICS import finished: added=1, updated=2, skipped=3, errors=0, alarmsCreated=4, alarmsDeleted=5, issues=2',
            5000
        );

        // checking arguments importIcsIntoNotes (default preserveLocalColor = true, default targetFolderId=undefined)
        const call = (importIcsIntoNotes as jest.Mock).mock.calls[0];
        expect(call[1]).toBe('BEGIN:VCALENDAR...');
        expect(call[3]).toBeUndefined(); // targetFolderId
        expect(call[4]).toBe(true); // preserveLocalColor default true
        expect(call[5]).toBe('#aabbcc'); // defaultColor is normalized
        expect(call[6]).toBe(30); // importAlarmRangeDays default
        expect(call).toHaveLength(7);
    });

    test('icsImport success -> errors>0 triggers warning toast', async () => {
        const {handler} = await setup();

        (importIcsIntoNotes as jest.Mock).mockResolvedValue({
            added: 0,
            updated: 0,
            skipped: 0,
            errors: 2,
            alarmsCreated: 0,
            alarmsDeleted: 0,
            issues: 3,
        });

        await handler({name: 'icsImport', ics: 'X'});

        expect(showToast).toHaveBeenCalledWith(
            'warning',
            'ICS import finished: added=0, updated=0, skipped=0, errors=2, alarmsCreated=0, alarmsDeleted=0, issues=3',
            5000
        );
    });

    test('icsImport surfaces structured duplicate ownership warnings with note IDs', async () => {
        const {handler, postMessage} = await setup();
        const warning = {
            code: 'duplicate_event_ownership',
            key: 'uid-1|',
            existingNoteId: 'note-1',
            duplicateNoteId: 'note-2',
            message: 'Duplicate event ownership for uid-1|: notes note-1 and note-2; keeping note-1',
        };
        (importIcsIntoNotes as jest.Mock).mockResolvedValue({
            added: 0,
            updated: 1,
            skipped: 0,
            errors: 0,
            alarmsCreated: 0,
            alarmsDeleted: 0,
            issues: 1,
            warnings: [warning],
        });

        await handler({name: 'icsImport', ics: 'X'});

        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'importStatus',
            level: 'warning',
            text: warning.message,
        });
        expect(showToast).toHaveBeenCalledWith('warning', warning.message, 8000);
        expect(postMessage).toHaveBeenCalledWith('panel-1', expect.objectContaining({
            name: 'importDone',
            warnings: [warning],
        }));
    });

    test('icsImport success -> clears cached expanded ranges before next range request', async () => {
        const {handler, helpers} = await setup();

        (ensureAllEventsCache as jest.Mock)
            .mockResolvedValueOnce([{id: 'before-import'}])
            .mockResolvedValueOnce([{id: 'after-import'}]);
        helpers.expandAllInRange
            .mockReturnValueOnce([{id: 'expanded-before'}])
            .mockReturnValueOnce([{id: 'expanded-after'}]);
        (importIcsIntoNotes as jest.Mock).mockResolvedValue({
            added: 1,
            updated: 0,
            skipped: 0,
            errors: 0,
            alarmsCreated: 0,
            alarmsDeleted: 0,
        });

        await handler({name: 'requestRangeEvents', fromUtc: 10, toUtc: 20});
        await handler({name: 'icsImport', ics: 'BEGIN:VCALENDAR...'});
        await handler({name: 'requestRangeEvents', fromUtc: 10, toUtc: 20});

        expect(invalidateAllEventsCache).toHaveBeenCalledTimes(1);
        expect(ensureAllEventsCache).toHaveBeenCalledTimes(2);
        expect(helpers.expandAllInRange).toHaveBeenCalledTimes(2);
        expect(helpers.expandAllInRange).toHaveBeenNthCalledWith(2, [{id: 'after-import'}], 10, 20);
    });

    test('icsImport -> passes targetFolderId only when it is a string; otherwise undefined', async () => {
        const {handler} = await setup();

        (importIcsIntoNotes as jest.Mock).mockResolvedValue({
            added: 0,
            updated: 0,
            skipped: 0,
            errors: 0,
            alarmsCreated: 0,
            alarmsDeleted: 0
        });

        await handler({name: 'icsImport', ics: 'X', targetFolderId: 'folder-123'});
        let call = (importIcsIntoNotes as jest.Mock).mock.calls[0];
        expect(call[3]).toBe('folder-123');
        expect(call).toHaveLength(7);

        (importIcsIntoNotes as jest.Mock).mockClear();

        await handler({name: 'icsImport', ics: 'X', targetFolderId: 123});
        call = (importIcsIntoNotes as jest.Mock).mock.calls[0];
        expect(call[3]).toBeUndefined();
        expect(call).toHaveLength(7);
    });

    test('icsImport -> preserveLocalColor=false is passed through', async () => {
        const {handler} = await setup();

        (importIcsIntoNotes as jest.Mock).mockResolvedValue({
            added: 0,
            updated: 0,
            skipped: 0,
            errors: 0,
            alarmsCreated: 0,
            alarmsDeleted: 0
        });

        await handler({
            name: 'icsImport',
            ics: 'X',
            preserveLocalColor: false,
        });

        const call = (importIcsIntoNotes as jest.Mock).mock.calls[0];
        expect(call[4]).toBe(false);
    });

    test('icsImport -> invalid defaultColor is ignored (undefined)', async () => {
        const {handler} = await setup();

        (importIcsIntoNotes as jest.Mock).mockResolvedValue({
            added: 0,
            updated: 0,
            skipped: 0,
            errors: 0,
            alarmsCreated: 0,
            alarmsDeleted: 0
        });

        await handler({
            name: 'icsImport',
            ics: 'X',
            defaultColor: 'blue', // invalid
        });

        const call = (importIcsIntoNotes as jest.Mock).mock.calls[0];
        expect(call[5]).toBeUndefined();
        expect(call[6]).toBe(30); // importAlarmRangeDays default
    });

    test('icsImport -> short hex defaultColor is accepted', async () => {
        const {handler} = await setup();

        (importIcsIntoNotes as jest.Mock).mockResolvedValue({
            added: 0,
            updated: 0,
            skipped: 0,
            errors: 0,
            alarmsCreated: 0,
            alarmsDeleted: 0
        });

        await handler({
            name: 'icsImport',
            ics: 'X',
            defaultColor: '#0f0',
        });

        const call = (importIcsIntoNotes as jest.Mock).mock.calls[0];
        expect(call[5]).toBe('#0f0');
        expect(call[6]).toBe(30);
    });

    test('icsImport failure -> posts importError and shows error toast; does NOT invalidate cache', async () => {
        const {handler, postMessage} = await setup();

        (importIcsIntoNotes as jest.Mock).mockRejectedValue(new Error('boom'));

        await handler({name: 'icsImport', ics: 'X'});

        expect(postMessage).toHaveBeenCalledWith('panel-1', {name: 'importError', error: 'boom'});
        expect(showToast).toHaveBeenCalledWith('error', 'ICS import failed: boom', 5000);
        expect(invalidateAllEventsCache).not.toHaveBeenCalled();
    });

    test('icsImport failure -> supports non-Error throws (string)', async () => {
        const {handler, postMessage} = await setup();

        (importIcsIntoNotes as jest.Mock).mockRejectedValue('nope');

        await handler({name: 'icsImport', ics: 'X'});

        expect(postMessage).toHaveBeenCalledWith('panel-1', {name: 'importError', error: 'nope'});
        expect(showToast).toHaveBeenCalledWith('error', 'ICS import failed: nope', 5000);
    });


    test('calendarEventCreate success -> creates note, opens it, invalidates cache, redraws, and shows toast', async () => {
        const {handler, postMessage, joplin, execute} = await setup();

        (createCalendarEventNote as jest.Mock).mockResolvedValue({
            note: {id: 'note-1'},
            uid: 'uid-1@mycalendarevent',
            title: 'Planning',
        });

        const payload = {targetFolderId: 'folder1', title: 'Planning', start: '2026-06-16 10:00'};
        await handler({name: 'calendarEventCreate', payload});

        expect(createCalendarEventNote).toHaveBeenCalledWith(joplin, payload);
        expect(invalidateAllEventsCache).toHaveBeenCalledTimes(1);
        expect(execute).toHaveBeenCalledWith('openNote', 'note-1');
        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'calendarEventCreateDone',
            noteId: 'note-1',
            uid: 'uid-1@mycalendarevent',
            title: 'Planning',
        });
        expect(postMessage).toHaveBeenCalledWith('panel-1', {name: 'redrawMonth'});
        expect(showToast).toHaveBeenCalledWith('success', 'Event note created: Planning', 4000);
    });

    test('calendarEventCreate success -> clears cached expanded ranges before next range request', async () => {
        const {handler, helpers} = await setup();

        (ensureAllEventsCache as jest.Mock)
            .mockResolvedValueOnce([{id: 'before-create'}])
            .mockResolvedValueOnce([{id: 'after-create'}]);
        helpers.expandAllInRange
            .mockReturnValueOnce([{id: 'expanded-before'}])
            .mockReturnValueOnce([{id: 'expanded-after'}]);
        (createCalendarEventNote as jest.Mock).mockResolvedValue({
            note: {id: 'note-created'},
            uid: 'uid-created@mycalendarevent',
            title: 'Created event',
        });

        await handler({name: 'requestRangeEvents', fromUtc: 10, toUtc: 20});
        await handler({
            name: 'calendarEventCreate',
            payload: {targetFolderId: 'folder1', title: 'Created event', start: '2026-06-16 10:00'},
        });
        await handler({name: 'requestRangeEvents', fromUtc: 10, toUtc: 20});

        expect(invalidateAllEventsCache).toHaveBeenCalledTimes(1);
        expect(ensureAllEventsCache).toHaveBeenCalledTimes(2);
        expect(helpers.expandAllInRange).toHaveBeenCalledTimes(2);
        expect(helpers.expandAllInRange).toHaveBeenNthCalledWith(2, [{id: 'after-create'}], 10, 20);
    });

    test('calendarEventCreate tag failure reports partial success and still invalidates and opens the note', async () => {
        const {handler, postMessage, execute} = await setup();
        const warning = {
            code: 'tag_attachment_failed',
            tagId: 'tag-b',
            message: 'Event note was created, but tag tag-b could not be attached: denied',
        };
        (createCalendarEventNote as jest.Mock).mockResolvedValue({
            note: {id: 'note-partial'},
            uid: 'uid-partial@mycalendarevent',
            title: 'Partial event',
            warnings: [warning],
        });

        await handler({
            name: 'calendarEventCreate',
            payload: {targetFolderId: 'folder1', title: 'Partial event', start: '2026-06-16 10:00'},
        });

        expect(invalidateAllEventsCache).toHaveBeenCalledTimes(1);
        expect(execute).toHaveBeenCalledWith('openNote', 'note-partial');
        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'calendarEventCreateDone',
            noteId: 'note-partial',
            uid: 'uid-partial@mycalendarevent',
            title: 'Partial event',
            warnings: [warning],
        });
        expect(postMessage).toHaveBeenCalledWith('panel-1', {name: 'redrawMonth'});
        expect(postMessage).not.toHaveBeenCalledWith('panel-1', expect.objectContaining({name: 'calendarEventCreateError'}));
        expect(showToast).toHaveBeenCalledWith(
            'warning',
            'Event note created, but 1 tag could not be attached',
            8000,
        );
    });

    test('calendarEventCreate invalid payload -> posts event creation error', async () => {
        const {handler, postMessage} = await setup();

        await handler({name: 'calendarEventCreate'} as any);

        expect(createCalendarEventNote).not.toHaveBeenCalled();
        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'calendarEventCreateError',
            error: 'Missing event form payload',
        });
        expect(showToast).toHaveBeenCalledWith('error', 'Event creation failed: Missing event form payload', 5000);
    });

    test('calendarEventCreate service failure -> posts event creation error and does not invalidate cache', async () => {
        const {handler, postMessage} = await setup();

        (createCalendarEventNote as jest.Mock).mockRejectedValue(new Error('bad date'));

        await handler({name: 'calendarEventCreate', payload: {title: 'Bad'}});

        expect(postMessage).toHaveBeenCalledWith('panel-1', {name: 'calendarEventCreateError', error: 'bad date'});
        expect(showToast).toHaveBeenCalledWith('error', 'Event creation failed: bad date', 5000);
        expect(invalidateAllEventsCache).not.toHaveBeenCalled();
    });

    test('calendarEventCreate returns structured validation metadata and echoes requestId', async () => {
        const {handler, postMessage} = await setup();
        const validationError = Object.assign(new Error('Start date/time is invalid'), {
            name: 'CalendarEventValidationError',
            code: 'invalid_start',
            field: 'startDate',
        });
        (createCalendarEventNote as jest.Mock).mockRejectedValue(validationError);

        await handler({
            name: 'calendarEventCreate',
            requestId: 'request-1',
            payload: {targetFolderId: 'folder1', title: 'Bad', start: 'invalid'},
        });

        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'calendarEventCreateError',
            error: 'Start date/time is invalid',
            code: 'invalid_start',
            field: 'startDate',
            requestId: 'request-1',
        });
    });

    test('calendarEventValidationFailed shows one fixed safe toast', async () => {
        const {handler} = await setup();

        await handler({name: 'calendarEventValidationFailed'});

        expect(showToast).toHaveBeenCalledWith('error', 'Please correct the highlighted event fields', 5000);
    });

    test('clearEventsCache -> invalidates cache, requests redraw and shows toast', async () => {
        const {handler, postMessage} = await setup();

        await handler({name: 'clearEventsCache'});

        expect(invalidateAllEventsCache).toHaveBeenCalledTimes(1);
        expect(postMessage).toHaveBeenCalledWith('panel-1', {name: 'redrawMonth'});
        expect(showToast).toHaveBeenCalledWith('info', 'Events cache cleared', 3000);
    });

    test('runScheduledIcsImport -> runs controller and posts completion', async () => {
        const {handler, helpers, postMessage} = await setup();

        await handler({name: 'runScheduledIcsImport'});

        expect(helpers.runScheduledIcsImport).toHaveBeenCalledTimes(1);
        expect(postMessage).toHaveBeenCalledWith('panel-1', {name: 'scheduledIcsImportFinished'});
    });

    test('runScheduledIcsImport failure -> posts completion error and shows toast', async () => {
        const {handler, helpers, postMessage} = await setup();
        helpers.runScheduledIcsImport.mockRejectedValue(new Error('download failed'));

        await handler({name: 'runScheduledIcsImport'});

        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'scheduledIcsImportFinished',
            error: 'download failed',
        });
        expect(showToast).toHaveBeenCalledWith('error', 'Scheduled ICS import failed: download failed', 5000);
    });

    test('requestFolders -> paginates folders, flattens tree, sorts, and posts folders options', async () => {
        const {handler, dataGet, postMessage} = await setup();

        // page 1
        dataGet.mockResolvedValueOnce({
            items: [
                {id: 'b', title: 'B', parent_id: null},
                {id: 'a', title: 'a', parent_id: null},
                {id: 'c1', title: 'Child 1', parent_id: 'a'},
            ],
            has_more: true,
        });

        // page 2
        dataGet.mockResolvedValueOnce({
            items: [
                {id: 'c2', title: 'child 2', parent_id: 'a'},
                {id: 'bb1', title: 'bb child', parent_id: 'b'},
            ],
            has_more: false,
        });

        await handler({name: 'requestFolders'});

        // getAllFolders calls
        expect(dataGet).toHaveBeenNthCalledWith(1, ['folders'], {
            page: 1,
            limit: 100,
            fields: ['id', 'title', 'parent_id'],
        });

        expect(dataGet).toHaveBeenNthCalledWith(2, ['folders'], {
            page: 2,
            limit: 100,
            fields: ['id', 'title', 'parent_id'],
        });

        // flattenFolderTree expected order:
        // roots sorted by title case-insensitive: 'a' then 'B'
        // children of 'a' sorted: 'Child 1' then 'child 2' (localeCompare base)
        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'folders',
            folders: [
                {id: 'a', title: 'a', parent_id: null, depth: 0},
                {id: 'c1', title: 'Child 1', parent_id: 'a', depth: 1},
                {id: 'c2', title: 'child 2', parent_id: 'a', depth: 1},
                {id: 'b', title: 'B', parent_id: null, depth: 0},
                {id: 'bb1', title: 'bb child', parent_id: 'b', depth: 1},
            ],
        });
    });

    test('requestFolders -> orphan / missing parent is treated as root; parent_id undefined is normalized to null', async () => {
        const {handler, dataGet, postMessage} = await setup();

        dataGet.mockResolvedValueOnce({
            items: [
                {id: 'ch', title: 'Child', parent_id: 'missing-parent'},
                {id: 'r2', title: 'B', parent_id: undefined},
                {id: 'r1', title: 'a', parent_id: null},
            ],
            has_more: false,
        });

        await handler({name: 'requestFolders'});

        // roots sorted case-insensitive: 'a', 'B', 'Child'
        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'folders',
            folders: [
                {id: 'r1', title: 'a', parent_id: null, depth: 0},
                {id: 'r2', title: 'B', parent_id: null, depth: 0},
                {id: 'ch', title: 'Child', parent_id: 'missing-parent', depth: 0},
            ],
        });
    });

    test('requestFolders -> handles empty/undefined items (returns empty folders list)', async () => {
        const {handler, dataGet, postMessage} = await setup();

        dataGet.mockResolvedValueOnce({items: undefined, has_more: false});

        await handler({name: 'requestFolders'});

        expect(postMessage).toHaveBeenCalledWith('panel-1', {name: 'folders', folders: []});
    });

    test('requestTags -> paginates tags, filters invalid rows, sorts, and posts tag options', async () => {
        const {handler, dataGet, postMessage} = await setup();

        dataGet
            .mockResolvedValueOnce({
                items: [
                    {id: 'tag-b', title: 'beta'},
                    {id: 'tag-empty', title: ''},
                    {id: 'tag-a', title: 'Alpha'},
                ],
                has_more: true,
            })
            .mockResolvedValueOnce({
                items: [
                    {id: 'tag-c', title: 'Calendar'},
                    {id: 42, title: 'Bad'},
                ],
                has_more: false,
            });

        await handler({name: 'requestTags'});

        expect(dataGet).toHaveBeenNthCalledWith(1, ['tags'], {
            fields: ['id', 'title'],
            limit: 100,
            page: 1,
        });
        expect(dataGet).toHaveBeenNthCalledWith(2, ['tags'], {
            fields: ['id', 'title'],
            limit: 100,
            page: 2,
        });
        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'tags',
            tags: [
                {id: 'tag-a', title: 'Alpha'},
                {id: 'tag-b', title: 'beta'},
                {id: 'tag-c', title: 'Calendar'},
            ],
        });
    });

    test('unknown msg -> no-op (no postMessage / no commands)', async () => {
        const {handler, postMessage, execute} = await setup();

        await handler({name: 'somethingElse'});

        expect(postMessage).not.toHaveBeenCalled();
        expect(execute).not.toHaveBeenCalled();
    });

    test('outer try/catch -> logs error and sends empty rangeEvents if range cache fails', async () => {
        const {handler, postMessage} = await setup();


        (ensureAllEventsCache as jest.Mock).mockRejectedValue(new Error('cache fail'));

        await handler({name: 'requestRangeEvents', fromUtc: 1, toUtc: 2});

        // should not throw further; UI still gets a response so the loader clears.
        expect(err).toHaveBeenCalledWith('panelController', 'onMessage error:', expect.any(Error));
        expect(postMessage).toHaveBeenCalledWith('panel-1', {name: 'rangeEvents', events: []});

    });

    test('requestRangeEvents -> forwards range to helpers and posts events', async () => {
        const {handler, helpers, postMessage} = await setup();

        (ensureAllEventsCache as jest.Mock).mockResolvedValue([{id: 1}]);
        (helpers.expandAllInRange as jest.Mock).mockReturnValue([{id: 1}]);

        await handler({name: 'requestRangeEvents', fromUtc: 10, toUtc: 20} as any);

        expect(helpers.expandAllInRange).toHaveBeenCalledWith([{id: 1}], 10, 20);
        expect(postMessage).toHaveBeenCalledWith('panel-1', {
            name: 'rangeEvents',
            events: [{id: 1}],
        });
    });

});
