'use strict';

const fs = require('fs');
const path = require('path');
const { app, ipcMain, screen, dialog, powerMonitor, Notification, nativeImage } = require('electron');
const {
  configureAppPaths,
  acquireSingleInstance,
  getStartupSetting,
  setStartupSetting,
  logMessage,
} = require('./lifecycle.cjs');
const {
  createPetWindow,
  restoreWindowToPrimaryCenter,
  moveWindowToDisplay,
  toggleWindowVisibility,
  syncDisplayBounds,
  getMainWindow,
} = require('./window.cjs');
const { createSystemTray } = require('./tray.cjs');
const { createRemindersService } = require('./reminders.cjs');
const { createFileDrawerService } = require('./fileDrawer.cjs');
const { createAntiDistractionService } = require('./antiDistraction.cjs');
const { createFirstArrivalService } = require('./firstArrival.cjs');

function getBreakStateFilePath() {
  return path.join(app.getPath('userData'), 'break-together-state.json');
}

function loadBreakStateFile() {
  const filePath = getBreakStateFilePath();
  const tmpPath = `${filePath}.tmp`;
  for (const candidate of [filePath, tmpPath]) {
    try {
      if (fs.existsSync(candidate)) {
        const raw = fs.readFileSync(candidate, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      }
    } catch (err) {
      logMessage('WARN', `Failed to read Break Together state from ${candidate}`, String(err));
    }
  }
  return null;
}

function saveBreakStateFile(payload) {
  const filePath = getBreakStateFilePath();
  const tmpPath = `${filePath}.tmp`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch (err) {
    logMessage('ERROR', 'Failed to atomically save Break Together state', String(err));
    return false;
  }
}

// 1. Ensure writable cache & userData paths BEFORE app ready
const appPaths = configureAppPaths(app);

// 2. Enforce reliable single-instance lock
const hasLock = acquireSingleInstance(app, () => {
  restoreWindowToPrimaryCenter();
});

if (hasLock) {
  let trayController = null;
  let remindersService = null;
  let fileDrawerService = null;
  let antiDistractionService = null;
  let firstArrivalService = null;
  let isQuitting = false;

  app.whenReady().then(() => {
    if (process.platform === 'win32' && typeof app.setAppUserModelId === 'function') {
      app.setAppUserModelId('com.ponpon.desktop.pet');
    }

    const resolveAssetPath = (relativePath) => {
      if (app.isPackaged && process.resourcesPath) {
        const unpackedPath = path.join(process.resourcesPath, 'app.asar.unpacked', relativePath);
        if (fs.existsSync(unpackedPath)) {
          return unpackedPath;
        }
      }
      return path.resolve(__dirname, '..', relativePath);
    };

    const distHtmlPath = path.resolve(__dirname, '../dist/index.html');
    const preloadPath = path.resolve(__dirname, 'preload.cjs');
    const iconPath = resolveAssetPath(path.join('assets', 'icon.png'));

    try {
      const gpuStatus = app.getGPUFeatureStatus();
      logMessage('INFO', 'GPU Feature Status', gpuStatus);
    } catch (err) {
      logMessage('WARN', 'Unable to query GPU feature status', String(err));
    }

    const sendCommandToRenderer = (action, value, options) => {
      const win = getMainWindow();
      if (!win || win.isDestroyed()) return;
      if (!options?.skipShow && !win.isVisible()) {
        win.show();
      }
      win.webContents.send('ponpon:command', { action, value });
    };

    const win = createPetWindow({
      distHtmlPath,
      preloadPath,
      onVisibilityChanged: (visible) => {
        trayController?.setVisibleState(visible);
        if (visible) {
          remindersService?.tickNow();
          fileDrawerService?.refreshAvailability();
        }
      },
    });

    remindersService = createRemindersService({
      app,
      Notification,
      iconPath,
      getMainWindow,
      log: logMessage,
    });

    fileDrawerService = createFileDrawerService({
      app,
      nativeImage,
      iconPath,
      getMainWindow,
      log: logMessage,
    });

    antiDistractionService = createAntiDistractionService({
      app,
      getMainWindow,
      onTraySummaryChange: (summary) => {
        trayController?.setAntiDistractionState?.(summary);
      },
      log: logMessage,
    });
    void antiDistractionService.init();

    firstArrivalService = createFirstArrivalService({
      app,
      preExistingFootprint: appPaths.preExistingFootprint,
      log: logMessage,
    });

    win.on('restore', () => {
      remindersService?.tickNow();
      fileDrawerService?.refreshAvailability();
    });

    win.on('hide', () => {
      fileDrawerService?.resetDragState?.();
    });

    win.on('focus', () => {
      fileDrawerService?.refreshAvailability();
    });

    trayController = createSystemTray({
      iconPath,
      initialScale: 1,
      initialVisible: true,
      initialStartWithWindows: getStartupSetting(app),
      onCommand: (action, value) => {
        sendCommandToRenderer(action, value);
      },
      onToggleVisibility: () => toggleWindowVisibility(),
      onRestoreCenter: () => restoreWindowToPrimaryCenter(),
      onToggleStartup: (enabled) => setStartupSetting(app, enabled),
      onQuit: () => {
        isQuitting = true;
        app.quit();
      },
    });

    // Mouse pass-through control from renderer hit-tester
    ipcMain.on('ponpon:set-ignore-mouse', (_event, ignore) => {
      const currentWin = getMainWindow();
      if (!currentWin || currentWin.isDestroyed()) return;
      if (fileDrawerService?.isDraggingOut?.()) {
        return;
      }
      if (ignore) {
        currentWin.setIgnoreMouseEvents(true, { forward: true });
      } else {
        currentWin.setIgnoreMouseEvents(false);
      }
    });

    ipcMain.on('ponpon:diagnostics', (_event, payload) => {
      logMessage('INFO', 'Renderer WebGL2 diagnostics', payload);
      if (payload && payload.fatalWebGLError) {
        dialog.showErrorBox(
          'Ponpon WebGL2 Error',
          `Ponpon requires WebGL2 to render 3D graphics.\n\nDetails: ${payload.fatalWebGLError}`
        );
      }
    });

    ipcMain.on('ponpon:state-sync', (_event, payload) => {
      if (payload && typeof payload.scale === 'number') {
        trayController?.setScaleState(payload.scale);
      }
      if (payload && typeof payload.houseVisible === 'boolean') {
        trayController?.setHouseVisibleState(payload.houseVisible);
      }
      if (payload && typeof payload.petVisible === 'boolean') {
        remindersService?.setRendererPetVisible(payload.petVisible);
        antiDistractionService?.setRendererPetAvailability({ visible: payload.petVisible });
      }
      if (payload && typeof payload.petBusy === 'boolean') {
        antiDistractionService?.setRendererPetAvailability({ busy: payload.petBusy });
      }
      if (payload && payload.breakTogether && typeof payload.breakTogether === 'object') {
        trayController?.setBreakTogetherState(payload.breakTogether);
      }
    });

    ipcMain.handle('ponpon:load-break-state', () => {
      return loadBreakStateFile();
    });

    ipcMain.handle('ponpon:save-break-state', (_event, payload) => {
      return saveBreakStateFile(payload);
    });

    ipcMain.handle('ponpon:first-arrival-get', () => {
      return firstArrivalService?.getSnapshot() ?? null;
    });

    ipcMain.handle('ponpon:first-arrival-update', (_event, patch) => {
      return firstArrivalService?.updateProgress(patch && typeof patch === 'object' ? patch : {}) ?? null;
    });

    ipcMain.handle('ponpon:reminders-get', () => {
      return remindersService?.getSnapshot() ?? null;
    });

    ipcMain.handle('ponpon:reminders-create', (_event, payload) => {
      return remindersService?.createReminder(payload) ?? { ok: false, error: 'Reminders service unavailable.' };
    });

    ipcMain.handle('ponpon:reminders-update', (_event, payload) => {
      return remindersService?.updateReminder(payload) ?? { ok: false, error: 'Reminders service unavailable.' };
    });

    ipcMain.handle('ponpon:reminders-delete', (_event, id) => {
      return remindersService?.deleteReminder(id) ?? { ok: false, error: 'Reminders service unavailable.' };
    });

    ipcMain.handle('ponpon:reminders-set-settings', (_event, payload) => {
      return remindersService?.setSettings(payload) ?? { ok: false, error: 'Reminders service unavailable.' };
    });

    ipcMain.handle('ponpon:reminders-dismiss-bubble', (_event, bubbleId) => {
      return remindersService?.dismissBubble(bubbleId) ?? null;
    });

    ipcMain.handle('ponpon:reminders-ack-missed', (_event, id) => {
      return remindersService?.acknowledgeMissed(typeof id === 'string' ? id : undefined) ?? null;
    });

    ipcMain.handle('ponpon:drawer-get', () => {
      return fileDrawerService?.getSnapshot() ?? null;
    });

    ipcMain.handle('ponpon:drawer-refresh', () => {
      return fileDrawerService?.refreshAvailability() ?? null;
    });

    ipcMain.handle('ponpon:drawer-add', (_event, paths) => {
      return (
        fileDrawerService?.addFiles(paths) ?? {
          ok: false,
          addedCount: 0,
          duplicateCount: 0,
          rejectedCount: 0,
          error: 'File Drawer service unavailable.',
          snapshot: { entries: [], lastDropFeedback: null },
        }
      );
    });

    ipcMain.handle('ponpon:drawer-remove', (_event, id) => {
      return fileDrawerService?.removeEntry(id) ?? { ok: false, error: 'File Drawer service unavailable.' };
    });

    ipcMain.handle('ponpon:drawer-start-drag', (event, id) => {
      return (
        fileDrawerService?.startDrag(event.sender, id) ?? {
          ok: false,
          reason: 'service-unavailable',
          id,
        }
      );
    });

    ipcMain.handle('ponpon:anti-distraction-get', () => {
      return antiDistractionService?.getSnapshot() ?? null;
    });

    ipcMain.handle('ponpon:anti-distraction-start-pairing', () => {
      return antiDistractionService?.startPairing() ?? { ok: false, port: null, pairingCode: null, expiresAtMs: null, error: 'Service unavailable.' };
    });

    ipcMain.handle('ponpon:anti-distraction-unpair', () => {
      return antiDistractionService?.unpairExtension() ?? null;
    });

    ipcMain.handle('ponpon:anti-distraction-add-site', (_event, payload) => {
      return antiDistractionService?.addSiteRule(payload) ?? { ok: false, error: 'Service unavailable.' };
    });

    ipcMain.handle('ponpon:anti-distraction-update-site', (_event, payload) => {
      return antiDistractionService?.updateSiteRule(payload) ?? { ok: false, error: 'Service unavailable.' };
    });

    ipcMain.handle('ponpon:anti-distraction-remove-site', (_event, id) => {
      return antiDistractionService?.removeSiteRule(id) ?? { ok: false, error: 'Service unavailable.' };
    });

    ipcMain.handle('ponpon:anti-distraction-update-settings', (_event, payload) => {
      return antiDistractionService?.updateSettings(payload) ?? { ok: false, error: 'Service unavailable.' };
    });

    ipcMain.handle('ponpon:anti-distraction-reset-usage', (_event, domain) => {
      return antiDistractionService?.resetDailyUsage(typeof domain === 'string' ? domain : undefined) ?? null;
    });

    ipcMain.handle('ponpon:anti-distraction-delete-history', () => {
      return antiDistractionService?.deleteUsageHistory() ?? null;
    });

    ipcMain.handle('ponpon:anti-distraction-dismiss-warning', (_event, options) => {
      return antiDistractionService?.dismissWarning(options && typeof options === 'object' ? options : {}) ?? null;
    });

    ipcMain.on('ponpon:renderer-action', (_event, payload) => {
      if (!payload) return;
      if (payload.action === 'quit') {
        isQuitting = true;
        app.quit();
      } else if (payload.action === 'restore-center') {
        restoreWindowToPrimaryCenter();
      } else if (payload.action === 'hide-window') {
        const currentWin = getMainWindow();
        if (currentWin && !currentWin.isDestroyed()) currentWin.hide();
      }
    });

    powerMonitor.on('suspend', () => {
      logMessage('INFO', 'Windows power suspend detected');
      antiDistractionService?.setSystemSuspended(true);
      sendCommandToRenderer('power-suspend', { ts: Date.now() }, { skipShow: true });
    });

    powerMonitor.on('resume', () => {
      logMessage('INFO', 'Windows power resume detected');
      antiDistractionService?.setSystemSuspended(false);
      sendCommandToRenderer('power-resume', { ts: Date.now() }, { skipShow: true });
      remindersService?.tickNow();
    });

    ipcMain.handle('ponpon:get-displays', () => {
      const primaryId = screen.getPrimaryDisplay().id;
      return screen.getAllDisplays().map((d, idx) => ({
        id: d.id,
        label: d.id === primaryId ? `Primary Display (${d.bounds.width}×${d.bounds.height})` : `Display ${idx + 1} (${d.bounds.width}×${d.bounds.height})`,
        bounds: d.workArea,
        isPrimary: d.id === primaryId,
      }));
    });

    ipcMain.handle('ponpon:move-to-display', (_event, displayId) => {
      return moveWindowToDisplay(displayId);
    });

    screen.on('display-metrics-changed', () => syncDisplayBounds());
    screen.on('display-added', () => syncDisplayBounds());
    screen.on('display-removed', () => restoreWindowToPrimaryCenter());

    win.on('close', (event) => {
      if (!isQuitting) {
        event.preventDefault();
        win.hide();
      }
    });
  }).catch((err) => {
    logMessage('ERROR', 'Fatal error during app.whenReady', String(err));
    dialog.showErrorBox('Ponpon Startup Failure', String(err));
    app.quit();
  });

  app.on('window-all-closed', () => {
    if (isQuitting) {
      void antiDistractionService?.destroy();
      remindersService?.destroy();
      trayController?.destroy();
      app.quit();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    void antiDistractionService?.destroy();
    remindersService?.destroy();
    trayController?.destroy();
    logMessage('INFO', 'Ponpon shutting down cleanly');
  });
}
