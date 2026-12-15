'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const VALID_EARLY_OFFSETS = new Set([0, 5, 10, 15, 30, 60]);
const MAX_TITLE_LEN = 240;

function makeId(prefix) {
  if (typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function sanitizeEarlyMinutes(value) {
  const n = Number(value);
  return VALID_EARLY_OFFSETS.has(n) ? n : 0;
}

function parseLocalDateTime(dateStr, timeStr) {
  if (typeof dateStr !== 'string' || typeof timeStr !== 'string') {
    return { ok: false, error: 'Please select a valid date and time.' };
  }
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!dateMatch || !timeMatch) {
    return { ok: false, error: 'Please enter a valid date and time.' };
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return { ok: false, error: 'Date or time value is out of range.' };
  }

  const localDate = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    Number.isNaN(localDate.getTime()) ||
    localDate.getFullYear() !== year ||
    localDate.getMonth() !== month - 1 ||
    localDate.getDate() !== day
  ) {
    return { ok: false, error: 'That calendar date does not exist.' };
  }

  if (localDate.getHours() !== hour || localDate.getMinutes() !== minute) {
    return {
      ok: false,
      error: 'That local time is skipped due to a daylight saving time shift. Please pick another time.',
    };
  }

  return {
    ok: true,
    scheduledAtMs: localDate.getTime(),
    dateStr: dateStr.trim(),
    timeStr: timeStr.trim(),
  };
}

function validateReminderInput(input, nowMs = Date.now()) {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'Invalid reminder data.' };
  }
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) {
    return { ok: false, error: 'Please enter a reminder message.' };
  }
  if (title.length > MAX_TITLE_LEN) {
    return { ok: false, error: `Reminder message must be ${MAX_TITLE_LEN} characters or fewer.` };
  }

  const parsed = parseLocalDateTime(input.dateStr, input.timeStr);
  if (!parsed.ok) {
    return parsed;
  }

  if (parsed.scheduledAtMs <= nowMs) {
    return { ok: false, error: 'Please choose a future date and time.' };
  }

  return {
    ok: true,
    title,
    dateStr: parsed.dateStr,
    timeStr: parsed.timeStr,
    scheduledAtMs: parsed.scheduledAtMs,
    earlyReminderMinutes: sanitizeEarlyMinutes(input.earlyReminderMinutes),
  };
}

function sanitizeReminderRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.title !== 'string' || !raw.title.trim()) return null;
  if (typeof raw.scheduledAtMs !== 'number' || !Number.isFinite(raw.scheduledAtMs)) return null;

  return {
    id: raw.id,
    title: raw.title.trim().slice(0, MAX_TITLE_LEN),
    dateStr: typeof raw.dateStr === 'string' ? raw.dateStr : '',
    timeStr: typeof raw.timeStr === 'string' ? raw.timeStr : '',
    scheduledAtMs: raw.scheduledAtMs,
    earlyReminderMinutes: sanitizeEarlyMinutes(raw.earlyReminderMinutes),
    earlyDelivered: Boolean(raw.earlyDelivered),
    delivered: Boolean(raw.delivered),
    missed: Boolean(raw.missed),
    missedAcknowledged: Boolean(raw.missedAcknowledged),
    dismissed: Boolean(raw.dismissed),
    desktopNotified: Boolean(raw.desktopNotified),
    createdAtMs: typeof raw.createdAtMs === 'number' && Number.isFinite(raw.createdAtMs) ? raw.createdAtMs : Date.now(),
    firedAtMs: typeof raw.firedAtMs === 'number' && Number.isFinite(raw.firedAtMs) ? raw.firedAtMs : null,
  };
}

class RemindersStore {
  constructor(options = {}) {
    this.filePath = options.filePath || null;
    this.log = typeof options.log === 'function' ? options.log : () => {};
    this.isNotificationsSupported =
      typeof options.isNotificationsSupported === 'function' ? options.isNotificationsSupported : () => false;
    this.sendDesktopNotification =
      typeof options.sendDesktopNotification === 'function' ? options.sendDesktopNotification : null;
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;

    this.reminders = [];
    this.activeBubbles = [];
    this.settings = { desktopNotificationsEnabled: false };
    this.rendererPetVisible = true;
  }

  setRendererPetVisible(visible) {
    this.rendererPetVisible = Boolean(visible);
  }

  sortReminders() {
    this.reminders.sort((a, b) => a.scheduledAtMs - b.scheduledAtMs || a.createdAtMs - b.createdAtMs);
  }

