'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const VALID_TRAY_EVENTS = new Set([
  'feed-seed',
  'nap',
  'wake',
  'zoomies',
  'hide-edge',
  'play-ball',
  'kick-ball',
  'dismiss-ball',
  'toggle-house',
  'set-scale',
  'restore-center',
  'toggle-visibility',
  'break-open',
  'break-show-timer',
  'break-toggle-floating',
  'break-pause',
  'break-resume',
  'break-skip',
  'break-end',
  'open-reminders',
  'open-file-drawer',
  'open-anti-distraction',
  'power-suspend',
  'power-resume',
]);

contextBridge.exposeInMainWorld('ponponDesktop', {
  isElectron: true,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  setIgnoreMouseEvents(ignore) {
    ipcRenderer.send('ponpon:set-ignore-mouse', Boolean(ignore));
  },
  reportDiagnostics(payload) {
    ipcRenderer.send('ponpon:diagnostics', payload);
  },
  reportState(statePayload) {
    ipcRenderer.send('ponpon:state-sync', statePayload);
  },
  requestAction(action, value) {
    ipcRenderer.send('ponpon:renderer-action', { action, value });
  },
  loadBreakState() {
    return ipcRenderer.invoke('ponpon:load-break-state');
  },
  saveBreakState(payload) {
    return ipcRenderer.invoke('ponpon:save-break-state', payload);
  },
  getFirstArrivalState() {
    return ipcRenderer.invoke('ponpon:first-arrival-get');
  },
  updateFirstArrivalState(patch) {
    return ipcRenderer.invoke('ponpon:first-arrival-update', patch);
  },
  getReminders() {
    return ipcRenderer.invoke('ponpon:reminders-get');
  },
  createReminder(payload) {
    return ipcRenderer.invoke('ponpon:reminders-create', payload);
  },
  updateReminder(payload) {
    return ipcRenderer.invoke('ponpon:reminders-update', payload);
  },
  deleteReminder(id) {
    return ipcRenderer.invoke('ponpon:reminders-delete', id);
  },
  setReminderSettings(payload) {
    return ipcRenderer.invoke('ponpon:reminders-set-settings', payload);
  },
  dismissReminderBubble(bubbleId) {
    return ipcRenderer.invoke('ponpon:reminders-dismiss-bubble', bubbleId);
  },
  acknowledgeMissedReminder(id) {
    return ipcRenderer.invoke('ponpon:reminders-ack-missed', id);
  },
  onRemindersSync(callback) {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, snapshot) => {
      if (snapshot && typeof snapshot === 'object') {
        callback(snapshot);
      }
    };
    ipcRenderer.on('ponpon:reminders-sync', handler);
    return () => ipcRenderer.removeListener('ponpon:reminders-sync', handler);
  },
  getPathForFile(file) {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') {
        return webUtils.getPathForFile(file) || null;
      }
    } catch {
      // Fallback ignored if unsupported
    }
    return typeof file?.path === 'string' && file.path.trim() ? file.path : null;
  },
  getFileDrawer() {
    return ipcRenderer.invoke('ponpon:drawer-get');
  },
  refreshFileDrawer() {
    return ipcRenderer.invoke('ponpon:drawer-refresh');
  },
  addDrawerFiles(paths) {
    return ipcRenderer.invoke('ponpon:drawer-add', paths);
  },
  removeDrawerFile(id) {
    return ipcRenderer.invoke('ponpon:drawer-remove', id);
  },
  startDrawerFileDrag(id) {
    return ipcRenderer.invoke('ponpon:drawer-start-drag', id);
  },
  onFileDrawerSync(callback) {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, snapshot) => {
      if (snapshot && typeof snapshot === 'object') {
        callback(snapshot);
      }
    };
    ipcRenderer.on('ponpon:drawer-sync', handler);
    return () => ipcRenderer.removeListener('ponpon:drawer-sync', handler);
  },
  onDrawerDragEnd(callback) {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, info) => callback(info && typeof info === 'object' ? info : undefined);
    ipcRenderer.on('ponpon:drawer-drag-end', handler);
    return () => ipcRenderer.removeListener('ponpon:drawer-drag-end', handler);
  },
  getAntiDistractionSnapshot() {
    return ipcRenderer.invoke('ponpon:anti-distraction-get');
  },
  startAntiDistractionPairing() {
    return ipcRenderer.invoke('ponpon:anti-distraction-start-pairing');
  },
  unpairAntiDistractionExtension() {
    return ipcRenderer.invoke('ponpon:anti-distraction-unpair');
  },
  addAntiDistractionSite(payload) {
    return ipcRenderer.invoke('ponpon:anti-distraction-add-site', payload);
  },
  updateAntiDistractionSite(payload) {
    return ipcRenderer.invoke('ponpon:anti-distraction-update-site', payload);
  },
  removeAntiDistractionSite(id) {
    return ipcRenderer.invoke('ponpon:anti-distraction-remove-site', id);
  },
  updateAntiDistractionSettings(payload) {
    return ipcRenderer.invoke('ponpon:anti-distraction-update-settings', payload);
  },
  resetAntiDistractionUsage(domain) {
    return ipcRenderer.invoke('ponpon:anti-distraction-reset-usage', domain);
  },
  deleteAntiDistractionHistory() {
    return ipcRenderer.invoke('ponpon:anti-distraction-delete-history');
  },
  dismissAntiDistractionWarning(options) {
    return ipcRenderer.invoke('ponpon:anti-distraction-dismiss-warning', options);
  },
  onAntiDistractionSync(callback) {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, snapshot) => {
      if (snapshot && typeof snapshot === 'object') {
        callback(snapshot);
      }
    };
    ipcRenderer.on('ponpon:anti-distraction-sync', handler);
    return () => ipcRenderer.removeListener('ponpon:anti-distraction-sync', handler);
  },
  onAntiDistractionIntervene(callback) {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, bubble) => {
      if (bubble && typeof bubble === 'object') {
        callback(bubble);
      }
    };
    ipcRenderer.on('ponpon:anti-distraction-intervene', handler);
    return () => ipcRenderer.removeListener('ponpon:anti-distraction-intervene', handler);
  },
  getDisplays() {
    return ipcRenderer.invoke('ponpon:get-displays');
  },
  moveToDisplay(displayId) {
    return ipcRenderer.invoke('ponpon:move-to-display', displayId);
  },
  onCommand(callback) {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => {
      if (payload && VALID_TRAY_EVENTS.has(payload.action)) {
        callback(payload);
      }
    };
    ipcRenderer.on('ponpon:command', handler);
    return () => ipcRenderer.removeListener('ponpon:command', handler);
  },
});
