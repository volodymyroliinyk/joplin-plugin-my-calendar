// src/ui/icsImport.js

(function () {
    'use strict';

    // Single shared settings object across all UI scripts.
    window.__mcUiSettings = window.__mcUiSettings || {
        weekStart: 'monday',
        debug: undefined,
        defaultEventColor: '',
        defaultEventColorLight: '',
        defaultEventColorDark: '',
        // new multi-link format
        icsExportLinks: [],
    };
    const uiSettings = window.__mcUiSettings;

    const IDS = {
        root: 'ics-root',
        targetFolder: 'mc-target-folder',
        fileInput: 'ics-file',
        exportLinkBox: 'mc-ics-export-link',
        logBox: 'mc-imp-log',
    };

    const LS = {
        targetFolderId: 'mycalendar.targetFolderId',
        preserveLocalColor: 'mycalendar_preserve_local_color',
        manualImportColorEnabled: 'mycalendar_manual_import_color_enabled',
        manualImportColorValue: 'mycalendar_manual_import_color_value',
        manualImportColorCustomized: 'mycalendar_manual_import_color_customized',
    };

    // Keep in sync with MAX_IMPORT_TEXT_LENGTH in icsImportService.ts.
    const MAX_IMPORT_FILE_BYTES = 20 * 1024 * 1024;

    const LEGACY_DEFAULT_IMPORT_COLOR = '#1470d9';

    const MSG = Object.freeze({
        UI_READY: 'uiReady',
        REQUEST_FOLDERS: 'requestFolders',
        UI_SETTINGS: 'uiSettings',
        IMPORT_STATUS: 'importStatus',
        IMPORT_DONE: 'importDone',
        IMPORT_ERROR: 'importError',
        FOLDERS: 'folders',
        ICS_IMPORT: 'icsImport',
    });

    function postToPlugin(message) {
        window.webviewApi?.postMessage?.(message);
    }

    function safeGetLS(key, fallback = '') {
        try {
            const v = localStorage.getItem(key);
            return v == null ? fallback : v;
        } catch {
            return fallback;
        }
    }

    function safeSetLS(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch {
            // ignore
        }
    }

    function sanitizeExternalUrl(input) {
        const s = String(input ?? '').trim();
        if (!s) return '';
        try {
            const u = new URL(s);
            if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
            return u.toString();
        } catch {
            return '';
        }
    }

    function normalizeHexColor(value) {
        const raw = String(value || '').trim();
        return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw.toLowerCase() : '';
    }

    function parseColorToRgb(value) {
        const raw = String(value || '').trim();
        const hex = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
        if (hex) {
            const part = hex[1];
            const full = part.length === 3 ? part.split('').map(ch => ch + ch).join('') : part;
            return {
                r: parseInt(full.slice(0, 2), 16),
                g: parseInt(full.slice(2, 4), 16),
                b: parseInt(full.slice(4, 6), 16),
            };
        }
        const rgb = raw.match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i);
        if (!rgb) return null;
        return {r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3])};
    }

    function isDarkTheme() {
        const styles = window.getComputedStyle?.(document.documentElement);
        const bodyStyles = window.getComputedStyle?.(document.body);
        const bg = styles?.getPropertyValue('--joplin-background-color') ||
            styles?.backgroundColor ||
            bodyStyles?.backgroundColor ||
            '';
        const rgb = parseColorToRgb(bg);
        if (rgb) {
            const srgb = [rgb.r, rgb.g, rgb.b].map((channel) => {
                const c = Math.max(0, Math.min(255, channel)) / 255;
                return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
            });
            const luminance = (0.2126 * srgb[0]) + (0.7152 * srgb[1]) + (0.0722 * srgb[2]);
            return luminance < 0.5;
        }
        return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches === true;
    }

    function getPluginImportDefaultColor() {
        const color = isDarkTheme() ? uiSettings.defaultEventColorDark : uiSettings.defaultEventColorLight;
        return normalizeHexColor(color) || normalizeHexColor(uiSettings.defaultEventColor);
    }

    function getBuiltInImportDefaultColor() {
        return LEGACY_DEFAULT_IMPORT_COLOR;
    }

    function hasCustomizedImportColor() {
        return safeGetLS(LS.manualImportColorCustomized, '0') === '1';
    }

    function shouldUseStoredImportColor(storedColor) {
        const normalizedStored = normalizeHexColor(storedColor);
        if (!normalizedStored) return false;
        if (normalizedStored === LEGACY_DEFAULT_IMPORT_COLOR) return hasCustomizedImportColor();
        return true;
    }

    function resolveInitialImportColor(storedColor) {
        const pluginImportColor = getPluginImportDefaultColor();
        if (shouldUseStoredImportColor(storedColor)) return normalizeHexColor(storedColor);
        if (pluginImportColor) return pluginImportColor;
        return getBuiltInImportDefaultColor();
    }

    function el(tag, attrs = {}, children = []) {
        const n = document.createElement(tag);

        for (const [k, v] of Object.entries(attrs)) {
            if (v === undefined || v === null) continue;

            if (k === 'style') {
                n.setAttribute('style', String(v));
                continue;
            }
            if (k === 'class') {
                n.className = String(v);
                continue;
            }

            // Better handling for common element properties (best practice for inputs)
            if (k === 'checked') {
                n.checked = Boolean(v);
                if (v) n.setAttribute('checked', 'checked');
                continue;
            }
            if (k === 'disabled') {
                n.disabled = Boolean(v);
                if (v) n.setAttribute('disabled', 'disabled');
                continue;
            }
            if (k === 'value') {
                n.value = String(v);
                continue;
            }

            if (k.startsWith('on') && typeof v === 'function') {
                n.addEventListener(k.slice(2), v);
                continue;
            }

            n.setAttribute(k, String(v));
        }

        for (const c of children) {
            if (c == null) continue;
            if (typeof c === 'string') n.appendChild(document.createTextNode(c));
            else n.appendChild(c);
        }

        return n;
    }

    function createUiLogger(prefix) {
        let outputBox = null;

        function setOutputBox(el) {
            outputBox = el || null;
        }

        function isDebugEnabled() {
            return uiSettings.debug === true;
        }

        function forwardToMain(level, args) {
            try {
                if (!isDebugEnabled()) return;

                const pm = window.webviewApi?.postMessage;
                if (typeof pm !== 'function') return;

                const safeArgs = (args || []).map((a) => {
                    if (a && typeof a === 'object' && a.message && a.stack) {
                        return {__error: true, message: a.message, stack: a.stack};
                    }
                    if (typeof a === 'string') return a;
                    try {
                        return JSON.stringify(a);
                    } catch {
                        return String(a);
                    }
                });

                pm({name: 'uiLog', source: 'icsImport', level, args: safeArgs});
            } catch {
                // ignore
            }
        }

        function appendToBox(args) {
            if (!outputBox) return;
            if (!isDebugEnabled()) return;

            try {
                const line = args.map((a) => (typeof a === 'string' ? a : String(a))).join(' ');
                const div = document.createElement('div');
                div.textContent = line;
                outputBox.appendChild(div);
                outputBox.scrollTop = outputBox.scrollHeight;
            } catch {
                // ignore
            }
        }

        function write(consoleFn, args) {
            if (args.length > 0 && typeof args[0] === 'string') {
                const [msg, ...rest] = args;
                consoleFn(`${prefix} ${msg}`, ...rest);
            } else {
                consoleFn(prefix, ...args);
            }

            appendToBox(args);
        }

        return {
            setOutputBox,
            log: (...args) => {
                write(console.log, args);
                forwardToMain('log', args);
            },
            info: (...args) => {
                write(console.log, args);
                forwardToMain('info', args);
            },
            debug: (...args) => {
                write(console.log, args);
                forwardToMain('debug', args);
            },
            warn: (...args) => {
                write(console.warn, args);
                forwardToMain('warn', args);
            },
            error: (...args) => {
                write(console.error, args);
                forwardToMain('error', args);
            },
        };
    }

    // Expose for unit tests even if #ics-root is missing
    const uiLogger =
        window.__mcImportLogger || (window.__mcImportLogger = createUiLogger('[MyCalendar Import]'));

    function mcRegisterOnMessage(handler) {
        window.__mcMsgHandlers = window.__mcMsgHandlers || [];
        window.__mcMsgHandlers.push(handler);

        if (window.__mcMsgDispatcherInstalled) return;
        window.__mcMsgDispatcherInstalled = true;

        if (window.webviewApi?.onMessage) {
            window.webviewApi.onMessage((ev) => {
                const msg = ev && ev.message ? ev.message : ev;
                for (const h of window.__mcMsgHandlers) {
                    try {
                        h(msg);
                    } catch (e) {
                        uiLogger.error('handler error', e);
                    }
                }
            });
        }
    }

    function init() {
        const root = document.getElementById(IDS.root);
        if (!root) return;

        const logBox = el('div', {id: IDS.logBox});
        uiLogger.setOutputBox(logBox);

        const debugHeader = el('div', {class: 'mc-import-section-header'}, ['Debug log']);
        const exportLinkBox = el('div', {id: IDS.exportLinkBox});

        function renderExportLinks() {
            exportLinkBox.textContent = '';
            const links = getSafeExportLinks();

            if (!links.length) return;

            const label = el('div', {class: 'mc-import-section-header'}, ['ICS export links']);
            const btnRow = el('div', {class: 'mc-export-link-row'}, []);

            links.forEach((l, idx) => {
                const text = (l.title || '').trim() || `Link ${idx + 1}`;
                const a = el(
                    'a',
                    {
                        href: l.url,
                        target: '_blank',
                        rel: 'noopener noreferrer',
                        class: 'mc-setting-btn mc-export-link-btn',
                    },
                    [text],
                );
                btnRow.appendChild(a);
            });

            exportLinkBox.appendChild(label);
            exportLinkBox.appendChild(btnRow);
        }

        function applyDebugUI() {
            if (exportLinkBox.parentNode) root.removeChild(exportLinkBox);
            renderExportLinks();
            if (exportLinkBox.childNodes.length) root.appendChild(exportLinkBox);

            if (debugHeader.parentNode) root.removeChild(debugHeader);
            if (logBox.parentNode) root.removeChild(logBox);

            if (uiSettings.debug === true) {
                root.appendChild(debugHeader);
                root.appendChild(logBox);
            }
        }

        const folderSelect = el('select', {
            id: IDS.targetFolder,
            class: 'mc-setting-select-control mc-flex-1 mc-w-100',
        });

        root.innerHTML = '';

        const importForm = el('form', {
            id: 'mc-ics-import-form',
            onsubmit: (e) => {
                e.preventDefault();
                e.stopPropagation();
            },
        });

        const importLoader = el('div', {class: 'mc-grid-loader', 'aria-hidden': 'true'}, [
            el('div', {class: 'mc-grid-spinner'}),
        ]);
        importForm.appendChild(importLoader);

        const btnReloadFolders = el(
            'button',
            {
                type: 'button',
                class: 'mc-setting-btn',
                onclick: requestFolders,
            },
            ['Reload'],
        );

        const folderRow = el('div', {class: 'mc-import-row'}, [
            el('div', {class: 'mc-import-row-label'}, ['Target notebook']),
            folderSelect,
            btnReloadFolders,
        ]);

        folderSelect.addEventListener('change', () => {
            safeSetLS(LS.targetFolderId, folderSelect.value || '');
        });

        function populateFolders(list) {
            const desired = safeGetLS(LS.targetFolderId, '');
            folderSelect.innerHTML = '';
            folderSelect.appendChild(el('option', {value: '', disabled: true}, ['Select a notebook…']));

            for (const f of list || []) {
                const prefix = f.depth ? '- '.repeat(Math.min(10, f.depth)) : '';
                folderSelect.appendChild(el('option', {value: f.id}, [prefix + f.title]));
            }

            const hasDesired = desired && Array.from(folderSelect.options).some((o) => o.value === desired);
            if (hasDesired) folderSelect.value = desired;
            else if (folderSelect.options.length > 1) folderSelect.selectedIndex = 1;

            if (!folderSelect.value && folderSelect.options.length > 1) folderSelect.selectedIndex = 1;
        }

        const fileInput = el('input', {
            id: IDS.fileInput,
            type: 'file',
            accept: '.ics,text/calendar',
            class: 'mc-import-file-input',
        });
        const filePickerButton = el(
            'button',
            {
                type: 'button',
                class: 'mc-setting-btn mc-import-file-picker-btn',
                onclick: () => fileInput.click(),
            },
            ['Choose…'],
        );
        const fileName = el(
            'span',
            {
                class: 'mc-import-file-name',
                title: 'No file selected',
                'aria-live': 'polite',
            },
            ['No file selected'],
        );

        fileInput.addEventListener('change', () => {
            const selectedFile = fileInput.files && fileInput.files[0];
            const selectedName = selectedFile?.name || 'No file selected';
            filePickerButton.textContent = selectedFile ? 'Change…' : 'Choose…';
            fileName.textContent = selectedName;
            fileName.title = selectedName;
        });

        let preserveLocalColor = safeGetLS(LS.preserveLocalColor, '1') !== '0';
        let manualImportColorEnabled = safeGetLS(LS.manualImportColorEnabled, '0') === '1';
        const storedImportColor = safeGetLS(LS.manualImportColorValue, '');
        let manualImportColorValue = resolveInitialImportColor(storedImportColor);

        function getSafeExportLinks() {
            const rawLinks = Array.isArray(uiSettings.icsExportLinks) ? uiSettings.icsExportLinks : [];
            const links = [];

            for (const it of rawLinks) {
                if (!it) continue;
                const url = sanitizeExternalUrl(it.url);
                if (!url) continue;
                links.push({
                    title: String(it.title ?? '').trim(),
                    url,
                });
            }

            return links;
        }

        function requestFolders() {
            postToPlugin({name: MSG.REQUEST_FOLDERS});
        }

        const importColorPicker = el('input', {
            type: 'color',
            value: manualImportColorValue,
            disabled: !manualImportColorEnabled,
            onchange: () => {
                manualImportColorValue = normalizeHexColor(importColorPicker.value);
                importColorPicker.value = manualImportColorValue || getBuiltInImportDefaultColor();
                safeSetLS(LS.manualImportColorValue, manualImportColorValue);
                safeSetLS(LS.manualImportColorCustomized, '1');
            },
        });

        let importInProgress = false;

        function setImportLoading(isLoading) {
            importForm.classList.toggle('mc-loading', !!isLoading);
            importForm.setAttribute('aria-busy', isLoading ? 'true' : 'false');
        }

        function setImportState(isInProgress) {
            importInProgress = !!isInProgress;
            btnImportFile.disabled = importInProgress;
            fileInput.disabled = importInProgress;
            filePickerButton.disabled = importInProgress;
            folderSelect.disabled = importInProgress;
            setImportLoading(importInProgress);
        }

        async function doImportFromPicker() {
            if (importInProgress) return;

            const f = fileInput.files && fileInput.files[0];
            if (!f) return uiLogger.log('No file selected.');
            if (f.size > MAX_IMPORT_FILE_BYTES) {
                fileName.textContent = 'File is too large (maximum 20 MB)';
                return uiLogger.warn('File is too large to import.');
            }

            const targetFolderId = String(folderSelect.value || '').trim();
            if (!targetFolderId) return uiLogger.log('Select a target notebook first.');

            setImportState(true);

            try {
                const reader = new FileReader();

                reader.onerror = () => {
                    uiLogger.error('FileReader error:', reader.error?.message || reader.error);
                    setImportState(false);
                };

                reader.onload = () => {
                    const text = String(reader.result || '');
                    try {
                        postToPlugin({
                            name: MSG.ICS_IMPORT,
                            mode: 'text',
                            ics: text,
                            source: `filepicker:${f.name}`,
                            targetFolderId,
                            preserveLocalColor,
                            defaultColor: manualImportColorEnabled ? manualImportColorValue : undefined,
                        });
                        // IMPORTANT: keep import state until importDone/importError
                    } catch (e) {
                        uiLogger.error('postMessage failed:', e);
                        setImportState(false);
                    }
                };

                reader.readAsText(f);
            } catch (e) {
                uiLogger.error('Import failed:', e);
                setImportState(false);
            }
        }

        const btnImportFile = el(
            'button',
            {
                type: 'button',
                class: 'mc-setting-btn',
                onclick: () => void doImportFromPicker(),
            },
            ['Import'],
        );

        const rowFile = el('div', {class: 'mc-import-row'}, [
            el('div', {class: 'mc-import-row-label'}, ['.ics file']),
            el('div', {class: 'mc-import-file-control'}, [
                fileInput,
                filePickerButton,
                fileName,
            ]),
            btnImportFile,
        ]);

        const preserveColorInput = el('input', {
            type: 'checkbox',
            checked: preserveLocalColor,
            onchange: () => {
                preserveLocalColor = !!preserveColorInput.checked;
                safeSetLS(LS.preserveLocalColor, preserveLocalColor ? '1' : '0');
            },
        });

        const importColorEnabledInput = el('input', {
            type: 'checkbox',
            checked: manualImportColorEnabled,
            onchange: () => {
                manualImportColorEnabled = !!importColorEnabledInput.checked;
                importColorPicker.disabled = !manualImportColorEnabled;
                safeSetLS(LS.manualImportColorEnabled, manualImportColorEnabled ? '1' : '0');
            },
        });

        const optionsRow = el('div', {class: 'mc-import-options'}, [
            el('div', {class: 'mc-import-section-header'}, ['Options']),
            el('label', {class: 'mc-import-option-label'}, [
                preserveColorInput,
                el('span', {}, ['Preserve local color on re-import']),
            ]),
            el('label', {class: 'mc-import-option-label'}, [
                importColorEnabledInput,
                el('span', {}, ['Apply fallback color during this manual import']),
            ]),
            el('div', {class: 'mc-import-color-picker-row'}, [
                importColorPicker,
                el('span', {class: 'mc-import-color-picker-label'}, ['Manual import fallback color']),
            ]),
        ]);

        importForm.appendChild(folderRow);
        importForm.appendChild(rowFile);
        importForm.appendChild(optionsRow);
        root.appendChild(importForm);

        applyDebugUI();

        mcRegisterOnMessage((msg) => {
            if (!msg || !msg.name) return;

            const handlers = {
                [MSG.UI_SETTINGS]: () => {
                    if (typeof msg.debug === 'boolean') uiSettings.debug = msg.debug;
                    if (typeof msg.defaultEventColor === 'string') uiSettings.defaultEventColor = msg.defaultEventColor;
                    if (typeof msg.defaultEventColorLight === 'string') uiSettings.defaultEventColorLight = msg.defaultEventColorLight;
                    if (typeof msg.defaultEventColorDark === 'string') uiSettings.defaultEventColorDark = msg.defaultEventColorDark;
                    if (Array.isArray(msg.icsExportLinks)) uiSettings.icsExportLinks = msg.icsExportLinks;
                    manualImportColorValue = resolveInitialImportColor(safeGetLS(LS.manualImportColorValue, ''));
                    importColorPicker.value = manualImportColorValue;
                    applyDebugUI();
                },
                [MSG.IMPORT_STATUS]: () => {
                    if (msg.level === 'warning') uiLogger.warn('[WARNING]', msg.text);
                    else uiLogger.log('[STATUS]', msg.text);
                },
                [MSG.IMPORT_DONE]: () => {
                    const summary = `added=${msg.added} updated=${msg.updated} skipped=${msg.skipped} errors=${msg.errors}`
                        + ((Number(msg.issues) || 0) > 0 ? ` issues=${msg.issues}` : '');
                    uiLogger.log(
                        '[DONE]',
                        summary,
                    );
                    for (const warning of Array.isArray(msg.warnings) ? msg.warnings : []) {
                        if (warning && typeof warning.message === 'string') {
                            uiLogger.warn('[WARNING DETAILS]', warning.message);
                        }
                    }
                    setImportState(false);
                },
                [MSG.IMPORT_ERROR]: () => {
                    uiLogger.log('[ERROR]', msg.error || 'unknown');
                    setImportState(false);
                },
                [MSG.FOLDERS]: () => {
                    populateFolders(msg.folders);
                },
            };

            const handler = handlers[msg.name];
            if (handler) handler();
        });

        postToPlugin({name: MSG.UI_READY});
        requestFolders();

        uiLogger.debug('initialized');
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
