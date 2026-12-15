export type FocusPersonality = 'sleepy' | 'quiet' | 'study';

export type BreakPhase =
  | 'idle'
  | 'focus'
  | 'focus_complete'
  | 'break'
  | 'break_complete';

export interface FloatingTimerPosition {
  x: number;
  y: number;
}

export interface BreakTogetherConfig {
  focusMinutes: number; // default 25, range 1..120
  breakMinutes: number; // default 5, range 1..60
  startImmediately: boolean; // default true
  autoStartBreak: boolean; // default false
  autoStartNextFocus: boolean; // default false
  enableBreakActivities: boolean; // default true
  personality: FocusPersonality; // default 'sleepy'
  floatingTimerEnabled: boolean; // default true
  notificationPersistenceSec: number; // 0 = stay until dismissed, else 5..60
  floatingTimerPos: FloatingTimerPosition | null;
}

export interface BreakNotificationRecord {
  id: string;
  kind: 'focus_complete' | 'break_start' | 'break_complete';
  title: string;
  message: string;
  phaseStartMs: number;
  createdAtMs: number;
  reason: 'normal' | 'wake' | 'restart';
  persistenceSec: number;
}

export interface BreakTimerState {
  active: boolean;
  phase: BreakPhase;
  phaseStartMs: number | null;
  targetEndTimeMs: number | null;
  paused: boolean;
  pausedAtMs: number | null;
  remainingMsWhenPaused: number | null;
  lastTickMs: number;
  configSnapshot: BreakTogetherConfig;
  lastNotifiedKey: string | null;
  pendingNotification: BreakNotificationRecord | null;
}

export interface BreakPersistedPayload {
  version: 1;
  config: BreakTogetherConfig;
  timer: BreakTimerState;
  savedAtMs: number;
}

export interface BreakEngineSnapshot {
  active: boolean;
  phase: BreakPhase;
  paused: boolean;
  remainingMs: number;
  totalDurationMs: number;
  progress01: number;
  formattedTime: string;
  config: BreakTogetherConfig;
  pendingNotification: BreakNotificationRecord | null;
  reminderDue: boolean;
}
