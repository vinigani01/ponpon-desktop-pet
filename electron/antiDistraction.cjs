'use strict';

const fs = require('fs');
const path = require('path');
const { AntiDistractionTracker } = require('./antiDistractionCore.cjs');
const { createAntiDistractionBridge } = require('./antiDistractionBridge.cjs');

function monoNowMs() {
  return Number(process.hrtime.bigint() / 1_000_000n);
}

function readJsonAtomic(filePath, log) {
  const tmpPath = `${filePath}.tmp`;
  for (const candidate of [filePath, tmpPath]) {
    try {
      if (fs.existsSync(candidate)) {
        const raw = fs.readFileSync(candidate, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      }
    } catch (err) {
      if (log) log('WARN', `Failed reading ${candidate}`, String(err));
    }
  }
  return null;
}

function writeJsonAtomic(filePath, payload, log) {
  const tmpPath = `${filePath}.tmp`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch (err) {
    if (log) log('ERROR', `Failed saving ${filePath}`, String(err));
    return false;
  }
}

function createAntiDistractionService({ app, getMainWindow, onTraySummaryChange, log }) {
  const statePath = path.join(app.getPath('userData'), 'anti-distraction-state.json');
  const authPath = path.join(app.getPath('userData'), 'anti-distraction-auth.json');

  const savedAuth = readJsonAtomic(authPath, log);
  const tracker = new AntiDistractionTracker(Date.now(), monoNowMs());
  const savedState = readJsonAtomic(statePath, log);
  tracker.hydrate(savedState, Date.now(), monoNowMs());

  let rendererPetVisible = true;
  let rendererPetBusy = false;
  let lastSavedAtMs = 0;
  let tickTimer = null;

  function saveState(force = false) {
    const now = Date.now();
    if (!force && now - lastSavedAtMs < 5_000) return;
    lastSavedAtMs = now;
    writeJsonAtomic(statePath, tracker.toPersistedPayload(now), log);
  }

  function saveAuth(authRecord) {
    writeJsonAtomic(
      authPath,
      {
        version: 1,
        bridgeToken: authRecord.bridgeToken,
        pairedExtensionId: authRecord.pairedExtensionId,
        updatedAtMs: Date.now(),
      },
      log
    );
  }

  function computeCanInterveneNow() {
    const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
    if (!win || win.isDestroyed()) return false;
    if (!win.isVisible() || win.isMinimized()) return false;
    return rendererPetVisible && !rendererPetBusy;
  }

  function broadcastSnapshot() {
    const snap = tracker.getSnapshot(Date.now(), monoNowMs());
    const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
    if (win && !win.isDestroyed()) {
      win.webContents.send('ponpon:anti-distraction-sync', snap);
    }
    if (typeof onTraySummaryChange === 'function') {
      onTraySummaryChange({
        enabled: snap.settings.enabled,
        connectionState: snap.extensionStatus.connectionState,
        exceededCount: snap.summary.exceededCount,
        monitoredCount: snap.summary.monitoredCount,
      });
    }
    return snap;
  }

  function maybeDispatchIntervention() {
    const nowWall = Date.now();
    const nowMono = monoNowMs();
    const canStart = computeCanInterveneNow();
    const bubble = tracker.consumeReadyIntervention({ canStartNow: canStart, triggerKickBall: true }, nowWall, nowMono);
    if (!bubble) return null;

    saveState(true);
    const snap = broadcastSnapshot();
    const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
    if (win && !win.isDestroyed()) {
      win.webContents.send('ponpon:anti-distraction-intervene', bubble);
    }
    return { bubble, snapshot: snap };
  }

  const bridge = createAntiDistractionBridge({
    initialToken: savedAuth?.bridgeToken ?? null,
    initialPairedExtensionId: savedAuth?.pairedExtensionId ?? null,
    log,
    onPaired: (pairInfo) => {
      saveAuth({
        bridgeToken: pairInfo.bridgeToken,
        pairedExtensionId: pairInfo.pairedExtensionId,
      });
      tracker.setBridgeMetadata({ paired: true, bridgePort: bridge.getPort() });
      tracker.markWaitingForConnection();
      saveState(true);
      broadcastSnapshot();
    },
    onPresence: (payload) => {
      const res = tracker.reportExtensionPresence(payload, Date.now(), monoNowMs());
      saveState(res.queuedIntervention);
      if (res.queuedIntervention) {
        maybeDispatchIntervention();
      }
      const snap = broadcastSnapshot();
      return {
        enabled: snap.settings.enabled,
        dateKey: snap.dateKey,
        activeDomain: snap.activePresence.matchedRuleDomain || snap.activePresence.registrableDomain,
      };
    },
    onDisconnect: () => {
      tracker.reportExtensionDisconnected(Date.now(), monoNowMs());
      saveState(true);
      broadcastSnapshot();
    },
    onStatusQuery: () => {
      const snap = tracker.getSnapshot(Date.now(), monoNowMs());
      return {
        enabled: snap.settings.enabled,
        dateKey: snap.dateKey,
        monitoredCount: snap.summary.monitoredCount,
        exceededCount: snap.summary.exceededCount,
        connectionState: snap.extensionStatus.connectionState,
      };
    },
  });

  async function init() {
    try {
      const port = await bridge.start();
      tracker.setBridgeMetadata({
        paired: Boolean(savedAuth?.bridgeToken && savedState?.paired),
        bridgePort: port,
      });
      broadcastSnapshot();
    } catch (err) {
      if (log) log('ERROR', 'Failed to start Anti-Distraction localhost bridge', String(err));
    }

    tickTimer = setInterval(() => {
      const nowWall = Date.now();
      const nowMono = monoNowMs();
      const stepRes = tracker.step(nowWall, nowMono);
      if (stepRes.queuedIntervention) {
        maybeDispatchIntervention();
      } else {
        maybeDispatchIntervention();
      }
      if (stepRes.rolledOver || stepRes.accruedMs > 0) {
        saveState(stepRes.rolledOver);
      }
      broadcastSnapshot();
    }, 1000);
  }

  return {
    init,
    getSnapshot: () => tracker.getSnapshot(Date.now(), monoNowMs()),
    startPairing: () => {
      tracker.markWaitingForConnection();
      broadcastSnapshot();
      return bridge.startPairingSession();
    },
    unpairExtension: () => {
      const newToken = bridge.revokeToken();
      saveAuth({ bridgeToken: newToken, pairedExtensionId: null });
      tracker.setBridgeMetadata({ paired: false, bridgePort: bridge.getPort() });
      saveState(true);
      return broadcastSnapshot();
    },
    addSiteRule: (input) => {
      const res = tracker.addSiteRule(input, Date.now(), monoNowMs());
      if (res.ok) {
        saveState(true);
        maybeDispatchIntervention();
        res.snapshot = broadcastSnapshot();
      }
      return res;
    },
    updateSiteRule: (input) => {
      const res = tracker.updateSiteRule(input, Date.now(), monoNowMs());
      if (res.ok) {
        saveState(true);
        maybeDispatchIntervention();
        res.snapshot = broadcastSnapshot();
      }
      return res;
    },
    removeSiteRule: (id) => {
      const res = tracker.removeSiteRule(id, Date.now(), monoNowMs());
      if (res.ok) {
        saveState(true);
        res.snapshot = broadcastSnapshot();
      }
      return res;
    },
    updateSettings: (partial) => {
      const res = tracker.updateSettings(partial, Date.now(), monoNowMs());
      if (res.ok) {
        saveState(true);
        maybeDispatchIntervention();
        res.snapshot = broadcastSnapshot();
      }
      return res;
    },
    resetDailyUsage: (domain) => {
      tracker.resetDailyUsage(domain, Date.now(), monoNowMs());
      saveState(true);
      return broadcastSnapshot();
    },
    deleteUsageHistory: () => {
      tracker.deleteUsageHistory(Date.now(), monoNowMs());
      saveState(true);
      return broadcastSnapshot();
    },
    dismissWarning: (options) => {
      tracker.dismissActiveWarning(options, Date.now(), monoNowMs());
      saveState(true);
      return broadcastSnapshot();
    },
    setRendererPetAvailability: ({ visible, busy }) => {
      if (typeof visible === 'boolean') rendererPetVisible = visible;
      if (typeof busy === 'boolean') rendererPetBusy = busy;
      maybeDispatchIntervention();
    },
    setSystemSuspended: (suspended) => {
      tracker.setSystemSuspended(suspended, Date.now(), monoNowMs());
      saveState(true);
      broadcastSnapshot();
    },
    async destroy() {
      if (tickTimer) {
        clearInterval(tickTimer);
        tickTimer = null;
      }
      saveState(true);
      await bridge.stop();
    },
  };
}

module.exports = {
  createAntiDistractionService,
};