  loadFromDisk(nowMs = Date.now()) {
    this.reminders = [];
    this.activeBubbles = [];
    this.settings = { desktopNotificationsEnabled: false };

    if (!this.filePath) {
      return this.getSnapshot();
    }

    const tmpPath = `${this.filePath}.tmp`;
    let parsed = null;

    for (const candidate of [this.filePath, tmpPath]) {
      try {
        if (fs.existsSync(candidate)) {
          const rawText = fs.readFileSync(candidate, 'utf8');
          const data = JSON.parse(rawText);
          if (data && typeof data === 'object') {
            parsed = data;
            break;
          }
        }
      } catch (err) {
        this.log('WARN', `Failed to parse reminders file ${candidate}; ignoring corrupted data`, String(err));
      }
    }

    let mutatedMissed = false;
    if (parsed) {
      if (parsed.settings && typeof parsed.settings === 'object') {
        this.settings.desktopNotificationsEnabled = Boolean(parsed.settings.desktopNotificationsEnabled);
      }
      if (Array.isArray(parsed.reminders)) {
        const seen = new Set();
        for (const entry of parsed.reminders) {
          const item = sanitizeReminderRecord(entry);
          if (!item || seen.has(item.id)) continue;
          seen.add(item.id);
          // Any undelivered reminder whose scheduled time elapsed while app was closed becomes missed once
          if (!item.delivered && nowMs >= item.scheduledAtMs) {
            item.delivered = true;
            item.earlyDelivered = true;
            item.missed = true;
            item.missedAcknowledged = false;
            item.firedAtMs = item.firedAtMs ?? nowMs;
            mutatedMissed = true;
          }
          this.reminders.push(item);
        }
      }
    }

    this.sortReminders();
    if (mutatedMissed) {
      this.saveToDisk(nowMs);
    }
    return this.getSnapshot();
  }

