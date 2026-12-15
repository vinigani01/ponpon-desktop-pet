import type {
  CreateReminderInput,
  ReminderActionResult,
  ReminderBubbleItem,
  ReminderItem,
  ReminderSettings,
  RemindersStateSnapshot,
  UpdateReminderInput,
} from './types';
import { sanitizeEarlyMinutes, validateReminderInput } from './validation';

const STORAGE_KEY = 'ponpon.reminders.v1';

interface PersistedRemindersFile {
  version: 1;
  reminders: ReminderItem[];
  settings: ReminderSettings;
  savedAtMs: number;
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function sanitizeReminderItem(raw: unknown): ReminderItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<ReminderItem>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (typeof r.title !== 'string' || !r.title.trim()) return null;
  if (typeof r.scheduledAtMs !== 'number' || !Number.isFinite(r.scheduledAtMs)) return null;

  return {
    id: r.id,
    title: r.title.trim().slice(0, 240),
    dateStr: typeof r.dateStr === 'string' ? r.dateStr : '',
    timeStr: typeof r.timeStr === 'string' ? r.timeStr : '',
    scheduledAtMs: r.scheduledAtMs,
    earlyReminderMinutes: sanitizeEarlyMinutes(r.earlyReminderMinutes),
    earlyDelivered: Boolean(r.earlyDelivered),
    delivered: Boolean(r.delivered),
    missed: Boolean(r.missed),
    missedAcknowledged: Boolean(r.missedAcknowledged),
    dismissed: Boolean(r.dismissed),
    desktopNotified: Boolean(r.desktopNotified),
    createdAtMs: typeof r.createdAtMs === 'number' && Number.isFinite(r.createdAtMs) ? r.createdAtMs : Date.now(),
    firedAtMs: typeof r.firedAtMs === 'number' && Number.isFinite(r.firedAtMs) ? r.firedAtMs : null,
  };
}

export class RemindersEngine {
  private reminders: ReminderItem[] = [];
  private activeBubbles: ReminderBubbleItem[] = [];
  private settings: ReminderSettings = { desktopNotificationsEnabled: false };
  private desktopNotificationsSupported = false;
  private onNotify?: (bubble: ReminderBubbleItem) => boolean;

  constructor(options?: {
    desktopNotificationsSupported?: boolean;
    onNotify?: (bubble: ReminderBubbleItem) => boolean;
  }) {
    this.desktopNotificationsSupported = Boolean(options?.desktopNotificationsSupported);
    this.onNotify = options?.onNotify;
  }

