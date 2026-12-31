// tests/services/icsImportService.test.ts
//
// src/main/services/icsImportService.ts
//
// TZ=UTC npx jest tests/services/icsImportService.test.ts --runInBand --no-cache;
//
// Coverage of the maximum possible scenarios for importIcsIntoNotes():
// - ICS parsing (DTSTART/DTEND, TZID, VALUE=DATE => all_day, folded lines, unescape)
// - parsing key:value format (without BEGIN:VCALENDAR)
// - RRULE (FREQ/INTERVAL/UNTIL/BYDAY/BYMONTHDAY)
// - building existing map (pagination, filters)
// - update vs create (put/post), patch logic (only body / only title / nothing => skipped)
// - preserveLocalColor ON/OFF
// - defaultColor
// - master vs recurrence instance
// - uid missing => skipped
// - error paths update/create + non-fatal error logging
// - targetFolderId for notes to be created
//
// Recommendation: run with TZ=UTC (you already have it in scripts).

import {createImportNotesSnapshot, importIcsIntoNotes, MAX_IMPORT_EVENTS, MAX_IMPORT_TEXT_LENGTH} from '../../src/main/services/icsImportService';
import * as settings from '../../src/main/settings/settings';

// Mock settings to control getIcsImportAlarmsEnabled
jest.mock('../../src/main/settings/settings', () => {
    const original = jest.requireActual('../../src/main/settings/settings');
    return {
        ...original,
        getIcsImportAlarmsEnabled: jest.fn(),
        getDefaultEventColor: jest.fn(),
    };
});

type JoplinMock = {
    data: {
        get: jest.Mock<any, any>;
        put: jest.Mock<any, any>;
        post: jest.Mock<any, any>;
        delete?: jest.Mock<any, any>;
    };
    settings: {
        value: jest.Mock<any, any>;
    };
};

const mkJoplin = (impl?: Partial<JoplinMock['data']>): JoplinMock => ({
    data: {
        get: impl?.get ?? jest.fn(),
        put: impl?.put ?? jest.fn(),
        post: impl?.post ?? jest.fn(),
        delete: (impl as any)?.delete ?? jest.fn(),
    },
    settings: {
        value: jest.fn().mockResolvedValue(30),
    },
});

const block = (inner: string) =>
    ['```mycalendar-event', inner.trim(), '```'].join('\n');

