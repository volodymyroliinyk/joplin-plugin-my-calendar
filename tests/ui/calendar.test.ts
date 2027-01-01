/** @jest-environment jsdom */

// tests/ui/calendar.test.ts
//
// src/ui/calendar.js
//
// TZ=UTC npx jest tests/ui/calendar.test.ts --runInBand --no-cache;
//
export {};

function setupDom() {
    document.body.innerHTML = `
    <div id="mc-toolbar"></div>
    <div id="mc-grid"></div>

    <div id="mc-events">
      <div id="mc-events-day-label"></div>
      <ul id="mc-events-list"></ul>
    </div>

    <div id="mc-log"></div>
  `;
}

function installWebviewApi() {
    let onMessageCb: ((msg: any) => void) | null = null;

    (window as any).webviewApi = {
        postMessage: jest.fn(),
        onMessage: jest.fn((cb: any) => {
            onMessageCb = cb;
        }),
    };

    return {
        getOnMessageCb: () => onMessageCb,
        postMessage: (window as any).webviewApi.postMessage as jest.Mock,
    };
}

function loadCalendarJsFresh() {
    jest.resetModules();
    // Reset UI settings persisted on window between tests
    delete (window as any).__mcUiSettings;
    // (optional) if you store something else globally:
    // delete (window as any).__mcTest;
    (window as any).__mcTestMode = true;
    require('../../src/ui/calendar.js');
}

function findGridCells(): HTMLElement[] {
    return Array.from(document.querySelectorAll('#mc-grid .mc-grid-body .mc-cell')) as HTMLElement[];
}

function findSelectedCell(): HTMLElement | null {
    return document.querySelector('#mc-grid .mc-grid-body .mc-cell.mc-selected') as HTMLElement | null;
}

function sendPluginMessage(getOnMessageCb: () => any, payload: any) {
    const cb = getOnMessageCb();
    if (!cb) throw new Error('webviewApi.onMessage callback not installed');
    cb({message: payload}); // the calendar can unwrap {message: ...}
}

