// tests/main/pluginMain.test.ts
//
// src/main/pluginMain.ts
//
// TZ=UTC npx jest tests/main/pluginMain.test.ts --runInBand --no-cache;
//
import runPlugin, {__resetPluginMainForTests} from '../../src/main/pluginMain';
import * as logger from '../../src/main/utils/logger';

jest.mock('../../src/main/views/calendarView', () => ({
    createCalendarPanel: jest.fn(),
}));

jest.mock('../../src/main/services/eventsCache', () => ({
    ensureAllEventsCache: jest.fn(),
    markEventsCacheStale: jest.fn(),
    refreshNoteCache: jest.fn(),
}));

jest.mock('../../src/main/uiBridge/panelController', () => ({
    registerCalendarPanelController: jest.fn(),
}));

jest.mock('../../src/main/settings/settings', () => ({
    SCHEDULED_ICS_IMPORT_SETTING_KEYS: [
        'mycalendar.icsScheduledImportPairs',
        'mycalendar.icsScheduledImportIntervalMinutes',
        'mycalendar.icsImportAlarmsEnabled',
        'mycalendar.icsImportAlarmRangeDays',
    ],
    SETTING_PANEL_VISIBLE: 'mycalendar.panelVisible',
    registerSettings: jest.fn(),
}));

jest.mock('../../src/main/uiBridge/uiSettings', () => ({
    pushUiSettings: jest.fn(),
}));

jest.mock('../../src/main/services/scheduledIcsImportService', () => ({
    startScheduledIcsImport: jest.fn(),
}));

import {createCalendarPanel} from '../../src/main/views/calendarView';
import {
    ensureAllEventsCache,
    markEventsCacheStale,
    refreshNoteCache,
} from '../../src/main/services/eventsCache';
import {registerCalendarPanelController} from '../../src/main/uiBridge/panelController';
import {pushUiSettings} from '../../src/main/uiBridge/uiSettings';
import {startScheduledIcsImport} from '../../src/main/services/scheduledIcsImportService';

type AnyFn = (...a: any[]) => any;

function makeJoplinMock(opts?: {
    withFocus?: boolean;
    focusThrows?: boolean;
    withHide?: boolean;
    withMenu?: boolean;
    initialPanelVisible?: boolean;
    withVisibleApi?: boolean;
    visibleThrows?: boolean;
}) {
    const withFocus = opts?.withFocus ?? true;
    const focusThrows = opts?.focusThrows ?? false;
    const withHide = opts?.withHide ?? true;
    const withMenu = opts?.withMenu ?? true;
    let panelVisible = opts?.initialPanelVisible ?? true;
    const withVisibleApi = opts?.withVisibleApi ?? true;
    const visibleThrows = opts?.visibleThrows ?? false;

    const panels: any = {
        show: jest.fn(async (_panelId: string, visible?: boolean) => {
            panelVisible = visible === false ? false : true;
            return undefined;
        }),
        postMessage: jest.fn().mockResolvedValue(undefined),
    };

    if (withVisibleApi) {
        panels.visible = jest.fn(async () => {
            if (visibleThrows) throw new Error('visible failed');
            return panelVisible;
        });
    }

    if (withHide) {
        panels.hide = jest.fn(async () => {
            panelVisible = false;
            return undefined;
        });
    }

    if (withFocus) {
        panels.focus = jest.fn(async () => {
            if (focusThrows) throw new Error('focus failed');
            return undefined;
        });
    }

    const menuItems: any = {};
    if (withMenu) {
        menuItems.create = jest.fn().mockResolvedValue(undefined);
    }

    const toolbarButtons: any = {
        create: jest.fn().mockResolvedValue(undefined),
    };

    let onNoteChangeCb: AnyFn | null = null;
    let onSyncCompleteCb: AnyFn | null = null;

    const commandsRegister = jest.fn().mockResolvedValue(undefined);

    const joplin = {
        views: {
            panels,
            menuItems,
            toolbarButtons,
        },
        commands: {
            register: commandsRegister,
        },
        workspace: {
            onNoteChange: jest.fn(async (cb: AnyFn) => {
                onNoteChangeCb = cb;
            }),
            onSyncComplete: jest.fn(async (cb: AnyFn) => {
                onSyncCompleteCb = cb;
            }),
        },
        settings: {
            registerSection: jest.fn().mockResolvedValue(undefined),
            registerSettings: jest.fn().mockResolvedValue(undefined),
            value: jest.fn().mockResolvedValue('monday'),
            setValue: jest.fn().mockResolvedValue(undefined),
            onChange: jest.fn().mockResolvedValue(undefined),
            settingItemType: {
                Bool: 3,
                String: 2,
                Int: 1,
            },
        },
    };

    return {
        joplin,
        panels,
        menuItems,
        commandsRegister,
        toolbarButtons,
        getOnNoteChange: () => onNoteChangeCb,
        getOnSyncComplete: () => onSyncCompleteCb
    };
}

function findCommand(commandsRegister: jest.Mock, name: string) {
    const call = commandsRegister.mock.calls.find(([arg]) => arg?.name === name);
    if (!call) throw new Error(`Command not registered: ${name}`);
    return call[0];
}

