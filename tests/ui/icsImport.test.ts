/** @jest-environment jsdom */

// tests/ui/icsImport.test.ts
//
// src/ui/icsImport.js
//
// TZ=UTC npx jest tests/ui/icsImport.test.ts --runInBand --no-cache;
//

export {};

function setupDom(hasRoot = true) {
    document.body.innerHTML = hasRoot ? `<div id="ics-root"></div>` : `<div></div>`;
}


function resetMyCalendarUiGlobals() {
    // These globals are used by src/ui/icsImport.js to avoid installing multiple dispatchers.
    // In Jest, window persists across tests, so we must reset them.
    delete (window as any).__mcMsgDispatcherInstalled;
    delete (window as any).__mcMsgHandlers;
    delete (window as any).__mcUiSettings;
    delete (window as any).__mcImportLogger;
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

function loadIcsImportFresh() {
    jest.resetModules();
    resetMyCalendarUiGlobals();
    require('../../src/ui/icsImport.js');
}

function qs(sel: string) {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (!el) throw new Error(`Missing element: ${sel}`);
    return el;
}

function expectConsoleLogContains(spy: jest.SpyInstance, needle: string) {
    const hit = spy.mock.calls.some((c: any[]) => typeof c?.[0] === 'string' && c[0].includes(needle));
    expect(hit).toBe(true);
}

function expectConsoleErrorContains(spy: jest.SpyInstance, needle: string) {
    const hit = spy.mock.calls.some((c: any[]) => typeof c?.[0] === 'string' && c[0].includes(needle));
    expect(hit).toBe(true);
}

function loadIcsImportKeepGlobals() {
    jest.resetModules();
    require('../../src/ui/icsImport.js');
}


describe('src/ui/icsImport.js', () => {
    let logSpy: jest.SpyInstance;
    let warnSpy: jest.SpyInstance;
    let errorSpy: jest.SpyInstance;

    beforeEach(() => {
        localStorage.clear();

        logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

        delete (window as any).__mcMsgHandlers;
        delete (window as any).__mcMsgDispatcherInstalled;
        delete (window as any).webviewApi;
    });

    afterEach(() => {
        logSpy.mockRestore();
        warnSpy.mockRestore();
        errorSpy.mockRestore();
        delete (window as any).webviewApi;
    });

    test('renders UI and asks for folders on init', () => {
        setupDom(true);
        const {postMessage} = installWebviewApi();

        loadIcsImportFresh();

        // basic elements exist
        expect(document.querySelector('#mc-target-folder')).toBeTruthy();
        expect(document.querySelector('#ics-file')).toBeTruthy();
        expect(document.querySelector('button.mc-setting-btn')).toBeTruthy();

        // Options:
        // preserve local color checkbox (first label input[type=checkbox])
        expect(document.querySelectorAll('input[type="checkbox"]').length).toBeGreaterThanOrEqual(2);
        expect(document.querySelector('input[type="color"]')).toBeTruthy();

        // requestFolders called once at init
        expect(postMessage).toHaveBeenCalledWith({name: 'uiReady'});
        expect(postMessage).toHaveBeenCalledWith({name: 'requestFolders'});
    });

    test('custom file picker shows and updates the selected file name', () => {
        setupDom(true);
        installWebviewApi();
        loadIcsImportFresh();

        const fileInput = qs('#ics-file') as HTMLInputElement;
        const pickerButton = qs('.mc-import-file-picker-btn') as HTMLButtonElement;
        const fileName = qs('.mc-import-file-name');

        expect(pickerButton.textContent).toBe('Choose…');
        expect(fileName.textContent).toBe('No file selected');
        expect(fileName.title).toBe('No file selected');

        const fileObj: any = {name: 'very-long-calendar-export.ics', size: 12};
        Object.defineProperty(fileInput, 'files', {value: [fileObj], configurable: true});
        fileInput.dispatchEvent(new Event('change'));

        expect(pickerButton.textContent).toBe('Change…');
        expect(fileName.textContent).toBe('very-long-calendar-export.ics');
        expect(fileName.title).toBe('very-long-calendar-export.ics');
    });

    test('renders safe ICS export link buttons above Debug log and blocks javascript: URLs', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        loadIcsImportFresh();

        // Send safe links
        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            debug: true,
            icsExportLinks: [
                {title: 'Google Calendar', url: 'https://calendar.google.com/calendar/u/1/r/settings/export'},
                {title: 'Work', url: 'https://example.test/work/export'},
            ],
        });

        const linkBox = document.querySelector('#mc-ics-export-link') as HTMLElement;
        expect(linkBox).toBeTruthy();

        const btns = Array.from(linkBox.querySelectorAll('a')) as HTMLAnchorElement[];
        expect(btns.length).toBe(2);

        expect(btns[0].href).toBe('https://calendar.google.com/calendar/u/1/r/settings/export');
        expect(btns[0].textContent).toBe('Google Calendar');
        expect(btns[0].rel).toContain('noopener');

        expect(btns[1].href).toBe('https://example.test/work/export');
        expect(btns[1].textContent).toBe('Work');

        // Link box should be before Debug log header
        const debugHeader = Array.from(document.querySelectorAll('div')).find(
            d => (d.textContent || '').trim() === 'Debug log',
        ) as HTMLElement;
        expect(debugHeader).toBeTruthy();
        expect(linkBox.compareDocumentPosition(debugHeader) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        // Now send an unsafe URL - it should not render
        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            debug: true,
            icsExportLinks: [{title: 'Bad', url: 'javascript:alert(1)'}],
        });

        const linkBox2 = document.querySelector('#mc-ics-export-link') as HTMLElement;
        const a2 = linkBox2 ? (linkBox2.querySelector('a') as HTMLAnchorElement) : null;
        expect(a2).toBeNull();
    });

    test('no root (#ics-root missing) -> does nothing (no postMessage)', () => {
        setupDom(false);
        const {postMessage} = installWebviewApi();

        loadIcsImportFresh();

        expect(postMessage).not.toHaveBeenCalled();
    });

    test('init renders UI and posts requestFolders once', () => {
        setupDom(true);
        const {postMessage} = installWebviewApi();

        loadIcsImportFresh();

        // basic elements exist
        expect(document.querySelector('#mc-target-folder')).toBeTruthy();
        expect(document.querySelector('#ics-file')).toBeTruthy();
        expect(document.querySelector('button.mc-setting-btn')).toBeTruthy();

        // Options:
        // preserve local color checkbox (first label input[type=checkbox])
        expect(document.querySelectorAll('input[type="checkbox"]').length).toBeGreaterThanOrEqual(2);
        expect(document.querySelector('input[type="color"]')).toBeTruthy();

        // requestFolders called once at init
        expect(postMessage).toHaveBeenCalledWith({name: 'requestFolders'});
    });

    test('Reload button posts requestFolders', () => {
        setupDom(true);
        const {postMessage} = installWebviewApi();
        loadIcsImportFresh();

        const reloadBtn = Array.from(document.querySelectorAll('button'))
            .find(b => (b.textContent || '').trim() === 'Reload') as HTMLButtonElement;

        expect(reloadBtn).toBeTruthy();
        reloadBtn.click();

        // init requestFolders + reload requestFolders
        const calls = postMessage.mock.calls.filter(c => c[0]?.name === 'requestFolders');
        expect(calls.length).toBe(2);
    });

    test('populateFolders: adds placeholder, formats depth prefix, restores desired selection', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        // set desired folder id
        localStorage.setItem('mycalendar.targetFolderId', 'b');

        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [
                {id: 'a', title: 'A', parent_id: null, depth: 0},
                {id: 'b', title: 'B', parent_id: null, depth: 0},
                {id: 'c', title: 'Child', parent_id: 'a', depth: 2},
            ],
        });

        const sel = qs('#mc-target-folder') as HTMLSelectElement;

        // placeholder exists and disabled
        expect(sel.options[0].value).toBe('');
        expect(sel.options[0].disabled).toBe(true);

        // depth prefix for child: "- - " (depth=2)
        const childOpt = Array.from(sel.options).find(o => o.value === 'c')!;
        expect(childOpt.textContent).toContain('- - ');
        expect(childOpt.textContent).toContain('Child');

        // restored selection
        expect(sel.value).toBe('b');
    });

    test('populateFolders: when desired missing, selects first real folder', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        localStorage.setItem('mycalendar.targetFolderId', 'missing');

        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [
                {id: 'x', title: 'X', depth: 0},
                {id: 'y', title: 'Y', depth: 0},
            ],
        });

        const sel = qs('#mc-target-folder') as HTMLSelectElement;
        expect(sel.value).toBe('x');
    });

    test('folder selection change writes localStorage', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();
        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [
                {id: 'x', title: 'X', depth: 0},
                {id: 'y', title: 'Y', depth: 0},
            ],
        });

        const sel = qs('#mc-target-folder') as HTMLSelectElement;
        sel.value = 'y';
        sel.dispatchEvent(new Event('change'));

        expect(localStorage.getItem('mycalendar.targetFolderId')).toBe('y');
    });

    test('preserve local color default ON; localStorage "0" makes it OFF and toggling persists', () => {
        setupDom(true);
        installWebviewApi();

        // force OFF
        localStorage.setItem('mycalendar_preserve_local_color', '0');

        loadIcsImportFresh();

        const checkboxes = Array.from(document.querySelectorAll('input[type="checkbox"]')) as HTMLInputElement[];
        const preserve = checkboxes[0]; // first checkbox in Options

        expect(preserve.checked).toBe(false);

        preserve.click(); // toggles to true
        expect(localStorage.getItem('mycalendar_preserve_local_color')).toBe('1');

        preserve.click(); // back to false
        expect(localStorage.getItem('mycalendar_preserve_local_color')).toBe('0');
    });

    test('manual import fallback color: restore enabled/value from localStorage; checkbox toggles picker disabled and persists', () => {
        setupDom(true);
        installWebviewApi();

        localStorage.setItem('mycalendar_manual_import_color_enabled', '1');
        localStorage.setItem('mycalendar_manual_import_color_value', '#AABBCC');

        loadIcsImportFresh();

        const checkboxes = Array.from(document.querySelectorAll('input[type="checkbox"]')) as HTMLInputElement[];
        const enabled = checkboxes[1]; // second checkbox
        const picker = qs('input[type="color"]') as HTMLInputElement;

        expect(enabled.checked).toBe(true);
        expect(picker.disabled).toBe(false);
        expect(picker.value.toLowerCase()).toBe('#aabbcc');

        // disable
        enabled.click();
        expect(localStorage.getItem('mycalendar_manual_import_color_enabled')).toBe('0');
        expect(picker.disabled).toBe(true);

        // enable back
        enabled.click();
        expect(localStorage.getItem('mycalendar_manual_import_color_enabled')).toBe('1');
        expect(picker.disabled).toBe(false);
    });

    test('color picker change persists lowercase value', () => {
        setupDom(true);
        installWebviewApi();

        loadIcsImportFresh();

        const picker = qs('input[type="color"]') as HTMLInputElement;
        picker.value = '#AABBCC';
        picker.dispatchEvent(new Event('change'));

        expect(localStorage.getItem('mycalendar_manual_import_color_value')).toBe('#aabbcc');
    });

    test('Import button: no file selected -> logs "No file selected." and does not post message', async () => {
        setupDom(true);
        const {postMessage} = installWebviewApi();
        loadIcsImportFresh();

        const importBtn = Array.from(document.querySelectorAll('button'))
            .find(b => (b.textContent || '').trim() === 'Import') as HTMLButtonElement;

        expect(importBtn).toBeTruthy();
        importBtn.click();

        // no extra postMessage(icsImport)
        const importCalls = postMessage.mock.calls.filter(c => c[0]?.name === 'icsImport');
        expect(importCalls.length).toBe(0);

        expectConsoleLogContains(logSpy, 'No file selected.');
    });

    test('Import button: refuses a file above the size limit', () => {
        setupDom(true);
        const {postMessage, getOnMessageCb} = installWebviewApi() as any;
        loadIcsImportFresh();
        getOnMessageCb()({name: 'folders', folders: [{id: 'f1', title: 'Work', depth: 0}]});
        const input = document.querySelector('#ics-file') as HTMLInputElement;
        Object.defineProperty(input, 'files', {value: [{name: 'big.ics', size: 20 * 1024 * 1024 + 1}]});

        (Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Import') as HTMLElement).click();

        expect(document.querySelector('.mc-import-file-name')?.textContent).toContain('too large');
        expect(postMessage.mock.calls.some((c: any[]) => c[0]?.name === 'icsImport')).toBe(false);
    });

    test('Import button: reads file and posts icsImport with correct payload (preserveLocalColor + targetFolderId + default color disabled)', async () => {
        setupDom(true);
        const {postMessage, getOnMessageCb} = installWebviewApi();

        // Mock FileReader
        const fr: any = {
            result: null,
            error: null,
            onload: null,
            onerror: null,
            readAsText: jest.fn(function () {
                fr.result = 'BEGIN:VCALENDAR\nEND:VCALENDAR';
                // simulate async-ish
                if (typeof fr.onload === 'function') fr.onload();
            }),
        };

        (global as any).FileReader = function () {
            return fr;
        };

        loadIcsImportFresh();

        // populate folders and choose one
        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [{id: 'f1', title: 'Folder1', depth: 0}],
        });

        const folderSel = qs('#mc-target-folder') as HTMLSelectElement;
        expect(folderSel.value).toBe('f1');

        const fileInput = qs('#ics-file') as HTMLInputElement;

        const fileObj: any = {name: 'a.ics', size: 12};
        Object.defineProperty(fileInput, 'files', {value: [fileObj], configurable: true});

        const importBtn = Array.from(document.querySelectorAll('button'))
            .find(b => (b.textContent || '').trim() === 'Import') as HTMLButtonElement;

        importBtn.click();

        const importCalls = postMessage.mock.calls.filter(c => c[0]?.name === 'icsImport');
        expect(importCalls.length).toBe(1);

        expect(importCalls[0][0]).toEqual({
            name: 'icsImport',
            mode: 'text',
            ics: 'BEGIN:VCALENDAR\nEND:VCALENDAR',
            source: 'filepicker:a.ics',
            targetFolderId: 'f1',
            preserveLocalColor: true,          // default ON
            defaultColor: undefined,      // default color feature is OFF by default
        });

        expect(fr.readAsText).toHaveBeenCalledWith(fileObj);
    });

    test('Import button: when default color enabled -> posts defaultColor', async () => {
        setupDom(true);
        const {postMessage, getOnMessageCb} = installWebviewApi();

        // enable manual import fallback color
        localStorage.setItem('mycalendar_manual_import_color_enabled', '1');
        localStorage.setItem('mycalendar_manual_import_color_value', '#abcdef');

        const fr: any = {
            result: null,
            error: null,
            onload: null,
            onerror: null,
            readAsText: jest.fn(function () {
                fr.result = 'ICS';
                if (typeof fr.onload === 'function') fr.onload();
            }),
        };
        (global as any).FileReader = function () {
            return fr;
        };

        loadIcsImportFresh();

        // populate folders so targetFolderId is set
        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [{id: 'f1', title: 'Folder1', depth: 0}],
        });

        const fileInput = qs('#ics-file') as HTMLInputElement;
        const fileObj: any = {name: 'x.ics', size: 1};
        Object.defineProperty(fileInput, 'files', {value: [fileObj], configurable: true});

        const importBtn = Array.from(document.querySelectorAll('button'))
            .find(b => (b.textContent || '').trim() === 'Import') as HTMLButtonElement;

        importBtn.click();

        const call = postMessage.mock.calls.find(c => c[0]?.name === 'icsImport')?.[0];
        expect(call.defaultColor).toBe('#abcdef');
    });

    test('uiSettings defaultEventColor updates manual import color picker when no valid local override exists', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        localStorage.setItem('mycalendar_manual_import_color_enabled', '1');
        localStorage.setItem('mycalendar_manual_import_color_value', 'not-a-color');

        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            debug: false,
            defaultEventColor: '#99ff66',
            icsExportLinks: [],
        });

        const picker = qs('input[type="color"]') as HTMLInputElement;
        expect(picker.value.toLowerCase()).toBe('#99ff66');
    });

    test('uiSettings uses light and dark default import colors based on Joplin background color', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        localStorage.setItem('mycalendar_manual_import_color_enabled', '1');
        localStorage.setItem('mycalendar_manual_import_color_value', 'not-a-color');
        document.documentElement.style.setProperty('--joplin-background-color', '#ffffff');

        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            defaultEventColorLight: '#007c7c',
            defaultEventColorDark: '#00e5e5',
            icsExportLinks: [],
        });

        const picker = qs('input[type="color"]') as HTMLInputElement;
        expect(picker.value.toLowerCase()).toBe('#007c7c');

        document.documentElement.style.setProperty('--joplin-background-color', '#101010');
        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            defaultEventColorLight: '#007c7c',
            defaultEventColorDark: '#00e5e5',
            icsExportLinks: [],
        });

        expect(picker.value.toLowerCase()).toBe('#00e5e5');
    });

    test('uiSettings defaultEventColor does not override a valid remembered manual import color', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        localStorage.setItem('mycalendar_manual_import_color_enabled', '1');
        localStorage.setItem('mycalendar_manual_import_color_value', '#abcdef');
        localStorage.setItem('mycalendar_manual_import_color_customized', '1');

        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            debug: false,
            defaultEventColor: '#99ff66',
            icsExportLinks: [],
        });

        const picker = qs('input[type="color"]') as HTMLInputElement;
        expect(picker.value.toLowerCase()).toBe('#abcdef');
    });

    test('legacy stored blue without customized flag is treated as fallback and replaced by plugin defaultEventColor', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        localStorage.setItem('mycalendar_manual_import_color_enabled', '1');
        localStorage.setItem('mycalendar_manual_import_color_value', '#1470d9');

        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            debug: false,
            defaultEventColor: '#99ff66',
            icsExportLinks: [],
        });

        const picker = qs('input[type="color"]') as HTMLInputElement;
        expect(picker.value.toLowerCase()).toBe('#99ff66');
    });

    test('customized stored legacy blue remains selected in manual import picker', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        localStorage.setItem('mycalendar_manual_import_color_enabled', '1');
        localStorage.setItem('mycalendar_manual_import_color_value', '#1470d9');
        localStorage.setItem('mycalendar_manual_import_color_customized', '1');

        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            debug: false,
            defaultEventColor: '#99ff66',
            icsExportLinks: [],
        });

        const picker = qs('input[type="color"]') as HTMLInputElement;
        expect(picker.value.toLowerCase()).toBe('#1470d9');
    });

    test('manual import uses remembered picker color when default import color is enabled', () => {
        setupDom(true);
        const {getOnMessageCb, postMessage} = installWebviewApi();

        localStorage.setItem('mycalendar_manual_import_color_enabled', '1');
        localStorage.setItem('mycalendar_manual_import_color_value', '#abcdef');
        localStorage.setItem('mycalendar_manual_import_color_customized', '1');

        const fr: any = {
            result: null,
            error: null,
            onload: null,
            onerror: null,
            readAsText: jest.fn(function () {
                fr.result = 'ICS';
                if (typeof fr.onload === 'function') fr.onload();
            }),
        };
        (global as any).FileReader = function () {
            return fr;
        };

        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            debug: false,
            defaultEventColor: '#99ff66',
            icsExportLinks: [],
        });

        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [{id: 'f1', title: 'Folder1', depth: 0}],
        });

        const fileInput = qs('#ics-file') as HTMLInputElement;
        const fileObj: any = {name: 'x.ics', size: 1};
        Object.defineProperty(fileInput, 'files', {value: [fileObj], configurable: true});

        const importBtn = Array.from(document.querySelectorAll('button'))
            .find(b => (b.textContent || '').trim() === 'Import') as HTMLButtonElement;

        importBtn.click();

        const call = postMessage.mock.calls.find(c => c[0]?.name === 'icsImport')?.[0];
        expect(call.defaultColor).toBe('#abcdef');
    });

    test('import section is a form and submit is AJAX-only (prevents default)', () => {
        setupDom(true);
        installWebviewApi();
        loadIcsImportFresh();

        const form = qs('#mc-ics-import-form') as HTMLFormElement;
        const ev = new Event('submit', {cancelable: true});
        form.dispatchEvent(ev);
        expect(ev.defaultPrevented).toBe(true);
    });

    test('backend messages: importStatus/importDone/importError are logged', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();
        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {name: 'importStatus', text: 'Parsing'});
        sendPluginMessage(getOnMessageCb, {name: 'importStatus', level: 'warning', text: 'Duplicate details'});
        sendPluginMessage(getOnMessageCb, {
            name: 'importDone',
            added: 1,
            updated: 2,
            skipped: 3,
            errors: 0,
            issues: 2,
            warnings: [{message: 'Duplicate details'}],
        });
        sendPluginMessage(getOnMessageCb, {name: 'importError', error: 'boom'});

        expectConsoleLogContains(logSpy, '[STATUS]');
        expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('[STATUS]'), 'Parsing');
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[WARNING]'), 'Duplicate details');
        expectConsoleLogContains(logSpy, '[DONE]');
        expect(logSpy).toHaveBeenCalledWith(
            expect.stringContaining('[DONE]'),
            'added=1 updated=2 skipped=3 errors=0 issues=2'
        );
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[WARNING DETAILS]'), 'Duplicate details');

        expectConsoleLogContains(logSpy, '[ERROR]');
        expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('[ERROR]'), 'boom');
    });

    test('mcRegisterOnMessage: supports multiple handlers; errors in handler are caught', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();
        loadIcsImportFresh();

        // add handler that throws
        (window as any).__mcMsgHandlers.push(() => {
            throw new Error('handler fail');
        });

        sendPluginMessage(getOnMessageCb, {name: 'folders', folders: []});

        expectConsoleErrorContains(errorSpy, 'handler error');
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('handler error'), expect.any(Error));

    });

    test('mcRegisterOnMessage: dispatcher installed only once even if script re-registers handlers', () => {
        setupDom(true);
        const {postMessage} = installWebviewApi();

        loadIcsImportFresh();
        const firstOnMessageCalls = (window as any).webviewApi.onMessage.mock.calls.length;

        // Reload module without clearing window globals (__mcMsgDispatcherInstalled must persist)
        loadIcsImportKeepGlobals();
        const secondOnMessageCalls = (window as any).webviewApi.onMessage.mock.calls.length;

        expect(secondOnMessageCalls).toBe(firstOnMessageCalls);

        // still posts requestFolders on init of second load (root exists)
        const reqCalls = postMessage.mock.calls.filter(c => c[0]?.name === 'requestFolders');
        expect(reqCalls.length).toBeGreaterThanOrEqual(2);
    });

    test('uiSettings: debug toggle mounts/unmounts Debug log and forwards logs to main only when debug=true', () => {
        setupDom(true);
        const {getOnMessageCb, postMessage} = installWebviewApi();
        loadIcsImportFresh();

        // debug is OFF by default
        expect(Array.from(document.querySelectorAll('div')).some(d => (d.textContent || '').trim() === 'Debug log')).toBe(false);

        // Enable debug
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', debug: true, icsExportLinks: []});
        expect(Array.from(document.querySelectorAll('div')).some(d => (d.textContent || '').trim() === 'Debug log')).toBe(true);

        // A status log should both console.log and forward to main (uiLog)
        sendPluginMessage(getOnMessageCb, {name: 'importStatus', text: 'Hello'});
        expectConsoleLogContains(logSpy, '[STATUS]');
        const uiLogCalls = postMessage.mock.calls.filter(c => c[0]?.name === 'uiLog');
        expect(uiLogCalls.length).toBeGreaterThanOrEqual(1);

        // Debug log box should receive appended lines when debug=true
        const logBox = qs('#mc-imp-log');
        expect((logBox.textContent || '')).toContain('[STATUS]');

        // Disable debug -> log box removed and no forward
        sendPluginMessage(getOnMessageCb, {name: 'uiSettings', debug: false, icsExportLinks: []});
        expect(document.querySelector('#mc-imp-log')).toBeNull();

        const before = postMessage.mock.calls.filter(c => c[0]?.name === 'uiLog').length;
        sendPluginMessage(getOnMessageCb, {name: 'importStatus', text: 'NoForward'});
        const after = postMessage.mock.calls.filter(c => c[0]?.name === 'uiLog').length;
        expect(after).toBe(before);
    });

    test('renderExportLinks: supports http(s), trims title, and auto-names blank titles as \"Link N\"', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();
        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            debug: true,
            icsExportLinks: [
                {title: '   ', url: 'https://example.test/a'},
                {title: null, url: 'http://example.test/b'},
            ],
        });

        const linkBox = qs('#mc-ics-export-link') as HTMLElement;
        const btns = Array.from(linkBox.querySelectorAll('a')) as HTMLAnchorElement[];
        expect(btns.length).toBe(2);
        expect(btns[0].textContent).toBe('Link 1');
        expect(btns[1].textContent).toBe('Link 2');
        expect(btns[0].href).toBe('https://example.test/a');
        expect(btns[1].href).toBe('http://example.test/b');
    });

    test('Import button: file selected but no target folder selected -> logs message and does not post icsImport', () => {
        setupDom(true);
        const {postMessage} = installWebviewApi();

        // Mock FileReader (should not be invoked because folder is missing)
        const fr: any = {
            readAsText: jest.fn(),
        };
        (global as any).FileReader = function () {
            return fr;
        };

        loadIcsImportFresh();

        const fileInput = qs('#ics-file') as HTMLInputElement;
        const fileObj: any = {name: 'a.ics', size: 12};
        Object.defineProperty(fileInput, 'files', {value: [fileObj], configurable: true});

        // folderSelect value is still placeholder -> ''
        const folderSel = qs('#mc-target-folder') as HTMLSelectElement;
        expect(folderSel.value).toBe('');

        const importBtn = Array.from(document.querySelectorAll('button'))
            .find(b => (b.textContent || '').trim() === 'Import') as HTMLButtonElement;
        importBtn.click();

        const importCalls = postMessage.mock.calls.filter(c => c[0]?.name === 'icsImport');
        expect(importCalls.length).toBe(0);
        expect(fr.readAsText).not.toHaveBeenCalled();
        expectConsoleLogContains(logSpy, 'Select a target notebook first.');
    });

    test('Import button: ignores second click while import is in progress (importInProgress gate)', () => {
        setupDom(true);
        const {postMessage, getOnMessageCb} = installWebviewApi();

        // FileReader that does NOT call onload immediately
        const fr: any = {
            result: 'ICS',
            onload: null,
            onerror: null,
            readAsText: jest.fn(),
        };
        (global as any).FileReader = function () {
            return fr;
        };

        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [{id: 'f1', title: 'Folder1', depth: 0}],
        });

        const fileInput = qs('#ics-file') as HTMLInputElement;
        const fileObj: any = {name: 'a.ics', size: 12};
        Object.defineProperty(fileInput, 'files', {value: [fileObj], configurable: true});

        const importBtn = Array.from(document.querySelectorAll('button'))
            .find(b => (b.textContent || '').trim() === 'Import') as HTMLButtonElement;

        importBtn.click();
        importBtn.click();

        expect(fr.readAsText).toHaveBeenCalledTimes(1);
        expect(postMessage.mock.calls.filter(c => c[0]?.name === 'icsImport').length).toBe(0);

        // Now finish FileReader
        if (typeof fr.onload === 'function') fr.onload();
        expect(postMessage.mock.calls.filter(c => c[0]?.name === 'icsImport').length).toBe(1);

        // After onload (icsImport sent), UI must still be locked until importDone/importError
        const folderSel = qs('#mc-target-folder') as HTMLSelectElement;
        expect(importBtn.disabled).toBe(true);
        expect(fileInput.disabled).toBe(true);
        expect(folderSel.disabled).toBe(true);

        // Another click before importDone should do nothing
        importBtn.click();
        expect(fr.readAsText).toHaveBeenCalledTimes(1);
        expect(postMessage.mock.calls.filter(c => c[0]?.name === 'icsImport').length).toBe(1);

        // Now backend finishes -> UI unlocks
        sendPluginMessage(getOnMessageCb, {name: 'importDone', added: 0, updated: 0, skipped: 0, errors: 0});
        expect(importBtn.disabled).toBe(false);
        expect(fileInput.disabled).toBe(false);
        expect(folderSel.disabled).toBe(false);
    });

    test('FileReader error path: logs error, re-enables UI, and clears loading state (no icsImport message)', () => {
        setupDom(true);
        const {postMessage, getOnMessageCb} = installWebviewApi();

        const fr: any = {
            result: null,
            error: new Error('read fail'),
            onload: null,
            onerror: null,
            readAsText: jest.fn(function () {
                if (typeof fr.onerror === 'function') fr.onerror();
            }),
        };
        (global as any).FileReader = function () {
            return fr;
        };

        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [{id: 'f1', title: 'Folder1', depth: 0}],
        });

        const fileInput = qs('#ics-file') as HTMLInputElement;
        const fileObj: any = {name: 'a.ics', size: 12};
        Object.defineProperty(fileInput, 'files', {value: [fileObj], configurable: true});

        const importBtn = Array.from(document.querySelectorAll('button'))
            .find(b => (b.textContent || '').trim() === 'Import') as HTMLButtonElement;

        importBtn.click();

        // No icsImport posted
        expect(postMessage.mock.calls.filter(c => c[0]?.name === 'icsImport').length).toBe(0);
        expectConsoleErrorContains(errorSpy, 'FileReader error:');

        // UI reset
        const form = qs('#mc-ics-import-form') as HTMLFormElement;
        expect(form.classList.contains('mc-loading')).toBe(false);
        expect(form.getAttribute('aria-busy')).toBe('false');

        const folderSel = qs('#mc-target-folder') as HTMLSelectElement;
        expect(folderSel.disabled).toBe(false);
        expect(fileInput.disabled).toBe(false);
        expect(importBtn.disabled).toBe(false);
    });

    test('importDone/importError clear loading overlay and re-enable controls after a started import', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        // FileReader that immediately posts
        const fr: any = {
            result: 'ICS',
            error: null,
            onload: null,
            onerror: null,
            readAsText: jest.fn(function () {
                if (typeof fr.onload === 'function') fr.onload();
            }),
        };
        (global as any).FileReader = function () {
            return fr;
        };

        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [{id: 'f1', title: 'Folder1', depth: 0}],
        });

        const fileInput = qs('#ics-file') as HTMLInputElement;
        const fileObj: any = {name: 'a.ics', size: 12};
        Object.defineProperty(fileInput, 'files', {value: [fileObj], configurable: true});

        const importBtn = Array.from(document.querySelectorAll('button'))
            .find(b => (b.textContent || '').trim() === 'Import') as HTMLButtonElement;

        importBtn.click();

        const form = qs('#mc-ics-import-form') as HTMLFormElement;
        expect(form.classList.contains('mc-loading')).toBe(true);
        expect(form.getAttribute('aria-busy')).toBe('true');

        // importDone clears
        sendPluginMessage(getOnMessageCb, {name: 'importDone', added: 0, updated: 0, skipped: 0, errors: 0});
        expect(form.classList.contains('mc-loading')).toBe(false);
        expect(form.getAttribute('aria-busy')).toBe('false');

        // Start again and then importError clears
        importBtn.click();
        expect(form.classList.contains('mc-loading')).toBe(true);
        sendPluginMessage(getOnMessageCb, {name: 'importError', error: 'boom'});
        expect(form.classList.contains('mc-loading')).toBe(false);
        expect(form.getAttribute('aria-busy')).toBe('false');
    });

    test('invalid default color in localStorage falls back to plugin defaultEventColor from uiSettings', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        localStorage.setItem('mycalendar_manual_import_color_enabled', '1');
        localStorage.setItem('mycalendar_manual_import_color_value', 'not-a-color');

        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'uiSettings',
            defaultEventColor: '#99ff66',
            icsExportLinks: [],
        });

        const picker = qs('input[type=\"color\"]') as HTMLInputElement;
        expect(picker.value.toLowerCase()).toBe('#99ff66');
    });

    test('safeGetLS/safeSetLS: localStorage exceptions do not crash UI', () => {
        setupDom(true);
        installWebviewApi();

        const origGet = Storage.prototype.getItem;
        const origSet = Storage.prototype.setItem;
        (Storage.prototype as any).getItem = jest.fn(() => {
            throw new Error('getItem fail');
        });
        (Storage.prototype as any).setItem = jest.fn(() => {
            throw new Error('setItem fail');
        });

        expect(() => loadIcsImportFresh()).not.toThrow();

        const preserve = (document.querySelectorAll('input[type=\"checkbox\"]')[0] as HTMLInputElement);
        expect(() => preserve.click()).not.toThrow();

        // restore
        (Storage.prototype as any).getItem = origGet;
        (Storage.prototype as any).setItem = origSet;
    });

    test('Import button: locks UI immediately after starting import (before FileReader finishes)', () => {
        setupDom(true);
        const {getOnMessageCb} = installWebviewApi();

        // FileReader does not complete automatically
        const fr: any = {
            result: 'ICS',
            onload: null,
            onerror: null,
            readAsText: jest.fn(),
        };
        (global as any).FileReader = function () {
            return fr;
        };

        loadIcsImportFresh();

        sendPluginMessage(getOnMessageCb, {
            name: 'folders',
            folders: [{id: 'f1', title: 'Folder1', depth: 0}],
        });

        const folderSel = qs('#mc-target-folder') as HTMLSelectElement;
        const fileInput = qs('#ics-file') as HTMLInputElement;
        const fileObj: any = {name: 'a.ics', size: 12};
        Object.defineProperty(fileInput, 'files', {value: [fileObj], configurable: true});

        const importBtn = Array.from(document.querySelectorAll('button'))
            .find(b => (b.textContent || '').trim() === 'Import') as HTMLButtonElement;

        importBtn.click();

        // locked immediately
        expect(importBtn.disabled).toBe(true);
        expect(fileInput.disabled).toBe(true);
        expect(folderSel.disabled).toBe(true);

        const form = qs('#mc-ics-import-form') as HTMLFormElement;
        expect(form.classList.contains('mc-loading')).toBe(true);
        expect(form.getAttribute('aria-busy')).toBe('true');
    });
});
