import type { FirstArrivalProgressPatch, FirstArrivalRecord, FirstArrivalStage } from './types';

export const FIRST_ARRIVAL_STORAGE_KEY = 'ponpon.firstArrival.v1';

const LEGACY_PREVIEW_KEYS = [
  'ponpon.breakTogether.v1',
  'ponpon.reminders.v1',
  'ponpon.fileDrawer.v1',
  'ponpon.antiDistraction.v1',
];

const VALID_STAGES = new Set<FirstArrivalStage>([
  'arrival_1',
  'arrival_2',
  'await_contact',
  'who_are_you',
  'hungry_1',
  'hungry_2',
  'fed_thanks',
  'done',
]);

const STAGE_ORDER: Record<FirstArrivalStage, number> = {
  arrival_1: 0,
  arrival_2: 1,
  await_contact: 2,
  who_are_you: 3,
  hungry_1: 4,
  hungry_2: 5,
  fed_thanks: 6,
  done: 7,
};

function makeLocalInstallId(): string {
  return `preview_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function parseFirstArrivalRecord(raw: unknown, nowMs = Date.now()): FirstArrivalRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<FirstArrivalRecord>;
  if (obj.status !== 'in_progress' && obj.status !== 'completed') {
    return null;
  }

  const rawStage = typeof obj.stage === 'string' && VALID_STAGES.has(obj.stage as FirstArrivalStage)
    ? (obj.stage as FirstArrivalStage)
    : 'arrival_1';
  const stage: FirstArrivalStage = obj.status === 'completed' ? 'done' : rawStage;
  const status = stage === 'done' ? 'completed' : obj.status;

  return {
    version: 1,
    status,
    stage,
    reason: typeof obj.reason === 'string' && obj.reason.trim() ? obj.reason.trim() : 'fresh-install',
    installId: typeof obj.installId === 'string' && obj.installId.trim() ? obj.installId.trim() : makeLocalInstallId(),
    startedAtMs: typeof obj.startedAtMs === 'number' && Number.isFinite(obj.startedAtMs) ? obj.startedAtMs : nowMs,
    updatedAtMs: typeof obj.updatedAtMs === 'number' && Number.isFinite(obj.updatedAtMs) ? obj.updatedAtMs : nowMs,
    completedAtMs:
      status === 'completed'
        ? typeof obj.completedAtMs === 'number' && Number.isFinite(obj.completedAtMs)
          ? obj.completedAtMs
          : nowMs
        : null,
    cursorContactSeen: Boolean(obj.cursorContactSeen),
    fedDuringIntro: Boolean(obj.fedDuringIntro),
  };
}

function hasLegacyPreviewFootprint(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return LEGACY_PREVIEW_KEYS.some((key) => window.localStorage.getItem(key) !== null);
  } catch {
    return false;
  }
}

function createInitialPreviewRecord(nowMs = Date.now()): FirstArrivalRecord {
  const hadLegacy = hasLegacyPreviewFootprint();
  const record: FirstArrivalRecord = {
    version: 1,
    status: hadLegacy ? 'completed' : 'in_progress',
    stage: hadLegacy ? 'done' : 'arrival_1',
    reason: hadLegacy ? 'existing-user-migration' : 'fresh-install',
    installId: makeLocalInstallId(),
    startedAtMs: nowMs,
    updatedAtMs: nowMs,
    completedAtMs: hadLegacy ? nowMs : null,
    cursorContactSeen: false,
    fedDuringIntro: false,
  };
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(FIRST_ARRIVAL_STORAGE_KEY, JSON.stringify(record));
    }
  } catch {
    // Ignore storage errors
  }
  return record;
}

export async function loadFirstArrivalState(): Promise<FirstArrivalRecord> {
  if (typeof window !== 'undefined' && window.ponponDesktop?.getFirstArrivalState) {
    try {
      const electronData = await window.ponponDesktop.getFirstArrivalState();
      const parsed = parseFirstArrivalRecord(electronData);
      if (parsed) return parsed;
    } catch {
      // Fail safe: never accidentally trigger onboarding if IPC read unexpectedly fails in desktop mode
      return {
        version: 1,
        status: 'completed',
        stage: 'done',
        reason: 'ipc-read-failsafe',
        installId: 'ipc_failsafe',
        startedAtMs: Date.now(),
        updatedAtMs: Date.now(),
        completedAtMs: Date.now(),
        cursorContactSeen: false,
        fedDuringIntro: false,
      };
    }
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const rawText = window.localStorage.getItem(FIRST_ARRIVAL_STORAGE_KEY);
      if (rawText !== null) {
        const parsed = parseFirstArrivalRecord(JSON.parse(rawText));
        if (parsed) return parsed;
        const failSafe: FirstArrivalRecord = {
          version: 1,
          status: 'completed',
          stage: 'done',
          reason: 'corrupt-state-failsafe',
          installId: makeLocalInstallId(),
          startedAtMs: Date.now(),
          updatedAtMs: Date.now(),
          completedAtMs: Date.now(),
          cursorContactSeen: false,
          fedDuringIntro: false,
        };
        window.localStorage.setItem(FIRST_ARRIVAL_STORAGE_KEY, JSON.stringify(failSafe));
        return failSafe;
      }
    }
  } catch {
    return {
      version: 1,
      status: 'completed',
      stage: 'done',
      reason: 'corrupt-state-failsafe',
      installId: 'storage_failsafe',
      startedAtMs: Date.now(),
      updatedAtMs: Date.now(),
      completedAtMs: Date.now(),
      cursorContactSeen: false,
      fedDuringIntro: false,
    };
  }

  return createInitialPreviewRecord();
}

export async function saveFirstArrivalProgress(
  patch: FirstArrivalProgressPatch
): Promise<FirstArrivalRecord | null> {
  if (typeof window !== 'undefined' && window.ponponDesktop?.updateFirstArrivalState) {
    try {
      const updated = await window.ponponDesktop.updateFirstArrivalState(patch as Record<string, unknown>);
      return parseFirstArrivalRecord(updated);
    } catch {
      return null;
    }
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const rawText = window.localStorage.getItem(FIRST_ARRIVAL_STORAGE_KEY);
      const current = rawText ? parseFirstArrivalRecord(JSON.parse(rawText)) : null;
      const base = current ?? createInitialPreviewRecord();
      if (base.status === 'completed') return base;

      const nowMs = Date.now();
      const next: FirstArrivalRecord = { ...base };
      let changed = false;

      if (patch.cursorContactSeen && !next.cursorContactSeen) {
        next.cursorContactSeen = true;
        changed = true;
      }
      if (patch.fedDuringIntro && !next.fedDuringIntro) {
        next.fedDuringIntro = true;
        changed = true;
      }
      if (patch.stage && VALID_STAGES.has(patch.stage) && STAGE_ORDER[patch.stage] > STAGE_ORDER[next.stage]) {
        next.stage = patch.stage;
        changed = true;
      }
      if (patch.status === 'completed' || next.stage === 'done') {
        next.status = 'completed';
        next.stage = 'done';
        next.completedAtMs = next.completedAtMs ?? nowMs;
        if (patch.reason) {
          next.reason = patch.reason;
        }
        changed = true;
      }

      if (changed) {
        next.updatedAtMs = nowMs;
        window.localStorage.setItem(FIRST_ARRIVAL_STORAGE_KEY, JSON.stringify(next));
      }
      return next;
    }
  } catch {
    return null;
  }

  return null;
}
