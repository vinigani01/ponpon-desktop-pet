import type {
  BreakEngineSnapshot,
  BreakNotificationRecord,
  BreakPhase,
  BreakTimerState,
  BreakTogetherConfig,
  FocusPersonality,
} from './types';

export const MIN_FOCUS_MINUTES = 1;
export const MAX_FOCUS_MINUTES = 120;
export const MIN_BREAK_MINUTES = 1;
export const MAX_BREAK_MINUTES = 60;

export const DEFAULT_BREAK_CONFIG: BreakTogetherConfig = {
  focusMinutes: 25,
  breakMinutes: 5,
  startImmediately: true,
  autoStartBreak: false,
  autoStartNextFocus: false,
  enableBreakActivities: true,
  personality: 'sleepy',
  floatingTimerEnabled: true,
  notificationPersistenceSec: 0,
  floatingTimerPos: null,
};

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function normalizePersonality(val: unknown): FocusPersonality {
  if (val === 'sleepy' || val === 'quiet' || val === 'study') return val;
  return 'sleepy';
}

export function sanitizeBreakConfig(raw?: Partial<BreakTogetherConfig> | null): BreakTogetherConfig {
  const src = raw ?? {};
  const persistenceNum = Number(src.notificationPersistenceSec);
  const notificationPersistenceSec = Number.isFinite(persistenceNum)
    ? persistenceNum <= 0
      ? 0
      : clampInt(persistenceNum, 10, 3, 60)
    : DEFAULT_BREAK_CONFIG.notificationPersistenceSec;

  const pos =
    src.floatingTimerPos &&
    typeof src.floatingTimerPos.x === 'number' &&
    typeof src.floatingTimerPos.y === 'number' &&
    Number.isFinite(src.floatingTimerPos.x) &&
    Number.isFinite(src.floatingTimerPos.y)
      ? { x: Math.round(src.floatingTimerPos.x), y: Math.round(src.floatingTimerPos.y) }
      : null;

  return {
    focusMinutes: clampInt(src.focusMinutes, DEFAULT_BREAK_CONFIG.focusMinutes, MIN_FOCUS_MINUTES, MAX_FOCUS_MINUTES),
    breakMinutes: clampInt(src.breakMinutes, DEFAULT_BREAK_CONFIG.breakMinutes, MIN_BREAK_MINUTES, MAX_BREAK_MINUTES),
    startImmediately:
      typeof src.startImmediately === 'boolean' ? src.startImmediately : DEFAULT_BREAK_CONFIG.startImmediately,
    autoStartBreak:
      typeof src.autoStartBreak === 'boolean' ? src.autoStartBreak : DEFAULT_BREAK_CONFIG.autoStartBreak,
    autoStartNextFocus:
      typeof src.autoStartNextFocus === 'boolean'
        ? src.autoStartNextFocus
        : DEFAULT_BREAK_CONFIG.autoStartNextFocus,
    enableBreakActivities:
      typeof src.enableBreakActivities === 'boolean'
        ? src.enableBreakActivities
        : DEFAULT_BREAK_CONFIG.enableBreakActivities,
    personality: normalizePersonality(src.personality),
    floatingTimerEnabled:
      typeof src.floatingTimerEnabled === 'boolean'
        ? src.floatingTimerEnabled
        : DEFAULT_BREAK_CONFIG.floatingTimerEnabled,
    notificationPersistenceSec,
    floatingTimerPos: pos,
  };
}

export function createIdleTimerState(config: BreakTogetherConfig, nowMs = Date.now()): BreakTimerState {
  return {
    active: false,
    phase: 'idle',
    phaseStartMs: null,
    targetEndTimeMs: null,
    paused: false,
    pausedAtMs: null,
    remainingMsWhenPaused: null,
    lastTickMs: nowMs,
    configSnapshot: sanitizeBreakConfig(config),
    lastNotifiedKey: null,
    pendingNotification: null,
  };
}

