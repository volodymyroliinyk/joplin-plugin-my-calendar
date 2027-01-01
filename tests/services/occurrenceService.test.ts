// tests/services/occurrenceService.test.ts
//
// src/main/services/occurrenceService.ts
//
// TZ=UTC npx jest tests/services/occurrenceService.test.ts --runInBand --no-cache;
//
import {
    expandAllInRange,
    expandOccurrences,
    eventOverlapsRange,
    MAX_OCCURRENCES_PER_EVENT,
    MAX_OCCURRENCES_PER_REQUEST,
} from '../../src/main/services/occurrenceService';
import {IcsEvent} from '../../src/main/types/icsTypes';
import {EventInput, parseEventsFromBody} from '../../src/main/parsers/eventParser';

function isoLocal(d: Date): string {
    // for debugging/readability in asserts
    return d.toISOString();
}

describe('eventOverlapsRange', () => {
    const from = Date.UTC(2025, 0, 2);
    const to = Date.UTC(2025, 0, 3);

    test('uses half-open boundaries for duration events', () => {
        expect(eventOverlapsRange(from - 1000, from, from, to)).toBe(false);
        expect(eventOverlapsRange(to, to + 1000, from, to)).toBe(false);
        expect(eventOverlapsRange(from, to, from, to)).toBe(true);
    });

    test('assigns an instant at a shared boundary to exactly one adjacent range', () => {
        expect(eventOverlapsRange(from, undefined, from - 1000, from)).toBe(false);
        expect(eventOverlapsRange(from, undefined, from, to)).toBe(true);
        expect(eventOverlapsRange(to, to, from, to)).toBe(false);
    });
});

