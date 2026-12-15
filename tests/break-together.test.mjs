import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { PonponStateMachine } from '../src/ponpon/animation/stateMachine';
import { buildPersistedPayload, parsePersistedPayload } from '../src/ponpon/breakTogether/persistence';
import { BreakTogetherEngine, DEFAULT_BREAK_CONFIG } from '../src/ponpon/breakTogether/timerEngine';

test('BreakTogetherEngine tracks absolute timestamps accurately under throttled ticks', () => {
  const startMs = 1_700_000_000_000;
  const engine = new BreakTogetherEngine({ focusMinutes: 25, breakMinutes: 5 }, startMs);
  assert.equal(engine.startFocus(startMs), true);

  // Jump 14 minutes 30 seconds in a single throttled jump
  const midSnap = engine.syncNow(startMs + (14 * 60 + 30) * 1000, 'normal');
  assert.equal(midSnap.phase, 'focus');
  assert.equal(midSnap.formattedTime, '10:30');
  assert.equal(midSnap.remainingMs, (10 * 60 + 30) * 1000);
  assert.equal(midSnap.pendingNotification, null);

  // Advance past 25 minutes -> completes cleanly without duplicate notification
  const endSnap = engine.syncNow(startMs + 25 * 60 * 1000 + 400, 'normal');
  assert.equal(endSnap.phase, 'focus_complete');
  assert.equal(endSnap.formattedTime, '00:00');
  assert.equal(endSnap.pendingNotification?.kind, 'focus_complete');
  assert.match(endSnap.pendingNotification?.title ?? '', /Focus session complete/i);

  // Subsequent ticks after dismissing do not re-emit the same completion notification
  engine.dismissNotification();
  const afterDismiss = engine.syncNow(startMs + 26 * 60 * 1000, 'normal');
  assert.equal(afterDismiss.phase, 'focus_complete');
  assert.equal(afterDismiss.pendingNotification, null);
});

test('BreakTogetherEngine prevents duplicate active timers unless forced', () => {
  const t0 = 1_700_000_000_000;
  const engine = new BreakTogetherEngine({ focusMinutes: 25, breakMinutes: 5 }, t0);
  assert.equal(engine.startFocus(t0), true);

  // Calling startFocus while active must NOT overwrite the running session
  const t1 = t0 + 120_000;
  assert.equal(engine.startFocus(t1), false);
  const snap = engine.syncNow(t1, 'normal');
  assert.equal(snap.formattedTime, '23:00');
});

test('BreakTogetherEngine preserves exact remaining time across pause, resume, and app restart', () => {
  const t0 = 1_700_000_000_000;
  const engine = new BreakTogetherEngine({ focusMinutes: 10, breakMinutes: 5 }, t0);
  engine.startFocus(t0);

  // Run for 3 minutes -> 7:00 left
  const tPause = t0 + 180_000;
  assert.equal(engine.pause(tPause), true);
  assert.equal(engine.syncNow(tPause + 90_000, 'normal').formattedTime, '07:00');

  // Persist, simulate app restart 1 hour later while paused -> still 07:00 paused!
  const payload = buildPersistedPayload(engine.getConfig(), engine.getState(), tPause);
  const parsed = parsePersistedPayload(JSON.parse(JSON.stringify(payload)));
  assert.ok(parsed);

  const restored = new BreakTogetherEngine();
  const tRestart = tPause + 3_600_000;
  const restoredSnap = restored.hydrate(parsed.config, parsed.timer, tRestart);
  assert.equal(restoredSnap.active, true);
  assert.equal(restoredSnap.paused, true);
  assert.equal(restoredSnap.phase, 'focus');
  assert.equal(restoredSnap.formattedTime, '07:00');

  // Resume shifts targetEndTimeMs forward by remaining time
  assert.equal(restored.resume(tRestart), true);
  const afterResume = restored.syncNow(tRestart + 60_000, 'normal');
  assert.equal(afterResume.paused, false);
  assert.equal(afterResume.formattedTime, '06:00');
});