export function formatCountdownMmSs(remainingMs: number): string {
  const clampedMs = Math.max(0, remainingMs);
  const totalSeconds = Math.ceil(clampedMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export class BreakTogetherEngine {
  private config: BreakTogetherConfig;
  private state: BreakTimerState;
  private reminderTriggeredKey: string | null = null;

  constructor(initialConfig?: Partial<BreakTogetherConfig> | null, nowMs = Date.now()) {
    this.config = sanitizeBreakConfig(initialConfig);
    this.state = createIdleTimerState(this.config, nowMs);
  }

  public getConfig(): BreakTogetherConfig {
    return {
      ...this.config,
      floatingTimerPos: this.config.floatingTimerPos ? { ...this.config.floatingTimerPos } : null,
    };
  }

  public getState(): BreakTimerState {
    return {
      ...this.state,
      configSnapshot: sanitizeBreakConfig(this.state.configSnapshot),
      pendingNotification: this.state.pendingNotification ? { ...this.state.pendingNotification } : null,
    };
  }

  public updateConfig(next: Partial<BreakTogetherConfig>): void {
    this.config = sanitizeBreakConfig({ ...this.config, ...next });
    this.state.configSnapshot = sanitizeBreakConfig({
      ...this.state.configSnapshot,
      ...this.config,
    });
  }

  /**
   * Starts a fresh Focus session from idle/complete states without creating duplicate timers
   * if one is already actively running unless forceRestart is explicitly requested.
   */
  public startFocus(nowMs = Date.now(), options?: { forceRestart?: boolean }): boolean {
    if (this.state.active && (this.state.phase === 'focus' || this.state.phase === 'break') && !options?.forceRestart) {
      return false;
    }
    const cfg = this.getConfig();
    const durationMs = cfg.focusMinutes * 60_000;
    this.reminderTriggeredKey = null;
    this.state = {
      active: true,
      phase: 'focus',
      phaseStartMs: nowMs,
      targetEndTimeMs: nowMs + durationMs,
      paused: false,
      pausedAtMs: null,
      remainingMsWhenPaused: null,
      lastTickMs: nowMs,
      configSnapshot: cfg,
      lastNotifiedKey: null,
      pendingNotification: null,
    };
    return true;
  }

  public startBreak(nowMs = Date.now(), options?: { emitStartNotification?: boolean; reason?: 'normal' | 'wake' | 'restart' }): boolean {
    const cfg = this.getConfig();
    const durationMs = cfg.breakMinutes * 60_000;
    this.reminderTriggeredKey = null;
    const notifyRecord: BreakNotificationRecord | null = options?.emitStartNotification
      ? {
          id: `break_start_${nowMs}`,
          kind: 'break_start',
          title: 'Break time together!',
          message: `Enjoy a ${cfg.breakMinutes}-minute pause with Ponpon.`,
          phaseStartMs: nowMs,
          createdAtMs: nowMs,
          reason: options.reason ?? 'normal',
          persistenceSec: cfg.notificationPersistenceSec,
        }
      : null;

    this.state = {
      active: true,
      phase: 'break',
      phaseStartMs: nowMs,
      targetEndTimeMs: nowMs + durationMs,
      paused: false,
      pausedAtMs: null,
      remainingMsWhenPaused: null,
      lastTickMs: nowMs,
      configSnapshot: cfg,
      lastNotifiedKey: null,
      pendingNotification: notifyRecord,
    };
    return true;
  }

  public pause(nowMs = Date.now()): boolean {
    if (!this.state.active || this.state.paused) return false;
    if (this.state.phase !== 'focus' && this.state.phase !== 'break') return false;

    this.syncNow(nowMs, 'normal');
    if (this.state.phase !== 'focus' && this.state.phase !== 'break') return false;

    const remaining = Math.max(0, (this.state.targetEndTimeMs ?? nowMs) - nowMs);
    this.state.paused = true;
    this.state.pausedAtMs = nowMs;
    this.state.remainingMsWhenPaused = remaining;
    this.state.lastTickMs = nowMs;
    return true;
  }

  public resume(nowMs = Date.now()): boolean {
    if (!this.state.active || !this.state.paused) return false;
    if (this.state.phase !== 'focus' && this.state.phase !== 'break') return false;

    const remaining = Math.max(1000, this.state.remainingMsWhenPaused ?? 0);
    this.state.paused = false;
    this.state.pausedAtMs = null;
    this.state.targetEndTimeMs = nowMs + remaining;
    this.state.remainingMsWhenPaused = null;
    this.state.lastTickMs = nowMs;
    return true;
  }

  public skipPhase(nowMs = Date.now()): BreakPhase {
    if (!this.state.active || this.state.phase === 'idle') {
      this.startFocus(nowMs, { forceRestart: true });
      return this.state.phase;
    }

    if (this.state.phase === 'focus' || this.state.phase === 'focus_complete') {
      this.startBreak(nowMs, { emitStartNotification: true, reason: 'normal' });
    } else {
      this.startFocus(nowMs, { forceRestart: true });
    }
    return this.state.phase;
  }

  public endSession(nowMs = Date.now()): void {
    this.reminderTriggeredKey = null;
    this.state = createIdleTimerState(this.config, nowMs);
  }

  public dismissNotification(): void {
    this.state.pendingNotification = null;
  }

  /**
   * Synchronizes the timer using absolute timestamps so throttled rendering,
   * window minimize/restore, OS sleep/wake, and restarts never drift or duplicate.
   */
  public syncNow(nowMs = Date.now(), reason: 'normal' | 'wake' | 'restart' = 'normal'): BreakEngineSnapshot {
    this.state.lastTickMs = nowMs;

    if (!this.state.active || this.state.phase === 'idle') {
      return this.getSnapshot(nowMs);
    }

    if (this.state.paused) {
      return this.getSnapshot(nowMs);
    }

    if (this.state.phase === 'focus' && this.state.targetEndTimeMs !== null && nowMs >= this.state.targetEndTimeMs) {
      const cfg = this.state.configSnapshot;
      if (cfg.autoStartBreak && reason === 'normal') {
        this.startBreak(nowMs, { emitStartNotification: true, reason });
      } else {
        this.transitionToCompletion('focus_complete', nowMs, reason);
      }
    } else if (
      this.state.phase === 'break' &&
      this.state.targetEndTimeMs !== null &&
      nowMs >= this.state.targetEndTimeMs
    ) {
      const cfg = this.state.configSnapshot;
      if (cfg.autoStartNextFocus && reason === 'normal') {
        this.startFocus(nowMs, { forceRestart: true });
      } else {
        this.transitionToCompletion('break_complete', nowMs, reason);
      }
    }

    return this.getSnapshot(nowMs);
  }

  private transitionToCompletion(
    completedPhase: 'focus_complete' | 'break_complete',
    nowMs: number,
    reason: 'normal' | 'wake' | 'restart'
  ): void {
    const startMs = this.state.phaseStartMs ?? nowMs;
    const dedupeKey = `${completedPhase}:${startMs}`;
    const alreadyNotified = this.state.lastNotifiedKey === dedupeKey;

    this.state.phase = completedPhase;
    this.state.paused = false;
    this.state.pausedAtMs = null;
    this.state.remainingMsWhenPaused = 0;
    this.state.targetEndTimeMs = nowMs;

    if (!alreadyNotified) {
      this.state.lastNotifiedKey = dedupeKey;
      const cfg = this.state.configSnapshot;
      if (completedPhase === 'focus_complete') {
        this.state.pendingNotification = {
          id: `${dedupeKey}:${nowMs}`,
          kind: 'focus_complete',
          title: 'Focus session complete! Break time!',
          message:
            reason === 'wake'
              ? 'Your focus session finished while Windows was asleep. Ready for your break?'
              : reason === 'restart'
              ? 'Your saved focus session finished while away. Ready for your break?'
              : `Nice work! Take a ${cfg.breakMinutes}-minute break with Ponpon.`,
          phaseStartMs: startMs,
          createdAtMs: nowMs,
          reason,
          persistenceSec: cfg.notificationPersistenceSec,
        };
      } else {
        this.state.pendingNotification = {
          id: `${dedupeKey}:${nowMs}`,
          kind: 'break_complete',
          title: 'Ready to focus together?',
          message:
            reason === 'wake'
              ? 'Your break finished while Windows was asleep. Start focusing when ready.'
              : reason === 'restart'
              ? 'Your saved break finished while away. Start focusing when ready.'
              : `Ponpon is ready to settle in for a ${cfg.focusMinutes}-minute focus session.`,
          phaseStartMs: startMs,
          createdAtMs: nowMs,
          reason,
          persistenceSec: cfg.notificationPersistenceSec,
        };
      }
    }
  }

  /**
   * Restores persisted Break Together config and timer state after an app restart.
   * Recalculates remaining time from targetEndTimeMs and never restarts expired timers
   * from their original duration.
   */
  public hydrate(rawConfig: Partial<BreakTogetherConfig> | null, rawTimer: Partial<BreakTimerState> | null, nowMs = Date.now()): BreakEngineSnapshot {
    this.config = sanitizeBreakConfig(rawConfig);
    if (!rawTimer || !rawTimer.active || rawTimer.phase === 'idle' || !rawTimer.phase) {
      this.state = createIdleTimerState(this.config, nowMs);
      return this.getSnapshot(nowMs);
    }

    const phase: BreakPhase =
      rawTimer.phase === 'focus' ||
      rawTimer.phase === 'focus_complete' ||
      rawTimer.phase === 'break' ||
      rawTimer.phase === 'break_complete'
        ? rawTimer.phase
        : 'idle';

    if (phase === 'idle') {
      this.state = createIdleTimerState(this.config, nowMs);
      return this.getSnapshot(nowMs);
    }

    const cfgSnap = sanitizeBreakConfig(rawTimer.configSnapshot ?? this.config);
    const paused = Boolean(rawTimer.paused) && (phase === 'focus' || phase === 'break');
    const phaseStartMs = typeof rawTimer.phaseStartMs === 'number' ? rawTimer.phaseStartMs : nowMs;
    const targetEndTimeMs = typeof rawTimer.targetEndTimeMs === 'number' ? rawTimer.targetEndTimeMs : nowMs;

    this.state = {
      active: true,
      phase,
      phaseStartMs,
      targetEndTimeMs,
      paused,
      pausedAtMs: paused && typeof rawTimer.pausedAtMs === 'number' ? rawTimer.pausedAtMs : null,
      remainingMsWhenPaused:
        paused && typeof rawTimer.remainingMsWhenPaused === 'number'
          ? Math.max(0, rawTimer.remainingMsWhenPaused)
          : null,
      lastTickMs: nowMs,
      configSnapshot: cfgSnap,
      lastNotifiedKey: typeof rawTimer.lastNotifiedKey === 'string' ? rawTimer.lastNotifiedKey : null,
      pendingNotification: rawTimer.pendingNotification ? { ...rawTimer.pendingNotification } : null,
    };

    return this.syncNow(nowMs, 'restart');
  }

  public getSnapshot(nowMs = Date.now()): BreakEngineSnapshot {
    const cfg = this.state.active ? this.state.configSnapshot : this.config;
    const durationMinutes =
      this.state.phase === 'break' || this.state.phase === 'break_complete'
        ? cfg.breakMinutes
        : cfg.focusMinutes;
    const totalDurationMs = Math.max(60_000, durationMinutes * 60_000);

    let remainingMs = totalDurationMs;
    if (!this.state.active || this.state.phase === 'idle') {
      remainingMs = this.config.focusMinutes * 60_000;
    } else if (this.state.phase === 'focus_complete' || this.state.phase === 'break_complete') {
      remainingMs = 0;
    } else if (this.state.paused) {
      remainingMs = Math.max(0, this.state.remainingMsWhenPaused ?? 0);
    } else if (this.state.targetEndTimeMs !== null) {
      remainingMs = Math.max(0, this.state.targetEndTimeMs - nowMs);
    }

    const progress01 =
      this.state.active && (this.state.phase === 'focus' || this.state.phase === 'break')
        ? Math.max(0, Math.min(1, 1 - remainingMs / totalDurationMs))
        : this.state.phase === 'focus_complete' || this.state.phase === 'break_complete'
        ? 1
        : 0;

    let reminderDue = false;
    if (
      (this.state.phase === 'focus_complete' || this.state.phase === 'break_complete') &&
      this.state.targetEndTimeMs !== null &&
      nowMs - this.state.targetEndTimeMs >= 24_000
    ) {
      const remKey = `${this.state.phase}:${this.state.phaseStartMs ?? 0}`;
      if (this.reminderTriggeredKey !== remKey) {
        this.reminderTriggeredKey = remKey;
        reminderDue = true;
      }
    }

    return {
      active: this.state.active,
      phase: this.state.phase,
      paused: this.state.paused,
      remainingMs,
      totalDurationMs,
      progress01,
      formattedTime: formatCountdownMmSs(remainingMs),
      config: this.getConfig(),
      pendingNotification: this.state.pendingNotification ? { ...this.state.pendingNotification } : null,
      reminderDue,
    };
  }
}