describe('occurrenceService.expandOccurrences', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('non-recurring event: returns single occurrence if in window', () => {
        const ev: IcsEvent = {
            start: '2025-01-10 10:00:00+00:00',
            end: '2025-01-10 11:00:00+00:00',
            repeat: 'none',
        };
        const occs = expandOccurrences(ev, new Date('2025-01-01T00:00:00Z'), new Date('2025-02-01T00:00:00Z'));
        expect(occs).toHaveLength(1);
        expect(isoLocal(occs[0].start)).toBe('2025-01-10T10:00:00.000Z');
        expect(isoLocal(occs[0].end)).toBe('2025-01-10T11:00:00.000Z');
    });

    test('adjacent ranges do not duplicate non-recurring boundary events', () => {
        const boundary = Date.UTC(2025, 0, 2);
        const events: EventInput[] = [
            {
                id: 'ending',
                title: 'Ending',
                startUtc: boundary - 60_000,
                endUtc: boundary,
                startText: '',
                repeat: 'none',
                repeatInterval: 1
            },
            {
                id: 'starting',
                title: 'Starting',
                startUtc: boundary,
                endUtc: boundary + 60_000,
                startText: '',
                repeat: 'none',
                repeatInterval: 1
            },
            {id: 'instant', title: 'Instant', startUtc: boundary, startText: '', repeat: 'none', repeatInterval: 1},
        ];

        expect(expandAllInRange(events, boundary - 60_000, boundary).map((e) => e.id)).toEqual(['ending']);
        expect(expandAllInRange(events, boundary, boundary + 60_000).map((e) => e.id)).toEqual(['instant', 'starting']);
    });

    test('a recurring occurrence at toUtc belongs only to the next range', () => {
        const boundary = Date.UTC(2025, 0, 2, 10);
        const event: EventInput = {
            id: 'daily',
            title: 'Daily',
            startUtc: Date.UTC(2025, 0, 1, 10),
            startText: '2025-01-01 10:00:00',
            tz: 'UTC',
            repeat: 'daily',
            repeatInterval: 1,
        };

        expect(expandAllInRange([event], Date.UTC(2025, 0, 1, 10), boundary).map((e) => e.startUtc))
            .toEqual([Date.UTC(2025, 0, 1, 10)]);
        expect(expandAllInRange([event], boundary, Date.UTC(2025, 0, 3, 10)).map((e) => e.startUtc))
            .toEqual([boundary]);
    });

    test('all-day event treats DTEND as exclusive and returns inclusive display end', () => {
        const ev: IcsEvent = {
            start: '2025-01-01 00:00:00',
            end: '2025-01-02 00:00:00',
            tz: 'America/Toronto',
            all_day: true,
            repeat: 'none',
        };
        const occs = expandOccurrences(ev, new Date('2025-01-01T00:00:00Z'), new Date('2025-01-03T00:00:00Z'));
        expect(occs).toHaveLength(1);
        expect(isoLocal(occs[0].start)).toBe('2025-01-01T05:00:00.000Z');
        expect(isoLocal(occs[0].end)).toBe('2025-01-02T04:59:59.999Z');
    });

    test('daily recurrence with interval=2', () => {
        const ev: IcsEvent = {
            start: '2025-01-01 10:00:00+00:00',
            end: '2025-01-01 10:30:00+00:00',
            repeat: 'daily',
            repeat_interval: 2,
        };
        const occs = expandOccurrences(ev, new Date('2025-01-01T00:00:00Z'), new Date('2025-01-07T00:00:00Z'));
        expect(occs.map(o => isoLocal(o.start))).toEqual([
            '2025-01-01T10:00:00.000Z',
            '2025-01-03T10:00:00.000Z',
            '2025-01-05T10:00:00.000Z',
        ]);
    });

    test('daily recurrence skips DST spring-forward gap occurrence instead of throwing', () => {
        const ev: IcsEvent = {
            start: '2024-03-09 02:30:00',
            end: '2024-03-09 03:00:00',
            tz: 'America/New_York',
            repeat: 'daily',
        };

        expect(() => expandOccurrences(
            ev,
            new Date('2024-03-09T00:00:00Z'),
            new Date('2024-03-12T00:00:00Z'),
        )).not.toThrow();

        const occs = expandOccurrences(
            ev,
            new Date('2024-03-09T00:00:00Z'),
            new Date('2024-03-12T00:00:00Z'),
        );

        expect(occs.map(o => isoLocal(o.start))).toEqual([
            '2024-03-09T07:30:00.000Z',
            '2024-03-11T06:30:00.000Z',
        ]);
    });

    test('repeat_until clamps generation', () => {
        const ev: IcsEvent = {
            start: '2025-01-01 10:00:00+00:00',
            end: '2025-01-01 10:30:00+00:00',
            repeat: 'daily',
            repeat_until: '2025-01-03 10:00:00+00:00',
        };
        const occs = expandOccurrences(ev, new Date('2025-01-01T00:00:00Z'), new Date('2025-01-10T00:00:00Z'));
        // inclusive by start <= hardEnd (as in your while)
        expect(occs.map(o => isoLocal(o.start))).toEqual([
            '2025-01-01T10:00:00.000Z',
            '2025-01-02T10:00:00.000Z',
            '2025-01-03T10:00:00.000Z',
        ]);
    });

    test('date-only repeat_until keeps occurrences on the same local calendar day', () => {
        const ev: IcsEvent = {
            start: '2026-12-29 10:00:00',
            end: '2026-12-29 11:00:00',
            tz: 'America/Toronto',
            repeat: 'daily',
            repeat_until: '2026-12-31',
        };
        const occs = expandOccurrences(ev, new Date('2026-12-29T00:00:00Z'), new Date('2027-01-02T00:00:00Z'));
        expect(occs.map(o => isoLocal(o.start))).toEqual([
            '2026-12-29T15:00:00.000Z',
            '2026-12-30T15:00:00.000Z',
            '2026-12-31T15:00:00.000Z',
        ]);
    });

    test('weekly recurrence defaults to DTSTART weekday when byweekday is missing', () => {
        // 2025-01-01 is Wednesday
        const ev: IcsEvent = {
            start: '2025-01-01 10:00:00+00:00',
            end: '2025-01-01 11:00:00+00:00',
            repeat: 'weekly',
        };
        const occs = expandOccurrences(ev, new Date('2025-01-01T00:00:00Z'), new Date('2025-01-20T00:00:00Z'));
        expect(occs.map(o => isoLocal(o.start))).toEqual([
            '2025-01-01T10:00:00.000Z',
            '2025-01-08T10:00:00.000Z',
            '2025-01-15T10:00:00.000Z',
        ]);
    });

    test('weekly recurrence with byweekday produces sorted and unique occurrences', () => {
        const ev: IcsEvent = {
            start: '2025-01-01 10:00:00+00:00', // Wed
            end: '2025-01-01 11:00:00+00:00',
            repeat: 'weekly',
            byweekday: 'MO,WE',
        };
        const occs = expandOccurrences(ev, new Date('2025-01-01T00:00:00Z'), new Date('2025-01-15T23:59:59Z'));
        expect(occs.map(o => isoLocal(o.start))).toEqual([
            '2025-01-01T10:00:00.000Z', // WE
            '2025-01-06T10:00:00.000Z', // MO
            '2025-01-08T10:00:00.000Z', // WE
            '2025-01-13T10:00:00.000Z', // MO
            '2025-01-15T10:00:00.000Z', // WE
        ]);
    });

    test('weekly recurrence skips DST spring-forward gap occurrence instead of throwing', () => {
        const ev: IcsEvent = {
            start: '2024-03-03 02:30:00',
            end: '2024-03-03 03:00:00',
            tz: 'America/New_York',
            repeat: 'weekly',
        };

        const occs = expandOccurrences(
            ev,
            new Date('2024-03-01T00:00:00Z'),
            new Date('2024-03-18T00:00:00Z'),
        );

        expect(occs.map(o => isoLocal(o.start))).toEqual([
            '2024-03-03T07:30:00.000Z',
            '2024-03-17T06:30:00.000Z',
        ]);
    });

    test('weekly recurrence ignores duplicated byweekday entries and keeps chronological order', () => {
        const ev: IcsEvent = {
            start: '2025-01-01 10:00:00+00:00', // Wed
            end: '2025-01-01 11:00:00+00:00',
            repeat: 'weekly',
            byweekday: 'WE,MO,WE',
        };
        const occs = expandOccurrences(ev, new Date('2025-01-01T00:00:00Z'), new Date('2025-01-15T23:59:59Z'));
        expect(occs.map(o => isoLocal(o.start))).toEqual([
            '2025-01-01T10:00:00.000Z',
            '2025-01-06T10:00:00.000Z',
            '2025-01-08T10:00:00.000Z',
            '2025-01-13T10:00:00.000Z',
            '2025-01-15T10:00:00.000Z',
        ]);
    });

    test('weekly recurrence with interval=2 and byweekday matches RFC (bi-weekly)', () => {
        const ev: IcsEvent = {
            start: '2025-01-01 10:00:00+00:00', // Wednesday (W1)
            repeat: 'weekly',
            repeat_interval: 2,
            byweekday: 'MO,WE',
        };
        // W1: Wed (Jan 01)
        // W2: skipped
        // W3: Mon (Jan 13), Wed (Jan 15)
        const occs = expandOccurrences(ev, new Date('2025-01-01T00:00:00Z'), new Date('2025-01-20T00:00:00Z'));
        expect(occs.map(o => isoLocal(o.start))).toEqual([
            '2025-01-01T10:00:00.000Z',
            '2025-01-13T10:00:00.000Z',
            '2025-01-15T10:00:00.000Z',
        ]);
    });

    test('monthly recurrence skipped months', () => {
        const ev: IcsEvent = {
            start: '2025-01-31 10:00:00+00:00',
            end: '2025-01-31 11:00:00+00:00',
            repeat: 'monthly',
        };
        const occs = expandOccurrences(ev, new Date('2025-01-01T00:00:00Z'), new Date('2025-04-30T23:59:59Z'));
        // Feb (31) does not exist -> skip, Apr (31) does not exist -> skip
        expect(occs.map(o => isoLocal(o.start))).toEqual([
            '2025-01-31T10:00:00.000Z',
            '2025-03-31T10:00:00.000Z',
        ]);
    });

    test('yearly recurrence skips invalid Feb 29 in non-leap years', () => {
        const ev: IcsEvent = {
            start: '2024-02-29 10:00:00+00:00',
            end: '2024-02-29 11:00:00+00:00',
            repeat: 'yearly',
        };
        const occs = expandOccurrences(ev, new Date('2024-01-01T00:00:00Z'), new Date('2028-12-31T23:59:59Z'));
        expect(occs.map(o => isoLocal(o.start))).toEqual([
            '2024-02-29T10:00:00.000Z',
            '2028-02-29T10:00:00.000Z',
        ]);
    });

    test('recurring event excludes occurrences listed in exdates', () => {
        const ev: IcsEvent = {
            start: '2025-01-01 10:00:00+00:00',
            end: '2025-01-01 11:00:00+00:00',
            repeat: 'weekly',
            exdates: ['2025-01-08 10:00:00+00:00'],
        };
        const occs = expandOccurrences(ev, new Date('2025-01-01T00:00:00Z'), new Date('2025-01-20T00:00:00Z'));
        expect(occs.map(o => isoLocal(o.start))).toEqual([
            '2025-01-01T10:00:00.000Z',
            '2025-01-15T10:00:00.000Z',
        ]);
    });

    test('cancelled event expands to no occurrences', () => {
        const ev: IcsEvent = {
            start: '2025-01-01 10:00:00+00:00',
            end: '2025-01-01 11:00:00+00:00',
            repeat: 'weekly',
            status: 'cancelled',
        };
        const occs = expandOccurrences(ev, new Date('2025-01-01T00:00:00Z'), new Date('2025-01-20T00:00:00Z'));
        expect(occs).toEqual([]);
    });

    test('caps a single recurring event for a very large range', () => {
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        const ev: IcsEvent = {
            uid: 'large-daily',
            title: 'Large daily series',
            start: '2025-01-01 10:00:00+00:00',
            repeat: 'daily',
        };

        const occs = expandOccurrences(
            ev,
            new Date('2025-01-01T00:00:00Z'),
            new Date('2100-01-01T00:00:00Z'),
        );

        expect(occs).toHaveLength(MAX_OCCURRENCES_PER_EVENT);
        expect(occs[0].start.toISOString()).toBe('2025-01-01T10:00:00.000Z');
        expect(warnSpy).toHaveBeenCalledWith(
            expect.stringContaining('Recurrence expansion truncated by per-event occurrence limit'),
            expect.objectContaining({id: 'large-daily'}),
        );
    });

    test('caps total occurrences across events for a very large request', () => {
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        const events: EventInput[] = Array.from({length: 6}, (_, index) => ({
            id: `series-${index}`,
            title: `Series ${index}`,
            startUtc: Date.UTC(2025, 0, 1, 10, 0, 0),
            startText: '2025-01-01 10:00:00',
            tz: 'UTC',
            repeat: 'daily',
            repeatInterval: 1,
        }));

        const occs = expandAllInRange(
            events,
            Date.UTC(2025, 0, 1),
            Date.UTC(2100, 0, 1),
        );

        expect(occs).toHaveLength(MAX_OCCURRENCES_PER_REQUEST);
        expect(new Set(occs.map((occurrence) => occurrence.id))).toEqual(new Set([
            'series-0',
            'series-1',
            'series-2',
            'series-3',
            'series-4',
        ]));
        expect(warnSpy).toHaveBeenCalledWith(
            expect.stringContaining('Recurrence expansion truncated by per-request occurrence limit'),
            expect.objectContaining({limit: MAX_OCCURRENCES_PER_REQUEST}),
        );
    });
});

