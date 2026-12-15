export type EarlyReminderMinutes = 0 | 5 | 10 | 15 | 30 | 60;

export const EARLY_REMINDER_OPTIONS: ReadonlyArray<{ value: EarlyReminderMinutes; label: string }> = [
  { value: 0, label: 'None' },
  { value: 5, label: '5 minutes before' },
  { value: 10, label: '10 minutes before' },
  { value: 15, label: '15 minutes before' },
  { value: 30, label: '30 minutes before' },
  { value: 60, label: '1 hour before' },
];

export interface ReminderItem {
  id: string;
  title: string;
  dateStr: string; // Local YYYY-MM-DD
  timeStr: string; // Local HH:MM (24-hour)
  scheduledAtMs: number;
  earlyReminderMinutes: EarlyReminderMinutes;
  earlyDelivered: boolean;
  delivered: boolean;
  missed: boolean;
  missedAcknowledged: boolean;
  dismissed: boolean;
  desktopNotified: boolean;
  createdAtMs: number;
  firedAtMs: number | null;
}

export interface ReminderBubbleItem {
  id: string;
  reminderId: string;
  kind: 'due' | 'early';
  title: string;
  scheduledAtMs: number;
  earlyMinutes: number;
  createdAtMs: number;
  desktopNotified: boolean;
}

export interface ReminderSettings {
  desktopNotificationsEnabled: boolean;
}

export interface RemindersStateSnapshot {
  reminders: ReminderItem[];
  activeBubbles: ReminderBubbleItem[];
  missedReminders: ReminderItem[];
  settings: ReminderSettings;
  desktopNotificationsSupported: boolean;
}

export interface CreateReminderInput {
  title: string;
  dateStr: string;
  timeStr: string;
  earlyReminderMinutes?: EarlyReminderMinutes;
}

export interface UpdateReminderInput extends CreateReminderInput {
  id: string;
}

export interface ReminderActionResult {
  ok: boolean;
  error?: string;
  reminder?: ReminderItem;
  snapshot?: RemindersStateSnapshot;
}

export interface PetOverlayAnchor {
  petX: number;
  petY: number;
  floorY: number;
  scale: number;
  upright: number;
  visible: boolean;
  width: number;
  height: number;
  houseX: number;
  houseVisible: boolean;
}