  saveToDisk(nowMs = Date.now()) {
    if (!this.filePath) return true;
    const tmpPath = `${this.filePath}.tmp`;
    const payload = {
      version: 1,
      reminders: this.reminders,
      settings: this.settings,
      savedAtMs: nowMs,
    };
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
      return true;
    } catch (err) {
      this.log('ERROR', 'Failed to atomically save reminders state', String(err));
      return false;
    }
  }

  emitChange() {
    if (this.onChange) {
      this.onChange(this.getSnapshot());
    }
  }

  getSnapshot() {
    const missedReminders = this.reminders.filter((r) => r.missed && !r.missedAcknowledged);
    return {
      reminders: this.reminders.map((r) => ({ ...r })),
      activeBubbles: this.activeBubbles.map((b) => ({ ...b })),
      missedReminders: missedReminders.map((r) => ({ ...r })),
      settings: { ...this.settings },
      desktopNotificationsSupported: Boolean(this.isNotificationsSupported()),
    };
  }

  createReminder(input, nowMs = Date.now()) {
    const validated = validateReminderInput(input, nowMs);
    if (!validated.ok) {
      return { ok: false, error: validated.error };
    }

    const earlyAtMs =
      validated.earlyReminderMinutes > 0
        ? validated.scheduledAtMs - validated.earlyReminderMinutes * 60_000
        : validated.scheduledAtMs;

    const item = {
      id: makeId('rem'),
      title: validated.title,
      dateStr: validated.dateStr,
      timeStr: validated.timeStr,
      scheduledAtMs: validated.scheduledAtMs,
      earlyReminderMinutes: validated.earlyReminderMinutes,
      earlyDelivered: validated.earlyReminderMinutes === 0 || earlyAtMs <= nowMs,
      delivered: false,
      missed: false,
      missedAcknowledged: false,
      dismissed: false,
      desktopNotified: false,
      createdAtMs: nowMs,
      firedAtMs: null,
    };

    this.reminders.push(item);
    this.sortReminders();
    this.saveToDisk(nowMs);
    const snap = this.getSnapshot();
    this.emitChange();
    return { ok: true, reminder: { ...item }, snapshot: snap };
  }

  updateReminder(input, nowMs = Date.now()) {
    if (!input || typeof input !== 'object' || typeof input.id !== 'string') {
      return { ok: false, error: 'Invalid reminder ID.' };
    }
    const idx = this.reminders.findIndex((r) => r.id === input.id);
    if (idx === -1) {
      return { ok: false, error: 'Reminder not found.' };
    }
    const validated = validateReminderInput(input, nowMs);
    if (!validated.ok) {
      return { ok: false, error: validated.error };
    }

    const earlyAtMs =
      validated.earlyReminderMinutes > 0
        ? validated.scheduledAtMs - validated.earlyReminderMinutes * 60_000
        : validated.scheduledAtMs;

    const updated = {
      ...this.reminders[idx],
      title: validated.title,
      dateStr: validated.dateStr,
      timeStr: validated.timeStr,
      scheduledAtMs: validated.scheduledAtMs,
      earlyReminderMinutes: validated.earlyReminderMinutes,
      earlyDelivered: validated.earlyReminderMinutes === 0 || earlyAtMs <= nowMs,
      delivered: false,
      missed: false,
      missedAcknowledged: false,
      dismissed: false,
      desktopNotified: false,
      firedAtMs: null,
    };
    this.reminders[idx] = updated;
    this.activeBubbles = this.activeBubbles.filter((b) => b.reminderId !== updated.id);
    this.sortReminders();
    this.saveToDisk(nowMs);
    const snap = this.getSnapshot();
    this.emitChange();
    return { ok: true, reminder: { ...updated }, snapshot: snap };
  }

  deleteReminder(id) {
    if (typeof id !== 'string' || !id.trim()) {
      return { ok: false, error: 'Invalid reminder ID.' };
    }
    const before = this.reminders.length;
    this.reminders = this.reminders.filter((r) => r.id !== id);
    this.activeBubbles = this.activeBubbles.filter((b) => b.reminderId !== id);
    if (this.reminders.length === before) {
      return { ok: false, error: 'Reminder not found.' };
    }
    this.saveToDisk();
    const snap = this.getSnapshot();
    this.emitChange();
    return { ok: true, snapshot: snap };
  }

  setSettings(nextSettings) {
    if (!nextSettings || typeof nextSettings !== 'object') {
      return { ok: false, error: 'Invalid reminder settings.' };
    }
    this.settings = {
      desktopNotificationsEnabled: Boolean(nextSettings.desktopNotificationsEnabled),
    };
    this.saveToDisk();
    const snap = this.getSnapshot();
    this.emitChange();
    return { ok: true, snapshot: snap };
  }

  dismissBubble(bubbleId) {
    if (typeof bubbleId !== 'string') return this.getSnapshot();
    const target = this.activeBubbles.find((b) => b.id === bubbleId);
    this.activeBubbles = this.activeBubbles.filter((b) => b.id !== bubbleId);
    if (target && target.kind === 'due') {
      const rem = this.reminders.find((r) => r.id === target.reminderId);
      if (rem) rem.dismissed = true;
      this.saveToDisk();
    }
    const snap = this.getSnapshot();
    this.emitChange();
    return snap;
  }

  acknowledgeMissed(id) {
    let changed = false;
    for (const r of this.reminders) {
      if (r.missed && !r.missedAcknowledged && (!id || r.id === id)) {
        r.missedAcknowledged = true;
        r.dismissed = true;
        changed = true;
      }
    }
    if (changed) {
      this.saveToDisk();
      this.emitChange();
    }
    return this.getSnapshot();
  }

  markDesktopNotified(reminderId, bubbleId) {
    const rem = this.reminders.find((r) => r.id === reminderId);
    if (rem && !rem.desktopNotified) {
      rem.desktopNotified = true;
      this.saveToDisk();
    }
    const bub = this.activeBubbles.find((b) => b.id === bubbleId);
    if (bub && !bub.desktopNotified) {
      bub.desktopNotified = true;
      this.emitChange();
    }
  }

  tick(nowMs = Date.now(), petAvailable = true) {
    let changed = false;

    for (const r of this.reminders) {
      if (r.delivered) continue;

      if (nowMs >= r.scheduledAtMs) {
        r.delivered = true;
        r.earlyDelivered = true;
        r.firedAtMs = nowMs;
        changed = true;

        if (!petAvailable) {
          r.missed = true;
          r.missedAcknowledged = false;
        } else {
          r.missed = false;
          const bubble = {
            id: makeId('bub'),
            reminderId: r.id,
            kind: 'due',
            title: r.title,
            scheduledAtMs: r.scheduledAtMs,
            earlyMinutes: 0,
            createdAtMs: nowMs,
            desktopNotified: false,
          };
          if (!this.activeBubbles.some((b) => b.reminderId === r.id && b.kind === 'due')) {
            this.activeBubbles.push(bubble);
          }
          if (this.settings.desktopNotificationsEnabled && this.sendDesktopNotification) {
            this.sendDesktopNotification(bubble, () => this.markDesktopNotified(r.id, bubble.id));
          }
        }
        continue;
      }

      if (r.earlyReminderMinutes > 0 && !r.earlyDelivered) {
        const earlyAtMs = r.scheduledAtMs - r.earlyReminderMinutes * 60_000;
        if (nowMs >= earlyAtMs && petAvailable) {
          r.earlyDelivered = true;
          changed = true;
          const bubble = {
            id: makeId('bub'),
            reminderId: r.id,
            kind: 'early',
            title: r.title,
            scheduledAtMs: r.scheduledAtMs,
            earlyMinutes: r.earlyReminderMinutes,
            createdAtMs: nowMs,
            desktopNotified: false,
          };
          if (!this.activeBubbles.some((b) => b.reminderId === r.id && b.kind === 'early')) {
            this.activeBubbles.push(bubble);
          }
          if (this.settings.desktopNotificationsEnabled && this.sendDesktopNotification) {
            this.sendDesktopNotification(bubble, () => this.markDesktopNotified(r.id, bubble.id));
          }
        }
      }
    }

    if (changed) {
      this.saveToDisk(nowMs);
      this.emitChange();
    }
    return { changed, snapshot: this.getSnapshot() };
  }
}