describe('occurrenceService.expandAllInRange isolation', () => {
    const from = Date.UTC(2026, 0, 1);
    const to = Date.UTC(2026, 1, 1);
    const block = (...lines: string[]) => ['```mycalendar-event', ...lines, '```'].join('\n');

    test.each(['Kyiv', 'Eastern Standard Time'])('recurring event with tz "%s" and explicit offset stays usable', (tz) => {
        const events = parseEventsFromBody('n1', '', block(
            'title: Weekly', 'start: 2026-01-05 10:00:00+00:00', `tz: ${tz}`, 'repeat: weekly',
        ));

        expect(expandAllInRange(events, from, to)).toHaveLength(4);
    });

    test('an event that cannot be expanded does not hide the others', () => {
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        const [good] = parseEventsFromBody('good', '', block('title: Good', 'start: 2026-01-10 10:00:00+00:00'));
        const broken = {...good, id: 'broken', tz: 'Not/AZone', repeat: 'daily' as const};

        const result = expandAllInRange([broken, good], from, to);

        expect(result.map((event) => event.id)).toEqual(['good']);
    });
});

describe('occurrenceService formatter reuse', () => {
    test('parsing and expanding many recurring events constructs only a few Intl formatters', () => {
        const spy = jest.spyOn(Intl, 'DateTimeFormat');
        const body = Array.from({length: 200}, (_, i) => [
            '```mycalendar-event', `title: e${i}`, 'start: 2026-01-05 10:00:00', 'tz: Europe/Lisbon', 'repeat: weekly',
            'exdate: 2026-01-12 10:00:00', '```',
        ].join('\n')).join('\n');

        const events = parseEventsFromBody('n1', '', body);
        const from = Date.UTC(2026, 0, 1);
        const first = expandAllInRange(events, from, Date.UTC(2026, 1, 1));
        const second = expandAllInRange(events, from, Date.UTC(2026, 1, 1));

        expect(first).toHaveLength(200 * 3);
        expect(second).toEqual(first);
        expect(spy.mock.calls.length).toBeLessThan(10);
        spy.mockRestore();
    });
});