test('BreakTogetherEngine handles Windows sleep/wake and restart expiration without restarting from full duration', () => {
  const t0 = 1_700_000_000_000;
  const engine = new BreakTogetherEngine({ focusMinutes: 20, breakMinutes: 5, autoStartBreak: true }, t0);
  engine.startFocus(t0);

  // Sleep spans past targetEndTimeMs -> wake recovers into focus_complete (does not pretend break ran while asleep)
  const tWake = t0 + 25 * 60 * 1000;
  const wakeSnap = engine.syncNow(tWake, 'wake');
  assert.equal(wakeSnap.phase, 'focus_complete');
  assert.equal(wakeSnap.formattedTime, '00:00');
  assert.equal(wakeSnap.pendingNotification?.reason, 'wake');
  assert.match(wakeSnap.pendingNotification?.message ?? '', /asleep/i);

  // Restart with an expired persisted running break session -> transitions to break_complete, never resets to 05:00
  const breakStart = tWake + 10_000;
  engine.startBreak(breakStart);
  const payload = buildPersistedPayload(engine.getConfig(), engine.getState(), breakStart);
  const recovered = new BreakTogetherEngine();
  const restartSnap = recovered.hydrate(payload.config, payload.timer, breakStart + 8 * 60 * 1000);
  assert.equal(restartSnap.phase, 'break_complete');
  assert.equal(restartSnap.formattedTime, '00:00');
  assert.equal(restartSnap.pendingNotification?.reason, 'restart');
});

test('BreakTogether reminder triggers once after 24s on completion states', () => {
  const t0 = 1_700_000_000_000;
  const engine = new BreakTogetherEngine({ focusMinutes: 1, breakMinutes: 1 }, t0);
  engine.startFocus(t0);
  const completeSnap = engine.syncNow(t0 + 60_000, 'normal');
  assert.equal(completeSnap.reminderDue, false);

  const remSnap = engine.syncNow(t0 + 85_000, 'normal');
  assert.equal(remSnap.reminderDue, true);

  // Reminder fires only once per completion
  const remRepeat = engine.syncNow(t0 + 95_000, 'normal');
  assert.equal(remRepeat.reminderDue, false);
});

test('StateMachine integrates sleepy, quiet, and study Focus personalities without distraction', () => {
  // 1. Sleepy Companion -> curls into wood shavings nest and stays calm
  const mSleepy = new PonponStateMachine(1280, 720);
  mSleepy.setBreakBehavior({
    active: true,
    phase: 'focus',
    paused: false,
    personality: 'sleepy',
    enableBreakActivities: true,
  });
  for (let i = 0; i < 40; i++) mSleepy.update(0.05);
  assert.equal(mSleepy.state, 'sleep');
  assert.equal(mSleepy.isInFocusQuietMode(), true);
  assert.ok(mSleepy.sleepNestAmount > 0.3, 'Sleepy personality settles into nest');

  // 2. Quiet Companion -> stays grounded, upright, and never wanders or triggers zoomies
  const mQuiet = new PonponStateMachine(1280, 720);
  const startX = mQuiet.x;
  mQuiet.setBreakBehavior({
    active: true,
    phase: 'focus',
    paused: false,
    personality: 'quiet',
    enableBreakActivities: true,
  });
  for (let i = 0; i < 200; i++) mQuiet.update(0.05);
  assert.ok(mQuiet.state === 'idle' || mQuiet.state === 'groom' || mQuiet.state === 'wake');
  assert.equal(Math.abs(mQuiet.x - startX) < 1, true, 'Quiet companion should not wander during focus');

  // 3. Study Buddy -> reveals miniature book & clock props and animates clock glance / page flip
  const mStudy = new PonponStateMachine(1280, 720);
  mStudy.setBreakBehavior({
    active: true,
    phase: 'focus',
    paused: false,
    personality: 'study',
    enableBreakActivities: true,
  });
  let maxClockGlance = 0;
  let maxPageFlip = 0;
  let lastSnap = mStudy.update(0.05);
  for (let i = 0; i < 450; i++) {
    lastSnap = mStudy.update(0.05);
    maxClockGlance = Math.max(maxClockGlance, lastSnap.studyClockGlance);
    maxPageFlip = Math.max(maxPageFlip, lastSnap.studyPageFlip);
  }
  assert.ok(lastSnap.studyPropAmount > 0.85, 'Study Buddy book & clock props should be visible');
  assert.ok(maxClockGlance > 0.25, 'Study Buddy should periodically glance at the miniature clock');
  assert.ok(maxPageFlip > 0.25, 'Study Buddy should periodically turn a page');
});