function createRemindersService({ app, Notification, iconPath, getMainWindow, log }) {
  const filePath = path.join(app.getPath('userData'), 'reminders-state.json');

  const isNotificationsSupported = () => {
    try {
      return Boolean(Notification && typeof Notification.isSupported === 'function' && Notification.isSupported());
    } catch {
      return false;
    }
  };

  const sendDesktopNotification = (bubble, onActuallyShown) => {
    if (!isNotificationsSupported()) return false;
    try {
      const noteTitle =
        bubble.kind === 'early'
          ? `Ponpon Reminder (in ${bubble.earlyMinutes} min)`
          : 'Ponpon Reminder';
      const note = new Notification({
        title: noteTitle,
        body: bubble.title,
        icon: iconPath && fs.existsSync(iconPath) ? iconPath : undefined,
        silent: true,
        timeoutType: 'default',
      });
      note.once('show', () => {
        if (typeof onActuallyShown === 'function') onActuallyShown();
      });
      note.once('failed', (_event, err) => {
        if (log) log('WARN', 'Windows desktop notification was suppressed or failed', String(err || 'unknown'));
      });
      note.once('click', () => {
        const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
        if (win && !win.isDestroyed()) {
          if (win.isMinimized()) win.restore();
          if (!win.isVisible()) win.show();
          win.moveTop();
        }
      });
      note.show();
      return true;
    } catch (err) {
      if (log) log('WARN', 'Failed to invoke desktop notification', String(err));
      return false;
    }
  };

  const emitSync = (snapshot) => {
    const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
    if (win && !win.isDestroyed()) {
      win.webContents.send('ponpon:reminders-sync', snapshot);
    }
  };

  const store = new RemindersStore({
    filePath,
    log,
    isNotificationsSupported,
    sendDesktopNotification,
    onChange: emitSync,
  });

  store.loadFromDisk(Date.now());

  const computePetAvailable = () => {
    const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
    if (!win || win.isDestroyed()) return false;
    if (!win.isVisible() || win.isMinimized()) return false;
    return store.rendererPetVisible;
  };

  const timerId = setInterval(() => {
    store.tick(Date.now(), computePetAvailable());
  }, 1000);

  return {
    getSnapshot: () => store.getSnapshot(),
    createReminder: (input) => store.createReminder(input, Date.now()),
    updateReminder: (input) => store.updateReminder(input, Date.now()),
    deleteReminder: (id) => store.deleteReminder(id),
    setSettings: (next) => store.setSettings(next),
    dismissBubble: (bubbleId) => store.dismissBubble(bubbleId),
    acknowledgeMissed: (id) => store.acknowledgeMissed(id),
    setRendererPetVisible: (visible) => {
      store.setRendererPetVisible(visible);
      store.tick(Date.now(), computePetAvailable());
    },
    tickNow: () => store.tick(Date.now(), computePetAvailable()),
    destroy: () => {
      clearInterval(timerId);
    },
  };
}

module.exports = {
  RemindersStore,
  createRemindersService,
  parseLocalDateTime,
  validateReminderInput,
  sanitizeReminderRecord,
};
