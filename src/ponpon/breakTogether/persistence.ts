import { DEFAULT_BREAK_CONFIG, createIdleTimerState, sanitizeBreakConfig } from './timerEngine';
import type { BreakPersistedPayload, BreakTimerState, BreakTogetherConfig } from './types';

const STORAGE_KEY = 'ponpon.breakTogether.v1';

export function buildPersistedPayload(
  config: BreakTogetherConfig,
  timer: BreakTimerState,
  nowMs = Date.now()
): BreakPersistedPayload {
  return {
    version: 1,
    config: sanitizeBreakConfig(config),
    timer: {
      ...timer,
      configSnapshot: sanitizeBreakConfig(timer.configSnapshot),
    },
    savedAtMs: nowMs,
  };
}

export function parsePersistedPayload(raw: unknown): BreakPersistedPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<BreakPersistedPayload>;
  const config = sanitizeBreakConfig(obj.config ?? DEFAULT_BREAK_CONFIG);
  const timer = obj.timer && typeof obj.timer === 'object'
    ? (obj.timer as BreakTimerState)
    : createIdleTimerState(config);
  return {
    version: 1,
    config,
    timer,
    savedAtMs: typeof obj.savedAtMs === 'number' ? obj.savedAtMs : Date.now(),
  };
}

export async function loadBreakTogetherState(): Promise<BreakPersistedPayload | null> {
  if (typeof window !== 'undefined' && window.ponponDesktop?.loadBreakState) {
    try {
      const electronData = await window.ponponDesktop.loadBreakState();
      const parsed = parsePersistedPayload(electronData);
      if (parsed) return parsed;
    } catch {
      // Fall back safely to localStorage if IPC read fails
    }
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const text = window.localStorage.getItem(STORAGE_KEY);
      if (!text) return null;
      return parsePersistedPayload(JSON.parse(text));
    }
  } catch {
    return null;
  }

  return null;
}

export async function saveBreakTogetherState(
  config: BreakTogetherConfig,
  timer: BreakTimerState,
  nowMs = Date.now()
): Promise<void> {
  const payload = buildPersistedPayload(config, timer, nowMs);

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    }
  } catch {
    // Ignore storage quota / iframe SecurityError
  }

  if (typeof window !== 'undefined' && window.ponponDesktop?.saveBreakState) {
    try {
      await window.ponponDesktop.saveBreakState(payload as unknown as Record<string, unknown>);
    } catch {
      // Best-effort atomic persistence on main process
    }
  }
}
