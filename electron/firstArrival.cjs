'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const STATE_FILENAME = 'first-arrival-state.json';
const RECEIPT_FILENAME = 'install-receipt.json';

function readInstallReceipt(userDataDir) {
  if (!userDataDir || typeof userDataDir !== 'string') return null;
  const receiptPath = path.join(userDataDir, RECEIPT_FILENAME);
  try {
    if (!fs.existsSync(receiptPath)) return null;
    const raw = fs.readFileSync(receiptPath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function consumeFreshInstallReceipt(userDataDir, log) {
  if (!userDataDir || typeof userDataDir !== 'string') return false;
  const receiptPath = path.join(userDataDir, RECEIPT_FILENAME);
  const tmpPath = `${receiptPath}.tmp`;
  try {
    const existing = readInstallReceipt(userDataDir) || {};
    const next = {
      ...existing,
      upgradedExistingInstall: Boolean(existing.upgradedExistingInstall),
      freshInstallPending: false,
      consumedAtMs: Date.now(),
    };
    fs.mkdirSync(path.dirname(receiptPath), { recursive: true });
    fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmpPath, receiptPath);
    return true;
  } catch (err) {
    if (typeof log === 'function') {
      log('WARN', 'Failed to update install-receipt.json after consuming freshInstallPending', String(err));
    }
    return false;
  }
}

const VALID_STAGES = new Set([
  'arrival_1',
  'arrival_2',
  'await_contact',
  'who_are_you',
  'hungry_1',
  'hungry_2',
  'fed_thanks',
  'done',
]);

const STAGE_ORDER = {
  arrival_1: 0,
  arrival_2: 1,
  await_contact: 2,
  who_are_you: 3,
  hungry_1: 4,
  hungry_2: 5,
  fed_thanks: 6,
  done: 7,
};

const PRIOR_USER_DATA_MARKERS = [
  'break-together-state.json',
  'break-together-state.json.tmp',
  'reminders-state.json',
  'reminders-state.json.tmp',
  'file-drawer-state.json',
  'file-drawer-state.json.tmp',
  'anti-distraction-state.json',
  'anti-distraction-state.json.tmp',
  path.join('Logs', 'startup.log'),
  path.join('SessionData', 'Local Storage'),
  path.join('SessionData', 'Preferences'),
  path.join('SessionData', 'Cookies'),
  path.join('DiskCache', 'Cache'),
];

function makeInstallId() {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `inst_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Checks whether a userData directory already contains artifacts from an earlier
 * installation or launch BEFORE configureAppPaths() creates Logs/SessionData/DiskCache.
 */
function detectPriorUserDataFootprint(userDataDir) {
  if (!userDataDir || typeof userDataDir !== 'string') {
    return false;
  }
  try {
    if (!fs.existsSync(userDataDir)) {
      return false;
    }

    for (const rel of PRIOR_USER_DATA_MARKERS) {
      if (fs.existsSync(path.join(userDataDir, rel))) {
        return true;
      }
    }

    const entries = fs.readdirSync(userDataDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === STATE_FILENAME || entry.name === `${STATE_FILENAME}.tmp` || entry.name === '.write-probe') {
        continue;
      }
      if (entry.isFile() && (entry.name.endsWith('.json') || entry.name.endsWith('.log'))) {
        return true;
      }
      if (entry.isDirectory() && (entry.name === 'SessionData' || entry.name === 'Logs' || entry.name === 'DiskCache')) {
        try {
          const sub = fs.readdirSync(path.join(userDataDir, entry.name));
          if (sub.length > 0) {
            return true;
          }
        } catch {
          return true;
        }
      }
    }
  } catch {
    return false;
  }

  return false;
}

function sanitizeStage(stage, status) {
  if (status === 'completed') return 'done';
  if (typeof stage === 'string' && VALID_STAGES.has(stage)) {
    return stage;
  }
  return 'arrival_1';
}

function sanitizeState(raw, nowMs = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  const status = raw.status === 'completed' ? 'completed' : raw.status === 'in_progress' ? 'in_progress' : null;
  if (!status) return null;
  const stage = sanitizeStage(raw.stage, status);
  const finalStatus = stage === 'done' ? 'completed' : status;

  return {
    version: 1,
    status: finalStatus,
    stage,
    reason: typeof raw.reason === 'string' && raw.reason.trim() ? raw.reason.trim() : 'fresh-install',
    installId: typeof raw.installId === 'string' && raw.installId.trim() ? raw.installId.trim() : makeInstallId(),
    startedAtMs: typeof raw.startedAtMs === 'number' && Number.isFinite(raw.startedAtMs) ? raw.startedAtMs : nowMs,
    updatedAtMs: typeof raw.updatedAtMs === 'number' && Number.isFinite(raw.updatedAtMs) ? raw.updatedAtMs : nowMs,
    completedAtMs:
      finalStatus === 'completed'
        ? typeof raw.completedAtMs === 'number' && Number.isFinite(raw.completedAtMs)
          ? raw.completedAtMs
          : nowMs
        : null,
    cursorContactSeen: Boolean(raw.cursorContactSeen),
    fedDuringIntro: Boolean(raw.fedDuringIntro),
  };
}

class FirstArrivalStore {
  constructor(options = {}) {
    this.userDataDir = options.userDataDir || null;
    this.filePath = this.userDataDir ? path.join(this.userDataDir, STATE_FILENAME) : null;
    this.log = typeof options.log === 'function' ? options.log : () => {};
    this.state = null;
  }

  saveToDisk() {
    if (!this.filePath || !this.state) return false;
    const tmpPath = `${this.filePath}.tmp`;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
      return true;
    } catch (err) {
      this.log('ERROR', 'Failed to atomically save first-arrival state', String(err));
      return false;
    }
  }

  /**
   * Initializes first-arrival state from disk.
   * Only genuine clean installations without prior userData artifacts enter 'in_progress'.
   */
  init({ preExistingFootprint, nowMs = Date.now() } = {}) {
    if (!this.filePath) {
      const hadFootprint = Boolean(preExistingFootprint);
      this.state = {
        version: 1,
        status: hadFootprint ? 'completed' : 'in_progress',
        stage: hadFootprint ? 'done' : 'arrival_1',
        reason: hadFootprint ? 'existing-user-migration' : 'fresh-install',
        installId: makeInstallId(),
        startedAtMs: nowMs,
        updatedAtMs: nowMs,
        completedAtMs: hadFootprint ? nowMs : null,
        cursorContactSeen: false,
        fedDuringIntro: false,
      };
      return this.getSnapshot();
    }

    const receipt = readInstallReceipt(this.userDataDir);
    const hasFreshInstallerReceipt = Boolean(
      receipt && receipt.freshInstallPending === true && receipt.upgradedExistingInstall !== true
    );

    const tmpPath = `${this.filePath}.tmp`;
    const fileExists = fs.existsSync(this.filePath) || fs.existsSync(tmpPath);

    if (fileExists) {
      let parsed = null;
      for (const candidate of [this.filePath, tmpPath]) {
        try {
          if (fs.existsSync(candidate)) {
            const rawText = fs.readFileSync(candidate, 'utf8');
            const candidateObj = sanitizeState(JSON.parse(rawText), nowMs);
            if (candidateObj) {
              parsed = candidateObj;
              break;
            }
          }
        } catch (err) {
          this.log('WARN', `Failed to parse ${candidate}; checking recovery`, String(err));
        }
      }

      if (parsed) {
        if (
          hasFreshInstallerReceipt &&
          parsed.status === 'completed' &&
          parsed.reason === 'existing-user-migration'
        ) {
          consumeFreshInstallReceipt(this.userDataDir, this.log);
          this.state = {
            version: 1,
            status: 'in_progress',
            stage: 'arrival_1',
            reason: 'fresh-installer-receipt',
            installId: makeInstallId(),
            startedAtMs: nowMs,
            updatedAtMs: nowMs,
            completedAtMs: null,
            cursorContactSeen: false,
            fedDuringIntro: false,
          };
          this.saveToDisk();
          this.log('INFO', 'Honoring fresh NSIS installer receipt after prior dev/preview footprint', {
            installId: this.state.installId,
          });
          return this.getSnapshot();
        }

        if (hasFreshInstallerReceipt) {
          consumeFreshInstallReceipt(this.userDataDir, this.log);
        }

        this.state = parsed;
        if (!fs.existsSync(this.filePath)) {
          this.saveToDisk();
        }
        this.log('INFO', 'Loaded first-arrival state', {
          status: this.state.status,
          stage: this.state.stage,
          reason: this.state.reason,
        });
        return this.getSnapshot();
      }

      if (hasFreshInstallerReceipt) {
        consumeFreshInstallReceipt(this.userDataDir, this.log);
      }

      // File existed but was unreadable/corrupted: fail safe so onboarding never replays unexpectedly
      this.state = {
        version: 1,
        status: 'completed',
        stage: 'done',
        reason: 'corrupt-state-failsafe',
        installId: makeInstallId(),
        startedAtMs: nowMs,
        updatedAtMs: nowMs,
        completedAtMs: nowMs,
        cursorContactSeen: false,
        fedDuringIntro: false,
      };
      this.saveToDisk();
      this.log('WARN', 'Corrupt first-arrival state file; failing safe to completed');
      return this.getSnapshot();
    }

    if (hasFreshInstallerReceipt) {
      consumeFreshInstallReceipt(this.userDataDir, this.log);
      this.state = {
        version: 1,
        status: 'in_progress',
        stage: 'arrival_1',
        reason: 'fresh-installer-receipt',
        installId: makeInstallId(),
        startedAtMs: nowMs,
        updatedAtMs: nowMs,
        completedAtMs: null,
        cursorContactSeen: false,
        fedDuringIntro: false,
      };
      this.saveToDisk();
      this.log('INFO', 'Initialized first-arrival intro from fresh NSIS installer receipt', {
        installId: this.state.installId,
      });
      return this.getSnapshot();
    }

    // No first-arrival state file exists yet.
    const hadPriorFootprint =
      typeof preExistingFootprint === 'boolean'
        ? preExistingFootprint
        : detectPriorUserDataFootprint(this.userDataDir);
    if (hadPriorFootprint) {
      this.state = {
        version: 1,
        status: 'completed',
        stage: 'done',
        reason: 'existing-user-migration',
        installId: makeInstallId(),
        startedAtMs: nowMs,
        updatedAtMs: nowMs,
        completedAtMs: nowMs,
        cursorContactSeen: false,
        fedDuringIntro: false,
      };
      this.saveToDisk();
      this.log('INFO', 'Detected existing Ponpon userData footprint; skipping first-arrival intro');
      return this.getSnapshot();
    }

    // Genuinely fresh installation on this Windows user profile
    this.state = {
      version: 1,
      status: 'in_progress',
      stage: 'arrival_1',
      reason: 'fresh-install',
      installId: makeInstallId(),
      startedAtMs: nowMs,
      updatedAtMs: nowMs,
      completedAtMs: null,
      cursorContactSeen: false,
      fedDuringIntro: false,
    };
    this.saveToDisk();
    this.log('INFO', 'Initialized first-arrival intro for genuine fresh installation', {
      installId: this.state.installId,
    });
    return this.getSnapshot();
  }

  getSnapshot() {
    if (!this.state) {
      return this.init();
    }
    return { ...this.state };
  }

  /**
   * Monotonically advances and atomically persists onboarding progress.
   * Never regresses from 'completed' or rewinds completed stages.
   */
  updateProgress(patch = {}, nowMs = Date.now()) {
    if (!this.state) {
      this.init({ nowMs });
    }
    if (this.state.status === 'completed') {
      return this.getSnapshot();
    }

    let changed = false;
    const next = { ...this.state };

    if (patch.cursorContactSeen && !next.cursorContactSeen) {
      next.cursorContactSeen = true;
      changed = true;
    }

    if (patch.fedDuringIntro && !next.fedDuringIntro) {
      next.fedDuringIntro = true;
      changed = true;
    }

    if (typeof patch.stage === 'string' && VALID_STAGES.has(patch.stage)) {
      const currentOrder = STAGE_ORDER[next.stage] ?? 0;
      const targetOrder = STAGE_ORDER[patch.stage] ?? 0;
      if (targetOrder > currentOrder) {
        next.stage = patch.stage;
        changed = true;
      }
    }

    if (patch.status === 'completed' || next.stage === 'done') {
      next.status = 'completed';
      next.stage = 'done';
      next.completedAtMs = next.completedAtMs ?? nowMs;
      if (typeof patch.reason === 'string' && patch.reason.trim()) {
        next.reason = patch.reason.trim();
      } else if (next.reason === 'fresh-install') {
        next.reason = next.fedDuringIntro ? 'completed-with-seed' : 'completed-sequence';
      }
      changed = true;
    }

    if (changed) {
      next.updatedAtMs = nowMs;
      this.state = next;
      this.saveToDisk();
    }

    return this.getSnapshot();
  }
}

function createFirstArrivalService({ app, preExistingFootprint = false, log }) {
  const userDataDir = app.getPath('userData');
  const store = new FirstArrivalStore({ userDataDir, log });
  store.init({ preExistingFootprint });

  return {
    getSnapshot() {
      return store.getSnapshot();
    },
    updateProgress(patch) {
      return store.updateProgress(patch, Date.now());
    },
  };
}

module.exports = {
  STATE_FILENAME,
  FirstArrivalStore,
  detectPriorUserDataFootprint,
  createFirstArrivalService,
};
