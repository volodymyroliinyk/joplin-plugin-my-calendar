/** @jest-environment jsdom */

// tests/ui/eventCreate.test.ts
//
// src/ui/eventCreate.js
//
// TZ=UTC npx jest tests/ui/eventCreate.test.ts --runInBand --no-cache;
//

export {};

function setupDom(hasRoot = true) {
    document.body.innerHTML = hasRoot ? '<div id="mc-event-form-root"></div>' : '<div></div>';
}

function resetMyCalendarUiGlobals() {
    delete (window as any).__mcMsgDispatcherInstalled;
    delete (window as any).__mcMsgHandlers;
    delete (window as any).__mcUiSettings;
    delete (window as any).__mcEventCreateLogger;
}

function installWebviewApi() {
    let onMessageCb: any = null;

    (window as any).webviewApi = {
        postMessage: jest.fn(),
        onMessage: jest.fn((cb: any) => {
            onMessageCb = cb;
        }),
    };

    return {
        postMessage: (window as any).webviewApi.postMessage as jest.Mock,
        getOnMessageCb: () => onMessageCb as ((msg: any) => void) | null,
    };
}

function sendPluginMessage(getOnMessageCb: any, msg: any) {
    const cb = getOnMessageCb();
    if (!cb) throw new Error('onMessage callback not installed');
    cb(msg);
}

function loadEventCreateFresh() {
    jest.resetModules();
    resetMyCalendarUiGlobals();
    require('../../src/ui/eventCreate.js');
}

function qs(sel: string) {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (!el) throw new Error(`Missing element: ${sel}`);
    return el;
}