test('Focus completion respects active user drag before triggering stretch/greet cue', () => {
  const m = new PonponStateMachine(1280, 720);
  m.setBreakBehavior({
    active: true,
    phase: 'focus',
    paused: false,
    personality: 'quiet',
    enableBreakActivities: true,
  });
  m.update(0.05);

  // Pick Ponpon up into the air
  assert.equal(m.onPointerDown(m.x, m.y - 60, true), 'pet');
  m.onPointerMove(m.x + 20, m.y - 160, true);
  m.update(0.05);
  assert.equal(m.state, 'drag');

  // Focus timer finishes while held -> cue waits politely
  m.setBreakBehavior({
    active: true,
    phase: 'focus_complete',
    paused: false,
    personality: 'quiet',
    enableBreakActivities: true,
  });
  m.update(0.05);
  assert.equal(m.state, 'drag');
  assert.equal(m.breakCue, 'none');

  // Release and land on floor -> queued focus_complete stretch cue activates cleanly
  m.onPointerUp();
  let sawStretch = false;
  for (let i = 0; i < 40; i++) {
    m.update(0.05);
    if (m.breakCue === 'focus_complete_stretch') sawStretch = true;
  }
  assert.equal(sawStretch, true, 'Queued focus_complete_stretch should activate after landing');
});

test('Break activities toggle & pause state cleanly govern break behavior', () => {
  const m = new PonponStateMachine(1280, 720);
  m.setBreakBehavior({
    active: true,
    phase: 'break',
    paused: false,
    personality: 'sleepy',
    enableBreakActivities: true,
  });
  for (let i = 0; i < 200; i++) m.update(0.05);
  assert.notEqual(m.state, 'sleep', 'Ponpon should stay awake & lively when break starts');

  // Pausing settles locomotion back to calm idle
  m.commandZoomies();
  assert.equal(m.state, 'zoomies');
  m.setBreakBehavior({
    active: true,
    phase: 'break',
    paused: true,
    personality: 'sleepy',
    enableBreakActivities: true,
  });
  assert.equal(m.state, 'idle');
});

test('Break Together keeps simple 2-phase scope and zero sound APIs', () => {
  assert.equal('longBreakMinutes' in DEFAULT_BREAK_CONFIG, false);
  assert.equal('longBreakInterval' in DEFAULT_BREAK_CONFIG, false);
  assert.equal('completedFocusCount' in DEFAULT_BREAK_CONFIG, false);

  const filesToCheck = [
    'src/App.tsx',
    'src/ponpon/breakTogether/types.ts',
    'src/ponpon/breakTogether/timerEngine.ts',
    'src/ponpon/breakTogether/persistence.ts',
    'src/ponpon/ui/BreakTogetherPanel.tsx',
    'src/ponpon/ui/FloatingTimerBadge.tsx',
    'src/ponpon/ui/BreakNotificationToast.tsx',
    'electron/main.cjs',
    'electron/tray.cjs',
  ];
  for (const rel of filesToCheck) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.equal(/\bAudioContext\b|new Audio\(|shell\.beep|<audio\b/i.test(src), false, `Sound API forbidden in ${rel}`);
  }
});

test('Playing with ball, feeding seeds, and zoomies are disabled during Focus and re-enabled during Break', () => {
  const m = new PonponStateMachine(1280, 720);
  m.setBreakBehavior({
    active: true,
    phase: 'focus',
    paused: false,
    personality: 'quiet',
    enableBreakActivities: true,
    floatingTimerEnabled: true,
  });
  m.update(0.05);

  // Disabled commands during Focus
  m.commandFeedSeed(true);
  assert.equal(m.feeding.hasActiveSeed(), false, 'Seed feeding must be disabled during Focus');

  assert.equal(m.commandPlayBall(), false, 'Play with ball must be disabled during Focus');
  assert.equal(m.ball.active, false);

  m.commandZoomies();
  assert.notEqual(m.state, 'zoomies', 'Zoomies command must be disabled during Focus');

  // Triple-click during Focus must also not trigger zoomies
  m.onPointerDown(m.x, m.y - 60, true);
  m.onPointerUp();
  m.onPointerDown(m.x, m.y - 60, true);
  m.onPointerUp();
  m.onPointerDown(m.x, m.y - 60, true);
  m.onPointerUp();
  assert.notEqual(m.state, 'zoomies', 'Triple-click zoomies must be disabled during Focus');

  // Re-enabled when Break starts
  m.setBreakBehavior({
    active: true,
    phase: 'break',
    paused: false,
    personality: 'quiet',
    enableBreakActivities: true,
    floatingTimerEnabled: true,
  });
  m.update(0.05);
  assert.equal(m.commandPlayBall(), true, 'Play with ball is enabled during Break');
  assert.equal(m.ball.active, true);
  m.commandDismissBall();
  m.commandFeedSeed(true);
  assert.equal(m.feeding.hasActiveSeed(), true, 'Seed feeding is enabled during Break');
});