  public loadFromLocalStorage(nowMs = Date.now()): RemindersStateSnapshot {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          return this.hydrate(JSON.parse(raw), nowMs);
        }
      }
    } catch {
      // Corrupted or restricted localStorage entry -> safely recover empty state
    }
    return this.getSnapshot();
  }

  public saveToLocalStorage(nowMs = Date.now()): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.toPersistedPayload(nowMs)));
      }
    } catch {
      // Ignore storage quota / iframe SecurityError
    }
  }

  public toPersistedPayload(nowMs = Date.now()): PersistedRemindersFile {
    return {
      version: 1,
      reminders: this.reminders.map((r) => ({ ...r })),
      settings: { ...this.settings },
      savedAtMs: nowMs,
    };
  }

  /**
   * Hydrates persisted reminders on startup. Any undelivered reminder whose scheduled
   * time already passed while the app was closed is marked missed (never re-fired as a live popup).
   */
  public hydrate(raw: unknown, nowMs = Date.now()): RemindersStateSnapshot {
    this.reminders = [];
    this.activeBubbles = [];
    if (raw && typeof raw === 'object') {
      const obj = raw as Partial<PersistedRemindersFile>;
      if (obj.settings && typeof obj.settings === 'object') {
        this.settings = {
          desktopNotificationsEnabled: Boolean(obj.settings.desktopNotificationsEnabled),
        };
      }
      if (Array.isArray(obj.reminders)) {
        const seenIds = new Set<string>();
        for (const entry of obj.reminders) {
          const item = sanitizeReminderItem(entry);
          if (!item || seenIds.has(item.id)) continue;
          seenIds.add(item.id);
          // Overdue while app was closed -> transition once to missed without re-firing on restarts
          if (!item.delivered && nowMs >= item.scheduledAtMs) {
            item.delivered = true;
            item.earlyDelivered = true;
            item.missed = true;
            item.missedAcknowledged = false;
            item.firedAtMs = item.firedAtMs ?? nowMs;
          }
          this.reminders.push(item);
        }
      }
    }
    this.sortReminders();
    return this.getSnapshot();
  }

  private sortReminders(): void {
    this.reminders.sort((a, b) => a.scheduledAtMs - b.scheduledAtMs || a.createdAtMs - b.createdAtMs);
  }

  public createReminder(input: CreateReminderInput, nowMs = Date.now()): ReminderActionResult {
    const validated = validateReminderInput(input, nowMs);
    if (!validated.ok) {
      return { ok: false, error: validated.error };
    }

    const earlyAtMs =
      validated.earlyReminderMinutes > 0
        ? validated.scheduledAtMs - validated.earlyReminderMinutes * 60_000
        : validated.scheduledAtMs;

    const item: ReminderItem = {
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
    return { ok: true, reminder: { ...item }, snapshot: this.getSnapshot() };
  }

  public updateReminder(input: UpdateReminderInput, nowMs = Date.now()): ReminderActionResult {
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

    const updated: ReminderItem = {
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
    return { ok: true, reminder: { ...updated }, snapshot: this.getSnapshot() };
  }

  public deleteReminder(id: string): ReminderActionResult {
    const before = this.reminders.length;
    this.reminders = this.reminders.filter((r) => r.id !== id);
    this.activeBubbles = this.activeBubbles.filter((b) => b.reminderId !== id);
    if (this.reminders.length === before) {
      return { ok: false, error: 'Reminder not found.' };
    }
    return { ok: true, snapshot: this.getSnapshot() };
  }

  public setDesktopNotificationsEnabled(enabled: boolean): RemindersStateSnapshot {
    this.settings = {
      desktopNotificationsEnabled: Boolean(enabled),
    };
    return this.getSnapshot();
  }

  public tick(nowMs = Date.now(), isPetAvailable = true): { changed: boolean; snapshot: RemindersStateSnapshot } {
    let changed = false;

    for (const r of this.reminders) {
      if (r.delivered) continue;

      // 1. Check main due time
      if (nowMs >= r.scheduledAtMs) {
        r.delivered = true;
        r.earlyDelivered = true;
        r.firedAtMs = nowMs;
        changed = true;

        if (!isPetAvailable) {
          r.missed = true;
          r.missedAcknowledged = false;
        } else {
          r.missed = false;
          const bubble: ReminderBubbleItem = {
            id: makeId('bub'),
            reminderId: r.id,
            kind: 'due',
            title: r.title,
            scheduledAtMs: r.scheduledAtMs,
            earlyMinutes: 0,
            createdAtMs: nowMs,
            desktopNotified: false,
          };
          if (this.settings.desktopNotificationsEnabled && this.onNotify) {
            const delivered = Boolean(this.onNotify(bubble));
            bubble.desktopNotified = delivered;
            r.desktopNotified = delivered;
          }
          if (!this.activeBubbles.some((b) => b.reminderId === r.id && b.kind === 'due')) {
            this.activeBubbles.push(bubble);
          }
        }
        continue;
      }

      // 2. Check early reminder offset
      if (r.earlyReminderMinutes > 0 && !r.earlyDelivered) {
        const earlyAtMs = r.scheduledAtMs - r.earlyReminderMinutes * 60_000;
        if (nowMs >= earlyAtMs && isPetAvailable) {
          r.earlyDelivered = true;
          changed = true;
          const bubble: ReminderBubbleItem = {
            id: makeId('bub'),
            reminderId: r.id,
            kind: 'early',
            title: r.title,
            scheduledAtMs: r.scheduledAtMs,
            earlyMinutes: r.earlyReminderMinutes,
            createdAtMs: nowMs,
            desktopNotified: false,
          };
          if (this.settings.desktopNotificationsEnabled && this.onNotify) {
            bubble.desktopNotified = Boolean(this.onNotify(bubble));
          }
          if (!this.activeBubbles.some((b) => b.reminderId === r.id && b.kind === 'early')) {
            this.activeBubbles.push(bubble);
          }
        }
      }
    }

    return { changed, snapshot: this.getSnapshot() };
  }

  public dismissBubble(bubbleId: string): RemindersStateSnapshot {
    const target = this.activeBubbles.find((b) => b.id === bubbleId);
    this.activeBubbles = this.activeBubbles.filter((b) => b.id !== bubbleId);
    if (target && target.kind === 'due') {
      const rem = this.reminders.find((r) => r.id === target.reminderId);
      if (rem) rem.dismissed = true;
    }
    return this.getSnapshot();
  }

  public acknowledgeMissed(id?: string): RemindersStateSnapshot {
    for (const r of this.reminders) {
      if (r.missed && !r.missedAcknowledged && (!id || r.id === id)) {
        r.missedAcknowledged = true;
        r.dismissed = true;
      }
    }
    return this.getSnapshot();
  }

  public getSnapshot(): RemindersStateSnapshot {
    const missedReminders = this.reminders.filter((r) => r.missed && !r.missedAcknowledged);
    return {
      reminders: this.reminders.map((r) => ({ ...r })),
      activeBubbles: this.activeBubbles.map((b) => ({ ...b })),
      missedReminders: missedReminders.map((r) => ({ ...r })),
      settings: { ...this.settings },
      desktopNotificationsSupported: this.desktopNotificationsSupported,
    };
  }
}