describe.each(['UTC', 'Europe/Kyiv', 'America/New_York', 'Asia/Kolkata'])('explicit offset without tz on a device in %s', (deviceTz) => {
    const from = Date.UTC(2026, 0, 1);
    const to = Date.UTC(2026, 1, 1);
    const RealDateTimeFormat = Intl.DateTimeFormat;

    beforeEach(() => {
        // Without an explicit timeZone, Intl reports the timezone of the device.
        jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(((locale?: string, options?: Intl.DateTimeFormatOptions) =>
            new RealDateTimeFormat(locale, {...options, timeZone: options?.timeZone ?? deviceTz})) as never);
    });
    afterEach(() => jest.restoreAllMocks());

    const shownInCalendar = (event: Record<string, string | string[]>, rangeFrom = from, rangeTo = to) => {
        const lines = Object.entries(event).flatMap(([key, value]) =>
            Array.isArray(value) ? value.map((item) => `exdate: ${item}`) : [`${key}: ${value}`]);
        const events = parseEventsFromBody('n1', '', ['```mycalendar-event', 'title: T', ...lines, '```'].join('\n'));
        return expandAllInRange(events, rangeFrom, rangeTo).map((o) => new Date(o.startUtc).toISOString().slice(0, 16));
    };
    const usedForAlarms = (event: Record<string, string | string[]>) =>
        expandOccurrences({title: 'T', uid: 'u', ...event} as never, new Date(from), new Date(to))
            .map((o) => o.start.toISOString().slice(0, 16));

    test.each([
        ['weekly in UTC', {start: '2026-01-05 10:00:00+00:00', repeat: 'weekly'},
            ['2026-01-05T10:00', '2026-01-12T10:00', '2026-01-19T10:00', '2026-01-26T10:00']],
        ['Z suffix', {start: '2026-01-05T10:00:00Z', repeat: 'weekly', repeat_until: '2026-01-12 10:00:00+00:00'},
            ['2026-01-05T10:00', '2026-01-12T10:00']],
        ['non-zero offset', {start: '2026-01-05 10:00+02:00', repeat: 'weekly', repeat_until: '2026-01-12'},
            ['2026-01-05T08:00', '2026-01-12T08:00']],
        ['weekday belongs to the written date', {start: '2026-01-05 01:00+05:30', repeat: 'weekly', byweekday: 'MO', repeat_until: '2026-01-12'},
            ['2026-01-04T19:30', '2026-01-11T19:30']],
        ['daily with excluded dates', {
            start: '2026-01-05 23:30-03:00', repeat: 'daily', repeat_until: '2026-01-08',
            exdates: ['2026-01-06 23:30-03:00', '2026-01-07 23:30'],
        }, ['2026-01-06T02:30', '2026-01-09T02:30']],
        ['monthly', {start: '2026-01-31 23:00-05:00', repeat: 'monthly'}, []],
        ['yearly', {start: '2025-01-05 10:00+00:00', repeat: 'yearly'}, ['2026-01-05T10:00']],
        ['offset that differs from tz', {start: '2026-01-05 10:00+00:00', tz: 'Europe/Kyiv', repeat: 'weekly', repeat_until: '2026-01-12'},
            ['2026-01-05T10:00', '2026-01-12T10:00']],
    ])('%s: the calendar and the alarms use the same moment', (_name, event, expected) => {
        expect(shownInCalendar(event as never)).toEqual(expected);
        expect(usedForAlarms(event as never)).toEqual(expected);
    });

    test('keeps the offset in summer, so the moment does not follow daylight saving time', () => {
        expect(shownInCalendar({start: '2026-01-05 10:00+02:00', repeat: 'weekly'}, Date.UTC(2026, 6, 1), Date.UTC(2026, 6, 8)))
            .toEqual(['2026-07-06T08:00']);
    });

    test('an end without an offset uses the offset of the start', () => {
        const [event] = parseEventsFromBody('n1', '', '```mycalendar-event\nstart: 2026-01-05 10:00+02:00\nend: 2026-01-05 11:00\n```');
        expect(event.endUtc).toBe(Date.UTC(2026, 0, 5, 9));
    });
});