test('Signpost anchor hides when idle, disappears on Focus pickup/move, and reappears directly beside settled Ponpon', () => {
  const m = new PonponStateMachine(1280, 720);

  // 1. Idle (no active Break Together session): signpost must stay hidden
  const idleSnap = m.update(0.05);
  assert.equal(idleSnap.signpostAnchor.visible, false);

  // 2. Focus starts: visible, PET_ANCHORED beside Ponpon, clearing both Ponpon & house
  m.setBreakBehavior({
    active: true,
    phase: 'focus',
    paused: false,
    personality: 'quiet',
    enableBreakActivities: true,
    floatingTimerEnabled: true,
  });
  const focusStart = m.update(0.05);
  assert.equal(focusStart.signpostAnchor.visible, true);
  assert.equal(focusStart.signpostAnchor.mode, 'PET_ANCHORED');
  assert.ok(Math.abs(focusStart.signpostAnchor.x - m.x) >= 70, 'Timer does not overlap Ponpon');
  assert.ok(Math.abs(focusStart.signpostAnchor.x - m.house.x) >= 70, 'Timer clears Wooden House');

  // 3. Pick up & drag Ponpon to x = 300 during Focus -> timer disappears while picked up/moving
  assert.equal(m.onPointerDown(m.x, m.y - 60, true), 'pet');
  m.onPointerMove(300, m.y - 170, true);
  const dragSnap = m.update(0.05);
  assert.equal(dragSnap.state, 'drag');
  assert.equal(dragSnap.signpostAnchor.visible, false, 'Timer must disappear while Ponpon is held in Focus');

  // Drop Ponpon at x = 300 -> stays hidden while falling, then reappears directly beside x = 300 without gliding
  m.onPointerUp();
  const fallSnap = m.update(0.03);
  assert.equal(fallSnap.signpostAnchor.visible, false, 'Timer stays hidden while falling in Focus');

  let settledSnap = fallSnap;
  let firstVisibleX = null;
  for (let i = 0; i < 45; i++) {
    settledSnap = m.update(0.03);
    if (settledSnap.signpostAnchor.visible && firstVisibleX === null) {
      firstVisibleX = settledSnap.signpostAnchor.x;
    }
  }
  assert.equal(settledSnap.signpostAnchor.visible, true, 'Timer must reappear once Ponpon settles');
  assert.ok(firstVisibleX !== null);
  assert.ok(
    Math.abs(firstVisibleX - (m.x + 104)) < 18,
    'Timer reappears directly beside dropped Ponpon (no gliding across screen)'
  );
});

