import type { CreateReminderInput, EarlyReminderMinutes } from './types';

export const VALID_EARLY_OFFSETS: ReadonlySet<number> = new Set([0, 5, 10, 15, 30, 60]);
export const MAX_REMINDER_TITLE_LEN = 240;

export type ParsedLocalDateTime =
  | { ok: true; scheduledAtMs: number; dateStr: string; timeStr: string }
  | { ok: false; error: string };

export function sanitizeEarlyMinutes(value: unknown): EarlyReminderMinutes {
  const num = Number(value);
  if (VALID_EARLY_OFFSETS.has(num)) {
    return num as EarlyReminderMinutes;
  }
  return 0;
}

/**
 * Parses local YYYY-MM-DD and HH:MM strictly, verifying calendar validity and
 * detecting nonexistent spring-forward DST hours cleanly.
 */
export function parseLocalDateTime(dateStr: string, timeStr: string): ParsedLocalDateTime {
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

export function validateReminderInput(
  input: CreateReminderInput,
  nowMs = Date.now()
):
  | {
      ok: true;
      title: string;
      dateStr: string;
      timeStr: string;
      scheduledAtMs: number;
      earlyReminderMinutes: EarlyReminderMinutes;
    }
  | { ok: false; error: string } {
  const rawTitle = typeof input.title === 'string' ? input.title.trim() : '';
  if (!rawTitle) {
    return { ok: false, error: 'Please enter a reminder message.' };
  }
  if (rawTitle.length > MAX_REMINDER_TITLE_LEN) {
    return {
      ok: false,
      error: `Reminder message must be ${MAX_REMINDER_TITLE_LEN} characters or fewer.`,
    };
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
    title: rawTitle,
    dateStr: parsed.dateStr,
    timeStr: parsed.timeStr,
    scheduledAtMs: parsed.scheduledAtMs,
    earlyReminderMinutes: sanitizeEarlyMinutes(input.earlyReminderMinutes),
  };
}

export function formatLocalDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatLocalTimeInput(d: Date): string {
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

export function getDefaultReminderDateTime(nowMs = Date.now(), offsetMinutes = 10): {
  dateStr: string;
  timeStr: string;
} {
  const target = new Date(nowMs + offsetMinutes * 60_000);
  target.setSeconds(0, 0);
  return {
    dateStr: formatLocalDateInput(target),
    timeStr: formatLocalTimeInput(target),
  };
}

export function formatReminderDisplayDateTime(scheduledAtMs: number, nowMs = Date.now()): string {
  const d = new Date(scheduledAtMs);
  const today = new Date(nowMs);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);

  const timeFormatted = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  const isSameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (isSameDay(d, today)) {
    return `Today · ${timeFormatted}`;
  }
  if (isSameDay(d, tomorrow)) {
    return `Tomorrow · ${timeFormatted}`;
  }
  const dateFormatted = d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: d.getFullYear() !== today.getFullYear() ? 'numeric' : undefined,
  });
  return `${dateFormatted} · ${timeFormatted}`;
}
