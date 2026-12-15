'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { detectPriorUserDataFootprint } = require('./firstArrival.cjs');

let logFilePath = null;

function ensureWritableDir(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const probe = path.join(dirPath, '.write-probe');
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function logMessage(level, message, details) {
  const ts = new Date().toISOString();
  const suffix = details !== undefined ? ` | ${typeof details === 'string' ? details : JSON.stringify(details)}` : '';
  const line = `[${ts}] [${level}] ${message}${suffix}`;
  if (level === 'ERROR') {
    console.error(line);
  } else {
    console.log(line);
  }
  if (logFilePath) {
    try {
      fs.appendFileSync(logFilePath, line + '\n');
    } catch {
      // Best-effort file logging only
    }
  }
}

/**
 * Configures dedicated writable userData, sessionData, and Chromium disk-cache
 * directories BEFORE app.whenReady() to eliminate Chromium cache permission errors on Windows.
 */
function configureAppPaths(app) {
  const baseCandidates = [
    path.join(app.getPath('appData'), 'PonponDesktopPet'),
    path.join(os.homedir(), '.ponpon-desktop-pet'),
    path.join(os.tmpdir(), 'PonponDesktopPet'),
  ];

  let chosenUserData = baseCandidates[baseCandidates.length - 1];
  for (const candidate of baseCandidates) {
    if (ensureWritableDir(candidate)) {
      chosenUserData = candidate;
      break;
    }
  }

  // Must run BEFORE creating SessionData/DiskCache/Logs or writing startup.log
  const preExistingFootprint = detectPriorUserDataFootprint(chosenUserData);

  const sessionDir = path.join(chosenUserData, 'SessionData');
  const cacheDir = path.join(chosenUserData, 'DiskCache');
  const logsDir = path.join(chosenUserData, 'Logs');

  ensureWritableDir(sessionDir);
  ensureWritableDir(cacheDir);
  ensureWritableDir(logsDir);

  logFilePath = path.join(logsDir, 'startup.log');

  app.setPath('userData', chosenUserData);
  app.setPath('sessionData', sessionDir);
  app.commandLine.appendSwitch('disk-cache-dir', cacheDir);

  logMessage('INFO', 'Configured writable Electron paths', {
    userData: chosenUserData,
    sessionDir,
    cacheDir,
    preExistingFootprint,
    node: process.version,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    platform: process.platform,
    arch: process.arch,
  });

  return { chosenUserData, sessionDir, cacheDir, logsDir, preExistingFootprint };
}

/**
 * Acquires a reliable single-instance lock without silently exiting on false lock failures.
 */
function acquireSingleInstance(app, onSecondInstance) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    logMessage('WARN', 'Another Ponpon instance already holds the single-instance lock. Exiting secondary instance.');
    app.quit();
    return false;
  }

  app.on('second-instance', (_event, argv) => {
    logMessage('INFO', 'Second instance launch intercepted; restoring primary window.', { argv });
    if (typeof onSecondInstance === 'function') {
      onSecondInstance();
    }
  });

  return true;
}

function getStartupSetting(app) {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    return false;
  }
  try {
    return Boolean(app.getLoginItemSettings().openAtLogin);
  } catch (err) {
    logMessage('WARN', 'Failed to query login item settings', String(err));
    return false;
  }
}

function setStartupSetting(app, enabled) {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    return false;
  }
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      path: process.execPath,
    });
    logMessage('INFO', `Updated Start with Windows setting: ${Boolean(enabled)}`);
    return Boolean(enabled);
  } catch (err) {
    logMessage('ERROR', 'Failed to update login item settings', String(err));
    return false;
  }
}

module.exports = {
  configureAppPaths,
  acquireSingleInstance,
  getStartupSetting,
  setStartupSetting,
  logMessage,
};