test('Signpost anchor stays stationary during Break ball play and zoomies, across pauses/hides/drags, and returns cleanly on Focus', () => {
  const m = new PonponStateMachine(1280, 720);
  m.x = 640;
  m.setBreakBehavior({
    active: true,
    phase: 'focus',
    paused: false,
    personality: 'quiet',
    enableBreakActivities: true,
    floatingTimerEnabled: true,
  });
  m.update(0.05);

  // Break starts -> initially PET_ANCHORED beside Ponpon
  m.setBreakBehavior({
    active: true,
    phase: 'break',
    paused: false,
    personality: 'quiet',
    enableBreakActivities: true,
    floatingTimerEnabled: true,
  });
  const breakStart = m.update(0.03);
  assert.equal(breakStart.signpostAnchor.visible, true);
  assert.equal(breakStart.signpostAnchor.mode, 'PET_ANCHORED');
  const frozenAtBreakSpot = breakStart.signpostAnchor.x;

  // Case A: Starting Play with Ball immediately freezes timer stationary in SCREEN_ANCHORED
  assert.equal(m.commandPlayBall(), true);
  let snap = m.update(0.03);
  assert.equal(snap.signpostAnchor.mode, 'SCREEN_ANCHORED');
  for (let i = 0; i < 45; i++) {
    snap = m.update(0.03);
    assert.equal(snap.signpostAnchor.visible, true);
    assert.equal(snap.signpostAnchor.x, frozenAtBreakSpot, 'Timer must stay stationary during ball play');
    assert.equal(snap.signpostAnchor.y, m.floorY);
  }
  m.commandDismissBall();

  // Case B: Doing Zoomies during Break also keeps timer completely stationary
  m.commandZoomies();
  assert.equal(m.state, 'zoomies');
  for (let i = 0; i < 45; i++) {
    snap = m.update(0.03);
    assert.equal(snap.signpostAnchor.mode, 'SCREEN_ANCHORED');
    assert.equal(snap.signpostAnchor.visible, true);
    assert.equal(snap.signpostAnchor.x, frozenAtBreakSpot, 'Timer must stay stationary during zoomies');
  }

  // Case C: Repeated pauses, edge hides, and user drag/drop during Break keep SCREEN_ANCHORED stationary
  for (const state of ['idle', 'groom', 'walk', 'idle']) {
    m.moveTargetX = state === 'walk' ? 420 : null;
    m.vx = state === 'walk' ? -90 : 0;
    m.transitionTo(state, 1.5);
    for (let i = 0; i < 10; i++) {
      snap = m.update(0.03);
      assert.equal(snap.signpostAnchor.mode, 'SCREEN_ANCHORED');
      assert.equal(snap.signpostAnchor.visible, true);
      assert.equal(snap.signpostAnchor.x, frozenAtBreakSpot);
    }
  }

  m.commandHideAtEdge();
  for (let i = 0; i < 15; i++) {
    snap = m.update(0.03);
    assert.equal(snap.signpostAnchor.mode, 'SCREEN_ANCHORED');
    assert.equal(snap.signpostAnchor.x, frozenAtBreakSpot);
  }

  m.transitionTo('idle', 2.0);
  m.x = 560;
  m.y = m.floorY;
  m.vx = 0;
  assert.equal(m.onPointerDown(m.x, m.y - 60, true), 'pet');
  m.onPointerMove(780, m.y - 160, true);
  for (let i = 0; i < 10; i++) {
    snap = m.update(0.03);
    assert.equal(snap.signpostAnchor.mode, 'SCREEN_ANCHORED');
    assert.equal(snap.signpostAnchor.x, frozenAtBreakSpot);
  }
  m.onPointerUp();
  for (let i = 0; i < 20; i++) {
    snap = m.update(0.03);
    assert.equal(snap.signpostAnchor.mode, 'SCREEN_ANCHORED');
    assert.equal(snap.signpostAnchor.x, frozenAtBreakSpot);
  }

  // Case D: Break ends -> Focus resumes: smoothly transitions SCREEN_ANCHORED -> PET_ANCHORED beside Ponpon
  m.x = 320;
  m.setBreakBehavior({
    active: true,
    phase: 'focus',
    paused: false,
    personality: 'quiet',
    enableBreakActivities: true,
    floatingTimerEnabled: true,
  });
  const firstFocusFrame = m.update(0.03);
  assert.equal(firstFocusFrame.signpostAnchor.mode, 'PET_ANCHORED');
  assert.equal(firstFocusFrame.signpostAnchor.visible, true);
  assert.ok(
    Math.abs(firstFocusFrame.signpostAnchor.x - frozenAtBreakSpot) < 120,
    'Return from Break to Focus glides smoothly rather than teleporting in 1 frame'
  );

  for (let i = 0; i < 65; i++) snap = m.update(0.03);
  assert.ok(Math.abs(snap.signpostAnchor.x - m.x) <= 130, 'Timer settles beside Ponpon on Focus return');

  // Viewport bounds safety across resize & extreme edge pet position
  m.resize(640, 480);
  m.x = 610;
  for (let i = 0; i < 40; i++) snap = m.update(0.03);
  assert.ok(snap.signpostAnchor.x >= 45 && snap.signpostAnchor.x <= 640 - 45);
  assert.equal(snap.signpostAnchor.y, m.floorY);
});



