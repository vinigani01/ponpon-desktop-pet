import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { extractDomainFromTabUrl } from '../browser-extension/src/domain.js';
import { createExtensionController } from '../browser-extension/src/background.js';
import { WarningDialoguePicker } from '../src/ponpon/antiDistraction/dialogue.ts';
import { matchSiteRule, normalizeRuleDomain, parseDomainInput } from '../src/ponpon/antiDistraction/domain.ts';
import {
  AntiDistractionTracker,
  HEARTBEAT_STALE_MS,
  MAX_TICK_STEP_MS,
  computeLogicalDateKey,
  validateAllowanceInputs,
} from '../src/ponpon/antiDistraction/tracker.ts';
import { PonponStateMachine } from '../src/ponpon/animation/stateMachine.ts';

const require = createRequire(import.meta.url);
const { createAntiDistractionBridge } = require('../electron/antiDistractionBridge.cjs');
const coreCjs = require('../electron/antiDistractionCore.cjs');

test('Domain normalization & PSL handling strip paths/queries and respect multi-label suffixes', () => {
  assert.equal(normalizeRuleDomain('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42'), 'youtube.com');
  assert.equal(normalizeRuleDomain('https://m.youtube.com/shorts/abc'), 'youtube.com');
  assert.equal(normalizeRuleDomain('https://news.bbc.co.uk/sport/football'), 'bbc.co.uk');
  assert.equal(normalizeRuleDomain('https://myblog.blogspot.com/2025/01/post.html'), 'myblog.blogspot.com');
  assert.equal(normalizeRuleDomain('https://docs.google.com/document/d/123', 'exact'), 'docs.google.com');

  for (const internalUrl of [
    'chrome://extensions',
    'edge://settings/profiles',
    'about:blank',
    'chrome-extension://abcdef/popup.html',
    'file:///C:/Users/demo/notes.pdf',
    'http://127.0.0.1:3000/app',
    'http://localhost:5173',
  ]) {
    const extParsed = extractDomainFromTabUrl(internalUrl);
    assert.equal(extParsed.valid, false, `Extension should ignore ${internalUrl}`);
    assert.equal(extParsed.exactHost, null);
    const tsParsed = parseDomainInput(internalUrl);
    assert.equal(tsParsed.valid, false, `TS parser should ignore ${internalUrl}`);
  }
});

test('Site rule matching prioritizes exact host rules before registrable root rules', () => {
  const rules = [
    {
      id: 'r1',
      domain: 'youtube.com',
      subdomainMode: 'registrable',
      dailyLimitSeconds: 1800,
      enabled: true,
      createdAtMs: 1,
      updatedAtMs: 1,
    },
    {
      id: 'r2',
      domain: 'music.youtube.com',
      subdomainMode: 'exact',
      dailyLimitSeconds: 3600,
      enabled: true,
      createdAtMs: 1,
      updatedAtMs: 1,
    },
  ];

  const musicMatch = matchSiteRule('https://music.youtube.com/watch?v=99', rules);
  assert.equal(musicMatch.rule?.id, 'r2');

  const shortsMatch = matchSiteRule('https://m.youtube.com/shorts/xyz', rules);
  assert.equal(shortsMatch.rule?.id, 'r1');

  const ignored = matchSiteRule('https://github.com/openai', rules);
  assert.equal(ignored.rule, null);
});