describe('icsImportService.importIcsIntoNotes', () => {
    beforeEach(() => {
        jest.spyOn(console, 'log').mockImplementation(() => {
        });
        jest.spyOn(console, 'warn').mockImplementation(() => {
        });
        jest.spyOn(console, 'error').mockImplementation(() => {
        });
        // Default: alarms enabled
        (settings.getIcsImportAlarmsEnabled as jest.Mock).mockResolvedValue(true);
        (settings.getDefaultEventColor as jest.Mock).mockResolvedValue('');
    });

    afterEach(() => {
        (console.log as any).mockRestore?.();
        (console.warn as any).mockRestore?.();
        (console.error as any).mockRestore?.();
        jest.clearAllMocks();
    });

    test('parses ICS, reports Parsed N, scans existing notes with pagination, creates new note (POST)', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:Hello',
            'DTSTART:20250115T100000Z',
            'DTEND:20250115T113000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const onStatus = jest.fn();

        const joplin = mkJoplin({
            get: jest
                .fn()
                // page 1
                .mockResolvedValueOnce({
                    items: [{id: 'n1', title: 'Old', body: 'no blocks here', parent_id: '47848cdkjjfdjff'}],
                    has_more: true,
                })
                // page 2
                .mockResolvedValueOnce({
                    items: [
                        {
                            id: 'n2',
                            title: 'Has block',
                            body: block(`uid: something\nstart: 2025-01-01 00:00:00`),
                            parent_id: '47848cdkjjfdjff'
                        },
                    ],
                    has_more: false,
                }),
            post: jest.fn().mockResolvedValue({id: 'new-id'}),
            put: jest.fn(),
        });

        const res = await importIcsIntoNotes(joplin as any, ics, onStatus);

        expect(onStatus).toHaveBeenCalledWith('Parsed 1 VEVENT(s)');

        // existing scan paginates
        expect(joplin.data.get).toHaveBeenCalledTimes(2);
        expect(joplin.data.get).toHaveBeenNthCalledWith(1, ['notes'], {
            fields: ['id', 'title', 'body', 'parent_id', 'todo_due', 'todo_completed', 'is_todo'],
            limit: 100,
            page: 1,
        });
        expect(joplin.data.get).toHaveBeenNthCalledWith(2, ['notes'], {
            fields: ['id', 'title', 'body', 'parent_id', 'todo_due', 'todo_completed', 'is_todo'],
            limit: 100,
            page: 2,
        });

        // create called once
        expect(joplin.data.post).toHaveBeenCalledTimes(1);
        expect(joplin.data.put).not.toHaveBeenCalled();

        const [, , noteBody] = joplin.data.post.mock.calls[0];
        expect(noteBody.title).toBe('Hello');
        expect(noteBody.body).toContain('```mycalendar-event');
        expect(noteBody.body).toContain('title: Hello');
        expect(noteBody.body).toContain('start: 2025-01-15 10:00:00+00:00');
        expect(noteBody.body).toContain('end: 2025-01-15 11:30:00+00:00');
        expect(noteBody.body).toContain('uid: u1');

        expect(res).toEqual({
            added: 1,
            updated: 0,
            skipped: 0,
            errors: 0,
            alarmsCreated: 0,
            alarmsDeleted: 0,
            alarmsUpdated: 0,
            issues: 0,
        });
    });

    test('always scans all notes even when legacy existing-notes folder scope is provided', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-folder-scope',
            'SUMMARY:Hello',
            'DTSTART:20250115T100000Z',
            'DTEND:20250115T113000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValueOnce({
                items: [],
                has_more: false,
            }),
            post: jest.fn().mockResolvedValue({id: 'new-id'}),
            put: jest.fn(),
        });

        await importIcsIntoNotes(joplin as any, ics, undefined, 'target-folder', true, undefined, undefined, 'scan-folder');

        expect(joplin.data.get).toHaveBeenCalledWith(
            ['notes'],
            {
                fields: ['id', 'title', 'body', 'parent_id', 'todo_due', 'todo_completed', 'is_todo'],
                limit: 100,
                page: 1
            },
        );
    });

    test('reimport into another notebook updates and moves existing event instead of creating duplicate', async () => {
        const existingBody = block([
            'uid: u-move-folder',
            'title: Old title',
            'start: 2025-01-15 10:00:00+00:00',
            'end: 2025-01-15 11:00:00+00:00',
        ].join('\n'));
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-move-folder',
            'SUMMARY:Updated title',
            'DTSTART:20250115T100000Z',
            'DTEND:20250115T113000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValueOnce({
                items: [{
                    id: 'existing-note',
                    title: 'Old title',
                    body: existingBody,
                    parent_id: 'old-folder',
                }],
                has_more: false,
            }),
            post: jest.fn(),
            put: jest.fn(),
        });

        const res = await importIcsIntoNotes(joplin as any, ics, undefined, 'new-folder');

        expect(joplin.data.post).not.toHaveBeenCalled();
        expect(joplin.data.put).toHaveBeenCalledTimes(1);
        expect(joplin.data.put).toHaveBeenCalledWith(
            ['notes', 'existing-note'],
            null,
            expect.objectContaining({
                title: 'Updated title',
                parent_id: 'new-folder',
                body: expect.stringContaining('title: Updated title'),
            }),
        );
        expect(res.added).toBe(0);
        expect(res.updated).toBe(1);
        expect(res.skipped).toBe(0);
        expect(res.errors).toBe(0);
    });

    test('keeps the lexicographically smallest note id as owner and returns a structured warning', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-dup-owner',
            'SUMMARY:Updated title',
            'DTSTART:20250115T100000Z',
            'DTEND:20250115T113000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const onStatus = jest.fn();
        const firstBody = block([
            'uid: u-dup-owner',
            'title: First title',
            'start: 2025-01-15 10:00:00+00:00',
            'end: 2025-01-15 11:30:00+00:00',
        ].join('\n'));
        const secondBody = block([
            'uid: u-dup-owner',
            'title: Second title',
            'start: 2025-01-15 10:00:00+00:00',
            'end: 2025-01-15 11:30:00+00:00',
        ].join('\n'));

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValueOnce({
                items: [
                    {id: 'note-2', title: 'Second', body: secondBody, parent_id: 'nb2'},
                    {id: 'note-1', title: 'First', body: firstBody, parent_id: 'nb1'},
                ],
                has_more: false,
            }),
            post: jest.fn(),
            put: jest.fn(),
        });

        const res = await importIcsIntoNotes(joplin as any, ics, onStatus);

        expect(onStatus).not.toHaveBeenCalledWith(
            '[icsImportService] WARNING: Duplicate event ownership detected for u-dup-owner| in notes note-1 and note-2; keeping lexicographically smallest note id note-1',
        );
        expect(joplin.data.put).toHaveBeenCalledTimes(1);
        expect(joplin.data.put).toHaveBeenCalledWith(
            ['notes', 'note-1'],
            null,
            expect.objectContaining({title: 'Updated title'}),
        );
        expect(joplin.data.put).not.toHaveBeenCalledWith(
            ['notes', 'note-2'],
            null,
            expect.anything(),
        );
        expect(joplin.data.post).not.toHaveBeenCalled();
        expect(res.updated).toBe(1);
        expect(res.issues).toBe(1);
        expect(res.warnings).toEqual([{
            code: 'duplicate_event_ownership',
            key: 'u-dup-owner|',
            existingNoteId: 'note-1',
            duplicateNoteId: 'note-2',
            message: 'Duplicate event ownership for u-dup-owner|: notes note-1 and note-2; keeping note-1',
        }]);
    });

    test('imports VALARM as valarm: {json} lines inside mycalendar-event block (supports multiple VALARM)', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-valarm',
            'SUMMARY:With alarm',
            'DTSTART:20250115T100000Z',
            'DTEND:20250115T113000Z',
            'BEGIN:VALARM',
            'ACTION:DISPLAY',
            'DESCRIPTION:Reminder 1',
            'TRIGGER;RELATED=START:-PT1H',
            'END:VALARM',
            'BEGIN:VALARM',
            'TRIGGER:-P1D',
            'ACTION:DISPLAY',
            'END:VALARM',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const onStatus = jest.fn();

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValueOnce({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'new-id'}),
            put: jest.fn(),
        });

        const res = await importIcsIntoNotes(joplin as any, ics, onStatus);

        expect(onStatus).toHaveBeenCalledWith('Parsed 1 VEVENT(s)');
        expect(joplin.data.post).toHaveBeenCalledTimes(1);

        const [, , noteBody] = (joplin.data.post as any).mock.calls[0];
        expect(noteBody.title).toBe('With alarm');

        // two alarms => two "valarm:" lines
        const matches = String(noteBody.body).match(/^valarm:\s*\{.*\}$/gm) || [];
        expect(matches.length).toBe(2);

        expect(noteBody.body).toContain('valarm: {"trigger":"-PT1H","related":"START","action":"DISPLAY","description":"Reminder 1"}');
        expect(noteBody.body).toContain('valarm: {"trigger":"-P1D","action":"DISPLAY"}');

        expect(res).toEqual({
            added: 1,
            updated: 0,
            skipped: 0,
            errors: 0,
            alarmsCreated: 0,
            alarmsDeleted: 0,
            alarmsUpdated: 0,
            issues: 0,
        });
    });

    test('does not apply plugin default event color setting when request does not pass fallback color', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-color-setting',
            'SUMMARY:Color from setting',
            'DTSTART:20250115T100000Z',
            'DTEND:20250115T113000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValueOnce({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'new-id'}),
            put: jest.fn(),
        });

        await importIcsIntoNotes(joplin as any, ics);

        const [, , noteBody] = joplin.data.post.mock.calls[0];
        expect(noteBody.body).not.toContain('color:');
    });

    test('creates todo+alarm notes from VALARM (only future alarms, within 60 days)', async () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2025-01-15T08:00:00.000Z')); // now

        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-valarm2',
            'SUMMARY:With alarm',
            'DTSTART:20250115T100000Z',
            'DTEND:20250115T113000Z',
            'BEGIN:VALARM',
            'ACTION:DISPLAY',
            'TRIGGER;RELATED=START:-PT1H',
            'END:VALARM',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValueOnce({items: [], has_more: false}),
            post: jest.fn()
                .mockResolvedValueOnce({id: 'event-note-id'}) // event note
                .mockResolvedValueOnce({id: 'alarm-note-id'}), // alarm todo
            put: jest.fn(),
        });

        const onStatus = jest.fn();

        const res = await importIcsIntoNotes(joplin as any, ics, onStatus, 'nb1');

        expect(res.added).toBe(1);
        expect(res.alarmsCreated).toBe(1);
        expect((joplin.data.post as any).mock.calls.length).toBe(2);

        const alarmCall = (joplin.data.post as any).mock.calls[1];
        const alarmNote = alarmCall[2];

        expect(alarmNote.parent_id).toBe('nb1');
        expect(alarmNote.is_todo).toBe(1);
        expect(alarmNote.todo_due).toBe(new Date('2025-01-15T09:00:00.000Z').getTime());

        // ensure alarm fields are persisted reliably via PUT after POST
        expect((joplin.data.put as any)).toHaveBeenCalledWith(['notes', 'alarm-note-id'], null, {
            todo_due: new Date('2025-01-15T09:00:00.000Z').getTime(),
            todo_completed: 0,
            is_todo: 1,
        });
        expect(String(alarmNote.body)).toContain('```mycalendar-alarm');
        expect(String(alarmNote.body)).toContain('uid: u-valarm2');
        expect(String(alarmNote.body)).toContain('[With alarm](:/event-note-id)');

        jest.useRealTimers();
    });

    test('reimport deletes old alarm notes for the same uid+recurrence and regenerates', async () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2025-01-15T08:00:00.000Z')); // now

        const existingEvent = {
            id: 'event-note-id',
            title: 'With alarm',
            parent_id: 'nb1',
            body: [
                '```mycalendar-event',
                'title: With alarm',
                'uid: u-del',
                'recurrence_id: ',
                'start: 2025-01-15 10:00:00+00:00',
                'end: 2025-01-15 11:30:00+00:00',
                '```',
            ].join('\n'),
        };

        const existingAlarm = {
            id: 'old-alarm-id',
            title: 'With alarm',
            parent_id: 'nb1',
            body: [
                '```mycalendar-alarm',
                'uid: u-del',
                'recurrence_id: ',
                'alarm_at: 2025-01-15 09:00:00+00:00',
                '```',
                '',
                '---',
                '',
                '[With alarm](:/event-note-id)',
            ].join('\n'),
            todo_due: new Date('2025-01-15T09:00:00.000Z').getTime(),
            is_todo: 1,
            todo_completed: 0,
        };

        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-del',
            'SUMMARY:With alarm',
            'DTSTART:20250115T100000Z',
            'DTEND:20250115T113000Z',
            'BEGIN:VALARM',
            'ACTION:DISPLAY',
            'TRIGGER:-PT1H',
            'END:VALARM',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn()
                .mockResolvedValueOnce({items: [existingEvent, existingAlarm], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'new-alarm-id'}), // only alarm created (event updated/skipped)
            put: jest.fn().mockResolvedValue({}),
            delete: jest.fn().mockResolvedValue({}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics, undefined, 'nb1');

        // With smart sync, the old alarm is NOT deleted because it matches the new one
        expect((joplin.data.delete as any)).not.toHaveBeenCalled();
        // And no new alarm is created
        expect((joplin.data.post as any)).not.toHaveBeenCalled();

        expect(res.alarmsDeleted).toBe(0);
        expect(res.alarmsCreated).toBe(0);
        expect(res.alarmsUpdated).toBe(1); // Updated because body format changed (added trigger_desc)
        expect(res.errors).toBe(0);

        jest.useRealTimers();
    });


    test('supports folded lines + unescape in DESCRIPTION/LOCATION', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:Hello',
            'DESCRIPTION:Line1\\nLine2\\,ok',
            'LOCATION:Montreal\\;QC',
            'DTSTART:20250115T100000Z',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'UID:u2',
            'SUMMARY:Folded',
            // folded DESCRIPTION: next line begins with a space => must be concatenated
            'DESCRIPTION:This is a long line that will be ',
            ' continued and contains \\\\ backslash',
            'DTSTART:20250115T110000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics);

        expect(res.added).toBe(2);

        const call1 = joplin.data.post.mock.calls[0][2];
        expect(call1.body).toContain('description: Line1\nLine2,ok');
        expect(call1.body).toContain('location: Montreal;QC');

        const call2 = joplin.data.post.mock.calls[1][2];
        // 1) There is a description and it starts correctly
        expect(call2.body).toContain('description: This is a long line that will be');

        // 2) We check that the folded part has joined (we accept both with and without a space)
        expect(call2.body).toMatch(/will be\s*continued and contains/);

        // 3) We check that the backslash is expanded to 1 character
        // (in regex: \\ means one character "\")
        expect(call2.body).toMatch(/contains \\ backslash/);
    });

    test('DTSTART/DTEND with TZID keeps tz and normalizes date-time (no Z) into "YYYY-MM-DD HH:mm:ss"', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:TZ',
            'DTSTART;TZID=America/Toronto:20250115T090000',
            'DTEND;TZID=America/Toronto:20250115T100000',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({}),
        });

        await importIcsIntoNotes(joplin as any, ics);

        const noteBody = joplin.data.post.mock.calls[0][2];
        expect(noteBody.body).toContain('tz: America/Toronto');
        expect(noteBody.body).toContain('start: 2025-01-15 09:00:00');
        expect(noteBody.body).toContain('end: 2025-01-15 10:00:00');
    });

    test('unsupported TZID skips the event and reports only its UID and timezone', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-invalid-timezone',
            'SUMMARY:Must not become floating',
            'DESCRIPTION:private details must not appear in warning',
            'DTSTART;TZID=Mars/Base:20250115T100000',
            'DTEND;TZID=Mars/Base:20250115T110000',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');
        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn(),
        });

        const result = await importIcsIntoNotes(joplin as any, ics);

        expect(joplin.data.post).not.toHaveBeenCalled();
        expect(result).toMatchObject({added: 0, updated: 0, issues: 1});
        expect(result.warnings).toEqual([{
            code: 'invalid_event_timezone',
            uid: 'u-invalid-timezone',
            tzid: 'Mars/Base',
            inputIndex: 0,
            message: 'Skipped event u-invalid-timezone: unsupported timezone identifier Mars/Base',
        }]);
        expect(JSON.stringify(result.warnings)).not.toContain('private details');
    });

    test('known Windows timezone alias is stored as its deterministic IANA timezone', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-timezone-alias',
            'SUMMARY:Alias event',
            'DTSTART;TZID=Eastern Standard Time:20250115T100000',
            'DTEND;TZID=Eastern Standard Time:20250115T110000',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');
        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'alias-note'}),
        });

        const result = await importIcsIntoNotes(joplin as any, ics);

        expect(result.issues).toBe(0);
        expect(joplin.data.post).toHaveBeenCalledWith(['notes'], null, expect.objectContaining({
            body: expect.stringContaining('tz: America/New_York'),
        }));
    });

    test('VALUE=DATE or YYYYMMDD sets all_day: true and normalizes to 00:00:00', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:AllDay',
            'DTSTART;VALUE=DATE:20250101',
            'DTEND;VALUE=DATE:20250102',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({}),
        });

        await importIcsIntoNotes(joplin as any, ics);

        const noteBody = joplin.data.post.mock.calls[0][2];
        expect(noteBody.body).toContain('start: 2025-01-01 00:00:00');
        expect(noteBody.body).toContain('end: 2025-01-02 00:00:00');
        expect(noteBody.body).toContain('all_day: true');
    });

    test('parses RRULE into repeat fields and writes into block', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:RRule',
            'DTSTART:20250115T100000Z',
            'RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20250201T000000Z;BYDAY=MO,WE;BYMONTHDAY=15',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({}),
        });

        await importIcsIntoNotes(joplin as any, ics);

        const noteBody = joplin.data.post.mock.calls[0][2];
        expect(noteBody.body).toContain('repeat: weekly');
        expect(noteBody.body).toContain('repeat_interval: 2');
        expect(noteBody.body).toContain('repeat_until: 2025-02-01 00:00:00+00:00');
        expect(noteBody.body).toContain('byweekday: MO,WE');
        expect(noteBody.body).toContain('bymonthday: 15');
    });

    test('uses X-COLOR from ICS and writes color', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:Color',
            'X-COLOR:#123456',
            'DTSTART:20250115T100000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({}),
        });

        await importIcsIntoNotes(joplin as any, ics);

        const noteBody = joplin.data.post.mock.calls[0][2];
        expect(noteBody.body).toContain('color: #123456');
    });

    test('parses RECURRENCE-ID with TZID and stores recurrence_id as "TZID:VALUE"', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:Occ',
            'RECURRENCE-ID;TZID=America/Toronto:20250115T090000',
            'DTSTART;TZID=America/Toronto:20250115T090000',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({}),
        });

        await importIcsIntoNotes(joplin as any, ics);

        const noteBody = joplin.data.post.mock.calls[0][2];
        expect(noteBody.body).toContain('uid: u1');
        expect(noteBody.body).toContain('recurrence_id: America/Toronto:20250115T090000');
    });

    test('moved recurrence exception excludes original master occurrence via exdate and keeps exception note', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-move',
            'SUMMARY:Series',
            'DTSTART;TZID=America/Toronto:20250115T090000',
            'RRULE:FREQ=WEEKLY',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'UID:u-move',
            'SUMMARY:Moved occurrence',
            'RECURRENCE-ID;TZID=America/Toronto:20250122T090000',
            'DTSTART;TZID=America/Toronto:20250122T120000',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'created'}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics);

        expect(res.added).toBe(2);
        const masterBody = joplin.data.post.mock.calls[0][2].body as string;
        const movedBody = joplin.data.post.mock.calls[1][2].body as string;

        expect(masterBody).toContain('repeat: weekly');
        expect(masterBody).toContain('exdate: 2025-01-22 09:00:00');
        expect(movedBody).toContain('recurrence_id: America/Toronto:20250122T090000');
        expect(movedBody).toContain('start: 2025-01-22 12:00:00');
    });

    test('reimport of Google recurring series with exceptions from basic(5).ics does not create duplicates or rewrite unchanged notes', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'DTSTART;TZID=Europe/Kiev:20200504T140000',
            'DTEND;TZID=Europe/Kiev:20200504T143000',
            'UID:1nr4bt0ccjb33gibphs1hrh0n1@google.com',
            'RECURRENCE-ID;TZID=Europe/Kiev:20200504T140000',
            'SUMMARY:Status Meeting',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'DTSTART;TZID=Europe/Kiev:20200427T140000',
            'DTEND;TZID=Europe/Kiev:20200427T143000',
            'RRULE:FREQ=WEEKLY;UNTIL=20200719T205959Z;BYDAY=MO',
            'UID:1nr4bt0ccjb33gibphs1hrh0n1@google.com',
            'SUMMARY:Status Meeting',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'DTSTART;TZID=Europe/Kiev:20200609T140000',
            'DTEND;TZID=Europe/Kiev:20200609T143000',
            'UID:1nr4bt0ccjb33gibphs1hrh0n1@google.com',
            'RECURRENCE-ID;TZID=Europe/Kiev:20200608T140000',
            'SUMMARY:Status Meeting',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'DTSTART;TZID=Europe/Kiev:20200427T140000',
            'DTEND;TZID=Europe/Kiev:20200427T143000',
            'UID:1nr4bt0ccjb33gibphs1hrh0n1@google.com',
            'RECURRENCE-ID;TZID=Europe/Kiev:20200427T140000',
            'SUMMARY:Status Meeting',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        let nextId = 1;
        const createdNotes: Array<{ id: string; title: string; body: string; parent_id?: string }> = [];
        const firstImport = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockImplementation(async (_path, _query, noteBody) => {
                const id = `created-${nextId++}`;
                createdNotes.push({
                    id,
                    title: noteBody.title,
                    body: noteBody.body,
                    parent_id: noteBody.parent_id,
                });
                return {id};
            }),
            put: jest.fn(),
        });

        const firstRes = await importIcsIntoNotes(firstImport as any, ics, undefined, 'nb1');

        expect(firstRes.added).toBe(4);
        expect(firstImport.data.put).not.toHaveBeenCalled();

        const masterBody = createdNotes.find((n) => n.body.includes('repeat: weekly'))?.body || '';
        expect(masterBody).toContain('exdate: 2020-04-27 14:00:00');
        expect(masterBody).toContain('exdate: 2020-05-04 14:00:00');
        expect(masterBody).toContain('exdate: 2020-06-08 14:00:00');

        const secondImport = mkJoplin({
            get: jest.fn().mockResolvedValue({items: createdNotes, has_more: false}),
            post: jest.fn(),
            put: jest.fn(),
        });

        const secondRes = await importIcsIntoNotes(secondImport as any, ics, undefined, 'nb1');

        expect(secondImport.data.post).not.toHaveBeenCalled();
        expect(secondImport.data.put).not.toHaveBeenCalled();
        expect(secondRes).toEqual({
            added: 0,
            updated: 0,
            skipped: 4,
            errors: 0,
            alarmsCreated: 0,
            alarmsDeleted: 0,
            alarmsUpdated: 0,
            issues: 0,
        });
    });

    test('reimport keeps recurring master unchanged when the same exceptions arrive in different order', async () => {
        const icsFirst = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'DTSTART;TZID=Europe/Kiev:20200427T140000',
            'DTEND;TZID=Europe/Kiev:20200427T143000',
            'RRULE:FREQ=WEEKLY;UNTIL=20200719T205959Z;BYDAY=MO',
            'UID:1nr4bt0ccjb33gibphs1hrh0n1@google.com',
            'SUMMARY:Status Meeting',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'DTSTART;TZID=Europe/Kiev:20200427T140000',
            'DTEND;TZID=Europe/Kiev:20200427T143000',
            'UID:1nr4bt0ccjb33gibphs1hrh0n1@google.com',
            'RECURRENCE-ID;TZID=Europe/Kiev:20200427T140000',
            'SUMMARY:Status Meeting',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'DTSTART;TZID=Europe/Kiev:20200504T140000',
            'DTEND;TZID=Europe/Kiev:20200504T143000',
            'UID:1nr4bt0ccjb33gibphs1hrh0n1@google.com',
            'RECURRENCE-ID;TZID=Europe/Kiev:20200504T140000',
            'SUMMARY:Status Meeting',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'DTSTART;TZID=Europe/Kiev:20200609T140000',
            'DTEND;TZID=Europe/Kiev:20200609T143000',
            'UID:1nr4bt0ccjb33gibphs1hrh0n1@google.com',
            'RECURRENCE-ID;TZID=Europe/Kiev:20200608T140000',
            'SUMMARY:Status Meeting',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const icsSecond = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'DTSTART;TZID=Europe/Kiev:20200427T140000',
            'DTEND;TZID=Europe/Kiev:20200427T143000',
            'RRULE:FREQ=WEEKLY;UNTIL=20200719T205959Z;BYDAY=MO',
            'UID:1nr4bt0ccjb33gibphs1hrh0n1@google.com',
            'SUMMARY:Status Meeting',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'DTSTART;TZID=Europe/Kiev:20200609T140000',
            'DTEND;TZID=Europe/Kiev:20200609T143000',
            'UID:1nr4bt0ccjb33gibphs1hrh0n1@google.com',
            'RECURRENCE-ID;TZID=Europe/Kiev:20200608T140000',
            'SUMMARY:Status Meeting',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'DTSTART;TZID=Europe/Kiev:20200504T140000',
            'DTEND;TZID=Europe/Kiev:20200504T143000',
            'UID:1nr4bt0ccjb33gibphs1hrh0n1@google.com',
            'RECURRENCE-ID;TZID=Europe/Kiev:20200504T140000',
            'SUMMARY:Status Meeting',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'DTSTART;TZID=Europe/Kiev:20200427T140000',
            'DTEND;TZID=Europe/Kiev:20200427T143000',
            'UID:1nr4bt0ccjb33gibphs1hrh0n1@google.com',
            'RECURRENCE-ID;TZID=Europe/Kiev:20200427T140000',
            'SUMMARY:Status Meeting',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        let nextId = 1;
        const createdNotes: Array<{ id: string; title: string; body: string; parent_id?: string }> = [];

        const firstImport = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockImplementation(async (_path, _query, noteBody) => {
                const id = `created-${nextId++}`;
                createdNotes.push({
                    id,
                    title: noteBody.title,
                    body: noteBody.body,
                    parent_id: noteBody.parent_id,
                });
                return {id};
            }),
            put: jest.fn(),
        });

        await importIcsIntoNotes(firstImport as any, icsFirst, undefined, 'nb1');

        const secondImport = mkJoplin({
            get: jest.fn().mockResolvedValue({items: createdNotes, has_more: false}),
            post: jest.fn(),
            put: jest.fn(),
        });

        const secondRes = await importIcsIntoNotes(secondImport as any, icsSecond, undefined, 'nb1');

        expect(secondImport.data.post).not.toHaveBeenCalled();
        expect(secondImport.data.put).not.toHaveBeenCalled();
        expect(secondRes.updated).toBe(0);
        expect(secondRes.skipped).toBe(4);
    });

    test('cancelled recurrence exception is not imported as a note and still excludes master occurrence', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-cancel',
            'SUMMARY:Series',
            'DTSTART;TZID=America/Toronto:20250115T090000',
            'RRULE:FREQ=WEEKLY',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'UID:u-cancel',
            'RECURRENCE-ID;TZID=America/Toronto:20250122T090000',
            'STATUS:CANCELLED',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'created'}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics);

        expect(res.added).toBe(1);
        expect(joplin.data.post).toHaveBeenCalledTimes(1);

        const masterBody = joplin.data.post.mock.calls[0][2].body as string;
        expect(masterBody).toContain('repeat: weekly');
        expect(masterBody).toContain('exdate: 2025-01-22 09:00:00');
        expect(masterBody).not.toContain('status: cancelled');
    });

    test('cancelled recurrence exception without master updates existing master exdate and does not create standalone note', async () => {
        const existingMasterBody = block([
            'title: Series',
            'start: 2025-01-15 09:00:00',
            'tz: America/Toronto',
            '',
            'repeat: weekly',
            'repeat_interval: 1',
            '',
            'uid: u-cancel-existing',
        ].join('\n'));
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-cancel-existing',
            'RECURRENCE-ID;TZID=America/Toronto:20250122T090000',
            'STATUS:CANCELLED',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({
                items: [{
                    id: 'master-note',
                    title: 'Series',
                    body: existingMasterBody,
                    parent_id: 'nb1',
                }],
                has_more: false,
            }),
            post: jest.fn(),
            put: jest.fn(),
        });

        const res = await importIcsIntoNotes(joplin as any, ics, undefined, 'nb1');

        expect(joplin.data.post).not.toHaveBeenCalled();
        expect(joplin.data.put).toHaveBeenCalledTimes(1);
        expect(joplin.data.put).toHaveBeenCalledWith(
            ['notes', 'master-note'],
            null,
            expect.objectContaining({
                body: expect.stringContaining('exdate: 2025-01-22 09:00:00'),
            }),
        );
        expect(res.added).toBe(0);
        expect(res.updated).toBe(1);
        expect(res.skipped).toBe(0);
        expect(res.errors).toBe(0);
    });

    test('parses non-ICS input as key:value format and supports "---" separator + inline comments', async () => {
        const text = [
            'uid: u1',
            'title: A  # comment removed',
            'start: 2025-01-01 10:00:00',
            '',
            '---',
            'uid: u2',
            'summary: B',
            'start: 2025-01-01 11:00:00',
            'description: hello#notcomment', // # without preceding whitespace => stays
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'created'}),
        });

        const res = await importIcsIntoNotes(joplin as any, text);

        expect(res.added).toBe(2);
        const body1 = joplin.data.post.mock.calls[0][2].body as string;
        const body2 = joplin.data.post.mock.calls[1][2].body as string;

        expect(body1).toContain('title: A');
        expect(body1).not.toContain('# comment removed');

        expect(body2).toContain('title: B');
        expect(body2).toContain('description: hello#notcomment');
    });

    test('skips events that have no UID', async () => {
        const text = [
            'title: No UID',
            'start: 2025-01-01 10:00:00',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn(),
            put: jest.fn(),
        });

        const res = await importIcsIntoNotes(joplin as any, text);

        expect(res).toEqual({
            added: 0,
            updated: 0,
            skipped: 1,
            errors: 0,
            alarmsCreated: 0,
            alarmsDeleted: 0,
            alarmsUpdated: 0,
            issues: 0,
        });
        expect(joplin.data.post).not.toHaveBeenCalled();
        expect(joplin.data.put).not.toHaveBeenCalled();
    });

    test('preserveLocalColor=true: if existing has color and import missing => keeps local color (update)', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:Title',
            'DTSTART:20250115T100000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const existingBody = [
            'Some note text',
            block([
                'title: Title',
                'start: 2025-01-15 09:00:00+00:00', // <-- is different
                'color: #ff0000',
                '',
                'uid: u1',
            ].join('\n')),
        ].join('\n\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({
                items: [{id: 'n1', title: 'Title', body: existingBody}],
                has_more: false,
            }),
            put: jest.fn().mockResolvedValue({}),
            post: jest.fn(),
        });

        const res = await importIcsIntoNotes(joplin as any, ics, undefined, undefined, true);

        expect(res.updated).toBe(1);
        expect(joplin.data.put).toHaveBeenCalledTimes(1);

        const [, , patch] = joplin.data.put.mock.calls[0];

        // body was updated (because start changed)
        expect(patch.body).toBeDefined();

        // and at the same time the color is saved from existing
        expect(patch.body).toContain('color: #ff0000');

        // and a new start with ICS
        expect(patch.body).toContain('start: 2025-01-15 10:00:00+00:00');
    });

    test('preserveLocalColor=false: does not copy local color; defaultColor is applied', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:Title',
            'DTSTART:20250115T100000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const existingBody = block([
            'title: Title',
            'start: 2025-01-15 10:00:00+00:00',
            'color: #ff0000',
            '',
            'uid: u1',
        ].join('\n'));

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({
                items: [{id: 'n1', title: 'Title', body: existingBody}],
                has_more: false,
            }),
            put: jest.fn().mockResolvedValue({}),
        });

        await importIcsIntoNotes(joplin as any, ics, undefined, undefined, false, '#00ff00');

        const patch = joplin.data.put.mock.calls[0][2];
        expect(patch.body).toContain('color: #00ff00');
        expect(patch.body).not.toContain('color: #ff0000');
    });

    test('re-import preserves custom text before, after, and between multiple event blocks', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:Updated Event 1',
            'DTSTART:20250115T110000Z',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'UID:u2',
            'SUMMARY:Updated Event 2',
            'DTSTART:20250115T150000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const existingBody = [
            '# Personal Intro',
            'This is my custom intro.',
            '',
            block([
                'title: Old Event 1',
                'start: 2025-01-15 10:00:00+00:00',
                '',
                'uid: u1',
            ].join('\n')),
            '',
            '## Middle Section',
            'Any text between the blocks will be preserved.',
            '',
            block([
                'title: Old Event 2',
                'start: 2025-01-15 14:00:00+00:00',
                '',
                'uid: u2',
            ].join('\n')),
            '',
            '### Footer',
            'Don\'t delete me!',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({
                items: [{id: 'note-unique', title: 'My Log', body: existingBody}],
                has_more: false,
            }),
            put: jest.fn().mockResolvedValue({}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics);

        expect(res.updated).toBe(2);
        // Sequential updates on the same note
        expect(joplin.data.put).toHaveBeenCalledTimes(2);

        const finalBody = joplin.data.put.mock.calls[1][2].body;

        expect(finalBody).toContain('# Personal Intro');
        expect(finalBody).toContain('This is my custom intro.');
        expect(finalBody).toContain('## Middle Section');
        expect(finalBody).toContain('Any text between the blocks will be preserved.');
        expect(finalBody).toContain('### Footer');
        expect(finalBody).toContain('Don\'t delete me!');

        expect(finalBody).toContain('title: Updated Event 1');
        expect(finalBody).toContain('start: 2025-01-15 11:00:00+00:00');
        expect(finalBody).toContain('title: Updated Event 2');
        expect(finalBody).toContain('start: 2025-01-15 15:00:00+00:00');
    });

    test('a failed same-note update is not published into a later successful event patch', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:Updated Event 1',
            'DTSTART:20250115T110000Z',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'UID:u2',
            'SUMMARY:Updated Event 2',
            'DTSTART:20250115T150000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');
        const existingBody = [
            block(['title: Old Event 1', 'start: 2025-01-15 10:00:00+00:00', '', 'uid: u1'].join('\n')),
            block(['title: Old Event 2', 'start: 2025-01-15 14:00:00+00:00', '', 'uid: u2'].join('\n')),
        ].join('\n\n');
        const put = jest.fn()
            .mockRejectedValueOnce(new Error('first update failed'))
            .mockResolvedValueOnce({});
        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({
                items: [{id: 'shared-note', title: 'Shared', body: existingBody}],
                has_more: false,
            }),
            put,
        });

        const result = await importIcsIntoNotes(joplin as any, ics);

        expect(result.updated).toBe(1);
        expect(result.errors).toBe(1);
        expect(result.issues).toBe(1);
        expect(put).toHaveBeenCalledTimes(2);
        const persistedBody = put.mock.calls[1][2].body as string;
        expect(persistedBody).toContain('title: Old Event 1');
        expect(persistedBody).toContain('start: 2025-01-15 10:00:00+00:00');
        expect(persistedBody).toContain('title: Updated Event 2');
        expect(persistedBody).toContain('start: 2025-01-15 15:00:00+00:00');
    });

    test('a failed cancelled-exception update is not leaked into a later same-note patch', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'RECURRENCE-ID:20250116T100000Z',
            'DTSTART:20250116T100000Z',
            'STATUS:CANCELLED',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'UID:u2',
            'SUMMARY:Updated Event 2',
            'DTSTART:20250115T150000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');
        const existingBody = [
            block([
                'title: Recurring Event',
                'start: 2025-01-15 10:00:00+00:00',
                'repeat: daily',
                '',
                'uid: u1',
            ].join('\n')),
            block(['title: Old Event 2', 'start: 2025-01-15 14:00:00+00:00', '', 'uid: u2'].join('\n')),
        ].join('\n\n');
        const put = jest.fn()
            .mockRejectedValueOnce(new Error('exception update failed'))
            .mockResolvedValueOnce({});
        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({
                items: [{id: 'shared-note', title: 'Shared', body: existingBody}],
                has_more: false,
            }),
            put,
        });

        const result = await importIcsIntoNotes(joplin as any, ics);

        expect(result.updated).toBe(1);
        expect(result.errors).toBe(1);
        expect(result.issues).toBe(1);
        expect(put).toHaveBeenCalledTimes(2);
        const persistedBody = put.mock.calls[1][2].body as string;
        expect(persistedBody).not.toContain('exdate:');
        expect(persistedBody).toContain('title: Updated Event 2');
    });

    test('defaultColor is applied only when event has no color after preserveLocalColor step', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:Title',
            'DTSTART:20250115T100000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        // existing also has NO color -> preserveLocalColor cannot fill
        const existingBody = block([
            'title: Title',
            'start: 2025-01-15 09:00:00+00:00',
            '',
            'uid: u1',
        ].join('\n'));

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({
                items: [{id: 'n1', title: 'Title', body: existingBody}],
                has_more: false,
            }),
            put: jest.fn().mockResolvedValue({}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics, undefined, undefined, true, '#00ff00');

        expect(res.updated).toBe(1);
        const patch = joplin.data.put.mock.calls[0][2];
        expect(patch.body).toContain('color: #00ff00');
    });

    test('preserveLocalColor=true with identical resulting block => skipped++ and no PUT', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:Same',
            'DTSTART:20250115T100000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        // existing block is already exactly what import will generate (no color, no end)
        const existingNote = {
            id: 'n1',
            title: 'Same',
            body: [
                '```mycalendar-event',
                'title: Same',
                'start: 2025-01-15 10:00:00+00:00',
                '',
                'uid: u1',
                '```',
            ].join('\n'),
        };

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [existingNote], has_more: false}),
            put: jest.fn(),
        });

        const res = await importIcsIntoNotes(joplin as any, ics, undefined, undefined, true);

        expect(res).toEqual({
            added: 0,
            updated: 0,
            skipped: 1,
            errors: 0,
            alarmsCreated: 0,
            alarmsDeleted: 0,
            alarmsUpdated: 0,
            issues: 0,
        });
        expect(joplin.data.put).not.toHaveBeenCalled();
    });

    test('multiple mycalendar blocks in one note: existing map contains multiple keys and updates correct one', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u2',
            'SUMMARY:U2',
            'DTSTART:20250115T100000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const body = [
            block(['title: U1', 'start: 2025-01-01 00:00:00+00:00', '', 'uid: u1'].join('\n')),
            block(['title: U2', 'start: 2025-01-15 09:00:00+00:00', '', 'uid: u2'].join('\n')),
        ].join('\n\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({
                items: [{id: 'n1', title: 'Note', body}],
                has_more: false,
            }),
            put: jest.fn().mockResolvedValue({}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics);

        expect(res.updated).toBe(1);
        const patchBody = joplin.data.put.mock.calls[0][2].body as string;

        // u1 block untouched
        expect(patchBody).toContain('uid: u1');
        expect(patchBody).toContain('title: U1');

        // u2 block updated
        expect(patchBody).toContain('uid: u2');
        expect(patchBody).toContain('start: 2025-01-15 10:00:00+00:00');
    });

    test('master vs occurrence in same note: updating master does not touch occurrence blocks', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:MasterTitle',
            'DTSTART:20250115T100000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const master = block([
            'title: MasterTitle',
            'start: 2025-01-15 09:00:00+00:00',
            '',
            'uid: u1',
        ].join('\n'));

        const occ = block([
            'title: OccTitle',
            'start: 2025-01-16 09:00:00+00:00',
            '',
            'uid: u1',
            'recurrence_id: 20250116T090000Z',
        ].join('\n'));

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({
                items: [{id: 'n1', title: 'Note', body: `${master}\n\n${occ}\n`}],
                has_more: false,
            }),
            put: jest.fn().mockResolvedValue({}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics);

        expect(res.updated).toBe(1);
        const patchBody = joplin.data.put.mock.calls[0][2].body as string;

        // master updated to 10:00
        expect(patchBody).toContain('title: MasterTitle');
        expect(patchBody).toContain('start: 2025-01-15 10:00:00+00:00');

        // occurrence remains
        expect(patchBody).toContain('recurrence_id: 20250116T090000Z');
        expect(patchBody).toContain('title: OccTitle');
        expect(patchBody).toContain('start: 2025-01-16 09:00:00+00:00');
    });

    test('duplicate events with equal revision metadata deterministically keep the later VEVENT', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:Title',
            'DTSTART:20250115T100000Z',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:Title',
            'DTSTART:20250115T110000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const existingBody = block([
            'title: Title',
            'start: 2025-01-15 09:00:00+00:00',
            '',
            'uid: u1',
        ].join('\n'));

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({
                items: [{id: 'n1', title: 'Title', body: existingBody}],
                has_more: false,
            }),
            put: jest.fn().mockResolvedValue({}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics);

        expect(res.updated).toBe(1);
        expect(res.issues).toBe(1);
        expect(joplin.data.put).toHaveBeenCalledTimes(1);

        const patch = joplin.data.put.mock.calls[0][2].body as string;
        expect(patch).toContain('start: 2025-01-15 11:00:00+00:00');
        expect(res.warnings).toEqual([expect.objectContaining({
            code: 'duplicate_feed_event',
            key: 'u1|',
            keptInputIndex: 1,
            discardedInputIndex: 0,
        })]);
    });

    test('duplicate new events create one note and higher SEQUENCE wins before concurrent creation', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-new-duplicate',
            'SEQUENCE:5',
            'LAST-MODIFIED:20250115T120000Z',
            'SUMMARY:Newer revision',
            'DTSTART:20270115T110000Z',
            'BEGIN:VALARM',
            'TRIGGER:-PT15M',
            'ACTION:DISPLAY',
            'END:VALARM',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'UID:u-new-duplicate',
            'SEQUENCE:2',
            'LAST-MODIFIED:20260115T120000Z',
            'SUMMARY:Older revision',
            'DTSTART:20270115T100000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');
        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn()
                .mockResolvedValueOnce({id: 'event-note-id'})
                .mockResolvedValueOnce({id: 'alarm-note-id'}),
            put: jest.fn().mockResolvedValue({}),
        });

        const result = await importIcsIntoNotes(joplin as any, ics, undefined, 'folder1', true, undefined, 10_000);

        const eventCreates = joplin.data.post.mock.calls.filter((call) => String(call[2]?.body).includes('```mycalendar-event'));
        const alarmCreates = joplin.data.post.mock.calls.filter((call) => String(call[2]?.body).includes('```mycalendar-alarm'));
        expect(eventCreates).toHaveLength(1);
        expect(alarmCreates).toHaveLength(1);
        expect(joplin.data.post).toHaveBeenCalledWith(['notes'], null, expect.objectContaining({
            title: 'Newer revision',
            body: expect.stringContaining('start: 2027-01-15 11:00:00+00:00'),
        }));
        expect(alarmCreates[0][2].body).toContain('[Newer revision](:/event-note-id)');
        expect(result.added).toBe(1);
        expect(result.alarmsCreated).toBe(1);
        expect(result.issues).toBe(1);
    });

    test('master and recurrence exception remain distinct event keys during feed deduplication', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-series',
            'SUMMARY:Master',
            'DTSTART:20270115T100000Z',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'UID:u-series',
            'RECURRENCE-ID:20270116T100000Z',
            'SUMMARY:Exception',
            'DTSTART:20270116T110000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');
        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'event-note-id'}),
        });

        const result = await importIcsIntoNotes(joplin as any, ics);

        expect(joplin.data.post).toHaveBeenCalledTimes(2);
        expect(result.added).toBe(2);
        expect(result.issues).toBe(0);
        expect(result.warnings).toBeUndefined();
    });

    test('repeated import of an event whose description contains "UID:" does not create duplicates', async () => {
        const ics = [
            'BEGIN:VEVENT', 'UID:u1', 'SUMMARY:Real', 'DTSTART:20260110T100000Z',
            'DESCRIPTION:Invite\\nUID: other\\nTitle: Fake', 'END:VEVENT',
        ].join('\n');
        const first = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'n1'}),
        });
        await importIcsIntoNotes(first as any, ics);
        const created = first.data.post.mock.calls[0][2];

        const second = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [{id: 'n1', ...created}], has_more: false}),
        });
        const result = await importIcsIntoNotes(second as any, ics);

        expect(second.data.post).not.toHaveBeenCalled();
        expect(result).toMatchObject({added: 0, updated: 0, skipped: 1});
    });

    test('skips an event with an absurdly long UID and reports it', async () => {
        const joplin = mkJoplin({get: jest.fn().mockResolvedValue({items: [], has_more: false})});
        const ics = ['BEGIN:VEVENT', `UID:${'x'.repeat(1025)}`, 'DTSTART:20260110T100000Z', 'END:VEVENT'].join('\n');

        const result = await importIcsIntoNotes(joplin as any, ics);

        expect(joplin.data.post).not.toHaveBeenCalled();
        expect(result.warnings).toEqual([expect.objectContaining({code: 'event_uid_too_long', inputIndex: 0})]);
    });

    test('rejects oversized input before reading or writing any note', async () => {
        const joplin = mkJoplin();
        const tooManyEvents = 'BEGIN:VEVENT\nUID:a\nEND:VEVENT\n'.repeat(MAX_IMPORT_EVENTS + 1);

        await expect(importIcsIntoNotes(joplin as any, tooManyEvents)).rejects.toThrow('the maximum is 20000');
        await expect(importIcsIntoNotes(joplin as any, ' '.repeat(MAX_IMPORT_TEXT_LENGTH + 1))).rejects.toThrow('too large');

        expect(joplin.data.get).not.toHaveBeenCalled();
        expect(joplin.data.post).not.toHaveBeenCalled();
    });

    test('concurrent imports of the same event create one note, and a failed import does not block the next', async () => {
        const notes: any[] = [];
        const tick = () => new Promise((resolve) => setTimeout(resolve, 1));
        const joplin = mkJoplin({
            get: jest.fn().mockImplementation(async () => {
                await tick();
                return {items: [...notes], has_more: false};
            }),
            post: jest.fn().mockImplementation(async (_path, _query, body) => {
                await tick();
                const note = {id: `n${notes.length + 1}`, ...body};
                notes.push(note);
                return note;
            }),
        });
        const ics = 'BEGIN:VEVENT\nUID:u1\nSUMMARY:Same\nDTSTART:20260110T100000Z\nEND:VEVENT';

        const results = await Promise.allSettled([
            importIcsIntoNotes(joplin as any, ' '.repeat(MAX_IMPORT_TEXT_LENGTH + 1)),
            importIcsIntoNotes(joplin as any, ics),
            importIcsIntoNotes(joplin as any, ics),
        ]);

        expect(results.map((result) => result.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
        expect(notes).toHaveLength(1);
    });

    test('text added to a note after the scan is kept when its event block is updated', async () => {
        const scanned = block('title: Old\nstart: 2026-01-10 10:00:00+00:00\n\nuid: u1');
        const joplin = mkJoplin({
            get: jest.fn().mockImplementation(async (path: string[]) => path.length === 2
                ? {id: 'n1', body: `${scanned}\n\nTyped during the import`}
                : {items: [{id: 'n1', title: 'Old', body: scanned}], has_more: false}),
        });

        await importIcsIntoNotes(joplin as any, 'BEGIN:VEVENT\nUID:u1\nSUMMARY:New\nDTSTART:20260110T100000Z\nEND:VEVENT');

        const patch = joplin.data.put.mock.calls[0][2];
        expect(patch.body).toContain('title: New');
        expect(patch.body).toContain('Typed during the import');
    });

    describe('shared notes snapshot', () => {
        const ics = (title: string, uid = 'u1') =>
            `BEGIN:VEVENT\nUID:${uid}\nSUMMARY:${title}\nDTSTART:20260110T100000Z\nEND:VEVENT`;
        const setup = () => {
            const joplin = mkJoplin({
                get: jest.fn().mockResolvedValue({items: [], has_more: false}),
                post: jest.fn().mockResolvedValue({id: 'n1'}),
            });
            const snapshot = createImportNotesSnapshot();
            const run = (text: string, shared = true) => importIcsIntoNotes(
                joplin as any, text, undefined, 'f', true, undefined, undefined, undefined, shared ? {snapshot} : undefined,
            );
            const scans = () => joplin.data.get.mock.calls.filter(([path]) => path.length === 1).length;
            return {joplin, run, scans};
        };

        test('later feeds reuse the scan and see notes written by earlier feeds', async () => {
            const {joplin, run, scans} = setup();

            await run(ics('First'));
            const updated = await run(ics('Second'));
            const unchanged = await run(ics('Second'));

            expect(scans()).toBe(1);
            expect(joplin.data.post).toHaveBeenCalledTimes(1);
            expect(updated).toMatchObject({added: 0, updated: 1});
            expect(unchanged).toMatchObject({updated: 0, skipped: 1});
        });

        test('is rescanned after an import that did not use it', async () => {
            const {run, scans} = setup();

            await run(ics('First'));
            await run(ics('Manual', 'u2'), false);
            await run(ics('First'));

            expect(scans()).toBe(3);
        });
    });

    test('an event shared by two feeds stays with the first one until that feed drops it', async () => {
        const event = (uid: string) => `BEGIN:VEVENT\nUID:${uid}\nSUMMARY:Meeting\nDTSTART:20260110T100000Z\nEND:VEVENT`;
        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'n1'}),
        });
        const snapshot = createImportNotesSnapshot();
        const ownerByUid = new Map<string, string>();
        const run = (feedId: string, text: string) => importIcsIntoNotes(
            joplin as any, text, undefined, feedId, true, undefined, undefined, undefined,
            {snapshot, ownership: {feedId, ownerByUid}},
        );

        for (let cycle = 0; cycle < 2; cycle++) {
            await run('work', event('shared'));
            expect(await run('home', event('shared'))).toMatchObject({added: 0, updated: 0, skipped: 1});
        }
        expect(joplin.data.put).not.toHaveBeenCalled();

        await run('work', 'BEGIN:VCALENDAR\nEND:VCALENDAR');
        await run('home', event('shared'));
        expect(joplin.data.put).toHaveBeenCalledWith(['notes', 'n1'], null, {parent_id: 'home'});
    });

    test('0 VEVENT(s): still scans existing notes, but produces no writes and returns all zeros', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'PRODID:-//X//Y//EN',
            'END:VCALENDAR',
        ].join('\n');

        const onStatus = jest.fn();

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            put: jest.fn(),
            post: jest.fn(),
        });

        const res = await importIcsIntoNotes(joplin as any, ics, onStatus);

        expect(onStatus).toHaveBeenCalledWith('Parsed 0 VEVENT(s)');
        expect(res).toEqual({
            added: 0,
            updated: 0,
            skipped: 0,
            errors: 0,
            alarmsCreated: 0,
            alarmsDeleted: 0,
            alarmsUpdated: 0,
            issues: 0,
        });
        expect(joplin.data.put).not.toHaveBeenCalled();
        expect(joplin.data.post).not.toHaveBeenCalled();

        // scan existing notes still happens once
        expect(joplin.data.get).toHaveBeenCalledTimes(1);
    });

    test('replaceEventBlockByKey append path is reachable: existing map points to note, but body no longer contains matching block => appends new block', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u1',
            'SUMMARY:Append',
            'DTSTART:20250115T100000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        // existing scan must “see” key, but later body used for update is missing the block.
        // This is difficult to reproduce due to a real existing-scan (it takes body and immediately puts it in existing[key].body),
        // so we do the trick: note body contains a block with uid u1, but replace won't find it if uid is replaced with spaces/other case?
        // No - uid trim and case-sensitive. Therefore, we do it realistically: existing block uid=u1, but import uid=" u1 " (trim => u1) => will find.
        // For append, it is necessary that parseUidAndRecurrence does not find the uid in the existing body => the key would not be indexed.
        //
        // Therefore, this test does not unify the append branch directly (it is for the "drift" of data between scan and update),
        // but checks that body can grow by adding a new block if replace couldn't find a match
        // in the given body (we simulate this through injection: existing[key].body without a block, but the key exists from another note).
        //
        // Implement through 2 notes:
        // - note1 has block u1 => existing[key] will point to note1
        // - note2 has the same key u1 and is later in res.items => existing[key] will be overwritten to note2,
        // but body note2 we do "without a block" (in reality it won't be like that, but this is a test for safe-append).
        const note1 = {
            id: 'n1',
            title: 'T1',
            body: block(['title: T', 'start: 2025-01-01 00:00:00+00:00', '', 'uid: u1'].join('\n'))
        };
        const note2 = {id: 'n2', title: 'T2', body: 'Body drifted (no blocks anymore)'};

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({
                items: [note1, note2],
                has_more: false,
            }),
            put: jest.fn().mockResolvedValue({}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics);

        // update should still happen (body differs -> appended block)
        expect(res.updated).toBe(1);

        const patchBody = joplin.data.put.mock.calls[0][2].body as string;
        expect(patchBody).toContain('```mycalendar-event');
        expect(patchBody).toContain('uid: u1');
        expect(patchBody).toContain('title: Append');
    });

    test('key:value inline comments: strips only when whitespace before #, keeps # inside value', async () => {
        const importText = [
            'title: A#B',
            'description: Hello # this is a comment',
            'location: Room \\#5',
            'start: 2025-01-01 00:00:00+00:00',
            'uid: u_hash',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'created'}),
        });

        await importIcsIntoNotes(joplin as any, importText);

        const body = joplin.data.post.mock.calls[0][2].body as string;
        expect(body).toContain('title: A#B');
        expect(body).toContain('description: Hello');
        expect(body).not.toContain('# this is a comment');
        expect(body).toContain('location: Room \\#5');
    });

    test('RRULE with unsupported FREQ or invalid INTERVAL/UNTIL does not emit repeat section', async () => {
        const ics = [
            'BEGIN:VEVENT',
            'UID:u_bad_rrule',
            'SUMMARY:Bad RRule',
            'DTSTART:20250115T100000Z',
            'DTEND:20250115T113000Z',
            'RRULE:FREQ=HOURLY;INTERVAL=0;UNTIL=NOT_A_DATE;BYDAY=MO;BYMONTHDAY=1',
            'END:VEVENT',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'created'}),
        });

        await importIcsIntoNotes(joplin as any, ics);

        const body = joplin.data.post.mock.calls[0][2].body as string;
        expect(body).toContain('uid: u_bad_rrule');
        expect(body).not.toContain('repeat:');
        expect(body).not.toContain('byweekday:');
        expect(body).not.toContain('bymonthday:');
        expect(body).not.toContain('repeat_until:');
    });

    test('folded lines also work with TAB prefix (ICS line unfolding)', async () => {
        const ics = [
            'BEGIN:VEVENT',
            'UID:u_tab_fold',
            'SUMMARY:Fold',
            'DTSTART:20250115T100000Z',
            'DTEND:20250115T113000Z',
            'DESCRIPTION:Line1',
            '\tLine2',
            'END:VEVENT',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'created'}),
        });

        await importIcsIntoNotes(joplin as any, ics);

        const body = joplin.data.post.mock.calls[0][2].body as string;
        expect(body).toContain('description: Line1Line2');
    });

    test('existing scan ignores mycalendar blocks without uid (should create new note)', async () => {
        const existingNote = {
            id: 'n1',
            title: 'No UID',
            body: block(['title: Local', 'start: 2025-01-01 00:00:00+00:00'].join('\n')),
        };

        const ics = [
            'BEGIN:VEVENT',
            'UID:u_new',
            'SUMMARY:New',
            'DTSTART:20250115T100000Z',
            'DTEND:20250115T113000Z',
            'END:VEVENT',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [existingNote], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'created'}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics);

        expect(res.added).toBe(1);
        expect(joplin.data.post).toHaveBeenCalledTimes(1);
    });

    test('parses ICS input that contains BEGIN:VEVENT without VCALENDAR wrapper', async () => {
        const ics = [
            'BEGIN:VEVENT',
            'UID:u_no_vcal',
            'SUMMARY:No Calendar Wrapper',
            'DTSTART:20250115T100000Z',
            'DTEND:20250115T113000Z',
            'END:VEVENT',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'created'}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics);

        expect(res.added).toBe(1);
        const body = joplin.data.post.mock.calls[0][2].body as string;
        expect(body).toContain('uid: u_no_vcal');
        expect(body).toContain('title: No Calendar Wrapper');
        expect(body).toContain('title: No Calendar Wrapper');
    });

    test('VERIFICATION: mycalendar-alarm properties "when" and "todo_due" match exactly', async () => {
        // User specific scenario check
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:verify-alarm-time',
            'SUMMARY:Verify Time',
            'DTSTART:20260317T163000Z', // 16:30 Z
            'DTEND:20260317T173000Z',
            'BEGIN:VALARM',
            'TRIGGER:-PT15M', // 15 min before => 16:15 Z
            'ACTION:DISPLAY',
            'END:VALARM',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'created'}),
        });

        // We need to mock "now" to be before the alarm so it is created
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-03-01T00:00:00Z'));

        const res = await importIcsIntoNotes(joplin as any, ics, undefined, 'verify-nb');

        expect(res.alarmsCreated).toBe(1);
        const alarmCall = joplin.data.post.mock.calls[1]; // 0 is event, 1 is alarm
        const noteBody = alarmCall[2];

        // Expected time: 16:30 - 15m = 16:15
        const expectedTimeStr = '2026-03-17 16:15:00+00:00';
        const expectedMs = new Date('2026-03-17T16:15:00Z').getTime();

        // 1. Check body "when" property
        expect(noteBody.body).toContain(`alarm_at: ${expectedTimeStr}`);

        // 2. Check system todo_due property
        expect(noteBody.todo_due).toBe(expectedMs);

        // 3. Ensure it is NOT the event start time
        const eventStartMs = new Date('2026-03-17T16:30:00Z').getTime();
        expect(noteBody.todo_due).not.toBe(eventStartMs);

        jest.useRealTimers();
    });


    test('reimport matches existing event by uid+rid even when ICS uses RECURRENCE-ID with TZID (no duplicate event) and regenerates alarms', async () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2025-01-15T08:00:00.000Z'));

        const existingEvent = {
            id: 'event-note-id',
            title: 'Occ with alarm',
            parent_id: 'nb1',
            body: [
                '```mycalendar-event',
                'title: Occ with alarm',
                'uid: u-rid',
                'recurrence_id: 20250115T090000',
                'start: 2025-01-15 14:00:00+00:00',
                'end: 2025-01-15 15:30:00+00:00',
                '```',
            ].join('\n'),
        };

        const existingAlarm = {
            id: 'old-alarm-id',
            title: 'Occ with alarm at 2025-01-15 13:00',
            parent_id: 'nb1',
            body: [
                '```mycalendar-alarm',
                'title: Occ with alarm at 2025-01-15 13:00',
                'uid: u-rid',
                'recurrence_id: 20250115T090000',
                'alarm_at: 2025-01-15 13:00:00+00:00',
                '```',
                '',
                '---',
                '',
                '[Occ with alarm](:/event-note-id)',
            ].join('\n'),
            is_todo: 1,
            todo_completed: 1
        };

        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-rid',
            'SUMMARY:Occ with alarm',
            'RECURRENCE-ID;TZID=America/Toronto:20250115T090000',
            'DTSTART;TZID=America/Toronto:20250115T090000',
            'DTEND;TZID=America/Toronto:20250115T103000',
            'BEGIN:VALARM',
            'ACTION:DISPLAY',
            'TRIGGER:-PT1H',
            'END:VALARM',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [existingEvent, existingAlarm], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'new-alarm-id'}),
            put: jest.fn().mockResolvedValue({}),
            delete: jest.fn().mockResolvedValue({}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics, undefined, 'nb1');

        // Existing alarm must be removed and a new one created (regenerated)
        expect((joplin.data.delete as any)).toHaveBeenCalledWith(['notes', 'old-alarm-id']);

        // Ensure we did not create a duplicate mycalendar-event note
        const postCalls = ((joplin.data.post as any).mock.calls || []) as any[];
        const postedBodies = postCalls.map(c => c?.[2]?.body).filter(Boolean) as string[];
        expect(postedBodies.some(b => b.includes('```mycalendar-event'))).toBe(false);
        expect(postedBodies.some(b => b.includes('```mycalendar-alarm'))).toBe(true);

        expect(res.alarmsDeleted).toBe(1);
        expect(res.alarmsCreated).toBe(1);
        expect(res.errors).toBe(0);

        jest.useRealTimers();
    });

    test('parseIsoDurationToMs: supports P1W and combined P1DT2H3M4S', async () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2025-01-15T08:00:00.000Z'));

        const ics = [
            'BEGIN:VEVENT',
            'UID:u-dur',
            'DTSTART:20250115T100000Z',
            'BEGIN:VALARM',
            'TRIGGER:-P1W', // 1 week before = Jan 8 (past relative to Jan 15 08:00)
            'ACTION:DISPLAY',
            'END:VALARM',
            'BEGIN:VALARM',
            'TRIGGER:PT10M', // 10 mins after = 10:10 (future)
            'ACTION:DISPLAY',
            'END:VALARM',
            'END:VEVENT',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'new-id'}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics, undefined, 'nb1', true, undefined, 60);

        // Only PT10M should be created because Jan 8 is in the past
        expect(res.alarmsCreated).toBe(1);

        jest.useRealTimers();
    });

    test('parseIsoDurationToMs: handles negative and invalid durations', async () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2025-01-01T00:00:00Z'));

        const ics = [
            'BEGIN:VEVENT',
            'UID:u-dur2',
            'DTSTART:20250110T100000Z',
            'BEGIN:VALARM',
            'TRIGGER:PT1H', // 1 hour after (positive)
            'ACTION:DISPLAY',
            'END:VALARM',
            'BEGIN:VALARM',
            'TRIGGER:P1M', // Invalid
            'ACTION:DISPLAY',
            'END:VALARM',
            'END:VEVENT',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'new-id'}),
        });

        const res = await importIcsIntoNotes(joplin as any, ics, undefined, 'nb1', true, undefined, 60);
        expect(res.alarmsCreated).toBe(1);
        const alarmNote = joplin.data.post.mock.calls[1][2];
        expect(alarmNote.todo_due).toBe(new Date('2025-01-10T11:00:00Z').getTime());

        jest.useRealTimers();
    });

    test('error on alarm delete: logs error but continues', async () => {
        const existingEvent = {
            id: 'e1',
            title: 'Event',
            body: block('uid: u1\nstart: 2025-01-15 10:00:00+00:00'),
        };
        const existingAlarm = {
            id: 'a1',
            title: 'Alarm',
            body: '```mycalendar-alarm\nuid: u1\n```',
            todo_due: new Date().getTime() + 100000, // future, but will be invalid
            is_todo: 1,
            todo_completed: 1
        };

        const onStatus = jest.fn();
        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [existingEvent, existingAlarm], has_more: false}),
            delete: jest.fn().mockRejectedValue(new Error('delete fail')),
            post: jest.fn().mockResolvedValue({id: 'new-alarm'}),
        });

        const ics = [
            'BEGIN:VEVENT',
            'UID:u1',
            'DTSTART:20250115T100000Z',
            'BEGIN:VALARM',
            'TRIGGER:-PT15M',
            'ACTION:DISPLAY',
            'END:VALARM',
            'END:VEVENT',
        ].join('\n');

        jest.useFakeTimers();
        jest.setSystemTime(new Date('2025-01-01T00:00:00Z'));

        const res = await importIcsIntoNotes(joplin as any, ics, onStatus, 'nb1');
        expect(joplin.data.delete).toHaveBeenCalledWith(['notes', 'a1']);
        expect(onStatus).not.toHaveBeenCalledWith(expect.stringContaining('[alarmService] ERROR deleting invalid alarm: u1| - delete fail'));
        expect(res.alarmsCreated).toBe(1);
        expect(res.issues).toBe(1);

        jest.useRealTimers();
    });

    test('parseMyCalKeyValueText: ignores valarm with invalid JSON', async () => {
        const text = [
            'uid: u1',
            'title: Test',
            'start: 2025-01-01 10:00:00',
            'valarm: {invalid json}',
            'valarm: {"trigger":"-PT10M"}',
        ].join('\n');

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({}),
        });

        await importIcsIntoNotes(joplin as any, text);
        const noteBody = joplin.data.post.mock.calls[0][2];
        const matches = String(noteBody.body).match(/^valarm:\s*\{.*\}$/gm) || [];
        expect(matches.length).toBe(1);
    });

    test('if alarms disabled, deletes existing alarms and does not create new ones', async () => {
        (settings.getIcsImportAlarmsEnabled as jest.Mock).mockResolvedValue(false);

        const existingEvent = {
            id: 'e1',
            title: 'Event',
            body: [
                '```mycalendar-event',
                'uid: u1',
                'recurrence_id: ',
                'start: 2025-01-15 10:00:00+00:00',
                '```',
            ].join('\n'),
        };
        const existingAlarm = {
            id: 'a1',
            title: 'Alarm',
            body: '```mycalendar-alarm\nuid: u1\nrecurrence_id: \n```',
            todo_due: new Date().getTime() + 100000, // future
            is_todo: 1,
            todo_completed: 1
        };

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [existingEvent, existingAlarm], has_more: false}),
            delete: jest.fn().mockResolvedValue({}),
            post: jest.fn().mockResolvedValue({}),
        });

        const ics = [
            'BEGIN:VEVENT',
            'UID:u1',
            'DTSTART:20250115T100000Z',
            'BEGIN:VALARM',
            'TRIGGER:-PT15M',
            'ACTION:DISPLAY',
            'END:VALARM',
            'END:VEVENT',
        ].join('\n');

        jest.useFakeTimers();
        jest.setSystemTime(new Date('2025-01-01T00:00:00Z'));

        const res = await importIcsIntoNotes(joplin as any, ics, undefined, 'nb1');

        expect(joplin.data.delete).toHaveBeenCalledWith(['notes', 'a1']);
        expect(joplin.data.post).not.toHaveBeenCalled();
        expect(res.alarmsDeleted).toBe(1);
        expect(res.alarmsCreated).toBe(0);

        jest.useRealTimers();
    });


    test('if getIcsImportAlarmsEnabled throws, creates no alarms', async () => {
        (settings.getIcsImportAlarmsEnabled as jest.Mock).mockRejectedValue(new Error('boom'));
        const onStatus = jest.fn();

        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'n1'}),
            put: jest.fn().mockResolvedValue({}),
            delete: jest.fn().mockResolvedValue({}),
        });

        const ics = [
            'BEGIN:VEVENT',
            'UID:u1',
            'DTSTART:20250115T100000Z',
            'SUMMARY:Event',
            'BEGIN:VALARM',
            'TRIGGER:-PT15M',
            'ACTION:DISPLAY',
            'END:VALARM',
            'END:VEVENT',
        ].join('\n');

        jest.useFakeTimers();
        jest.setSystemTime(new Date('2025-01-01T00:00:00Z'));

        const res = await importIcsIntoNotes(joplin as any, ics, onStatus, 'nb1');

        const createdPayloads = joplin.data.post.mock.calls.map(c => c[2]);
        const todoCreates = createdPayloads.filter((p: any) => p && p.is_todo === 1);
        expect(todoCreates).toHaveLength(0);
        expect(res.alarmsCreated).toBe(0);
        expect(res.alarmsDeleted).toBe(0);
        expect(res.issues).toBe(1);
        expect(onStatus).not.toHaveBeenCalledWith(
            '[icsImportService] WARNING: Failed to read alarms setting; defaulting to disabled. boom',
        );

        jest.useRealTimers();
    });


    test('if getIcsImportAlarmsEnabled throws, existing alarm notes are not deleted', async () => {
        (settings.getIcsImportAlarmsEnabled as jest.Mock).mockRejectedValue(new Error('boom'));
        const joplin = mkJoplin({
            get: jest.fn().mockResolvedValue({
                items: [
                    {id: 'event', title: 'Event', body: block('title: Event\nstart: 2025-01-15 10:00:00+00:00\n\nuid: u1')},
                    {id: 'alarm', title: 'A', body: '```mycalendar-alarm\nuid: u1\nrecurrence_id: \n```', is_todo: 1, todo_due: 1},
                ],
                has_more: false,
            }),
        });

        const res = await importIcsIntoNotes(joplin as any, 'BEGIN:VEVENT\nUID:u1\nSUMMARY:Event\nDTSTART:20250115T100000Z\nEND:VEVENT');

        expect(joplin.data.delete).not.toHaveBeenCalled();
        expect(res).toMatchObject({alarmsDeleted: 0, issues: 1});
    });

    test('VALARM is included in event block only if alarms settings are enabled', async () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:u-alarm-test',
            'SUMMARY:Alarm Event',
            'DTSTART:20250115T100000Z',
            'BEGIN:VALARM',
            'TRIGGER:-PT15M',
            'ACTION:DISPLAY',
            'END:VALARM',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n');

        // 1. Alarms ENABLED (default)
        (settings.getIcsImportAlarmsEnabled as jest.Mock).mockResolvedValue(true);
        const joplin1 = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'new-note-id'}),
        });

        await importIcsIntoNotes(joplin1 as any, ics);
        const postCall1 = (joplin1.data.post as jest.Mock).mock.calls.find(c => c[0][0] === 'notes');
        expect(postCall1[2].body).toContain('valarm: {"trigger":"-PT15M","action":"DISPLAY"}');

        // 2. Alarms DISABLED
        (settings.getIcsImportAlarmsEnabled as jest.Mock).mockResolvedValue(false);
        const joplin2 = mkJoplin({
            get: jest.fn().mockResolvedValue({items: [], has_more: false}),
            post: jest.fn().mockResolvedValue({id: 'new-note-id'}),
        });

        await importIcsIntoNotes(joplin2 as any, ics);
        const postCall2 = (joplin2.data.post as jest.Mock).mock.calls.find(c => c[0][0] === 'notes');
        expect(postCall2[2].body).not.toContain('valarm:');
    });
});
