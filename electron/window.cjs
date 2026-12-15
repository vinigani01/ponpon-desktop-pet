'use strict';

const fs = require('fs');
const path = require('path');
const { BrowserWindow, screen, dialog } = require('electron');
const { logMessage } = require('./lifecycle.cjs');

let mainWindow = null;
let activeDisplayId = null;
let readyWatchdog = null;

function getSafeWorkArea(displayId) {
  const displays = screen.getAllDisplays();
  const target =
    (displayId != null && displays.find((d) => d.id === displayId)) ||
    screen.getPrimaryDisplay();

  activeDisplayId = target.id;
  const wa = target.workArea;
  return {
    displayId: target.id,
    x: Math.round(wa.x),
    y: Math.round(wa.y),
    width: Math.max(480, Math.round(wa.width)),
    height: Math.max(360, Math.round(wa.height)),
  };
}

function showWindowReliably(win) {
  if (!win || win.isDestroyed()) return;
  try {
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) win.show();
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
  } catch (err) {
    logMessage('WARN', 'showWindowReliably encountered an error', String(err));
  }
}

function createPetWindow({ distHtmlPath, preloadPath, onVisibilityChanged }) {
  const bounds = getSafeWorkArea(null);

  logMessage('INFO', 'Creating transparent frameless BrowserWindow', bounds);

  mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      webgl: true,
    },
  });

  // Start click-through on transparent background while still forwarding mousemove to detect hover over Ponpon/House
  mainWindow.setIgnoreMouseEvents(true, { forward: true });
  mainWindow.setAlwaysOnTop(true, 'screen-saver');

  // Watchdog ensures window never remains hidden silently if ready-to-show is delayed
  clearTimeout(readyWatchdog);
  readyWatchdog = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      logMessage('WARN', 'ready-to-show watchdog triggered; forcing window visible');
      showWindowReliably(mainWindow);
      onVisibilityChanged?.(true);
    }
  }, 2500);

  mainWindow.once('ready-to-show', () => {
    clearTimeout(readyWatchdog);
    logMessage('INFO', 'BrowserWindow ready-to-show fired');
    showWindowReliably(mainWindow);
    onVisibilityChanged?.(true);
  });

  mainWindow.on('show', () => onVisibilityChanged?.(true));
  mainWindow.on('hide', () => onVisibilityChanged?.(false));

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    logMessage('ERROR', 'Renderer failed to load', { errorCode, errorDescription, validatedURL });
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    logMessage('ERROR', 'Renderer process gone; attempting recovery reload', details);
    if (mainWindow && !mainWindow.isDestroyed()) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadFile(distHtmlPath).catch((err) => {
            logMessage('ERROR', 'Recovery loadFile failed', String(err));
          });
        }
      }, 600);
    }
  });

  mainWindow.webContents.on('unresponsive', () => {
    logMessage('WARN', 'Renderer became unresponsive');
  });

  mainWindow.on('closed', () => {
    clearTimeout(readyWatchdog);
    mainWindow = null;
  });

  if (!fs.existsSync(distHtmlPath)) {
    const msg = `Built renderer entry not found at ${distHtmlPath}. Run "npm run build" first.`;
    logMessage('ERROR', msg);
    dialog.showErrorBox('Ponpon Startup Error', msg);
  } else {
    mainWindow.loadFile(distHtmlPath).catch((err) => {
      logMessage('ERROR', 'Failed to load dist/index.html', String(err));
    });
  }

  return mainWindow;
}

function restoreWindowToPrimaryCenter() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = getSafeWorkArea(null);
  mainWindow.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
  });
  showWindowReliably(mainWindow);
  mainWindow.webContents.send('ponpon:command', { action: 'restore-center' });
  logMessage('INFO', 'Restored Ponpon window to primary display center', bounds);
}

function moveWindowToDisplay(displayId) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const bounds = getSafeWorkArea(displayId);
  mainWindow.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
  });
  showWindowReliably(mainWindow);
  mainWindow.webContents.send('ponpon:command', { action: 'restore-center' });
  return true;
}

function toggleWindowVisibility() {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
    return false;
  }
  showWindowReliably(mainWindow);
  return true;
}

function syncDisplayBounds() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = getSafeWorkArea(activeDisplayId);
  mainWindow.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
  });
}

function getMainWindow() {
  return mainWindow;
}

module.exports = {
  createPetWindow,
  restoreWindowToPrimaryCenter,
  moveWindowToDisplay,
  toggleWindowVisibility,
  syncDisplayBounds,
  getMainWindow,
  showWindowReliably,
};