describe('src/ui/calendar.js', () => {
    let consoleLogSpy: jest.SpyInstance;
    let consoleWarnSpy: jest.SpyInstance;
    let consoleErrorSpy: jest.SpyInstance;

    let errorSpy: jest.SpyInstance;

    beforeEach(() => {
        jest.useFakeTimers();

        // Fix the "current time" so that today/selectedDayUtc are stable.
        // Choose an arbitrary date, the main thing is a constant one.
        jest.setSystemTime(new Date('2025-01-15T12:00:00.000Z'));

        // Silence console output from UI logger.
        consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

        delete (window as any).__mcMsgHandlers;
        delete (window as any).__mcMsgDispatcherInstalled;

        setupDom();
    });

    afterEach(() => {
        jest.runOnlyPendingTimers();
        jest.useRealTimers();

        if (errorSpy) errorSpy.mockRestore();
        consoleLogSpy.mockRestore();
        consoleWarnSpy.mockRestore();
        consoleErrorSpy.mockRestore();

        delete (window as any).webviewApi;
    });

    const _attachUiLoggerSpies = () => {
        const uiLogger = (window as any).__mcUiLogger;
        if (!uiLogger) throw new Error('Missing window.__mcUiLogger');
        errorSpy = jest.spyOn(uiLogger, 'error');
    }

    test('init: registers webviewApi.onMessage and posts uiReady', () => {
        const {postMessage} = installWebviewApi();
        loadCalendarJsFresh();

        expect((window as any).webviewApi.onMessage).toHaveBeenCalledTimes(1);
        expect(postMessage).toHaveBeenCalledWith({name: 'uiReady'});
    });

    test('init: registers one message handler, so one redraw causes one range request', () => {
        delete (window as any).__mcBackendReady;
        delete (window as any).__mcUiReadySent;
        delete (window as any).__mcOnMessageRegistered;
        const {postMessage, getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();

        expect((window as any).__mcMsgHandlers).toHaveLength(1);
        expect(postMessage.mock.calls.filter((c) => c[0]?.name === 'uiReady')).toHaveLength(1);

        postMessage.mockClear();
        sendPluginMessage(getOnMessageCb, {name: 'redrawMonth'});
        expect(postMessage.mock.calls.filter((c) => c[0]?.name === 'requestRangeEvents')).toHaveLength(1);
    });

    test('init: draws grid skeleton with 42 day cells', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});

        const cells = findGridCells();
        expect(cells.length).toBe(42);

        // head with weekdays exists
        const headCells = document.querySelectorAll('#mc-grid .mc-grid-head .mc-grid-head-cell');
        expect(headCells.length).toBe(7);
    });

    test('grid: marks weekend head cells and day cells with mc-weekend', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});

        const headCells = Array.from(document.querySelectorAll('#mc-grid .mc-grid-head .mc-grid-head-cell')) as HTMLElement[];
        const sunHead = headCells.find(c => c.textContent === 'Sun');
        const satHead = headCells.find(c => c.textContent === 'Sat');
        expect(sunHead).toBeTruthy();
        expect(satHead).toBeTruthy();
        expect(sunHead!.classList.contains('mc-weekend')).toBe(true);
        expect(satHead!.classList.contains('mc-weekend')).toBe(true);

        const cells = findGridCells();
        // Check a subset for stability/performance
        for (const c of cells.slice(0, 14)) {
            const ts = Number(c.dataset.utc);
            const dow = new Date(ts).getDay(); // Sun=0..Sat=6
            expect(c.classList.contains('mc-weekend')).toBe(dow === 0 || dow === 6);
        }
    });

    test('grid: marks past days with mc-past (but not today)', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});

        const selected = findSelectedCell();
        expect(selected).toBeTruthy();

        const todayTs = Number(selected!.dataset.utc);
        const cells = findGridCells();
        const past = cells.find(c => Number(c.dataset.utc) < todayTs);

        expect(past).toBeTruthy();
        expect(past!.classList.contains('mc-past')).toBe(true);
        expect(selected!.classList.contains('mc-past')).toBe(false);
    });


    test('init: first drawMonth triggers requestRangeEvents (postMessage)', () => {
        const {postMessage, getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});


        // there must be at least 1 range request
        const calls = postMessage.mock.calls.filter(c => c[0]?.name === 'requestRangeEvents');
        expect(calls.length).toBeGreaterThanOrEqual(1);

        const msg = calls[0][0];
        expect(typeof msg.fromUtc).toBe('number');
        expect(typeof msg.toUtc).toBe('number');
        expect(msg.toUtc).toBeGreaterThan(msg.fromUtc);
    });

    test('requestMonthRangeWithRetry: if rangeEvents not received within 2000ms -> retries once', () => {
        const {postMessage, getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});


        const initial = postMessage.mock.calls.filter(c => c[0]?.name === 'requestRangeEvents').length;
        expect(initial).toBeGreaterThanOrEqual(1);

        // gridEvents remains empty => after 2000ms there should be a retry
        jest.advanceTimersByTime(2000);

        const after = postMessage.mock.calls.filter(c => c[0]?.name === 'requestRangeEvents').length;
        expect(after).toBe(initial + 1);
    });

    test('rangeEvents: saves gridEvents, paints indicators, renders day list', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});


        // take selected day from DOM (init sets selectedDayUtc as local midnight today)
        const sel = findSelectedCell();
        expect(sel).toBeTruthy();
        const dayTs = Number(sel!.dataset.utc);

        // event that crosses selected day
        const ev = {
            id: 'n1',
            title: 'Event 1',
            startUtc: dayTs + 10 * 60 * 1000,
            endUtc: dayTs + 70 * 60 * 1000,
            color: '#ff0000',
            tz: 'UTC',
        };

        sendPluginMessage(getOnMessageCb, {name: 'rangeEvents', events: [ev]});

        // mc-bars and mc-bar should appear in the cell
        // const cell = document.querySelector(`.mc-cell[data-utc="${dayTs}"]`) as HTMLElement;
        // const bar = cell.querySelector('.mc-bars .mc-bar') as HTMLElement;
        // expect(bar).toBeTruthy();
        // const bg = (bar as HTMLElement).style.background || (bar as HTMLElement).style.backgroundColor || '';
        // expect(bg).toMatch(/(#ff0000|rgb\(\s*255\s*,\s*0\s*,\s*0\s*\))/i);


        // there must be 1 li.mc-event in the day's event list
        const items = document.querySelectorAll('#mc-events-list .mc-event');
        expect(items.length).toBe(1);
        expect(items[0].textContent).toContain('Event 1');
    });

    test('rangeEvents: an event spanning thousands of years marks every visible day', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});

        // Walking every day of the event instead of the grid exhausts the heap here.
        sendPluginMessage(getOnMessageCb, {
            name: 'rangeEvents',
            events: [{id: 'n1', title: 'Typo', startUtc: Date.UTC(1900, 0, 1), endUtc: Date.UTC(9999, 0, 1), tz: 'UTC'}],
        });

        expect(findGridCells().filter((cell) => cell.querySelector('.mc-count')?.textContent === '1')).toHaveLength(42);
    });

    test('refreshEvents: updates counters and the day list in place, without the loader', () => {
        const {postMessage, getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});
        const [first, second] = [findGridCells()[5], findGridCells()[6]];
        const eventAt = (cell: HTMLElement, title: string) =>
            ({id: title, title, startUtc: Number(cell.dataset.utc) + 1, endUtc: Number(cell.dataset.utc) + 2, tz: 'UTC'});
        const send = (...events: unknown[]) => sendPluginMessage(getOnMessageCb, {name: 'rangeEvents', events});
        send(eventAt(first, 'Before sync'));
        first.click();
        postMessage.mockClear();

        sendPluginMessage(getOnMessageCb, {name: 'refreshEvents'});

        expect(postMessage.mock.calls.filter((c) => c[0]?.name === 'requestRangeEvents')).toHaveLength(1);
        expect(findGridCells()[5]).toBe(first);
        expect(first.querySelector('.mc-count')?.textContent).toBe('1');
        const listItem = document.querySelector('#mc-events-list .mc-event');

        send(eventAt(first, 'Before sync'));
        expect(document.querySelector('#mc-events-list .mc-event')).toBe(listItem);

        sendPluginMessage(getOnMessageCb, {name: 'refreshEvents'});
        send(eventAt(second, 'After sync'));
        expect(findGridCells()[5]).toBe(first);
        expect(first.querySelector('.mc-count')).toBeNull();
        expect(second.querySelector('.mc-count')?.textContent).toBe('1');
        expect(Array.from(document.querySelectorAll('.mc-has-events'))).toEqual([second]);
        expect(document.querySelector('#mc-events-list')?.textContent).not.toContain('Before sync');
    });

    test('day list: an event from another timezone shows local time', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday', timeFormat: '24h'});
        const hour = (h: number) => Number(findSelectedCell()!.dataset.utc) + h * 60 * 60 * 1000;

        sendPluginMessage(getOnMessageCb, {
            name: 'rangeEvents',
            events: [{id: 'n1', title: 'Toronto call', startUtc: hour(17), endUtc: hour(18), tz: 'America/Toronto'}],
        });

        expect(document.querySelector('#mc-events-list .mc-time')?.textContent).toBe('17:00–18:00');
    });

    test('clicking a day and Today announce the selected day to the event form', () => {
        installWebviewApi();
        loadCalendarJsFresh();
        const selected: unknown[] = [];
        const listener = (event: Event) => selected.push((event as CustomEvent).detail);
        document.addEventListener('mycalendar:daySelected', listener);
        const cell = findGridCells()[20];
        const toDetail = (d: Date) => ({year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate()});

        cell.click();
        (Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Today') as HTMLElement).click();
        document.removeEventListener('mycalendar:daySelected', listener);

        expect(selected).toEqual([toDetail(new Date(Number(cell.dataset.utc))), toDetail(new Date())]);
    });

    test('changing the month selects today or the first day, and an empty month says so', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});
        const today = findSelectedCell()!.dataset.utc;
        const button = (text: string) => Array.from(document.querySelectorAll('button'))
            .find((b) => b.textContent === text) as HTMLElement;
        const list = () => document.querySelector('#mc-events-list')?.textContent;
        const now = new Date();
        const firstOfNext = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();

        button('›').click();
        expect(findSelectedCell()?.dataset.utc).toBe(String(firstOfNext));
        sendPluginMessage(getOnMessageCb, {
            name: 'rangeEvents',
            events: [{id: 'n1', title: 'First day', startUtc: firstOfNext + 1, endUtc: firstOfNext + 2}],
        });
        expect(list()).toContain('First day');

        button('‹').click();
        expect(findSelectedCell()?.dataset.utc).toBe(today);
        sendPluginMessage(getOnMessageCb, {name: 'rangeEvents', events: []});
        expect(list()).toBe('There are no events');

        (document.querySelector('#mc-picker-trigger') as HTMLElement).click();
        (document.querySelectorAll('.mc-picker-month')[5] as HTMLElement).click();
        expect(findSelectedCell()?.dataset.utc).toBe(String(new Date(now.getFullYear(), 5, 1).getTime()));
    });

    test('today stays marked when another day is selected', () => {
        installWebviewApi();
        loadCalendarJsFresh();
        const today = findSelectedCell()!;
        const other = findGridCells().find((cell) => cell !== today)!;

        other.click();

        expect(findSelectedCell()).toBe(other);
        expect(document.querySelectorAll('.mc-today')).toHaveLength(1);
        expect(today.classList.contains('mc-today')).toBe(true);
    });

    test('day list: "All day" is shown only for days that the event fills', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday', timeFormat: '24h'});
        const cells = findGridCells().slice(10, 15);
        const at = (day: number, hours: number, minutes = 0) =>
            new Date(Number(cells[day].dataset.utc)).setHours(hours, minutes, 0, 0);
        const labels = (startUtc: number, endUtc?: number) => {
            sendPluginMessage(getOnMessageCb, {name: 'rangeEvents', events: [{id: 'n1', title: 'E', startUtc, endUtc}]});
            return cells.map((cell) => {
                cell.click();
                return document.querySelector('#mc-events-list .mc-time')?.textContent ?? '';
            });
        };

        expect(labels(at(1, 0), at(2, 0) - 1)).toEqual(['', 'All day', '', '', '']);
        expect(labels(at(1, 0), at(1, 23, 59))).toEqual(['', 'All day', '', '', '']);
        expect(labels(at(0, 0), at(4, 24) - 1)).toEqual(Array(5).fill('All day'));

        const [before, first, middle, last, after] = labels(at(1, 12), at(3, 15));
        expect([before, middle, after]).toEqual(['', 'All day', '']);
        expect(first).toMatch(/^12:00–/);
        expect(last).toMatch(/–15:00$/);

        expect(labels(at(1, 0), at(1, 23, 45))[1]).toMatch(/–23:45$/);
        expect(labels(at(1, 0))[1]).not.toBe('All day');
    });

    describe('keyboard', () => {
        const press = (key: string) => {
            const event = new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true});
            document.activeElement!.dispatchEvent(event);
            return event;
        };
        const selectedDate = () => {
            const d = new Date(Number(findSelectedCell()!.dataset.utc));
            return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
        };
        const start = (now: string) => {
            jest.setSystemTime(new Date(now));
            const api = installWebviewApi();
            loadCalendarJsFresh();
            sendPluginMessage(api.getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});
            return api;
        };

        test('arrows and Page keys move the selected day, also to other months, and keep the focus', () => {
            start('2026-01-31T12:00:00');
            expect(findGridCells().filter((cell) => cell.tabIndex === 0)).toEqual([findSelectedCell()]);
            findSelectedCell()!.focus();

            for (const [key, expected] of [
                ['ArrowRight', [2026, 2, 1]], ['ArrowLeft', [2026, 1, 31]], ['ArrowUp', [2026, 1, 24]], ['ArrowDown', [2026, 1, 31]],
                ['PageDown', [2026, 2, 28]], ['PageUp', [2026, 1, 28]], ['ArrowDown', [2026, 2, 4]], ['ArrowDown', [2026, 2, 11]],
            ] as const) {
                expect(press(key).defaultPrevented).toBe(true);
                expect(selectedDate()).toEqual(expected);
                expect(document.activeElement).toBe(findSelectedCell());
            }
            expect(document.querySelector('#mc-picker-trigger')?.textContent).toContain('February');
            expect(press('Tab').defaultPrevented).toBe(false);
        });

        test('Enter opens an event, and days announce their events', () => {
            const {postMessage, getOnMessageCb} = start('2026-01-15T12:00:00');
            const dayTs = Number(findSelectedCell()!.dataset.utc);
            sendPluginMessage(getOnMessageCb, {
                name: 'rangeEvents', events: [{id: 'n1', title: 'Event', startUtc: dayTs + 1, endUtc: dayTs + 2}],
            });
            expect(findSelectedCell()?.getAttribute('aria-label')).toMatch(/2026.*events: 1$/);

            (document.querySelector('.mc-event') as HTMLElement).focus();
            press('Enter');

            expect(postMessage).toHaveBeenCalledWith({name: 'openNote', id: 'n1'});
        });

        test('the month picker opens, closes with Escape, and selects a month', () => {
            start('2026-01-15T12:00:00');
            const trigger = () => document.querySelector('.mc-picker-button') as HTMLElement;
            trigger().focus();

            press('Enter');
            expect(trigger().getAttribute('aria-expanded')).toBe('true');
            press('Escape');
            expect(document.querySelector('.mc-picker-dropdown')).toBeNull();
            expect(document.activeElement).toBe(trigger());

            press(' ');
            (document.querySelectorAll('.mc-picker-month')[5] as HTMLElement).focus();
            press('Enter');
            expect(selectedDate()).toEqual([2026, 6, 1]);
            expect(document.activeElement).toBe(trigger());
        });

        test('a toolbar button keeps the focus after it redraws the month', () => {
            start('2026-01-15T12:00:00');
            const next = () => document.querySelector('button[title="Next month"]') as HTMLElement;
            next().focus();
            next().click();
            expect(document.activeElement).toBe(next());
        });
    });

    test('uiSettings: toggles debug UI visibility (mc-log)', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        const logBox = document.getElementById('mc-log') as HTMLElement;
        expect(logBox).toBeTruthy();

        // debug off
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', debug: false});
        expect(logBox.style.display).toBe('none');

        // debug on
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', debug: true});
        expect(logBox.style.display).toBe('');
    });

    test('importDone/importError: clears gridEvents and triggers refresh (new requestRangeEvents)', () => {
        const {getOnMessageCb, postMessage} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});


        const before = postMessage.mock.calls.filter(c => c[0]?.name === 'requestRangeEvents').length;

        sendPluginMessage(getOnMessageCb, {name: 'importDone', added: 1, updated: 0, skipped: 0, errors: 0});

        const after = postMessage.mock.calls.filter(c => c[0]?.name === 'requestRangeEvents').length;
        expect(after).toBeGreaterThan(before);
    });

    test('toolbar refresh button posts clearEventsCache', () => {
        const {getOnMessageCb, postMessage} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});

        const btn = document.querySelector('#mc-toolbar button[title="Refresh calendar"]') as HTMLElement;
        expect(btn).toBeTruthy();
        btn.click();

        const calls = postMessage.mock.calls.filter(c => c[0]?.name === 'clearEventsCache');
        expect(calls.length).toBe(1);
        expect(calls[0][0]).toEqual({name: 'clearEventsCache'});
    });

    test.each([undefined, 'Import failed'])('manual scheduled import shows loading until completion (error: %s)', (error) => {
        const {getOnMessageCb, postMessage} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            weekStart: 'sunday',
            scheduledIcsImportAvailable: true,
        });

        let btn = document.querySelector('#mc-toolbar button[title="Run scheduled ICS import now"]') as HTMLButtonElement;
        expect(btn).toBeTruthy();
        btn.click();

        expect(postMessage).toHaveBeenCalledWith({name: 'runScheduledIcsImport'});
        btn = document.querySelector('#mc-toolbar button[title="Run scheduled ICS import now"]') as HTMLButtonElement;
        expect(btn.disabled).toBe(true);
        const grid = document.getElementById('mc-grid')!;
        expect(grid.classList.contains('mc-importing')).toBe(true);
        expect(grid.querySelector('.mc-grid-loader .mc-grid-spinner')).not.toBeNull();

        // Intermediate refreshes must not hide the active import indicator.
        sendPluginMessage(getOnMessageCb, {name: 'redrawMonth'});
        sendPluginMessage(getOnMessageCb, {name: 'rangeEvents', events: []});
        expect(grid.classList.contains('mc-loading')).toBe(false);
        expect(grid.classList.contains('mc-importing')).toBe(true);

        sendPluginMessage(getOnMessageCb, {name: 'scheduledIcsImportFinished', error});
        expect(grid.classList.contains('mc-importing')).toBe(false);
        btn = document.querySelector('#mc-toolbar button[title="Run scheduled ICS import now"]') as HTMLButtonElement;
        expect(btn.disabled).toBe(false);
    });

    test('mobile toolbar does not show manual scheduled-import button', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            weekStart: 'sunday',
            scheduledIcsImportAvailable: false,
        });

        expect(document.querySelector('#mc-toolbar button[title="Run scheduled ICS import now"]')).toBeNull();
    });

    test('clicking a grid cell shows the loaded events of that day without a backend request', () => {
        const {postMessage, getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});

        const target = findGridCells()[5];
        const dayTs = Number(target.dataset.utc);
        sendPluginMessage(getOnMessageCb, {
            name: 'rangeEvents',
            events: [{id: 'n1', title: 'Clicked day event', startUtc: dayTs + 1, endUtc: dayTs + 2, tz: 'UTC'}],
        });
        postMessage.mockClear();

        findGridCells()[5].click();

        expect(postMessage).not.toHaveBeenCalled();
        expect(document.querySelector('#mc-events-list .mc-event')?.textContent).toContain('Clicked day event');
        expect(findSelectedCell()?.dataset.utc).toBe(target.dataset.utc);
    });

    test('renderDayEvents: when no events intersect day -> shows "There are no events"', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});


        const sel = findSelectedCell()!;
        const dayTs = Number(sel.dataset.utc);

        // rangeEvents, but the event does NOT cross day
        sendPluginMessage(getOnMessageCb, {
            name: 'rangeEvents',
            events: [{
                id: 'n1',
                title: 'Out',
                startUtc: dayTs - 10_000,
                endUtc: dayTs - 5_000,
                tz: 'UTC',
            }],
        });

        const empty = document.querySelector('#mc-events-list .mc-empty') as HTMLElement;
        expect(empty).toBeTruthy();
        expect(empty.textContent).toContain('There are no events');
    });

    test('DST boundary: next-day early event is not counted in previous local day list or badge', () => {
        const prevTz = process.env.TZ;
        process.env.TZ = 'America/Toronto';
        jest.setSystemTime(new Date('2025-03-09T12:00:00.000Z'));

        try {
            const {getOnMessageCb} = installWebviewApi();
            loadCalendarJsFresh();
            sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});

            const selected = findSelectedCell();
            expect(selected).toBeTruthy();

            const dayTs = Number(selected!.dataset.utc);
            const nextDayTs = new Date(2025, 2, 10).getTime();
            const nextDayEarlyStart = new Date(2025, 2, 10, 0, 30, 0, 0).getTime();
            const nextDayEarlyEnd = new Date(2025, 2, 10, 1, 0, 0, 0).getTime();

            sendPluginMessage(getOnMessageCb, {
                name: 'rangeEvents',
                events: [{
                    id: 'dst-next-day',
                    title: 'Next day after DST jump',
                    startUtc: nextDayEarlyStart,
                    endUtc: nextDayEarlyEnd,
                    tz: 'America/Toronto',
                }],
            });

            expect(dayTs).toBe(new Date(2025, 2, 9).getTime());

            const dayItems = document.querySelectorAll('#mc-events-list .mc-event');
            expect(dayItems.length).toBe(0);
            expect(document.querySelector('#mc-events-list .mc-empty')?.textContent).toContain('There are no events');

            const previousDayBadge = selected!.querySelector('.mc-count') as HTMLElement | null;
            expect(previousDayBadge).toBeNull();

            const nextDayCell = document.querySelector(`.mc-cell[data-utc="${nextDayTs}"]`) as HTMLElement | null;
            expect(nextDayCell).toBeTruthy();
            expect(nextDayCell!.querySelector('.mc-count')?.textContent).toBe('1');
        } finally {
            process.env.TZ = prevTz;
        }
    });

    test('clicking day event list item posts openNote with event id', () => {
        const {getOnMessageCb, postMessage} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});


        const sel = findSelectedCell()!;
        const dayTs = Number(sel.dataset.utc);

        sendPluginMessage(getOnMessageCb, {
            name: 'rangeEvents',
            events: [{
                id: 'note-123',
                title: 'Click me',
                startUtc: dayTs + 1_000,
                endUtc: dayTs + 2_000,
                tz: 'UTC',
            }],
        });

        const li = document.querySelector('#mc-events-list .mc-event') as HTMLElement;
        expect(li).toBeTruthy();
        li.click();

        const calls = postMessage.mock.calls.filter(c => c[0]?.name === 'openNote');
        expect(calls.length).toBeGreaterThanOrEqual(1);
        expect(calls[calls.length - 1][0]).toEqual({name: 'openNote', id: 'note-123'});
    });


    test('uiSettings: debug toggles mc-log visibility; log() writes only when debug=true', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();

        const logBox = document.getElementById('mc-log') as HTMLElement;
        expect(logBox).toBeTruthy();

        // default: hidden because debug undefined
        expect(logBox.style.display).toBe('none');

        // debug=false keeps hidden
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday', debug: false});
        expect(logBox.style.display).toBe('none');

        // debug=true shows
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday', debug: true});
        expect(logBox.style.display).toBe('');

        // Sending any message triggers internal log('onMessage: ...') when debug=true,
        // which should append into mc-log.
        sendPluginMessage(getOnMessageCb, {name: 'uiAck'});

        expect(logBox.textContent || '').toContain('onMessage:');
    });

    test('unwrapPluginMessage: message without name but with events[] is treated as rangeEvents', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});

        const sel = findSelectedCell()!;
        const dayTs = Number(sel.dataset.utc);

        // note: no "name" field, only "events"
        sendPluginMessage(getOnMessageCb, {
            events: [{
                id: 'n1',
                title: 'Implicit rangeEvents',
                startUtc: dayTs + 1_000,
                endUtc: dayTs + 2_000,
                tz: 'UTC',
            }],
        });

        const items = document.querySelectorAll('#mc-events-list .mc-event');
        expect(items.length).toBe(1);
        expect(items[0].textContent).toContain('Implicit rangeEvents');
    });

    test('weekStart=monday: grid head starts with Mon and ends with Sun; weekend head cells are Sat+Sun', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'monday'});

        const headCells = Array.from(document.querySelectorAll('#mc-grid .mc-grid-head .mc-grid-head-cell')) as HTMLElement[];
        const labels = headCells.map(c => (c.textContent || '').trim());
        expect(labels.length).toBe(7);
        expect(labels[0]).toBe('Mon');
        expect(labels[6]).toBe('Sun');

        const sat = headCells.find(c => c.textContent === 'Sat')!;
        const sun = headCells.find(c => c.textContent === 'Sun')!;
        expect(sat.classList.contains('mc-weekend')).toBe(true);
        expect(sun.classList.contains('mc-weekend')).toBe(true);
    });

    test('day list: event ending soon becomes mc-event-past after scheduled refresh', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday', dayEventsRefreshMinutes: 10}); // large fallback

        const now = Date.now();
        const endSoon = now + 5_000; // 5s from now

        sendPluginMessage(getOnMessageCb, {
            name: 'rangeEvents',
            events: [{
                id: 'n1',
                title: 'Soon past',
                startUtc: now - 10_000,
                endUtc: endSoon,
                tz: 'UTC',
            }],
        });

        let li = document.querySelector('#mc-events-list .mc-event') as HTMLElement;
        expect(li).toBeTruthy();
        expect(li.classList.contains('mc-event-past')).toBe(false);

        // scheduleDayEventsRefresh delay should be about (endSoon-now)+1000 => 6000ms (min 1000)
        jest.advanceTimersByTime(6_000);

        li = document.querySelector('#mc-events-list .mc-event') as HTMLElement;
        expect(li.classList.contains('mc-event-past')).toBe(true);
    });

    test('day list: completed todo event is dimmed and shows checked icon instead of alarm bell', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday', dayEventsRefreshMinutes: 10});

        const dayTs = Number(findSelectedCell()!.dataset.utc);
        sendPluginMessage(getOnMessageCb, {
            name: 'rangeEvents',
            events: [{
                id: 'n1',
                title: 'Completed future todo',
                startUtc: dayTs + 13 * 60 * 60 * 1000,
                endUtc: dayTs + 14 * 60 * 60 * 1000,
                tz: 'UTC',
                is_todo: 1,
                is_completed: 1,
                todo_completed: Date.now(),
                hasAlarms: true,
            }],
        });

        const li = document.querySelector('#mc-events-list .mc-event') as HTMLElement;
        expect(li).toBeTruthy();
        expect(li.classList.contains('mc-event-past')).toBe(true);
        expect(li.dataset.completed).toBe('1');
        expect(li.querySelector('.mc-completed-icon svg')).toBeTruthy();
        expect(li.querySelector('.mc-completed-icon')?.getAttribute('aria-label')).toBe('Completed todo');
        expect(li.querySelector('.mc-alarm-icon')).toBeNull();
    });

    test('visibilitychange: when document becomes hidden -> clears day refresh + timeline timers; when visible -> posts uiReady again (debounced)', () => {
        const {getOnMessageCb, postMessage} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});

        const sel = findSelectedCell()!;
        const dayTs = Number(sel.dataset.utc);

        // create one event so day list schedules timers
        sendPluginMessage(getOnMessageCb, {
            name: 'rangeEvents',
            events: [{
                id: 'n1',
                title: 'Timers',
                startUtc: dayTs + 1_000,
                endUtc: dayTs + 2_000,
                tz: 'UTC',
            }],
        });

        const clearSpy = jest.spyOn(global, 'clearTimeout');

        // make document hidden
        Object.defineProperty(document, 'hidden', {value: true, configurable: true});
        document.dispatchEvent(new Event('visibilitychange'));

        expect(clearSpy).toHaveBeenCalled();

        // visible again should send uiReady (debounced 50ms)
        Object.defineProperty(document, 'hidden', {value: false, configurable: true});
        document.dispatchEvent(new Event('visibilitychange'));

        jest.advanceTimersByTime(60);

        const uiReadyCalls = postMessage.mock.calls.filter(c => c[0]?.name === 'uiReady');
        expect(uiReadyCalls.length).toBeGreaterThanOrEqual(2); // initial + re-announce

        clearSpy.mockRestore();
    });

    test('ensureBackendReady: if webviewApi is injected later, uiReady is sent after polling', () => {
        // load without webviewApi
        jest.resetModules();
        setupDom();
        delete (window as any).webviewApi;

        // reset sticky globals used for cross-reload behavior
        delete (window as any).__mcBackendReady;
        delete (window as any).__mcUiReadySent;
        delete (window as any).__mcOnMessageRegistered;
        delete (window as any).__mcMsgDispatcherInstalled;
        delete (window as any).__mcMsgHandlers;

        require('../../src/ui/calendar.js');

        // inject after some time
        const postMessage = jest.fn();
        const onMessage = jest.fn();
        (window as any).webviewApi = {postMessage, onMessage};

        // poll interval is 100ms; allow a couple of ticks
        jest.advanceTimersByTime(250);

        expect(onMessage).toHaveBeenCalledTimes(1);
        expect(postMessage).toHaveBeenCalledWith({name: 'uiReady'});
    });

    test('mcRegisterOnMessage: multiple handlers are supported; handler errors are caught', () => {
        const {getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        const uiLogger = (window as any).__mcUiLogger;
        expect(uiLogger).toBeTruthy();
        errorSpy = jest.spyOn(uiLogger, 'error');
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});


        // add another handler manually through the global array
        (window as any).__mcMsgHandlers.push(() => {
            throw new Error('handler fail');
        });

        sendPluginMessage(getOnMessageCb, {name: 'uiAck'});

        expect(errorSpy).toHaveBeenCalledWith('handler error', expect.any(Error));
    });

    test('uiSettings: accepts dayEventsRefreshMinutes as string and schedules local refresh (mc-event-past)', () => {
        jest.useFakeTimers();
        const {getOnMessageCb} = installWebviewApi();

        // IMPORTANT: calendar.js computes selectedDayUtc at require-time using new Date()
        // so we must set system time BEFORE loadCalendarJsFresh().
        const dayStart = new Date(2025, 0, 15, 0, 0, 0, 0).getTime(); // local midnight
        const now = dayStart + 10_000; // 00:00:10 local
        jest.setSystemTime(new Date(now));

        loadCalendarJsFresh();

        // Refresh fallback = 1 min (as string); but the event ends earlier, so the timer will go to end-now (+1000)
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', dayEventsRefreshMinutes: "1"});

        // Event ends in 3 seconds from "now"
        const endUtc = now + 3_000;
        sendPluginMessage(getOnMessageCb, {
            name: 'rangeEvents',
            events: [
                {id: '1', title: 'Soon ends', startUtc: now - 5_000, endUtc, tz: 'UTC', color: '#000'}
            ],
        });

        // Before refresh: the event is not past
        const liBefore = document.querySelector('.mc-event') as HTMLElement;
        expect(liBefore).toBeTruthy();
        expect(liBefore.classList.contains('mc-event-past')).toBe(false);

        // Scroll the time so that scheduleDayEventsRefresh() works: (end-now)+1000 ≈ 4000
        jest.advanceTimersByTime(5_000);

        const liAfter = document.querySelector('.mc-event') as HTMLElement;
        expect(liAfter.classList.contains('mc-event-past')).toBe(true);

        (Date.now as any).mockRestore?.();
    });

    test('updateDayNowTimelineDot: positions shared now line within day and hides outside day', () => {
        loadCalendarJsFresh();
        const hooks = (window as any).__mcTest;
        expect(hooks).toBeTruthy();

        const ul = document.getElementById('mc-events-list') as HTMLElement;
        const dayStartUtc = Date.UTC(2025, 0, 15, 0, 0, 0, 0);
        ul.dataset.dayStartUtc = String(dayStartUtc);

        // Add shared line
        const line = document.createElement('div');
        line.className = 'mc-events-timeline-now-line';
        ul.appendChild(line);

        // now in middle of day
        jest.spyOn(Date, 'now').mockImplementation(() => dayStartUtc + (12 * 60 * 60 * 1000));
        hooks.updateDayNowTimelineDot();
        expect((line as HTMLElement).style.display).toBe('block');
        expect((line as HTMLElement).style.left).toBe('50%');

        // now outside day
        (Date.now as any).mockImplementation(() => dayStartUtc - 1000);
        hooks.updateDayNowTimelineDot();
        expect((line as HTMLElement).style.display).toBe('none');

        (Date.now as any).mockRestore?.();
    });

    test('day slicing uses half-open boundaries for midnight and instant events', () => {
        loadCalendarJsFresh();
        const hooks = (window as any).__mcTest;
        const dayStart = Date.UTC(2025, 0, 2);
        const nextDay = dayStart + 24 * 60 * 60 * 1000;

        expect(hooks.sliceEventForDay({startUtc: dayStart - 60_000, endUtc: dayStart}, dayStart)).toBeNull();
        expect(hooks.sliceEventForDay({startUtc: nextDay, endUtc: nextDay + 60_000}, dayStart)).toBeNull();
        expect(hooks.sliceEventForDay({startUtc: dayStart, endUtc: dayStart}, dayStart)).toEqual({
            startUtc: dayStart,
            endUtc: dayStart,
        });
    });

    test('calendar grid range ends at exclusive local midnight after 42 days', () => {
        loadCalendarJsFresh();
        const hooks = (window as any).__mcTest;
        const current = new Date(2025, 0, 15);
        const end = hooks.endOfCalendarGridLocal(current) as Date;

        expect(end.getHours()).toBe(0);
        expect(end.getMinutes()).toBe(0);
        expect(end.getSeconds()).toBe(0);
        expect(end.getMilliseconds()).toBe(0);
    });

    test('focus event does not trigger a full redraw', () => {
        const {postMessage, getOnMessageCb} = installWebviewApi();
        loadCalendarJsFresh();
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', weekStart: 'sunday'});

        // Clear initial calls
        postMessage.mockClear();

        // Simulate a focus event
        window.dispatchEvent(new Event('focus'));

        // Advance timers to catch any debounced redraws
        jest.advanceTimersByTime(100);

        // Assert that no new range request was made
        const calls = postMessage.mock.calls.filter(c => c[0]?.name === 'requestRangeEvents');
        expect(calls.length).toBe(0);
    });
});