describe('occurrences before the event start', () => {
    const starts = (...lines: string[]) => expandAllInRange(
        parseEventsFromBody('n1', '', ['```mycalendar-event', 'title: T', ...lines, '```'].join('\n')),
        Date.UTC(2027, 0, 1),
        Date.UTC(2027, 1, 28),
    ).map((o) => new Date(o.startUtc).toISOString().slice(0, 10));

    test('weekly: earlier weekdays of the first week are skipped, also when repeating every two weeks', () => {
        expect(starts('start: 2027-01-06 08:00', 'tz: Europe/Kyiv', 'repeat: weekly', 'byweekday: MO,WE', 'repeat_until: 2027-01-13'))
            .toEqual(['2027-01-06', '2027-01-11', '2027-01-13']);
        expect(starts('start: 2027-01-06 08:00+00:00', 'repeat: weekly', 'repeat_interval: 2', 'byweekday: MO,WE', 'repeat_until: 2027-01-20'))
            .toEqual(['2027-01-06', '2027-01-18', '2027-01-20']);
    });

    test('monthly: an earlier day of the first month is skipped', () => {
        expect(starts('start: 2027-01-10 08:00', 'tz: UTC', 'repeat: monthly', 'bymonthday: 5')).toEqual(['2027-02-05']);
    });

    test('alarms skip them too', () => {
        const occurrences = expandOccurrences(
            {uid: 'u', title: 'T', start: '2027-01-06 08:00:00+00:00', repeat: 'weekly', byweekday: 'MO,WE'},
            new Date(Date.UTC(2027, 0, 1)),
            new Date(Date.UTC(2027, 0, 12)),
        );
        expect(occurrences.map((o) => o.start.toISOString().slice(0, 10))).toEqual(['2027-01-06', '2027-01-11']);
    });

    test('a start in the repeated hour of a daylight saving change is kept', () => {
        const [event] = parseEventsFromBody('n1', '',
            '```mycalendar-event\nstart: 2026-10-25 03:30+02:00\ntz: Europe/Kyiv\nrepeat: weekly\n```');
        const result = expandAllInRange([event], Date.UTC(2026, 9, 25), Date.UTC(2026, 10, 2));
        expect(result).toHaveLength(2);
    });
});