describe('src/ui/eventCreate.js', () => {
    let logSpy: jest.SpyInstance;
    let errorSpy: jest.SpyInstance;

    beforeEach(() => {
        localStorage.clear();
        logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        delete (window as any).__mcMsgHandlers;
        delete (window as any).__mcMsgDispatcherInstalled;
        delete (window as any).webviewApi;
    });

    afterEach(() => {
        logSpy.mockRestore();
        errorSpy.mockRestore();
        delete (window as any).webviewApi;
    });

    test('no root -> does nothing', () => {
        setupDom(false);
        const {postMessage} = installWebviewApi();

        loadEventCreateFresh();

        expect(postMessage).not.toHaveBeenCalled();
    });

    test('renders event form and asks for folders on init', () => {
        setupDom(true);
        const {postMessage} = installWebviewApi();

        loadEventCreateFresh();

        expect(document.querySelector('#mc-event-create-form')).toBeTruthy();
        expect(document.querySelector('#mc-event-target-folder')).toBeTruthy();
        expect(document.querySelector('#mc-event-tags')).toBeTruthy();
        expect(document.querySelectorAll('input[type="date"]').length).toBeGreaterThanOrEqual(2);
        expect(document.querySelectorAll('select').length).toBeGreaterThanOrEqual(3);
        expect(document.querySelector('textarea')).toBeTruthy();
        expect(document.querySelectorAll('fieldset')).toHaveLength(4);
        expect(document.querySelectorAll('fieldset > legend')).toHaveLength(4);
        expect((qs('#mc-event-title') as HTMLInputElement).required).toBe(true);
        expect(document.querySelector('label[for="mc-event-title"]')).toBeTruthy();
        expect(qs('#mc-event-form-status').getAttribute('aria-live')).toBe('polite');
        expect(postMessage).toHaveBeenCalledWith({name: 'uiReady'});
        expect(postMessage).toHaveBeenCalledWith({name: 'requestFolders'});
        expect(postMessage).toHaveBeenCalledWith({name: 'requestTags'});
    });

    test('timezone select has an empty first option and auto-selects device timezone', () => {
        setupDom(true);
        installWebviewApi();

        loadEventCreateFresh();

        const select = qs('#mc-event-timezone') as HTMLSelectElement;
        const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';

        expect(select.options[0].value).toBe('');
        expect(select.options[0].textContent).toBe('');
        expect(Array.from(select.options).some((option) => option.value === deviceTz)).toBe(true);
        expect(select.value).toBe(deviceTz);
    });

    test('populates folders, restores desired notebook, and persists selection', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();
        localStorage.setItem('mycalendar.eventTargetFolderId', 'b');

        loadEventCreateFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [
                {id: 'a', title: 'A', depth: 0},
                {id: 'b', title: 'B', depth: 0},
                {id: 'c', title: 'Child', depth: 2},
            ],
        });

        const sel = qs('#mc-event-target-folder') as HTMLSelectElement;
        expect(sel.value).toBe('b');
        expect(Array.from(sel.options).find(o => o.value === 'c')?.textContent).toContain('- - Child');

        sel.value = 'a';
        sel.dispatchEvent(new Event('change'));
        expect(localStorage.getItem('mycalendar.eventTargetFolderId')).toBe('a');
    });

    test('selects and filters tags through the custom picker', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        loadEventCreateFresh();
        sendPluginMessage(getOnMessageCb, {
            name: 'tags',
            tags: [
                {id: 'tag-a', title: 'Alpha'},
                {id: 'tag-b', title: 'Beta'},
            ],
        });

        (qs('.mc-event-tags-toggle') as HTMLButtonElement).click();
        const search = qs('.mc-event-tags-search') as HTMLInputElement;
        search.value = 'bet';
        search.dispatchEvent(new Event('input'));

        const options = document.querySelectorAll('.mc-event-tag-option');
        expect(options).toHaveLength(1);
        expect(options[0].textContent).toContain('Beta');

        (options[0].querySelector('input') as HTMLInputElement).click();
        expect(Array.from((qs('#mc-event-tags') as HTMLSelectElement).selectedOptions).map(option => option.value)).toEqual(['tag-b']);
        expect(document.querySelector('.mc-event-tag-badge')?.textContent).toContain('Beta');
    });

    test('loads tag results in pages and resets pagination when searching', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();
        loadEventCreateFresh();
        const tags = Array.from({length: 319}, (_, index) => ({id: `tag-${index}`, title: `Tag ${index}`}));
        sendPluginMessage(getOnMessageCb, {name: 'tags', tags});

        expect(document.querySelectorAll('.mc-event-tag-option')).toHaveLength(0);
        (qs('.mc-event-tags-toggle') as HTMLButtonElement).click();
        expect(document.querySelectorAll('.mc-event-tag-option')).toHaveLength(100);
        expect(document.querySelector('.mc-event-tags-limit')?.textContent).toContain('100 of 319');

        (qs('.mc-event-tags-load-more') as HTMLButtonElement).click();
        expect(document.querySelectorAll('.mc-event-tag-option')).toHaveLength(200);
        expect(document.querySelector('.mc-event-tags-limit')?.textContent).toContain('200 of 319');
        expect(qs('.mc-event-tags-load-more').textContent).toBe('Load 100 more');
        expect((qs('#mc-event-tags-dropdown') as HTMLElement).hidden).toBe(false);

        (qs('.mc-event-tags-load-more') as HTMLButtonElement).click();
        expect(document.querySelectorAll('.mc-event-tag-option')).toHaveLength(300);
        expect(qs('.mc-event-tags-load-more').textContent).toBe('Load 19 more');

        (qs('.mc-event-tags-load-more') as HTMLButtonElement).click();
        expect(document.querySelectorAll('.mc-event-tag-option')).toHaveLength(319);
        expect(document.querySelector('.mc-event-tags-load-more')).toBeNull();

        const search = qs('.mc-event-tags-search') as HTMLInputElement;
        search.value = 'Tag 318';
        search.dispatchEvent(new Event('input'));
        expect(document.querySelectorAll('.mc-event-tag-option')).toHaveLength(1);
        expect(document.querySelector('.mc-event-tag-option')?.textContent).toContain('Tag 318');
    });

    test('submits calendarEventCreate payload', () => {
        setupDom(true);
        const {postMessage, getOnMessageCb} = installWebviewApi();

        loadEventCreateFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [{id: 'folder1', title: 'Events', depth: 0}],
        });
        sendPluginMessage(getOnMessageCb, {
            name: 'tags',
            tags: [
                {id: 'tag-work', title: 'Work'},
                {id: 'tag-important', title: 'Important'},
            ],
        });

        const tagSelect = qs('#mc-event-tags') as HTMLSelectElement;
        tagSelect.options[0].selected = true;
        tagSelect.options[1].selected = true;
        tagSelect.dispatchEvent(new Event('change'));

        const form = qs('#mc-event-create-form') as HTMLFormElement;
        const textInputs = Array.from(form.querySelectorAll('input[type="text"]')) as HTMLInputElement[];
        textInputs[0].value = 'Planning';

        form.dispatchEvent(new Event('submit', {cancelable: true}));

        const call = postMessage.mock.calls.find(c => c[0]?.name === 'calendarEventCreate')?.[0];
        expect(call).toBeTruthy();
        expect(call.payload).toMatchObject({
            targetFolderId: 'folder1',
            title: 'Planning',
            repeat: 'none',
            all_day: false,
            tagIds: ['tag-work', 'tag-important'],
        });
        expect(call.payload.start).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    });

    test('blocks invalid submit, announces the error, and focuses title', () => {
        setupDom(true);
        const {postMessage, getOnMessageCb} = installWebviewApi();

        loadEventCreateFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [{id: 'folder1', title: 'Events', depth: 0}],
        });

        const form = qs('#mc-event-create-form') as HTMLFormElement;
        form.dispatchEvent(new Event('submit', {cancelable: true}));

        const createCalls = postMessage.mock.calls.filter(c => c[0]?.name === 'calendarEventCreate');
        expect(createCalls).toHaveLength(0);
        expect(qs('#mc-event-form-status').textContent).toContain('Title is required');
        expect(qs('#mc-event-title').getAttribute('aria-invalid')).toBe('true');
        expect(document.activeElement).toBe(qs('#mc-event-title'));
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('[MyCalendar Event] Title is required.'));
        expect(postMessage).toHaveBeenCalledWith({name: 'calendarEventValidationFailed'});
    });

    test('validates weekly recurrence and renders a field-level accessible error', () => {
        setupDom(true);
        const {postMessage, getOnMessageCb} = installWebviewApi();
        loadEventCreateFresh();
        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [{id: 'folder1', title: 'Events', depth: 0}],
        });

        (qs('#mc-event-title') as HTMLInputElement).value = 'Weekly planning';
        const repeat = qs('#mc-event-repeat') as HTMLSelectElement;
        repeat.value = 'weekly';
        repeat.dispatchEvent(new Event('change'));
        document.querySelectorAll<HTMLInputElement>('.mc-event-weekdays input').forEach((input) => {
            input.checked = false;
        });
        (qs('#mc-event-create-form') as HTMLFormElement).dispatchEvent(new Event('submit', {cancelable: true}));

        expect(postMessage.mock.calls.filter((call) => call[0]?.name === 'calendarEventCreate')).toHaveLength(0);
        expect(qs('#mc-event-weekday-mo').getAttribute('aria-invalid')).toBe('true');
        expect(qs('#mc-event-weekday-mo-error').textContent).toContain('Select at least one weekday');
        expect((qs('#mc-event-weekday-mo-error') as HTMLElement).hidden).toBe(false);
    });

    test('correlates create responses and maps backend errors to their field', () => {
        setupDom(true);
        const {postMessage, getOnMessageCb} = installWebviewApi();
        loadEventCreateFresh();
        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [{id: 'folder1', title: 'Events', depth: 0}],
        });
        (qs('#mc-event-title') as HTMLInputElement).value = 'Planning';
        (qs('#mc-event-create-form') as HTMLFormElement).dispatchEvent(new Event('submit', {cancelable: true}));
        const request = postMessage.mock.calls.find((call) => call[0]?.name === 'calendarEventCreate')?.[0];

        sendPluginMessage(getOnMessageCb, {
            name: 'calendarEventCreateError',
            requestId: request.requestId,
            field: 'endDate',
            code: 'end_before_start',
            error: 'End date/time must not be before start',
        });

        expect(qs('#mc-event-end-date').getAttribute('aria-invalid')).toBe('true');
        expect(qs('#mc-event-end-date-error').textContent).toContain('must not be before start');
        expect(document.activeElement).toBe(qs('#mc-event-end-date'));
    });

    test('recovers from an unconfirmed create request without automatically retrying', () => {
        jest.useFakeTimers();
        try {
            setupDom(true);
            const {postMessage, getOnMessageCb} = installWebviewApi();
            loadEventCreateFresh();
            sendPluginMessage(getOnMessageCb, {
                name: 'folders',
                folders: [{id: 'folder1', title: 'Events', depth: 0}],
            });
            (qs('#mc-event-title') as HTMLInputElement).value = 'Planning';
            const form = qs('#mc-event-create-form') as HTMLFormElement;
            form.dispatchEvent(new Event('submit', {cancelable: true}));

            jest.advanceTimersByTime(30000);

            expect(form.getAttribute('aria-busy')).toBe('false');
            expect(qs('#mc-event-form-status').textContent).toContain('did not confirm event creation');
            expect(postMessage).toHaveBeenCalledWith({name: 'calendarEventCreateTimeout'});
            expect(postMessage.mock.calls.filter((call) => call[0]?.name === 'calendarEventCreate')).toHaveLength(1);
        } finally {
            jest.useRealTimers();
        }
    });

    test('announces backend success and error messages inline', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        loadEventCreateFresh();

        sendPluginMessage(getOnMessageCb, {name: 'calendarEventCreateDone', title: 'Planning'});
        expect(qs('#mc-event-form-status').textContent).toContain('Event note created: Planning');
        expect(qs('#mc-event-form-status').dataset.kind).toBe('success');
        expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('[MyCalendar Event] Event note created: Planning'));

        sendPluginMessage(getOnMessageCb, {
            name: 'calendarEventCreateDone',
            title: 'Planning with tags',
            warnings: [{code: 'tag_attachment_failed', tagId: 'tag-b', message: 'denied'}],
        });
        expect(qs('#mc-event-form-status').textContent).toContain('Event note created: Planning with tags. 1 tag could not be attached.');
        expect(qs('#mc-event-form-status').dataset.kind).toBe('warning');

        sendPluginMessage(getOnMessageCb, {name: 'calendarEventCreateError', error: 'bad date'});
        expect(qs('#mc-event-form-status').textContent).toContain('bad date');
        expect(qs('#mc-event-form-status').dataset.kind).toBe('error');
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('[MyCalendar Event] bad date'));
    });

    test('time picker labels follow uiSettings timeFormat while payload remains normalized', () => {
        setupDom(true);
        const {postMessage, getOnMessageCb} = installWebviewApi();

        loadEventCreateFresh();

        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', timeFormat: '12h'});
        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [{id: 'folder1', title: 'Events', depth: 0}],
        });

        const startTimeSelect = Array.from(document.querySelectorAll('select'))
            .find((select) => Array.from(select.options).some((option) => option.value === '13:00')) as HTMLSelectElement;
        expect(startTimeSelect).toBeTruthy();
        expect(Array.from(startTimeSelect.options).find((option) => option.value === '13:00')?.textContent).toBe('1:00 PM');

        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', timeFormat: '24h'});
        expect(Array.from(startTimeSelect.options).find((option) => option.value === '13:00')?.textContent).toBe('13:00');

        const form = qs('#mc-event-create-form') as HTMLFormElement;
        const titleInput = form.querySelector('input[type="text"]') as HTMLInputElement;
        const dateInputs = Array.from(form.querySelectorAll('input[type="date"]')) as HTMLInputElement[];
        const timeSelects = Array.from(form.querySelectorAll('select'))
            .filter((select) => Array.from(select.options).some((option) => option.value === '13:00')) as HTMLSelectElement[];
        titleInput.value = 'Planning';
        dateInputs[0].value = '2026-06-16';
        dateInputs[1].value = '2026-06-16';
        timeSelects[0].value = '13:00';
        timeSelects[1].value = '14:00';

        form.dispatchEvent(new Event('submit', {cancelable: true}));

        const call = postMessage.mock.calls.find(c => c[0]?.name === 'calendarEventCreate')?.[0];
        expect(call).toBeTruthy();
        expect(call.payload.start).toBe('2026-06-16 13:00');
        expect(call.payload.end).toBe('2026-06-16 14:00');
    });

    test('uiSettings updates default color picker', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        loadEventCreateFresh();

        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', debug: false, defaultEventColor: '#99ff66'});

        const picker = qs('input[type="color"]') as HTMLInputElement;
        expect(picker.value.toLowerCase()).toBe('#99ff66');
    });

    test('uiSettings uses light and dark default colors based on Joplin background color', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        document.documentElement.style.setProperty('--joplin-background-color', '#ffffff');
        loadEventCreateFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            defaultEventColorLight: '#007c7c',
            defaultEventColorDark: '#00e5e5',
        });

        const picker = qs('input[type="color"]') as HTMLInputElement;
        expect(picker.value.toLowerCase()).toBe('#007c7c');
        expect(qs('#mc-event-create-form').classList.contains('mc-dark-theme')).toBe(false);

        document.documentElement.style.setProperty('--joplin-background-color', '#101010');
        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            defaultEventColorLight: '#007c7c',
            defaultEventColorDark: '#00e5e5',
        });

        expect(picker.value.toLowerCase()).toBe('#00e5e5');
        expect(qs('#mc-event-create-form').classList.contains('mc-dark-theme')).toBe(true);
    });

    test('uiSettings keeps the color chosen by the user until the form is reset', () => {
        setupDom(true);
        const {postMessage, getOnMessageCb} = installWebviewApi();
        loadEventCreateFresh();
        const settings = (color: string) => sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings', defaultEventColor: color, defaultEventColorLight: color, defaultEventColorDark: color,
        });
        settings('#111111');
        sendPluginMessage(getOnMessageCb, {name: 'folders', folders: [{id: 'folder1', title: 'Events', depth: 0}]});
        const picker = qs('#mc-event-color') as HTMLInputElement;
        picker.value = '#abcdef';
        picker.dispatchEvent(new Event('input', {bubbles: true}));

        settings('#222222');
        expect(picker.value).toBe('#abcdef');

        (qs('#mc-event-title') as HTMLInputElement).value = 'Planning';
        qs('#mc-event-create-form').dispatchEvent(new Event('submit', {cancelable: true}));
        const request = postMessage.mock.calls.find((c) => c[0]?.name === 'calendarEventCreate')?.[0];
        expect(request.payload.color).toBe('#abcdef');

        sendPluginMessage(getOnMessageCb, {name: 'calendarEventCreateDone', requestId: request.requestId, title: 'Planning'});
        expect(picker.value).toBe('#222222');
        settings('#333333');
        expect(picker.value).toBe('#333333');
    });

    describe('suggested date and time', () => {
        const values = () => ['start-date', 'start-time', 'end-date', 'end-time']
            .map((id) => (qs(`#mc-event-${id}`) as HTMLInputElement).value);
        const openAt = (now: string) => {
            jest.useFakeTimers().setSystemTime(new Date(now));
            setupDom(true);
            installWebviewApi();
            loadEventCreateFresh();
        };
        afterEach(() => jest.useRealTimers());

        test.each([
            ['2026-06-16T12:24:30', ['2026-06-16', '12:30', '2026-06-16', '13:30']],
            ['2026-06-16T12:45:10', ['2026-06-16', '12:45', '2026-06-16', '13:45']],
            ['2026-06-16T22:50:00', ['2026-06-16', '23:00', '2026-06-17', '00:00']],
            ['2026-06-16T23:50:00', ['2026-06-17', '00:00', '2026-06-17', '01:00']],
        ])('at %s the form suggests one hour from the next quarter', (now, expected) => {
            openAt(now);
            expect(values()).toEqual(expected);
        });

        const selectDay = (year: number, month: number, day: number) => document.dispatchEvent(
            new CustomEvent('mycalendar:daySelected', {detail: {year, month, day}}),
        );
        const change = (id: string, value: string) => {
            (qs(`#mc-event-${id}`) as HTMLInputElement).value = value;
            qs(`#mc-event-${id}`).dispatchEvent(new Event('change', {bubbles: true}));
        };

        test('the day selected in the calendar is used, also after a reset', () => {
            openAt('2026-06-16T23:50:00');

            selectDay(2026, 7, 5);
            expect(values()).toEqual(['2026-07-05', '00:00', '2026-07-05', '01:00']);

            change('start-date', '2026-08-01');
            qs('#mc-event-create-form').dispatchEvent(new Event('reset', {cancelable: true}));
            expect(values()).toEqual(['2026-07-05', '00:00', '2026-07-05', '01:00']);

            // Today is over in ten minutes, so the next quarter is already tomorrow.
            selectDay(2026, 6, 16);
            expect(values()).toEqual(['2026-06-17', '00:00', '2026-06-17', '01:00']);
        });

        test.each([['start-date', '2026-06-20'], ['end-time', '18:00']])('a %s set by the user is not replaced', (id, value) => {
            openAt('2026-06-16T12:00:00');
            change(id, value);
            const before = values();

            selectDay(2026, 7, 5);

            expect(values()).toEqual(before);
        });

        test('the end moves with the start and keeps the duration', () => {
            openAt('2026-06-16T12:00:00');
            change('end-time', '14:30');

            change('start-date', '2026-06-20');
            expect(values()).toEqual(['2026-06-20', '12:00', '2026-06-20', '14:30']);
            change('start-time', '22:00');
            expect(values()).toEqual(['2026-06-20', '22:00', '2026-06-21', '00:30']);

            change('start-date', '');
            change('start-date', '2026-06-22');
            expect(values()).toEqual(['2026-06-22', '22:00', '2026-06-23', '00:30']);
        });

        describe('repeat fields', () => {
            const setRepeat = (value: string) => change('repeat', value);
            const checkedDays = () => Array.from(document.querySelectorAll<HTMLInputElement>('.mc-event-weekdays input'))
                .filter((input) => input.checked).map((input) => input.value);
            const monthDay = () => qs('#mc-event-month-day') as HTMLInputElement;
            const shown = () => ({
                weekdays: !(qs('.mc-event-weekdays') as HTMLElement).hidden,
                monthDay: !(monthDay().closest('label') as HTMLElement).hidden,
            });

            test.each([
                ['daily', {weekdays: false, monthDay: false}],
                ['weekly', {weekdays: true, monthDay: false}],
                ['monthly', {weekdays: false, monthDay: true}],
                ['yearly', {weekdays: false, monthDay: false}],
            ])('%s shows only its own fields', (repeat, expected) => {
                openAt('2026-06-16T12:00:00');
                setRepeat(repeat);
                expect(shown()).toEqual(expected);
            });

            test('the repeat days follow the start date until the user changes them', () => {
                openAt('2026-06-16T12:00:00');
                expect([checkedDays(), monthDay().value]).toEqual([['TU'], '16']);

                change('start-date', '2026-06-21');
                expect([checkedDays(), monthDay().value]).toEqual([['SU'], '21']);

                const friday = qs('#mc-event-weekday-fr') as HTMLInputElement;
                friday.checked = true;
                friday.dispatchEvent(new Event('change', {bubbles: true}));
                monthDay().value = '5';
                monthDay().dispatchEvent(new Event('input', {bubbles: true}));
                change('start-date', '2026-06-22');
                expect([checkedDays(), monthDay().value]).toEqual([['FR', 'SU'], '5']);

                qs('#mc-event-create-form').dispatchEvent(new Event('reset', {cancelable: true}));
                expect([checkedDays(), monthDay().value]).toEqual([['TU'], '16']);
            });
        });
    });
});