beforeEach(() => {
    jest.clearAllMocks();
    __resetPluginMainForTests();
    (startScheduledIcsImport as jest.Mock).mockResolvedValue({
        refresh: jest.fn().mockResolvedValue(undefined),
        runNow: jest.fn().mockResolvedValue(undefined),
        stop: jest.fn(),
    });
});

describe('pluginMain.runPlugin', () => {

    let logSpy: jest.SpyInstance;
    let infoSpy: jest.SpyInstance;
    let warnSpy: jest.SpyInstance;
    let errorSpy: jest.SpyInstance;

    beforeEach(() => {
        logSpy = jest.spyOn(logger, 'log').mockImplementation(() => undefined);
        infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => undefined);
        warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
        errorSpy = jest.spyOn(logger, 'err').mockImplementation(() => undefined);
    });

    afterEach(() => {
        logSpy.mockRestore();
        infoSpy.mockRestore();
        warnSpy.mockRestore();
        errorSpy.mockRestore();
    });

    test('open command execute: shows panel and focuses when focus exists', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, panels, commandsRegister} = makeJoplinMock({withFocus: true});

        await runPlugin(joplin as any);

        const openCmd = findCommand(commandsRegister as any, 'mycalendar.open');
        await openCmd.execute();

        expect(panels.show).toHaveBeenCalledWith('panel-1');
        expect(panels.focus).toHaveBeenCalledWith('panel-1');
        expect(startScheduledIcsImport).toHaveBeenCalledTimes(1);
    });

    test('open command execute: does not crash when focus missing/throws, logs message', async () => {
        const logSpy = jest.spyOn(logger, 'log').mockImplementation(() => undefined);

        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        // focus exists but throws OR you can set withFocus:false
        const {joplin, panels, commandsRegister} = makeJoplinMock({withFocus: true, focusThrows: true});

        await runPlugin(joplin as any);

        const openCmd = findCommand(commandsRegister as any, 'mycalendar.open');
        await openCmd.execute();

        expect(panels.show).toHaveBeenCalledWith('panel-1');
        expect(logSpy).toHaveBeenCalledWith('pluginMain', 'panels.focus not available on this platform');

        logSpy.mockRestore();
    });

    test('ensureAllEventsCache error is non-fatal and logs error', async () => {
        const errSpy = jest.spyOn(logger, 'err').mockImplementation(() => undefined);

        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockRejectedValue(new Error('cache fail'));

        const {joplin} = makeJoplinMock();

        await runPlugin(joplin as any);

        expect(errSpy).toHaveBeenCalledWith('eventsCache', 'Error warming up cache:', expect.any(Error));

        errSpy.mockRestore();
    });

    test('repeated runPlugin call does not reinitialize scheduled import or panel', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin} = makeJoplinMock();

        await runPlugin(joplin as any);
        await runPlugin(joplin as any);

        expect(createCalendarPanel).toHaveBeenCalledTimes(1);
        expect(registerCalendarPanelController).toHaveBeenCalledTimes(1);
        expect(startScheduledIcsImport).toHaveBeenCalledTimes(1);
    });

    // test('workspace.onNoteChange invalidates note (if id) and always invalidates all events', async () => {
    test('workspace.onNoteChange refreshes note cache (if id)', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, getOnNoteChange} = makeJoplinMock();

        await runPlugin(joplin as any);

        const cb = getOnNoteChange();
        expect(cb).toBeTruthy();

        await cb!({id: 'note-1'});
        expect(refreshNoteCache).toHaveBeenCalledWith(joplin, 'note-1');
        // expect(markEventsCacheStale).toHaveBeenCalledTimes(1);

        await cb!({}); // no id
        expect(refreshNoteCache).toHaveBeenCalledTimes(1); // still only once
        // expect(markEventsCacheStale).toHaveBeenCalledTimes(2);
    });

    test('workspace.onSyncComplete marks events cache stale and refreshes the panel', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, getOnSyncComplete} = makeJoplinMock();
        await runPlugin(joplin as any);

        const cb = getOnSyncComplete();
        expect(cb).toBeTruthy();
        (joplin.views.panels.postMessage as jest.Mock).mockClear();
        await cb!();

        expect(markEventsCacheStale).toHaveBeenCalledTimes(1);
        expect(joplin.views.panels.postMessage).toHaveBeenCalledWith('panel-1', {name: 'refreshEvents'});

        (joplin.views.panels.postMessage as jest.Mock).mockRejectedValueOnce(new Error('panel is closed'));
        await expect(cb!()).resolves.toBeUndefined();
    });

    test('settings.onChange without keys still pushes UI settings but does not refresh scheduled ICS import', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);
        (pushUiSettings as jest.Mock).mockResolvedValue(undefined);
        const refresh = jest.fn().mockResolvedValue(undefined);
        (startScheduledIcsImport as jest.Mock).mockResolvedValue({refresh, stop: jest.fn()});

        let onChangeCb: AnyFn | null = null;
        const {joplin} = makeJoplinMock();
        (joplin.settings.onChange as jest.Mock).mockImplementation(async (cb: AnyFn) => {
            onChangeCb = cb;
        });

        await runPlugin(joplin as any);
        (pushUiSettings as jest.Mock).mockClear();

        expect(onChangeCb).toBeTruthy();
        await onChangeCb!({});

        expect(pushUiSettings).toHaveBeenCalledWith(joplin, 'panel-1');
        expect(refresh).not.toHaveBeenCalled();
    });

    test('settings.onChange with scheduled-import key refreshes scheduled ICS import', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);
        const refresh = jest.fn().mockResolvedValue(undefined);
        (startScheduledIcsImport as jest.Mock).mockResolvedValue({refresh, stop: jest.fn()});

        let onChangeCb: AnyFn | null = null;
        const {joplin} = makeJoplinMock();
        (joplin.settings.onChange as jest.Mock).mockImplementation(async (cb: AnyFn) => {
            onChangeCb = cb;
        });

        await runPlugin(joplin as any);

        expect(onChangeCb).toBeTruthy();
        await onChangeCb!({keys: ['mycalendar.icsScheduledImportPairs']});

        expect(refresh).toHaveBeenCalledTimes(1);
    });

    test('settings.onChange for unrelated updates keeps scheduled ICS import idle', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);
        const refresh = jest.fn().mockResolvedValue(undefined);
        (startScheduledIcsImport as jest.Mock).mockResolvedValue({refresh, stop: jest.fn()});

        let onChangeCb: AnyFn | null = null;
        const {joplin} = makeJoplinMock();
        (joplin.settings.onChange as jest.Mock).mockImplementation(async (cb: AnyFn) => {
            onChangeCb = cb;
        });

        await runPlugin(joplin as any);

        expect(onChangeCb).toBeTruthy();
        await onChangeCb!({keys: ['mycalendar.weekStart']});

        expect(refresh).not.toHaveBeenCalled();
    });

    test('settings.onChange registration failure is non-fatal and toggle UI is still registered', async () => {
        const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, menuItems, toolbarButtons, commandsRegister} = makeJoplinMock({withHide: true, withMenu: true});
        (joplin.settings.onChange as jest.Mock).mockRejectedValue(new Error('onChange fail'));

        await runPlugin(joplin as any);

        expect(warnSpy).toHaveBeenCalledWith(
            'pluginMain',
            'settings.onChange registration failed (non-fatal):',
            expect.any(Error)
        );
        const toggleCall = (commandsRegister as jest.Mock).mock.calls.find(([arg]) =>
            arg?.name === 'mycalendar.togglePanel' || arg?.name === 'mycalendar.togglePanelV2'
        );
        expect(toggleCall).toBeDefined();
        expect(menuItems.create).toHaveBeenCalled();
        expect(toolbarButtons.create).toHaveBeenCalled();

        warnSpy.mockRestore();
    });

    test('initial pushUiSettings failure is non-fatal and toggle UI still registers', async () => {
        const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);
        (pushUiSettings as jest.Mock)
            .mockRejectedValueOnce(new Error('push fail'))
            .mockResolvedValue(undefined);

        const {joplin, menuItems, toolbarButtons, commandsRegister} = makeJoplinMock({withHide: true, withMenu: true});

        await runPlugin(joplin as any);

        const toggleCall = (commandsRegister as jest.Mock).mock.calls.find(([arg]) =>
            arg?.name === 'mycalendar.togglePanel' || arg?.name === 'mycalendar.togglePanelV2'
        );
        expect(toggleCall).toBeDefined();
        expect(menuItems.create).toHaveBeenCalled();
        expect(toolbarButtons.create).toHaveBeenCalled();
        expect(warnSpy).toHaveBeenCalledWith(
            'pluginMain',
            'Initial pushUiSettings failed (non-fatal):',
            expect.any(Error)
        );

        warnSpy.mockRestore();
    });

    test('desktop toggle: execute hides then shows (stateful)', async () => {
        const logSpy = jest.spyOn(logger, 'log').mockImplementation(() => undefined);

        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, panels, commandsRegister} = makeJoplinMock({withHide: true, withMenu: true});

        await runPlugin(joplin as any);

        const toggleCmd = findCommand(commandsRegister as any, 'mycalendar.togglePanel');
        expect(toggleCmd.label).toBe('Toggle My Calendar');

        // initial state is visible=true -> first execute hides (if hide exists)
        await toggleCmd.execute();
        expect(panels.hide).toHaveBeenCalledWith('panel-1');
        expect(logSpy).toHaveBeenCalledWith('pluginMain', 'Toggle: Hide');

        // second execute shows
        await toggleCmd.execute();
        expect(panels.show).toHaveBeenCalledWith('panel-1');
        expect(logSpy).toHaveBeenCalledWith('pluginMain', 'Toggle: Show');

        logSpy.mockRestore();
    });

    test('desktop toggle: first execute hides when actual panel is visible but persisted visibility is false', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        // Real panel is visible (Joplin restored it), but persisted says false.
        const {joplin, panels, commandsRegister} = makeJoplinMock({
            withHide: true,
            withMenu: true,
            initialPanelVisible: true
        });
        (joplin.settings.value as jest.Mock).mockImplementation(async (key: string) => {
            if (key === 'mycalendar.panelVisible') return false;
            return 'monday';
        });

        await runPlugin(joplin as any);

        const toggleCmd = findCommand(commandsRegister as any, 'mycalendar.togglePanel');
        await toggleCmd.execute();

        expect(panels.hide).toHaveBeenCalledWith('panel-1');
        expect(panels.show).not.toHaveBeenCalledWith('panel-1');
        expect(joplin.settings.setValue).toHaveBeenCalledWith('mycalendar.panelVisible', false);
    });

    test('desktop toggle: first execute shows when persisted visibility is false (after restart)', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, panels, commandsRegister} = makeJoplinMock({
            withHide: true,
            withMenu: true,
            initialPanelVisible: false
        });
        (joplin.settings.value as jest.Mock).mockImplementation(async (key: string) => {
            if (key === 'mycalendar.panelVisible') return false;
            return 'monday';
        });

        await runPlugin(joplin as any);

        const toggleCmd = findCommand(commandsRegister as any, 'mycalendar.togglePanel');
        await toggleCmd.execute();

        expect(panels.show).toHaveBeenCalledWith('panel-1');
        expect(panels.hide).not.toHaveBeenCalled();
        expect(joplin.settings.setValue).toHaveBeenCalledWith('mycalendar.panelVisible', true);
    });

    test('desktop toggle: first execute shows when panels.visible API is missing but persisted visibility is false', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, panels, commandsRegister} = makeJoplinMock({
            withHide: true,
            withMenu: true,
            initialPanelVisible: true,
            withVisibleApi: false,
        });
        (joplin.settings.value as jest.Mock).mockImplementation(async (key: string) => {
            if (key === 'mycalendar.panelVisible') return false;
            return 'monday';
        });

        await runPlugin(joplin as any);

        const toggleCmd = findCommand(commandsRegister as any, 'mycalendar.togglePanel');
        await toggleCmd.execute();

        expect(panels.show).toHaveBeenCalledWith('panel-1');
        expect(panels.hide).not.toHaveBeenCalled();
        expect(joplin.settings.setValue).toHaveBeenCalledWith('mycalendar.panelVisible', true);
    });

    test('desktop toggle: first execute hides when panels.visible API is missing and persisted visibility is true', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, panels, commandsRegister} = makeJoplinMock({
            withHide: true,
            withMenu: true,
            initialPanelVisible: true,
            withVisibleApi: false,
        });
        (joplin.settings.value as jest.Mock).mockImplementation(async (key: string) => {
            if (key === 'mycalendar.panelVisible') return true;
            return 'monday';
        });

        await runPlugin(joplin as any);

        const toggleCmd = findCommand(commandsRegister as any, 'mycalendar.togglePanel');
        await toggleCmd.execute();

        expect(panels.hide).toHaveBeenCalledWith('panel-1');
        expect(joplin.settings.setValue).toHaveBeenCalledWith('mycalendar.panelVisible', false);
    });

    test('desktop toggle: falls back to persisted state when panels.visible throws', async () => {
        const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, panels, commandsRegister} = makeJoplinMock({
            withHide: true,
            withMenu: true,
            initialPanelVisible: false,
            withVisibleApi: true,
            visibleThrows: true,
        });
        (joplin.settings.value as jest.Mock).mockImplementation(async (key: string) => {
            if (key === 'mycalendar.panelVisible') return false;
            return 'monday';
        });

        await runPlugin(joplin as any);

        const toggleCmd = findCommand(commandsRegister as any, 'mycalendar.togglePanel');
        await toggleCmd.execute();

        expect(panels.show).toHaveBeenCalledWith('panel-1');
        expect(joplin.settings.setValue).toHaveBeenCalledWith('mycalendar.panelVisible', true);
        expect(warnSpy).toHaveBeenCalledWith(
            'pluginMain',
            'Failed to read panel visibility via API (non-fatal):',
            expect.any(Error)
        );

        warnSpy.mockRestore();
    });

    test('desktop toggle still registers menu item and note toolbar button when panels.hide is missing', async () => {
        const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => undefined);

        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, commandsRegister, menuItems, toolbarButtons} = makeJoplinMock({
            withHide: false, // hide missing
            withMenu: true,
        });

        await runPlugin(joplin as any);

        const toggleCall = (commandsRegister as jest.Mock).mock.calls.find(([arg]) => arg?.name === 'mycalendar.togglePanel');
        expect(toggleCall).toBeDefined();

        expect(menuItems.create).toHaveBeenCalledWith(
            'mycalendarToggleMenuView',
            'mycalendar.togglePanel',
            'view',
            {accelerator: 'Ctrl+Alt+C'}
        );
        expect(menuItems.create).toHaveBeenCalledWith(
            'mycalendarToggleMenuTools',
            'mycalendar.togglePanel',
            'tools',
            {accelerator: 'Ctrl+Alt+C'}
        );
        expect(toolbarButtons.create).toHaveBeenCalledWith(
            'mycalendarToolbarButtonNote',
            'mycalendar.togglePanel',
            'noteToolbar'
        );
        expect(toolbarButtons.create).toHaveBeenCalledWith(
            'mycalendarToolbarButtonEditor',
            'mycalendar.togglePanel',
            'editorToolbar'
        );

        infoSpy.mockRestore();
    });

    test('desktop toggle command falls back to panels.show(panel, false) when hide is missing', async () => {
        const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => undefined);

        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, panels, commandsRegister} = makeJoplinMock({
            withHide: false,
            withMenu: true,
        });

        await runPlugin(joplin as any);

        const toggleCmd = findCommand(commandsRegister as any, 'mycalendar.togglePanel');
        await toggleCmd.execute();

        expect(panels.show).toHaveBeenCalledWith('panel-1', false);
        expect(infoSpy).not.toHaveBeenCalledWith('pluginMain', 'Toggle: hide not available - panel remains visible');

        infoSpy.mockRestore();
    });

    test('desktop toggle: when hide is missing and panels.visible reports hidden, first execute shows', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, panels, commandsRegister} = makeJoplinMock({
            withHide: false,
            withMenu: true,
            initialPanelVisible: false,
            withVisibleApi: true,
        });
        (joplin.settings.value as jest.Mock).mockImplementation(async (key: string) => {
            if (key === 'mycalendar.panelVisible') return false;
            return 'monday';
        });

        await runPlugin(joplin as any);

        const toggleCmd = findCommand(commandsRegister as any, 'mycalendar.togglePanel');
        await toggleCmd.execute();

        expect(panels.show).toHaveBeenCalledWith('panel-1');
        expect(joplin.settings.setValue).toHaveBeenCalledWith('mycalendar.panelVisible', true);
    });

    test('desktop toggle: when hide is missing and panels.visible reports visible, first execute hides via show(panel, false)', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, panels, commandsRegister} = makeJoplinMock({
            withHide: false,
            withMenu: true,
            initialPanelVisible: true,
            withVisibleApi: true,
        });
        (joplin.settings.value as jest.Mock).mockImplementation(async (key: string) => {
            if (key === 'mycalendar.panelVisible') return true;
            return 'monday';
        });

        await runPlugin(joplin as any);

        const toggleCmd = findCommand(commandsRegister as any, 'mycalendar.togglePanel');
        await toggleCmd.execute();

        expect(panels.show).toHaveBeenCalledWith('panel-1', false);
        expect(joplin.settings.setValue).toHaveBeenCalledWith('mycalendar.panelVisible', false);
    });

    test('desktop toggle tolerates menu/toolbar creation failures', async () => {
        const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, menuItems, toolbarButtons} = makeJoplinMock({withHide: true, withMenu: true});
        menuItems.create.mockRejectedValue(new Error('menu fail'));
        toolbarButtons.create.mockRejectedValue(new Error('toolbar fail'));

        await runPlugin(joplin as any);

        expect(warnSpy).toHaveBeenCalledWith(
            'pluginMain',
            'Menu create failed for location "view" (non-fatal):',
            expect.any(Error)
        );
        expect(warnSpy).toHaveBeenCalledWith(
            'pluginMain',
            'Menu create failed for location "tools" (non-fatal):',
            expect.any(Error)
        );
        expect(warnSpy).toHaveBeenCalledWith(
            'pluginMain',
            'Toolbar button create failed for location "noteToolbar" (non-fatal):',
            expect.any(Error)
        );
        expect(warnSpy).toHaveBeenCalledWith(
            'pluginMain',
            'Toolbar button create failed for location "editorToolbar" (non-fatal):',
            expect.any(Error)
        );

        warnSpy.mockRestore();
    });

    test('desktop toggle registers both menu and toolbar locations', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, menuItems, toolbarButtons} = makeJoplinMock({withHide: true, withMenu: true});

        await runPlugin(joplin as any);

        expect(menuItems.create).toHaveBeenNthCalledWith(
            1,
            'mycalendarToggleMenuView',
            'mycalendar.togglePanel',
            'view',
            {accelerator: 'Ctrl+Alt+C'}
        );
        expect(menuItems.create).toHaveBeenNthCalledWith(
            2,
            'mycalendarToggleMenuTools',
            'mycalendar.togglePanel',
            'tools',
            {accelerator: 'Ctrl+Alt+C'}
        );

        expect(toolbarButtons.create).toHaveBeenNthCalledWith(
            1,
            'mycalendarToolbarButtonNote',
            'mycalendar.togglePanel',
            'noteToolbar'
        );
        expect(toolbarButtons.create).toHaveBeenNthCalledWith(
            2,
            'mycalendarToolbarButtonEditor',
            'mycalendar.togglePanel',
            'editorToolbar'
        );
    });

    test('desktop toggle outer try/catch logs when views access throws', async () => {
        const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin} = makeJoplinMock({withHide: true, withMenu: true});
        Object.defineProperty(joplin.views, 'menuItems', {
            configurable: true,
            get() {
                throw new Error('menu getter fail');
            },
        });

        await runPlugin(joplin as any);

        expect(warnSpy).toHaveBeenCalledWith('pluginMain', 'registerDesktopToggle failed (non-fatal):', expect.any(Error));

        warnSpy.mockRestore();
    });

    test('toggle command registration retries without icon when icon registration fails', async () => {
        const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, commandsRegister, menuItems, toolbarButtons} = makeJoplinMock({withHide: true, withMenu: true});
        (commandsRegister as jest.Mock).mockImplementation(async (arg: any) => {
            if (arg?.name === 'mycalendar.togglePanel' && arg?.iconName) {
                throw new Error('icon invalid');
            }
            return undefined;
        });

        await runPlugin(joplin as any);

        const toggleCalls = (commandsRegister as jest.Mock).mock.calls
            .map(([arg]) => arg)
            .filter((arg: any) => arg?.name === 'mycalendar.togglePanel');

        expect(toggleCalls.length).toBe(2);
        expect(toggleCalls[0].iconName).toBe('fas fa-calendar-alt');
        expect(toggleCalls[1].iconName).toBeUndefined();

        expect(warnSpy).toHaveBeenCalledWith(
            'pluginMain',
            'Toggle command register with icon failed for "mycalendar.togglePanel", retrying without icon:',
            expect.any(Error)
        );

        expect(menuItems.create).toHaveBeenCalled();
        expect(toolbarButtons.create).toHaveBeenCalled();

        warnSpy.mockRestore();
    });

    test('falls back to alternate toggle command name when primary name is already taken', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin, commandsRegister, menuItems, toolbarButtons} = makeJoplinMock({withHide: true, withMenu: true});
        (commandsRegister as jest.Mock).mockImplementation(async (arg: any) => {
            if (arg?.name === 'mycalendar.togglePanel') {
                throw new Error('Command already exists');
            }
            return undefined;
        });

        await runPlugin(joplin as any);

        const commandNames = (commandsRegister as jest.Mock).mock.calls.map(([arg]) => arg?.name);
        expect(commandNames).toContain('mycalendar.togglePanelV2');

        expect(menuItems.create).toHaveBeenCalledWith(
            'mycalendarToggleMenuView',
            'mycalendar.togglePanelV2',
            'view',
            {accelerator: 'Ctrl+Alt+C'}
        );
        expect(toolbarButtons.create).toHaveBeenCalledWith(
            'mycalendarToolbarButtonEditor',
            'mycalendar.togglePanelV2',
            'editorToolbar'
        );
    });

    test('helpers: buildICS escapes special chars and includes optional fields', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin} = makeJoplinMock();
        await runPlugin(joplin as any);

        const [, , helpers] = (registerCalendarPanelController as jest.Mock).mock.calls[0];

        const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1700000000000);

        const ics = helpers.buildICS([
            {
                id: 'id1',
                occurrenceId: 'id1#123',
                startUtc: Date.UTC(2025, 0, 2, 10, 0, 0),
                endUtc: Date.UTC(2025, 0, 2, 11, 0, 0),
                title: 'Hello,;\\\nWorld',
                location: 'Loc,;\\',
                description: 'Line1\nLine2',
                color: '#aabbcc',
            },
        ]);

        expect(ics).toContain('BEGIN:VCALENDAR');
        expect(ics).toContain('BEGIN:VEVENT');
        expect(ics).toContain('UID:id1#123'); // occurrenceId used
        expect(ics).toContain('DTSTART:20250102T100000Z');
        expect(ics).toContain('DTEND:20250102T110000Z');

        // escaping rules: \ => \\ ; => \; , => \, \n => \n
        expect(ics).toContain('SUMMARY:Hello\\,\\;\\\\\\nWorld');
        expect(ics).toContain('LOCATION:Loc\\,\\;\\\\');
        expect(ics).toContain('DESCRIPTION:Line1\\nLine2');
        expect(ics).toContain('X-COLOR:#aabbcc');

        expect(ics).toContain('END:VEVENT');
        expect(ics).toContain('END:VCALENDAR');

        nowSpy.mockRestore();
    });

    test('helpers: buildICS exports all-day events as VALUE=DATE with exclusive DTEND', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin} = makeJoplinMock();
        await runPlugin(joplin as any);

        const [, , helpers] = (registerCalendarPanelController as jest.Mock).mock.calls[0];
        const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1700000000000);

        const ics = helpers.buildICS([
            {
                id: 'all-day-note',
                occurrenceId: 'all-day-note#1',
                startUtc: new Date('2025-01-01T05:00:00.000Z').getTime(),
                endUtc: new Date('2025-01-02T04:59:59.999Z').getTime(),
                tz: 'America/Toronto',
                allDay: true,
                title: 'Holiday',
            },
        ]);

        expect(ics).toContain('DTSTART;VALUE=DATE:20250101');
        expect(ics).toContain('DTEND;VALUE=DATE:20250102');
        expect(ics).not.toContain('DTSTART:20250101T050000Z');
        expect(ics).not.toContain('DTEND:20250102T045959Z');

        nowSpy.mockRestore();
    });

    test('helpers: buildICS folds long lines', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin} = makeJoplinMock();
        await runPlugin(joplin as any);

        const [, , helpers] = (registerCalendarPanelController as jest.Mock).mock.calls[0];

        const longTitle = 'A'.repeat(120);
        const ics = helpers.buildICS([
            {
                id: 'id1',
                occurrenceId: 'id1#123',
                startUtc: Date.UTC(2025, 0, 2, 10, 0, 0),
                title: longTitle,
            },
        ]);

        const summaryIdx = ics.indexOf('SUMMARY:');
        expect(summaryIdx).toBeGreaterThan(-1);
        const summaryTail = ics.slice(summaryIdx);
        expect(summaryTail).toContain('\r\n ');
    });

    test('helpers: expandAllInRange supports repeat=none and repeat=daily', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin} = makeJoplinMock();
        await runPlugin(joplin as any);

        const [, , helpers] = (registerCalendarPanelController as jest.Mock).mock.calls[0];

        const from = Date.UTC(2025, 0, 1, 0, 0, 0);
        const to = Date.UTC(2025, 0, 5, 0, 0, 0);

        // non-recurring inside range
        const evNone = {
            id: 'n1',
            title: 'One',
            startUtc: Date.UTC(2025, 0, 2, 10, 0, 0),
            endUtc: Date.UTC(2025, 0, 2, 11, 0, 0),
            repeat: 'none',
        };

        // daily recurring
        const evDaily = {
            id: 'd1',
            title: 'Daily',
            startUtc: Date.UTC(2025, 0, 1, 9, 0, 0),
            endUtc: Date.UTC(2025, 0, 1, 10, 0, 0),
            repeat: 'daily',
            repeatInterval: 1,
            repeatUntilUtc: Date.UTC(2025, 0, 3, 23, 59, 59),
        };

        const out = helpers.expandAllInRange([evNone, evDaily], from, to);

        // at least: 1 occurrence for non-recurring + 3 daily (Jan1, Jan2, Jan3)
        const ids = out.map((x: any) => x.id);
        expect(ids.filter((x: string) => x === 'n1').length).toBe(1);
        expect(ids.filter((x: string) => x === 'd1').length).toBeGreaterThanOrEqual(3);

        // sorted by startUtc
        for (let i = 1; i < out.length; i++) {
            expect(out[i].startUtc).toBeGreaterThanOrEqual(out[i - 1].startUtc);
        }
    });

    test('helpers: weekly recurring without tz expands using device timezone (fallback behavior)', async () => {
        const dbgSpy = jest.spyOn(logger, 'dbg').mockImplementation(() => undefined);

        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin} = makeJoplinMock();
        await runPlugin(joplin as any);

        const [, , helpers] = (registerCalendarPanelController as jest.Mock).mock.calls[0];

        const from = Date.UTC(2025, 0, 1, 0, 0, 0);
        const to = Date.UTC(2025, 0, 10, 0, 0, 0);

        const evWeeklyNoTz = {
            id: 'w1',
            title: 'Weekly',
            startUtc: Date.UTC(2025, 0, 1, 9, 0, 0),
            startText: '2025-01-01 09:00:00',
            repeat: 'weekly',
            repeatInterval: 1,
            byWeekdays: [0], // Monday (Mon=0)
            // tz missing
        };

        const out = helpers.expandAllInRange([evWeeklyNoTz], from, to);
        // Should expand using device TZ (likely UTC in test env)
        expect(out.length).toBe(1);
        expect(out[0].id).toBe('w1');
        expect(out[0].occurrenceId).toContain('w1#');

        // Verify debug warning was called
        expect(dbgSpy).toHaveBeenCalledWith('occurrence', expect.stringContaining('Recurring event has no timezone'), expect.any(Object));

        dbgSpy.mockRestore();
    });

    test('helpers: monthly with byMonthDay invalid for month is skipped', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);

        const {joplin} = makeJoplinMock();
        await runPlugin(joplin as any);

        const [, , helpers] = (registerCalendarPanelController as jest.Mock).mock.calls[0];

        const from = Date.UTC(2025, 1, 1, 0, 0, 0);  // Feb 1
        const to = Date.UTC(2025, 1, 28, 23, 59, 59);

        const evMonthly31 = {
            id: 'm1',
            title: 'Monthly31',
            startUtc: Date.UTC(2025, 0, 31, 9, 0, 0),  // Jan 31
            repeat: 'monthly',
            repeatInterval: 1,
            byMonthDay: 31, // Feb has no 31
            repeatUntilUtc: Date.UTC(2025, 1, 28, 23, 59, 59),
        };

        const out = helpers.expandAllInRange([evMonthly31], from, to);

        // Feb occurrences should be skipped because day 31 doesn't exist
        expect(out).toEqual([]);
    });

    test('helpers: yearly recurrence works properly', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);
        const {joplin} = makeJoplinMock();
        await runPlugin(joplin as any);
        const [, , helpers] = (registerCalendarPanelController as jest.Mock).mock.calls[0];

        const from = Date.UTC(2023, 0, 1);
        const to = Date.UTC(2026, 0, 1);

        const ev = {
            id: 'y1',
            title: 'Yearly',
            startUtc: Date.UTC(2023, 5, 15, 10, 0, 0), // June 15
            repeat: 'yearly',
            repeatInterval: 1,
        };

        const out = helpers.expandAllInRange([ev], from, to);
        // Expect: June 15 2023, June 15 2024, June 15 2025
        expect(out.length).toBe(3);
        expect(new Date(out[0].startUtc).toISOString()).toContain('2023-06-15');
        expect(new Date(out[1].startUtc).toISOString()).toContain('2024-06-15');
        expect(new Date(out[2].startUtc).toISOString()).toContain('2025-06-15');
    });

    test('helpers: yearly on leap day (Feb 29) behavior', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);
        const {joplin} = makeJoplinMock();
        await runPlugin(joplin as any);
        const [, , helpers] = (registerCalendarPanelController as jest.Mock).mock.calls[0];

        // 2024 is leap, 2025 is not
        const from = Date.UTC(2024, 0, 1);
        const to = Date.UTC(2026, 0, 1);

        const ev = {
            id: 'leap',
            title: 'Leap',
            startUtc: Date.UTC(2024, 1, 29, 10, 0, 0), // Feb 29 2024
            repeat: 'yearly',
            repeatInterval: 1,
        };

        const out = helpers.expandAllInRange([ev], from, to);
        // Should include 2024.
        // For 2025 (non-leap), Feb 29 doesn't exist.
        // The implementation logic for yearly checks `if (baseD <= daysInMonth)`.
        // baseD is 29. Feb 2025 has 28 days. 29 <= 28 is false -> Skipped.
        // So we expect ONLY 2024.
        expect(out.length).toBe(1);
        expect(new Date(out[0].startUtc).toISOString()).toContain('2024-02-29');
    });

    test('helpers: weekly recurrence preserves local time across DST boundary', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);
        const {joplin} = makeJoplinMock();
        await runPlugin(joplin as any);
        const [, , helpers] = (registerCalendarPanelController as jest.Mock).mock.calls[0];

        // America/New_York
        // DST starts roughly March 10 2024 (clocks fwd 1 hour)
        // Standard UTC offset -5, DST -4.
        // Event at 10:00 AM local.
        // Before DST (Mar 3): 10:00 EST -> 15:00 UTC
        // After DST (Mar 17): 10:00 EDT -> 14:00 UTC

        const ev = {
            id: 'dst',
            title: 'DST Test',
            startUtc: Date.UTC(2024, 2, 3, 15, 0, 0), // Mar 3 2024, 15:00 UTC = 10:00 EST
            startText: '2024-03-03 10:00:00', // Needed for baseLocal parsing
            tz: 'America/New_York',
            repeat: 'weekly',
            byWeekdays: [0], // Sunday
            repeatInterval: 1,
        };

        const from = Date.UTC(2024, 2, 1); // Mar 1
        const to = Date.UTC(2024, 2, 20); // Mar 20

        const out = helpers.expandAllInRange([ev], from, to);

        // Should have Mar 3, Mar 10 (DST switch day), Mar 17
        expect(out.length).toBeGreaterThanOrEqual(3);

        const d1 = new Date(out[0].startUtc);
        const d2 = new Date(out[1].startUtc);
        const d3 = new Date(out[2].startUtc);

        // Verify UTC times shifts by 1 hour (from 15:00 to 14:00) strictly?
        // Actually on Mar 10 DST starts at 2am. 10am is already EDT (-4).
        // So Mar 3 is EST (-5) -> 15:00 UTC.
        // Mar 10 is EDT (-4) -> 14:00 UTC.
        // Mar 17 is EDT (-4) -> 14:00 UTC.

        expect(d1.getUTCHours()).toBe(15);
        expect(d2.getUTCHours()).toBe(14);
        expect(d3.getUTCHours()).toBe(14);
    });

    test('helpers: monthly recurrence on 31st skips short months', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);
        const {joplin} = makeJoplinMock();
        await runPlugin(joplin as any);
        const [, , helpers] = (registerCalendarPanelController as jest.Mock).mock.calls[0];

        // Jan 31 -> expect Jan, Mar (skip Feb)
        const from = Date.UTC(2024, 0, 1);
        const to = Date.UTC(2024, 3, 1); // Up to April 1

        const ev = {
            id: 'm31',
            title: 'Monthly31',
            startUtc: Date.UTC(2024, 0, 31, 10, 0, 0),
            repeat: 'monthly',
            repeatInterval: 1,
            byMonthDay: 31,
        };

        const out = helpers.expandAllInRange([ev], from, to);
        // Should have Jan 31 and Mar 31. Feb 31 doesn't exist.
        expect(out.length).toBe(2);
        expect(new Date(out[0].startUtc).toISOString()).toContain('2024-01-31');
        expect(new Date(out[1].startUtc).toISOString()).toContain('2024-03-31');
    });

    test('helpers: expandAllInRange correctly handles event duration spanning days', async () => {
        (createCalendarPanel as jest.Mock).mockResolvedValue('panel-1');
        (ensureAllEventsCache as jest.Mock).mockResolvedValue([]);
        const {joplin} = makeJoplinMock();
        await runPlugin(joplin as any);
        const [, , helpers] = (registerCalendarPanelController as jest.Mock).mock.calls[0];

        // Event from Jan 1 23:00 to Jan 2 01:00
        const start = Date.UTC(2025, 0, 1, 23, 0, 0);
        const end = Date.UTC(2025, 0, 2, 1, 0, 0);

        const ev = {
            id: 'dur1',
            title: 'Overnight',
            startUtc: start,
            endUtc: end,
            repeat: 'daily',
            repeatInterval: 1,
        };

        const from = Date.UTC(2025, 0, 1, 0, 0, 0);
        const to = Date.UTC(2025, 0, 5, 0, 0, 0);

        const out = helpers.expandAllInRange([ev], from, to);

        // Jan 1, 2, 3, 4
        expect(out.length).toBe(4);
        expect(out[0].startUtc).toBe(start);
        expect(out[0].endUtc).toBe(end);
        expect(out[1].startUtc).toBe(start + 24 * 3600 * 1000);
        expect(out[1].endUtc).toBe(end + 24 * 3600 * 1000);
    });

});