test('Localhost bridge enforces 127.0.0.1 binding, origin checks, token auth, body limit, and pairing handshake', async () => {
  const receivedPresence = [];
  let disconnectedCount = 0;

  const bridge = createAntiDistractionBridge({
    preferredPort: 0,
    onPresence: (payload) => {
      receivedPresence.push(payload);
      return { ok: true };
    },
    onDisconnect: () => {
      disconnectedCount += 1;
    },
    onStatusQuery: () => ({ healthy: true }),
  });

  const port = await bridge.start();
  try {
    const base = `http://127.0.0.1:${port}`;

    // 1. Rejects unauthenticated presence request
    const unauth = await fetch(`${base}/api/presence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ browserFocused: true, urlOrHost: 'youtube.com' }),
    });
    assert.equal(unauth.status, 401);

    // 2. Rejects web origins with 403 and no CORS allow header
    const webOrigin = await fetch(`${base}/api/status`, {
      method: 'GET',
      headers: { Origin: 'https://evil-site.example' },
    });
    assert.equal(webOrigin.status, 403);
    assert.equal(webOrigin.headers.get('access-control-allow-origin'), null);

    // 3. Rejects invalid pairing code, then completes valid pairing from chrome-extension origin
    const pairing = bridge.startPairingSession();
    assert.equal(pairing.ok, true);
    assert.ok(pairing.pairingCode);

    const badPair = await fetch(`${base}/api/pair`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'chrome-extension://ponpondevid1234',
      },
      body: JSON.stringify({ pairingCode: 'WRONG-CODE' }),
    });
    assert.equal(badPair.status, 401);

    const goodPair = await fetch(`${base}/api/pair`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'chrome-extension://ponpondevid1234',
      },
      body: JSON.stringify({ pairingCode: pairing.pairingCode, browserName: 'Google Chrome' }),
    });
    assert.equal(goodPair.status, 200);
    const pairJson = await goodPair.json();
    assert.equal(pairJson.ok, true);
    assert.ok(typeof pairJson.bridgeToken === 'string' && pairJson.bridgeToken.length >= 64);
    const token = pairJson.bridgeToken;

    // 4. Pairing code is single-use
    const replayPair = await fetch(`${base}/api/pair`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'chrome-extension://ponpondevid1234',
      },
      body: JSON.stringify({ pairingCode: pairing.pairingCode }),
    });
    assert.equal(replayPair.status, 401);

    // 5. Rejects different extension ID once pinned
    const otherExt = await fetch(`${base}/api/status`, {
      method: 'GET',
      headers: {
        Origin: 'chrome-extension://otherextension99',
        'X-Ponpon-Token': token,
      },
    });
    assert.equal(otherExt.status, 403);

    // 6. Rejects > 4KB oversized payload and malformed schema
    const hugeRes = await fetch(`${base}/api/presence`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'chrome-extension://ponpondevid1234',
        'X-Ponpon-Token': token,
      },
      body: JSON.stringify({ browserFocused: true, urlOrHost: 'a'.repeat(5000) }),
    });
    assert.equal(hugeRes.status, 413);

    const badSchema = await fetch(`${base}/api/presence`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'chrome-extension://ponpondevid1234',
        'X-Ponpon-Token': token,
      },
      body: JSON.stringify({ browserFocused: 'yes' }),
    });
    assert.equal(badSchema.status, 400);

    // 7. Accepts valid presence & disconnect
    const okRes = await fetch(`${base}/api/presence`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'chrome-extension://ponpondevid1234',
        'X-Ponpon-Token': token,
      },
      body: JSON.stringify({ browserFocused: true, urlOrHost: 'youtube.com', browserName: 'Google Chrome' }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(receivedPresence.length, 1);
    assert.equal(receivedPresence[0].urlOrHost, 'youtube.com');

    const discRes = await fetch(`${base}/api/disconnect`, {
      method: 'POST',
      headers: {
        Origin: 'chrome-extension://ponpondevid1234',
        'X-Ponpon-Token': token,
      },
    });
    assert.equal(discRes.status, 200);
    assert.equal(disconnectedCount, 1);
  } finally {
    await bridge.stop();
  }
});

test('MV3 browser extension controller pairs over HTTP and sends only hostname (no URL path/query)', async () => {
  globalThis.__PONPON_TEST_ENV__ = true;
  const presenceEvents = [];
  const bridge = createAntiDistractionBridge({
    preferredPort: 0,
    onPresence: (p) => {
      presenceEvents.push(p);
      return { ok: true };
    },
  });
  const port = await bridge.start();

  try {
    const storageMap = new Map();
    let activeWindow = { id: 1, focused: true, state: 'normal' };
    let activeTab = { id: 10, active: true, url: 'https://www.youtube.com/watch?v=secret123&list=private' };

    const listeners = {
      tabActivated: [],
      windowFocus: [],
    };

    const mockChrome = {
      runtime: {
        id: 'ponponexttest01',
        getManifest: () => ({ version: '1.0.0' }),
      },
      storage: {
        local: {
          async get(keys) {
            const out = {};
            for (const k of keys) {
              if (storageMap.has(k)) out[k] = storageMap.get(k);
            }
            return out;
          },
          async set(obj) {
            for (const [k, v] of Object.entries(obj)) storageMap.set(k, v);
          },
          async remove(keys) {
            for (const k of keys) storageMap.delete(k);
          },
        },
      },
      windows: {
        onFocusChanged: { addListener: (fn) => listeners.windowFocus.push(fn) },
        async getLastFocused() {
          return activeWindow;
        },
      },
      tabs: {
        onActivated: { addListener: (fn) => listeners.tabActivated.push(fn) },
        onUpdated: { addListener: () => {} },
        onRemoved: { addListener: () => {} },
        async query() {
          return activeTab ? [activeTab] : [];
        },
      },
      alarms: {
        create: () => {},
        onAlarm: { addListener: () => {} },
      },
    };

    const controller = createExtensionController({ chromeApi: mockChrome, fetchImpl: fetch });
    const pairing = bridge.startPairingSession();
    const pairResult = await controller.pair({
      pairingCode: pairing.pairingCode,
      preferredPort: port,
    });
    assert.equal(pairResult.ok, true);
    assert.equal(pairResult.state.connected, true);
    assert.equal(pairResult.state.currentDomain, 'youtube.com');

    // Verify full URL path/query is NEVER sent over localhost
    assert.equal(presenceEvents.length >= 1, true);
    assert.equal(presenceEvents[0].urlOrHost, 'youtube.com');
    assert.equal(JSON.stringify(presenceEvents[0]).includes('secret123'), false);

    // Switch tab to chrome://settings -> host must be null, focused remains true
    activeTab = { id: 11, active: true, url: 'chrome://settings' };
    const stateInternal = await controller.reportPresence({ bypassBackoff: true });
    assert.equal(stateInternal.currentDomain, null);
    assert.equal(stateInternal.unsupportedReason, 'internal_chrome');

    // Minimize browser window -> browserFocused becomes false
    activeWindow = { id: 1, focused: false, state: 'minimized' };
    const stateMin = await controller.reportPresence({ bypassBackoff: true });
    assert.equal(stateMin.browserFocused, false);
  } finally {
    await bridge.stop();
  }
});

test('Tracker usage accumulates only when focused on monitored site, handles focus loss/sleep/clock safety & reset', () => {
  const baseWall = new Date(2026, 4, 15, 23, 55, 0).getTime();
  let mono = 10_000;
  const tracker = new AntiDistractionTracker(baseWall, mono);

  assert.equal(validateAllowanceInputs(-1, 10).ok, false);
  assert.equal(validateAllowanceInputs(25, 0).ok, false);
  assert.equal(validateAllowanceInputs(0, 0).ok, true);

  const addRes = tracker.addSiteRule({ domain: 'www.youtube.com', hours: 0, minutes: 1 }, baseWall, mono);
  assert.equal(addRes.ok, true);

  // Focus YouTube with active heartbeats (every 4s < 12s stale window)
  for (let i = 0; i < 5; i++) {
    tracker.reportExtensionPresence({ browserFocused: true, urlOrHost: 'youtube.com' }, baseWall + i * 4000, mono);
    mono += 4000;
    tracker.step(baseWall + (i + 1) * 4000, mono);
  }
  assert.equal(tracker.getSnapshot(baseWall + 20_000, mono).usageByDomain['youtube.com'].elapsedMs, 20_000);

  // Unfocus browser -> time must stop accumulating
  tracker.reportExtensionPresence({ browserFocused: false, urlOrHost: 'youtube.com' }, baseWall + 20_000, mono);
  for (let i = 1; i <= 4; i++) {
    mono += 4000;
    tracker.step(baseWall + 20_000 + i * 4000, mono);
  }
  assert.equal(tracker.getSnapshot(baseWall + 36_000, mono).usageByDomain['youtube.com'].elapsedMs, 20_000);

  // Re-focus and exceed 1-minute allowance (using 4000ms ticks < MAX_TICK_STEP_MS & < HEARTBEAT_STALE_MS)
  let tWall = baseWall + 36_000;
  for (let i = 0; i < 12; i++) {
    tracker.reportExtensionPresence({ browserFocused: true, urlOrHost: 'm.youtube.com' }, tWall, mono);
    mono += 4000;
    tWall += 4000;
    tracker.step(tWall, mono);
  }
  const snapExceeded = tracker.getSnapshot(tWall, mono);
  assert.ok(snapExceeded.usageByDomain['youtube.com'].elapsedMs >= 60_000);
  assert.equal(snapExceeded.summary.exceededCount, 1);

  // Single intervention consumed cleanly (no duplicate spam)
  const firstWarning = tracker.consumeReadyIntervention({ canStartNow: true }, tWall, mono);
  assert.ok(firstWarning);
  assert.equal(firstWarning.domain, 'youtube.com');

  const dupWarning = tracker.consumeReadyIntervention({ canStartNow: true }, tWall + 1000, mono + 1000);
  assert.equal(dupWarning, null);

  // Dismiss then advance past midnight -> logical day rolls over & clears usage cleanly
  tracker.dismissActiveWarning({ id: firstWarning.id }, tWall + 1000, mono + 1000);
  const afterMidnightWall = new Date(2026, 4, 16, 0, 1, 0).getTime();
  mono += 2000;
  const rollover = tracker.step(afterMidnightWall, mono);
  assert.equal(rollover.rolledOver, true);
  assert.equal(tracker.getSnapshot(afterMidnightWall, mono).usageByDomain['youtube.com'].elapsedMs, 0);

  // Custom reset hour (04:00 AM) keeps 02:30 AM in previous logical day
  const beforeFourAm = new Date(2026, 4, 16, 2, 30, 0).getTime();
  const afterFourAm = new Date(2026, 4, 16, 4, 5, 0).getTime();
  assert.notEqual(computeLogicalDateKey(beforeFourAm, 4), computeLogicalDateKey(afterFourAm, 4));
});

test('Tracker handles zero-minute limit, periodic cooldown, heartbeat staleness, and sleep clamping', () => {
  let wall = 1_700_000_000_000;
  let mono = 1000;
  const tracker = new AntiDistractionTracker(wall, mono);
  tracker.updateSettings({ interventionFrequency: 'periodic', cooldownMinutes: 5 }, wall, mono);
  tracker.addSiteRule({ domain: 'reddit.com', hours: 0, minutes: 0 }, wall, mono);

  // Immediate intervention on visiting 0m site
  const pres = tracker.reportExtensionPresence({ browserFocused: true, urlOrHost: 'old.reddit.com' }, wall, mono);
  assert.equal(pres.queuedIntervention, true);

  const w1 = tracker.consumeReadyIntervention({ canStartNow: true }, wall, mono);
  assert.ok(w1);
  assert.equal(w1.domain, 'reddit.com');
  tracker.dismissActiveWarning({ id: w1.id }, wall + 100, mono + 100);

  // Stale heartbeat (> HEARTBEAT_STALE_MS) marks disconnected & refuses accumulation
  mono += HEARTBEAT_STALE_MS + 2000;
  wall += HEARTBEAT_STALE_MS + 2000;
  tracker.step(wall, mono);
  assert.equal(tracker.getSnapshot(wall, mono).extensionStatus.connectionState, 'disconnected');

  // Monotonic clamp caps huge delta step at MAX_TICK_STEP_MS
  tracker.reportExtensionPresence({ browserFocused: true, urlOrHost: 'reddit.com' }, wall, mono);
  mono += 180_000;
  wall += 180_000;
  const clamped = tracker.step(wall, mono);
  assert.ok(clamped.accruedMs <= MAX_TICK_STEP_MS);

  // After 5m cooldown with fresh heartbeat, periodic reminder fires again
  mono += 305_000;
  wall += 305_000;
  tracker.reportExtensionPresence({ browserFocused: true, urlOrHost: 'reddit.com' }, wall, mono);
  const w2 = tracker.consumeReadyIntervention({ canStartNow: true }, wall, mono);
  assert.ok(w2);
});

test('Core CJS tracker parity + PonponStateMachine triggers Kick the Ball cleanly without breaking Play with Ball', () => {
  const cjsTracker = new coreCjs.AntiDistractionTracker(Date.now(), 0);
  cjsTracker.addSiteRule({ domain: 'x.com', hours: 0, minutes: 0 }, Date.now(), 0);
  cjsTracker.reportExtensionPresence({ browserFocused: true, urlOrHost: 'x.com' }, Date.now(), 0);
  const cjsBubble = cjsTracker.consumeReadyIntervention({ canStartNow: true }, Date.now(), 0);
  assert.ok(cjsBubble && cjsBubble.domain === 'x.com');

  const picker = new WarningDialoguePicker();
  const seen = new Set();
  for (let i = 0; i < 4; i++) {
    seen.add(picker.pick('youtube.com', 900, () => i / 4));
  }
  assert.ok(seen.size >= 3, 'Dialogue picker should avoid consecutive repeats');

  const machine = new PonponStateMachine(1280, 720);
  assert.equal(machine.isBusyForIntervention(), false);

  // While user holds/drags Ponpon, interventions defer gracefully
  machine.onPointerDown(machine.x, machine.y - 30, true);
  assert.equal(machine.isBusyForIntervention(), true);
  assert.equal(machine.commandAntiDistractionKickBall(), false);
  machine.onPointerUp();
  for (let i = 0; i < 40; i++) machine.update(1 / 60);

  // Even during Break Together focus quiet mode, Anti-Distraction kicks the ball cleanly
  machine.setBreakBehavior({
    active: true,
    phase: 'focus',
    paused: false,
    personality: 'quiet',
    enableBreakActivities: false,
    floatingTimerEnabled: true,
  });
  assert.equal(machine.commandPlayBall(), false);
  assert.equal(machine.commandKickBall(), false);
  assert.equal(machine.commandAntiDistractionKickBall(() => 0.2), true);
  assert.equal(machine.getKickBallPhase(), 'CORNER_ENTER');

  const observedPhases = new Set();
  for (let i = 0; i < 650; i++) {
    const snap = machine.update(1 / 60);
    observedPhases.add(snap.kickBallPhase);
    if (snap.kickBallPhase === 'IDLE' && observedPhases.has('PET_RECOVER')) break;
  }
  assert.ok(observedPhases.has('FLY_TO_SCREEN'));
  assert.ok(observedPhases.has('SCREEN_IMPACT'));
  assert.ok(observedPhases.has('REBOUND_BOUNCE_AND_ROLL'));
});
