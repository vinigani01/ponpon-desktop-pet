import assert from 'node:assert/strict';
import test from 'node:test';
import { PonponStateMachine } from '../src/ponpon/animation/stateMachine.ts';
import { PONPON_CONFIG } from '../src/ponpon/config.ts';

function stepSeconds(machine, seconds, dt = 1 / 60) {
  const steps = Math.round(seconds / dt);
  let snap;
  for (let i = 0; i < steps; i++) {
    snap = machine.update(dt);
  }
  return snap;
}

test('Initial state is grounded, visible, and upright without NaNs', () => {
  const m = new PonponStateMachine(1280, 720);
  const snap = m.update(1 / 60);
  assert.equal(snap.visible, true);
  assert.equal(snap.state, 'idle');
  assert.equal(snap.y, snap.floorY);
  assert.ok(Number.isFinite(snap.pose.headPos.y));
  assert.ok(snap.pose.frontPawL.y >= 0.018);
  assert.ok(snap.pose.hindPawR.y >= 0.018);
});

test('Walking transitions into quadruped gait with alternating visible leg movement', () => {
  const m = new PonponStateMachine(1280, 720);
  m.x = 200;
  m.moveTargetX = 700;
  m.transitionTo('walk', 4.0);

  const zSamplesL = [];
  const zSamplesR = [];
  for (let i = 0; i < 45; i++) {
    const snap = m.update(1 / 60);
    zSamplesL.push(snap.pose.frontPawL.z);
    zSamplesR.push(snap.pose.frontPawR.z);
    assert.ok(snap.pose.frontPawL.y >= 0.018, 'Front paw L must stay above ground');
    assert.ok(snap.pose.hindPawL.y >= 0.018, 'Hind paw L must stay above ground');
  }

  const rangeL = Math.max(...zSamplesL) - Math.min(...zSamplesL);
  const rangeR = Math.max(...zSamplesR) - Math.min(...zSamplesR);
  assert.ok(rangeL > 0.04, `Expected visible front paw L stride range, got ${rangeL}`);
  assert.ok(rangeR > 0.04, `Expected visible front paw R stride range, got ${rangeR}`);
  assert.ok(m.x > 250, 'Hamster should advance horizontally while walking');
});

test('Single click triggers flinch and triple-click within 2s triggers zoomies', () => {
  const m = new PonponStateMachine(1280, 720);
  m.update(1 / 60);

  // Single click + immediate release on ground -> flinch
  m.onPointerDown(m.x, m.y - 40, true);
  m.update(0.05);
  m.onPointerUp();
  assert.equal(m.state, 'flinch');

  // 3 rapid clicks within 2 seconds -> zoomies
  m.onPointerDown(m.x, m.y - 40, true);
  m.onPointerUp();
  m.update(0.2);
  m.onPointerDown(m.x, m.y - 40, true);
  m.onPointerUp();
  assert.equal(m.state, 'zoomies');
});

test('Petting cursor motion triggers happy closed eyes and hearts with cooldown', () => {
  const m = new PonponStateMachine(1280, 720);
  for (let i = 0; i < 8; i++) {
    m.onPointerMove(m.x + (i % 2 === 0 ? 18 : -18), m.y - 50, true);
  }
  const snap = stepSeconds(m, 0.5);
  assert.equal(snap.state, 'pet');
  assert.ok(snap.pose.happyEyes >= 0.35 && snap.pose.eyeOpen < 0.35, 'Petting should gently close/half-lid eyes without cartoon exaggeration');
  assert.ok(snap.particles.some((p) => p.kind === 'heart'), 'Petting should emit heart particles');
});

test('Pickup, drag swing, release fall, and landing squash recovery work cleanly', () => {
  const m = new PonponStateMachine(1280, 720);
  m.onPointerDown(m.x, m.y - 50, true);
  m.onPointerMove(m.x + 160, 220, true);
  const dragSnap = stepSeconds(m, 0.25);
  assert.equal(dragSnap.state, 'drag');
  assert.ok(dragSnap.pose.dangle > 0.75, 'Dangle pose should engage during drag');

  m.onPointerUp();
  assert.equal(m.state, 'fall');
  const landSnap = stepSeconds(m, 1.1);
  assert.equal(landSnap.y, landSnap.floorY);
  assert.ok(landSnap.state === 'land' || landSnap.state === 'idle');
});

test('Seed spawning, approach, eating, cheek puffing, and consumption lifecycle', () => {
  const m = new PonponStateMachine(1280, 720);
  m.x = 400;
  m.feeding.spawnSeed(620, m.floorY, 0);

  const seenPhases = new Set();
  let sawEating = false;
  let maxCheekPuff = 0;

  for (let i = 0; i < 600; i++) {
    const snap = m.update(1 / 60);
    if (snap.feedingPhase !== 'NONE') {
      seenPhases.add(snap.feedingPhase);
    }
    if (snap.feedingPhase === 'EATING') {
      sawEating = true;
      const eatingSeed = snap.feeding.seeds[0];
      if (eatingSeed && eatingSeed.eatenProgress < 0.85) {
        assert.ok(snap.pose.heldSeedAmount > 0.5, 'Seed must remain visible in paws while eating');
      }
      if (eatingSeed && eatingSeed.eatenProgress > 0.4) {
        assert.ok(snap.pose.seedBite > 0.35, 'Seed bite progression should visibly erode seed while eating');
      }
      maxCheekPuff = Math.max(maxCheekPuff, snap.pose.cheekPuff);
    }
    if (seenPhases.has('RETURNING') && snap.feedingPhase === 'NONE') {
      break;
    }
  }

  for (const phase of [
    'SEED_SPAWNED',
    'NOTICING',
    'APPROACHING',
    'INSPECTING',
    'PICKING_UP',
    'HOLDING',
    'EATING',
    'FINISHING',
    'SATISFIED',
    'RETURNING',
  ]) {
    assert.ok(seenPhases.has(phase), `Expected feeding lifecycle to visit ${phase}`);
  }
  assert.ok(sawEating && maxCheekPuff > 0.28, `Expected natural cheek puffing during eat, got ${maxCheekPuff}`);
  assert.equal(m.feeding.seeds.length, 0, 'Consumed seed should be cleared');
});

test('Sleep triggers automatically after 75 seconds of inactivity and wakes cleanly', () => {
  const m = new PonponStateMachine(1280, 720);
  // Keep autonomous scheduler paused so we cleanly test 75s inactivity threshold in idle
  m.autonomous.reset(999);
  stepSeconds(m, PONPON_CONFIG.SLEEP_INACTIVITY_SEC + 1.0, 0.05);
  assert.equal(m.state, 'sleep');
  const sleepSnap = stepSeconds(m, 1.5, 0.05);
  assert.ok(sleepSnap.pose.sleepCurl > 0.75);
  assert.ok(sleepSnap.pose.eyeClose > 0.85);

  m.commandWake();
  assert.equal(m.state, 'wake');
});

test('Hiding at screen edge keeps window-local position valid and exposes peek rump', () => {
  const m = new PonponStateMachine(1280, 720);
  m.x = 160;
  m.commandHideAtEdge('left');
  const snap = stepSeconds(m, 2.2);
  assert.equal(snap.state, 'peek');
  assert.ok(snap.x > 0 && snap.x < 100, 'Peeking hamster must remain partially visible on screen');
  assert.ok(snap.yaw < -1.2, 'Ponpon should orient facing offscreen so rump & tail peek out');
});

test('60-second away return triggers greeting', () => {
  const m = new PonponStateMachine(1280, 720);
  stepSeconds(m, PONPON_CONFIG.GREET_AWAY_SEC + 0.5, 0.05);
  m.onPointerMove(m.x + 200, m.y - 200, false);
  assert.equal(m.state, 'greet');
});

test('Walking gait swings lifted paw forward and pushes planted paw backward (no moonwalking)', () => {
  const m = new PonponStateMachine(1280, 720);
  m.x = 200;
  m.moveTargetX = 900;
  m.transitionTo('walk', 4.0);
  // Warm up pose blend into full quadruped walk
  stepSeconds(m, 0.6);

  let forwardSwingSamples = 0;
  let backwardStanceSamples = 0;
  let prevZ = m.pose.frontPawL.z;

  for (let i = 0; i < 40; i++) {
    const snap = m.update(1 / 60);
    const dz = snap.pose.frontPawL.z - prevZ;
    prevZ = snap.pose.frontPawL.z;
    if (snap.pose.frontPawL.y > 0.032 && dz > 0.001) forwardSwingSamples++;
    if (snap.pose.frontPawL.y <= 0.022 && dz < -0.001) backwardStanceSamples++;
  }

  assert.ok(forwardSwingSamples >= 3, `Expected lifted paw to swing forward, got ${forwardSwingSamples}`);
  assert.ok(backwardStanceSamples >= 3, `Expected planted paw to push backward, got ${backwardStanceSamples}`);
});

test('Seed pickup grasps floor seed directly with paws and lifts continuously without teleporting', () => {
  const m = new PonponStateMachine(1280, 720);
  m.x = 500;
  const seed = m.feeding.spawnSeed(552, m.floorY, 0);
  seed.grounded = true;
  seed.y = m.floorY;

  // Close seed should skip APPROACHING (no walk away) and enter NOTICING -> INSPECTING -> PICKING_UP
  const snapNotice = m.update(1 / 60);
  assert.equal(snapNotice.feedingPhase, 'NOTICING');
  assert.ok(snapNotice.pose.eyeGazeX > 0.02, 'Eyes should orient toward seed first during NOTICING');

  // Advance through NOTICING + INSPECTING cleanly without walking away
  stepSeconds(m, 1.4);
  assert.ok(Math.abs(m.x - 500) < 35, 'Close seed should not trigger unnecessary walk-away');

  let sawLowFloorGrasp = false;
  let sawChestLift = false;
  for (let i = 0; i < 60; i++) {
    const snap = m.update(1 / 60);
    if (snap.feedingPhase === 'PICKING_UP') {
      assert.equal(snap.pose.heldSeedAmount, 1.0, 'Seed must not shrink during pickup grasp');
      const pawMidY = (snap.pose.frontPawL.y + snap.pose.frontPawR.y) * 0.5;
      if (snap.pose.heldSeedPos.y < 0.12) {
        assert.ok(Math.abs(pawMidY - snap.pose.heldSeedPos.y) < 0.05, 'Paws must reach down to actual ground seed');
        sawLowFloorGrasp = true;
      }
      if (snap.pose.heldSeedPos.y > 0.25) {
        sawChestLift = true;
      }
    }
  }
  assert.ok(sawLowFloorGrasp, 'Expected PICKING_UP to reach down to the ground seed');
  assert.ok(sawChestLift, 'Expected PICKING_UP to lift seed up toward chest between paws');
});

test('Pickup and drag produces lively lateral body wiggle, alert wide eyes, and active paddling', () => {
  const m = new PonponStateMachine(1280, 720);
  // Start from sleepy/petted eyes to confirm pickup wakes eyes wide open immediately
  m.onPointerDown(m.x, m.y - 50, true);
  const immediatePick = m.update(1 / 60);
  assert.equal(immediatePick.state, 'pickup');
  assert.ok(
    immediatePick.pose.eyeOpen > 0.9,
    `Expected immediate wide alert eyes on pickup, got eyeOpen=${immediatePick.pose.eyeOpen}`
  );

  m.onPointerMove(m.x, 260, true);
  stepSeconds(m, 0.25);

  const rumpXs = [];
  const frontPawYs = [];
  const hindPawYs = [];
  const eyeOpens = [];
  let maxHappyEyes = 0;
  let maxHeadPitch = -Infinity;
  let maxEarTwitch = 0;

  for (let i = 0; i < 45; i++) {
    const snap = m.update(1 / 60);
    rumpXs.push(snap.pose.rumpPos.x);
    frontPawYs.push(snap.pose.frontPawL.y);
    hindPawYs.push(snap.pose.hindPawL.y);
    eyeOpens.push(snap.pose.eyeOpen);
    maxHappyEyes = Math.max(maxHappyEyes, snap.pose.happyEyes);
    maxHeadPitch = Math.max(maxHeadPitch, snap.pose.headPitch);
    maxEarTwitch = Math.max(maxEarTwitch, snap.pose.earTwitchL, snap.pose.earTwitchR);
  }

  const wiggleSpan = Math.max(...rumpXs) - Math.min(...rumpXs);
  const pawWaveSpan = Math.max(...frontPawYs) - Math.min(...frontPawYs);
  const hindKickSpan = Math.max(...hindPawYs) - Math.min(...hindPawYs);
  const avgEyeOpen = eyeOpens.reduce((a, b) => a + b, 0) / eyeOpens.length;

  assert.ok(wiggleSpan > 0.04, `Expected visible body wiggle during pickup, got span ${wiggleSpan}`);
  assert.ok(pawWaveSpan > 0.035, `Expected lively front-paw waving during drag, got span ${pawWaveSpan}`);
  assert.ok(hindKickSpan > 0.035, `Expected lively hind-leg kicking during drag, got span ${hindKickSpan}`);
  assert.ok(avgEyeOpen >= 0.88, `Expected alert wide-open eyes while picked up, got avg=${avgEyeOpen}`);
  assert.ok(maxHappyEyes < 0.08, `Expected alert eyes without sleepy squint, got happyEyes=${maxHappyEyes}`);
  assert.ok(maxHeadPitch > 0.02, `Expected alert lifted head rather than droopy pitch, got ${maxHeadPitch}`);
  assert.ok(maxEarTwitch > 0.10, `Expected perky ear twitching during drag, got ${maxEarTwitch}`);
});

test('Chasing ball (playBall) drops into quadruped gait with moving legs instead of sliding upright', () => {
  const m = new PonponStateMachine(1280, 720);
  m.x = 300;
  m.ball.x = 760;
  m.ball.y = m.floorY;
  m.transitionTo('playBall', 4.5);

  const zSamples = [];
  for (let i = 0; i < 45; i++) {
    const snap = m.update(1 / 60);
    if (i > 12) {
      assert.ok(snap.pose.upright < 0.35, `Expected quadruped crouch while chasing ball, got upright=${snap.pose.upright}`);
    }
    zSamples.push(snap.pose.frontPawL.z);
  }
  const strideRange = Math.max(...zSamples) - Math.min(...zSamples);
  assert.ok(strideRange > 0.04, `Expected moving legs during playBall, got strideRange=${strideRange}`);
});

test('Hiding peek exposes rear rump angled into screen edge', () => {
  const m = new PonponStateMachine(1280, 720);
  m.x = 120;
  m.commandHideAtEdge('left');
  const snap = stepSeconds(m, 2.2);
  assert.equal(snap.state, 'peek');
  assert.ok(snap.x > 0 && snap.x <= 24, `Expected edge-hugging peek position so front is hidden, got x=${snap.x}`);
  assert.ok(snap.yaw < -1.9, `Expected ~126deg rear angle for butt/tail visibility, got yaw=${snap.yaw}`);
});

test('3D gaze and head follow cursor smoothly and prioritize active seed tracking', () => {
  const m = new PonponStateMachine(1280, 720);
  m.x = 640;
  // Move cursor to upper right
  m.onPointerMove(840, m.y - 220, false);
  const cursorSnap = stepSeconds(m, 0.35);
  assert.ok(cursorSnap.pose.eyeGazeX > 0.04, `Expected positive right gazeX toward cursor, got ${cursorSnap.pose.eyeGazeX}`);
  assert.ok(cursorSnap.pose.eyeGazeY > 0.01, `Expected upward gazeY toward elevated cursor, got ${cursorSnap.pose.eyeGazeY}`);
  assert.ok(cursorSnap.pose.headYaw > 0.05, `Expected coordinated right headYaw toward cursor, got ${cursorSnap.pose.headYaw}`);

  // Spawn seed on the LEFT while cursor stays on the right -> seed must take priority!
  const seed = m.feeding.spawnSeed(500, m.floorY - 90, 0);
  seed.dragging = true;
  const seedSnap = stepSeconds(m, 0.35);
  assert.ok(seedSnap.pose.eyeGazeX < -0.04, `Expected seed priority to shift gaze left, got ${seedSnap.pose.eyeGazeX}`);
});

test('Sleepiness droops eyelids before sleep, startle widens then blinks, and sleep seals eyes cleanly', () => {
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);

  // Near auto-sleep threshold (~66s of 75s) -> eyelids should noticeably droop (< 0.75)
  stepSeconds(m, PONPON_CONFIG.SLEEP_INACTIVITY_SEC * 0.88, 0.05);
  const sleepySnap = m.update(1 / 60);
  assert.ok(sleepySnap.pose.eyeOpen < 0.75, `Expected sleepy eyelid drooping, got eyeOpen=${sleepySnap.pose.eyeOpen}`);

  // Trigger startle click -> immediate brief wide eyes (> 1.0) followed by reflex blink
  m.onPointerDown(m.x, m.y - 40, true);
  m.update(0.05);
  m.onPointerUp();
  const wideSnap = m.update(0.045);
  assert.ok(wideSnap.pose.eyeOpen > 1.0, `Expected brief wide alert eyes on startle, got eyeOpen=${wideSnap.pose.eyeOpen}`);

  // Manual sleep -> lids completely closed (zero black eyeball bleed-through)
  m.commandNap();
  const sleepSnap = stepSeconds(m, 1.5, 0.05);
  assert.ok(sleepSnap.pose.eyeOpen < 0.03 && sleepSnap.pose.eyeClose > 0.97);
});

test('Zoomies runs excited -> accelerating -> sprinting -> turning/hopping -> decelerating -> recovering lifecycle cleanly within bounds', () => {
  const m = new PonponStateMachine(1280, 720);
  // Deterministic PRNG so we cover sprints, turns, hops, pauses, and recovery reliably
  let seed = 42;
  const detRng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  m.commandZoomies(detRng);
  assert.equal(m.state, 'zoomies');
  assert.equal(m.zoomies.phase, 'excited');

  const seenPhases = new Set([m.zoomies.phase]);
  const seenRecoverySteps = new Set();
  const flZs = [];
  const frZs = [];
  const blZs = [];
  const brZs = [];
  let minY = m.floorY;
  let maxDeltaX = 0;
  let maxDeltaYaw = 0;
  let prevX = m.x;
  let prevYaw = m.yaw;
  let settledToIdle = false;
  let sawExhaleParticles = false;
  let exhaleMinEyeOpen = 1;
  let exhaleMaxHappyEyes = 0;
  let exhaleMinHeadPitch = 1;

  for (let i = 0; i < 1050; i++) {
    const snap = m.update(1 / 60);
    if (snap.state === 'zoomies') {
      seenPhases.add(m.zoomies.phase);
      if (m.zoomies.phase === 'recovering' && m.zoomiesOut) {
        seenRecoverySteps.add(m.zoomiesOut.recoveryStep);
        if (m.zoomiesOut.recoveryStep === 'exhale') {
          exhaleMinEyeOpen = Math.min(exhaleMinEyeOpen, snap.pose.eyeOpen);
          exhaleMaxHappyEyes = Math.max(exhaleMaxHappyEyes, snap.pose.happyEyes);
          exhaleMinHeadPitch = Math.min(exhaleMinHeadPitch, snap.pose.headPitch);
        }
      }
      if (snap.particles.some((p) => p.kind === 'exhale')) {
        sawExhaleParticles = true;
      }
    } else if (seenPhases.has('recovering') && snap.state === 'idle') {
      settledToIdle = true;
      break;
    }

    assert.ok(snap.x >= 20 && snap.x <= m.width - 20, `Zoomies left desktop bounds: x=${snap.x}`);
    minY = Math.min(minY, snap.y);
    maxDeltaX = Math.max(maxDeltaX, Math.abs(snap.x - prevX));
    const dyaw = Math.abs(Math.atan2(Math.sin(snap.yaw - prevYaw), Math.cos(snap.yaw - prevYaw)));
    maxDeltaYaw = Math.max(maxDeltaYaw, dyaw);
    prevX = snap.x;
    prevYaw = snap.yaw;

    if (m.zoomies.phase === 'sprinting') {
      flZs.push(snap.pose.frontPawL.z);
      frZs.push(snap.pose.frontPawR.z);
      blZs.push(snap.pose.hindPawL.z);
      brZs.push(snap.pose.hindPawR.z);
    }
  }

  assert.ok(seenPhases.has('excited'), 'Zoomies must start with excited anticipation');
  assert.ok(seenPhases.has('accelerating'), 'Zoomies must accelerate smoothly');
  assert.ok(seenPhases.has('sprinting'), 'Zoomies must include sprinting bursts');
  assert.ok(seenPhases.has('turning'), 'Zoomies must execute smooth turns');
  assert.ok(seenPhases.has('decelerating'), 'Zoomies must decelerate naturally');
  assert.ok(seenPhases.has('recovering'), 'Zoomies must end with expressive recovery');
  assert.ok(seenRecoverySteps.has('exhale'), 'Zoomies recovery must include a relieved exhale step');
  assert.ok(sawExhaleParticles, 'Zoomies recovery should emit subtle exhale breath puffs');
  assert.ok(exhaleMinEyeOpen < 0.55, `Expected softly relaxed eyes during exhale, got ${exhaleMinEyeOpen}`);
  assert.ok(exhaleMaxHappyEyes > 0.2, `Expected relieved happy eye warmth during exhale, got ${exhaleMaxHappyEyes}`);
  assert.ok(exhaleMinHeadPitch < -0.02, `Expected gentle relieved head drop during exhale, got ${exhaleMinHeadPitch}`);
  assert.ok(settledToIdle, 'Zoomies should settle cleanly into idle after recovery');

  // Verify no teleportation or instant 180-deg yaw snap
  assert.ok(maxDeltaX < 18, `Expected smooth momentum without teleportation, got maxDeltaX=${maxDeltaX}`);
  assert.ok(maxDeltaYaw < 0.35, `Expected smooth curved turning without instant flip, got maxDeltaYaw=${maxDeltaYaw}`);
  // Verify articulated asymmetric 4-limb running
  const span = (arr) => Math.max(...arr) - Math.min(...arr);
  assert.ok(span(flZs) > 0.08 && span(frZs) > 0.08, 'Front legs should stride distinctly during zoomies sprint');
  assert.ok(span(blZs) > 0.08 && span(brZs) > 0.08, 'Hind legs should drive distinctly during zoomies sprint');
  // Verify modest hop lift if hop occurred, never floating too high
  assert.ok(minY >= m.floorY - 40, `Hop lift must remain modest, got minY=${minY} vs floorY=${m.floorY}`);
});

test('Triple-click respects protected states (sleep wakes gracefully; eat/held do not snap into zoomies)', () => {
  const m = new PonponStateMachine(1280, 720);

  // Sleeping: triple-click wakes cleanly instead of snapping straight into zoomies
  m.commandNap();
  stepSeconds(m, 0.4);
  for (let i = 0; i < 3; i++) {
    m.onPointerDown(m.x, m.y - 40, true);
    m.onPointerUp();
    m.update(0.12);
  }
  assert.notEqual(m.state, 'zoomies');

  // Held/dragged: commandZoomies is ignored cleanly while held
  m.transitionTo('drag', 5.0);
  m.commandZoomies();
  assert.equal(m.state, 'drag');

  // Eating: commandZoomies is ignored cleanly while eating
  m.transitionTo('eat', 4.0);
  m.commandZoomies();
  assert.equal(m.state, 'eat');
});

test('House clicks spawn a single doorstep seed, do not wake sleeping Ponpon, and notice seed upon waking', () => {
  const m = new PonponStateMachine(1280, 720);
  m.commandNap();
  stepSeconds(m, 0.5);
  assert.equal(m.state, 'sleep');

  // Rapid repeated clicks on house spawn only 1 seed near house opening and keep Ponpon asleep
  for (let i = 0; i < 4; i++) {
    m.commandFeedSeed(true);
  }
  assert.equal(m.feeding.seeds.length, 1, 'Rapid repeated house clicks must produce only one seed');
  assert.ok(
    Math.abs(m.feeding.seeds[0].x - (m.house.x - 42 * m.scale)) < 15,
    'Seed must spawn physically in front of house opening'
  );
  stepSeconds(m, 0.8);
  assert.equal(m.state, 'sleep', 'Seed offering must not abruptly force sleeping Ponpon awake');
  assert.equal(m.feeding.seeds.length, 1, 'Seed should remain visibly waiting while asleep');

  // Waking Ponpon naturally notices the waiting seed
  m.commandWake();
  const wakeSnap = stepSeconds(m, 0.2);
  assert.ok(
    wakeSnap.feedingPhase === 'NOTICING' || wakeSnap.feedingPhase === 'APPROACHING',
    `Expected waking Ponpon to notice waiting seed, got ${wakeSnap.feedingPhase}`
  );
});

test('Pre-feed drowsiness resumes smoothly after eating and user pickup interrupts gracefully', () => {
  const m = new PonponStateMachine(1280, 720);
  m.sleep.inactivitySec = PONPON_CONFIG.SLEEP_INACTIVITY_SEC * 0.78;
  m.x = 500;
  const seed = m.feeding.spawnSeed(560, m.floorY, 0);
  seed.grounded = true;
  seed.y = m.floorY;

  // Complete full cycle -> should retain partial drowsiness rather than resetting to alert zero
  const doneSnap = stepSeconds(m, 9.5, 1 / 60);
  assert.equal(doneSnap.feedingPhase, 'NONE');
  assert.ok(
    doneSnap.sleepInactivitySec > PONPON_CONFIG.SLEEP_INACTIVITY_SEC * 0.4,
    'Should retain pre-feed drowsiness so Ponpon transitions back toward sleep'
  );

  // Interrupting mid-feeding via pickup resolves cleanly without stuck feedingPhase
  const seed2 = m.feeding.spawnSeed(565, m.floorY, m.totalTime);
  seed2.grounded = true;
  seed2.y = m.floorY;
  stepSeconds(m, 1.5);
  m.onPointerDown(m.x, m.y - 40, true);
  assert.equal(m.state, 'pickup');
  assert.equal(m.feedingPhase, 'NONE');
});

test('Acceptance: Cursor tracking moves eyes -> head -> neck -> torso cleanly while keeping body root & feet stationary (no foot sliding)', () => {
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 640;
  m.yaw = 0;

  // Scenario 1: Slow cursor sweep left to right in front of stationary Ponpon
  const startHindPawLX = m.pose.hindPawL.x;
  const startHindPawLZ = m.pose.hindPawL.z;
  let maxAbsYaw = 0;
  let minHeadYaw = 0;
  let maxHeadYaw = 0;
  let maxNeckYaw = 0;
  let maxTorsoYaw = 0;

  for (let i = 0; i <= 40; i++) {
    const cx = 480 + i * 8; // sweeps 480 -> 800 across front
    m.onPointerMove(cx, m.y - 110, false);
    const snap = stepSeconds(m, 0.05);
    maxAbsYaw = Math.max(maxAbsYaw, Math.abs(snap.yaw));
    minHeadYaw = Math.min(minHeadYaw, snap.pose.headYaw);
    maxHeadYaw = Math.max(maxHeadYaw, snap.pose.headYaw);
    maxNeckYaw = Math.max(maxNeckYaw, Math.abs(snap.pose.neckYaw));
    maxTorsoYaw = Math.max(maxTorsoYaw, Math.abs(snap.pose.torsoYaw));
    assert.ok(Math.abs(snap.pose.hindPawL.x - startHindPawLX) < 0.005, 'Hind paw X must stay grounded during cursor sweep');
    assert.ok(Math.abs(snap.pose.hindPawL.z - startHindPawLZ) < 0.005, 'Hind paw Z must stay grounded during cursor sweep');
  }
  // Hold slightly wider off-axis cursor so upper torso gently assists head+neck without moving feet
  m.onPointerMove(880, m.y - 110, false);
  const wideSnap = stepSeconds(m, 0.4);
  maxAbsYaw = Math.max(maxAbsYaw, Math.abs(wideSnap.yaw));
  maxTorsoYaw = Math.max(maxTorsoYaw, Math.abs(wideSnap.pose.torsoYaw));
  assert.ok(maxAbsYaw < 0.01, `Root body yaw must remain stationary for in-front cursor tracking, got ${maxAbsYaw}`);
  assert.ok(minHeadYaw < -0.15 && maxHeadYaw > 0.15, `Head should track smoothly left & right, got [${minHeadYaw}, ${maxHeadYaw}]`);
  assert.ok(maxNeckYaw > 0.04, `Neck should articulate subtly to support head, got ${maxNeckYaw}`);
  assert.ok(maxTorsoYaw > 0.03 && maxTorsoYaw < 0.25, `Upper torso should stay modest and limited, got ${maxTorsoYaw}`);

  // Scenario 2: Rapid cursor oscillation within visible range should damp smoothly without root jitter
  let yawDeltaSum = 0;
  let prevHeadYaw = m.pose.headYaw;
  let maxHeadJump = 0;
  for (let i = 0; i < 20; i++) {
    const cx = i % 2 === 0 ? 520 : 760;
    m.onPointerMove(cx, m.y - 120, false);
    const snap = m.update(1 / 60);
    yawDeltaSum += Math.abs(snap.yaw);
    maxHeadJump = Math.max(maxHeadJump, Math.abs(snap.pose.headYaw - prevHeadYaw));
    prevHeadYaw = snap.pose.headYaw;
  }
  assert.ok(yawDeltaSum < 0.05, 'Rapid cursor swings must not jitter or spin body root');
  assert.ok(maxHeadJump < 0.06, `Rapid cursor swings must remain smoothly damped at head, got jump=${maxHeadJump}`);
});

test('Acceptance: Cursor moving behind Ponpon reaches comfort limit then triggers stepped body reorientation with foot lifts', () => {
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 640;
  // Face right (+PI/2) so screen-left cursor is physically behind Ponpon
  m.yaw = Math.PI * 0.5;
  m.targetYaw = Math.PI * 0.5;

  // Move cursor behind Ponpon on the left side and wait through notice/limit hysteresis (~0.85s)
  m.onPointerMove(420, m.y - 95, false);
  const preTurnSnap = stepSeconds(m, 0.25);
  assert.equal(preTurnSnap.state, 'idle', 'Must briefly pause/glance before deciding to turn around');
  assert.ok(Math.abs(preTurnSnap.yaw - Math.PI * 0.5) < 0.05, 'Root should not snap instantaneously behind');

  let sawTurnState = false;
  let maxHindLiftDuringTurn = 0;
  for (let i = 0; i < 65; i++) {
    const snap = m.update(1 / 60);
    if (snap.state === 'turn') {
      sawTurnState = true;
      maxHindLiftDuringTurn = Math.max(maxHindLiftDuringTurn, snap.pose.hindPawL.y, snap.pose.hindPawR.y);
    }
  }
  assert.ok(sawTurnState, 'Sustained behind-back cursor should trigger optional stepped turn state');
  assert.ok(maxHindLiftDuringTurn > 0.028, `Turning body must articulate foot lifts instead of sliding, got maxY=${maxHindLiftDuringTurn}`);
});

test('Acceptance: Seed in front, seed beside, dragged seed during inspection, and pickup while tracking work without sliding', () => {
  // 4. Seed directly in front: notices & inspects without rotating entire body
  const mFront = new PonponStateMachine(1280, 720);
  mFront.autonomous.reset(999);
  mFront.x = 500;
  mFront.yaw = 0;
  const sFront = mFront.feeding.spawnSeed(506, mFront.floorY, 0);
  sFront.grounded = true;
  sFront.y = mFront.floorY;

  let maxFrontNoticingYaw = 0;
  let sawFrontInspect = false;
  for (let i = 0; i < 80; i++) {
    const snap = mFront.update(1 / 60);
    if (snap.feedingPhase === 'NOTICING' || snap.feedingPhase === 'INSPECTING') {
      maxFrontNoticingYaw = Math.max(maxFrontNoticingYaw, Math.abs(snap.yaw));
      if (snap.feedingPhase === 'INSPECTING') sawFrontInspect = true;
    }
  }
  assert.ok(sawFrontInspect, 'Front seed should enter INSPECTING directly');
  assert.ok(maxFrontNoticingYaw < 0.05, `Seed directly in front must not spin body root, got ${maxFrontNoticingYaw}`);

  // 5 & 6. Seed beside & dragged during inspection: head/neck/eyes track without sliding feet; 7. pickup interrupts smoothly
  const mSide = new PonponStateMachine(1280, 720);
  mSide.autonomous.reset(999);
  mSide.x = 500;
  const sSide = mSide.feeding.spawnSeed(556, mSide.floorY, 0);
  sSide.grounded = true;
  sSide.y = mSide.floorY;

  const snapEyeFirst = mSide.update(0.05);
  assert.equal(snapEyeFirst.feedingPhase, 'NOTICING');
  assert.ok(Math.abs(snapEyeFirst.pose.eyeGazeX) > Math.abs(snapEyeFirst.yaw), 'Eyes must orient before root');

  // Drag seed slightly right -> left while noticing/inspecting: head & eyes follow while feet stay grounded
  sSide.dragging = true;
  sSide.x = 575;
  const rightDragSnap = stepSeconds(mSide, 0.25);
  assert.ok(rightDragSnap.pose.headYaw > 0.12 && rightDragSnap.pose.neckYaw > 0.02, 'Head and neck should follow moved seed');
  assert.ok(Math.abs(rightDragSnap.yaw) < 0.05, `Feet must stay grounded when seed is moved during inspection, got yaw=${rightDragSnap.yaw}`);

  sSide.x = 435;
  const leftDragSnap = stepSeconds(mSide, 0.35);
  assert.ok(leftDragSnap.pose.headYaw < -0.10, 'Head should follow seed smoothly to left side');
  assert.ok(Math.abs(leftDragSnap.yaw) < 0.05, 'Root yaw must remain planted while tracking moved seed');

  // 7. Pick up Ponpon while it is tracking -> smooth transition to pickup/dangle with no sudden orientation snap
  const prevYaw = mSide.yaw;
  mSide.onPointerDown(mSide.x, mSide.y - 45, true);
  const pickSnap = mSide.update(1 / 60);
  assert.equal(pickSnap.state, 'pickup');
  assert.equal(pickSnap.feedingPhase, 'NONE');
  assert.ok(Math.abs(pickSnap.yaw - prevYaw) < 0.15, 'Pickup while tracking must not snap root orientation');
});

test('Temporary Ball Play: no ball at startup, rolls in from screen edge on tray command, and prevents duplicates', () => {
  const m = new PonponStateMachine(1280, 720);
  const startSnap = m.update(1 / 60);
  assert.equal(startSnap.ball.active, false, 'No ball should exist when application starts');
  assert.equal(startSnap.ballSessionPhase, 'IDLE');

  // Even after idle autonomous ticking, no ball should appear unless Play with Ball is triggered
  const idleSnap = stepSeconds(m, 6.0);
  assert.equal(idleSnap.ball.active, false, 'Ball must not appear during normal idle behavior');

  // Trigger Play with Ball from tray
  const started = m.commandPlayBall(() => 0.42);
  assert.equal(started, true);
  assert.equal(m.ballPlay.phase, 'BALL_ENTERING');
  assert.equal(m.ball.active, true);
  assert.ok(m.ball.x < 0 || m.ball.x > m.width, `Ball must enter from outside screen edge, got x=${m.ball.x}`);

  // Repeated Play with Ball calls must NOT spawn duplicate balls or reset session
  const duplicateStarted = m.commandPlayBall();
  assert.equal(duplicateStarted, false, 'Duplicate Play with Ball trigger must be ignored while active');

  // Track entrance -> NOTICE_BALL -> INSPECT_BALL -> PLAYING
  const phasesSeen = new Set([m.ballPlay.phase]);
  let rotDelta = 0;
  let prevRot = m.ball.rotZ;
  let noticeStartYaw = null;
  let maxNoticeYawChange = 0;
  for (let i = 0; i < 240; i++) {
    const snap = m.update(1 / 60);
    phasesSeen.add(snap.ballSessionPhase);
    rotDelta += Math.abs(snap.ball.rotZ - prevRot);
    prevRot = snap.ball.rotZ;
    if (snap.ballSessionPhase === 'NOTICE_BALL') {
      if (noticeStartYaw === null) noticeStartYaw = snap.yaw;
      maxNoticeYawChange = Math.max(maxNoticeYawChange, Math.abs(snap.yaw - noticeStartYaw));
    }
    if (snap.ballSessionPhase === 'PLAYING') break;
  }

  assert.ok(phasesSeen.has('BALL_ENTERING'));
  assert.ok(phasesSeen.has('NOTICE_BALL'));
  assert.ok(phasesSeen.has('INSPECT_BALL'));
  assert.ok(phasesSeen.has('PLAYING'));
  assert.ok(rotDelta > 1.5, `Ball must rotate realistically as it rolls in, got rotDelta=${rotDelta}`);
  assert.ok(maxNoticeYawChange < 0.15, `Ponpon should notice with eyes/head before rotating body, got deltaYaw=${maxNoticeYawChange}`);
  assert.ok(m.ball.x > 40 && m.ball.x < m.width - 40, 'Ball should settle inside visible desktop area');
});

test('Temporary Ball Play: ~20s play session concludes with final push, ball exit, edge chase, hide, and return alone', () => {
  const m = new PonponStateMachine(1280, 720);
  let seed = 0.17;
  const rng = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  m.commandPlayBall(rng);

  const phases = new Set();
  const beats = new Set();
  let sawBallExitOffscreen = false;
  let sawEdgePeek = false;
  let finishedAtSec = -1;

  for (let step = 0; step < 60 * 35; step++) {
    const snap = m.update(1 / 60);
    phases.add(snap.ballSessionPhase);
    if (snap.ballSessionPhase === 'PLAYING') {
      beats.add(m.ballPlay.playBeat);
    }
    if (snap.ballSessionPhase === 'BALL_EXITING' && !snap.ball.active) {
      sawBallExitOffscreen = true;
    }
    if (snap.ballSessionPhase === 'HIDE' && snap.state === 'peek' && Math.abs(snap.yaw) > 1.9) {
      sawEdgePeek = true;
    }
    if (step > 60 * 5 && snap.ballSessionPhase === 'IDLE') {
      finishedAtSec = step / 60;
      break;
    }
  }

  assert.ok(beats.size >= 2, `Expected varied play behaviors during session, saw: ${[...beats].join(',')}`);
  for (const reqPhase of [
    'BALL_ENTERING',
    'NOTICE_BALL',
    'INSPECT_BALL',
    'PLAYING',
    'FINAL_PUSH',
    'BALL_EXITING',
    'CHASE_EDGE',
    'HIDE',
    'RETURN',
    'IDLE',
  ]) {
    assert.ok(phases.has(reqPhase), `Expected state machine phase ${reqPhase}`);
  }
  assert.ok(sawBallExitOffscreen, 'Ball must exit screen and deactivate during BALL_EXITING');
  assert.ok(sawEdgePeek, 'Ponpon must use existing edge-hiding peek posture during HIDE');
  assert.ok(finishedAtSec >= 18 && finishedAtSec <= 32, `Expected ~20s play + farewell cycle, finished at ${finishedAtSec}s`);
  assert.equal(m.ball.active, false, 'Ponpon must return alone without respawning the ball');
  assert.ok(m.x > 80 && m.x < m.width - 80, `Ponpon must return inside desktop bounds, got x=${m.x}`);
});

test('Temporary Ball Play: user drag/toss extends session past 20s and 10s inactivity triggers ending', () => {
  const m = new PonponStateMachine(1280, 720);
  m.commandPlayBall(() => 0.35);

  // Advance cleanly into PLAYING
  stepSeconds(m, 3.0);
  assert.equal(m.ballPlay.phase, 'PLAYING');

  // Keep user actively interacting through t=21s (past nominal 20s cutoff) -> must NOT end!
  for (let sec = 3; sec < 21; sec += 3) {
    stepSeconds(m, 2.8);
    // Grab ball, drag slightly, release toss
    const r = m.ball.radiusPx * m.scale;
    const hit = m.onPointerDown(m.ball.x, m.ball.y - r, false);
    assert.equal(hit, 'ball');
    m.onPointerMove(clampTestX(m.ball.x + (m.ball.x < 640 ? 90 : -90), m.width), m.floorY - 40, false);
    m.update(1 / 60);
    m.onPointerUp();
  }
  assert.equal(m.ballPlay.phase, 'PLAYING', 'Active user play must extend session naturally past 20 seconds');

  // Now hold ball stationary via drag: 10s inactivity must NOT fire while actively dragging
  const r = m.ball.radiusPx * m.scale;
  m.onPointerDown(m.ball.x, m.ball.y - r, false);
  stepSeconds(m, 11.0);
  assert.equal(m.ballPlay.phase, 'PLAYING', 'Idle timeout must never fire while user is actively dragging ball');
  m.onPointerUp();

  // Once user stops interacting and Ponpon waits >10s without meaningful ball motion/push -> FINAL_PUSH triggers!
  let sawFinalPush = false;
  for (let i = 0; i < 60 * 14; i++) {
    const snap = m.update(1 / 60);
    if (snap.ballSessionPhase === 'FINAL_PUSH') {
      sawFinalPush = true;
      break;
    }
  }
  assert.ok(sawFinalPush, '10 consecutive seconds of ball inactivity must trigger FINAL_PUSH');

  // Resuming interaction during FINAL_PUSH cancels ending cleanly back to PLAYING
  m.onPointerDown(m.ball.x, m.ball.y - r, false);
  m.update(1 / 60);
  assert.equal(m.ballPlay.phase, 'PLAYING', 'User grabbing ball during FINAL_PUSH must resume PLAYING');
  m.onPointerUp();
});

test('Temporary Ball Play: pickup suspends autonomous play and dismiss removes ball cleanly', () => {
  const m = new PonponStateMachine(1280, 720);
  m.commandPlayBall(() => 0.4);
  stepSeconds(m, 3.0);
  assert.equal(m.ballPlay.phase, 'PLAYING');

  // Pick up Ponpon while ball rolls independently
  m.ball.vx = 180;
  m.onPointerDown(m.x, m.y - 45, true);
  m.onPointerMove(m.x, 240, true);
  const heldSnap = stepSeconds(m, 0.35);
  assert.equal(heldSnap.state, 'drag');
  assert.equal(heldSnap.ball.active, true, 'Ball must remain active while Ponpon is held');

  // Drop Ponpon back onto floor -> resumes cleanly
  m.onPointerUp();
  stepSeconds(m, 1.2);
  assert.equal(m.ballPlay.phase, 'PLAYING');

  // Dismiss ball -> removes ball immediately and cancels session without chasing
  m.commandDismissBall();
  const afterDismiss = m.update(1 / 60);
  assert.equal(afterDismiss.ball.active, false);
  assert.equal(afterDismiss.ballSessionPhase, 'IDLE');
});

test('Temporary Ball Play: smooth low-posture ball handling without sudden snaps and ball passes freely in front of house', () => {
  const m = new PonponStateMachine(1280, 720);
  // Place Ponpon on left side so ball enters from right edge and rolls directly past house.x
  m.x = 340;
  m.house.x = 920;
  m.commandPlayBall(() => 0.25);

  let crossedHouse = false;
  let prevX = m.ball.x;
  for (let i = 0; i < 60 * 2.5; i++) {
    const snap = m.update(1 / 60);
    if (prevX > m.house.x && m.ball.x <= m.house.x) {
      crossedHouse = true;
    }
    prevX = m.ball.x;
    if (snap.ballSessionPhase === 'BALL_ENTERING' || snap.ballSessionPhase === 'NOTICE_BALL') {
      assert.ok(m.ball.vx <= 5, `Incoming ball from right edge must not bounce off house, got vx=${m.ball.vx}`);
    }
  }
  assert.ok(crossedHouse, 'Ball entering from right edge must pass freely in front of the house');

  // Step through active PLAYING beats and verify smooth motion without sudden upright popping or position jumps
  stepSeconds(m, 1.5);
  assert.equal(m.ballPlay.phase, 'PLAYING');
  let prevPetX = m.x;
  let prevUpright = m.pose.upright;
  let maxDeltaUpright = 0;
  let maxDeltaPetX = 0;
  let maxUprightDuringPush = 0;
  for (let i = 0; i < 60 * 10; i++) {
    const snap = m.update(1 / 60);
    if (snap.ballSessionPhase !== 'PLAYING') break;
    maxDeltaUpright = Math.max(maxDeltaUpright, Math.abs(snap.pose.upright - prevUpright));
    maxDeltaPetX = Math.max(maxDeltaPetX, Math.abs(snap.x - prevPetX));
    if (m.ballPlay.playBeat === 'nudge' || m.ballPlay.playBeat === 'pawPush') {
      maxUprightDuringPush = Math.max(maxUprightDuringPush, snap.pose.upright);
    }
    if (Math.abs(snap.ball.x - snap.x) < (snap.ball.radiusPx + 66) * snap.scale) {
      assert.equal(snap.ballInFront, true, 'Ball near Ponpon must render in front instead of disappearing behind Ponpon');
    }
    prevPetX = snap.x;
    prevUpright = snap.pose.upright;
  }

  assert.ok(maxDeltaUpright < 0.14, `Expected smooth posture transitions without sudden snapping, got Δupright=${maxDeltaUpright}`);
  assert.ok(maxDeltaPetX < 6.5, `Expected smooth pet locomotion per frame, got Δx=${maxDeltaPetX}`);
  assert.ok(maxUprightDuringPush < 0.45, `Expected Ponpon to stay low on all fours while nudging/batting floor ball, got upright=${maxUprightDuringPush}`);
});

function clampTestX(x, width) {
  return Math.max(90, Math.min(width - 90, x));
}

test('Affectionate Hug: gentle chest/belly approach & rub triggers 7-phase hug with raised inward-facing forepaws, wiggle, soft eyes, and grounded feet', () => {
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 640;
  m.yaw = 0;

  // Gently approach Ponpon's chest/belly (~60px above floor) from slightly below/side
  const chestY = m.y - 60;
  for (let i = 0; i < 12; i++) {
    const px = 640 + 44 - i * 3.5;
    const py = chestY + 26 - i * 2.2;
    m.onPointerMove(px, py, i >= 6);
    m.update(1 / 60);
  }
  // Gentle circular/side-to-side chest/belly rub
  for (let i = 0; i < 10; i++) {
    const px = 640 + Math.sin(i * 0.8) * 9;
    const py = chestY + Math.cos(i * 0.8) * 5;
    m.onPointerMove(px, py, true);
    m.update(1 / 60);
  }

  assert.equal(m.state, 'pet', 'Gentle chest/belly approach & rub should enter affectionate pet state');
  assert.notEqual(m.hugPhase, 'NONE', 'Should enter affectionate hug state machine');

  const seenPhases = new Set([m.hugPhase]);
  const pawGapSamples = [];
  const pawDiffSamples = [];
  const hipLXSamples = [];
  let maxYawDrift = 0;
  let maxFrontPawY = 0;
  let maxPawInward = 0;
  let maxSniffBob = 0;
  let wiggleEyeOpenSamples = [];
  let wiggleHappySamples = [];

  // Continue gentle rubbing for ~2.2 seconds while observing forelimb articulation
  for (let i = 0; i < 135; i++) {
    if (i % 2 === 0 && i < 110) {
      const t = i / 60;
      m.onPointerMove(640 + Math.sin(t * 7.5) * 10, chestY + Math.cos(t * 5.2) * 5, true);
    }
    const snap = m.update(1 / 60);
    if (snap.hugPhase !== 'NONE') {
      seenPhases.add(snap.hugPhase);
    }
    maxYawDrift = Math.max(maxYawDrift, Math.abs(snap.yaw));
    maxFrontPawY = Math.max(maxFrontPawY, snap.pose.frontPawL.y, snap.pose.frontPawR.y);
    maxPawInward = Math.max(maxPawInward, snap.pose.frontPawInward);
    maxSniffBob = Math.max(maxSniffBob, Math.abs(snap.pose.sniffBob));
    hipLXSamples.push(snap.pose.hindPawL.x);

    if (snap.hugPhase === 'AFFECTIONATE_WIGGLE') {
      pawGapSamples.push(snap.pose.frontPawR.x - snap.pose.frontPawL.x);
      pawDiffSamples.push(snap.pose.frontPawL.y - snap.pose.frontPawR.y);
      wiggleEyeOpenSamples.push(snap.pose.eyeOpen);
      wiggleHappySamples.push(snap.pose.happyEyes);
      assert.ok(snap.pose.frontPawL.x < -0.14 && snap.pose.frontPawR.x > 0.14, 'Forepaws should open outward in hug gesture');
      assert.ok(snap.pose.frontElbowL.y > 0.25 && snap.pose.frontElbowR.y > 0.25, 'Elbows should lift naturally');
    }
  }

  // Move cursor gently away and verify HOLD_POSE -> LOWER_FOREPAWS -> RETURN_TO_IDLE -> idle
  m.onPointerMove(320, m.y - 190, false);
  for (let i = 0; i < 180; i++) {
    const snap = m.update(1 / 60);
    if (snap.hugPhase !== 'NONE') {
      seenPhases.add(snap.hugPhase);
    }
    if (snap.state === 'idle' && snap.hugPhase === 'NONE') {
      break;
    }
  }

  for (const phase of [
    'NOTICE_AFFECTION',
    'RAISE_FOREPAWS',
    'OPEN_HUG_POSE',
    'AFFECTIONATE_WIGGLE',
    'HOLD_POSE',
    'LOWER_FOREPAWS',
    'RETURN_TO_IDLE',
  ]) {
    assert.ok(seenPhases.has(phase), `Expected affectionate hug lifecycle to visit ${phase}`);
  }
  assert.equal(m.state, 'idle', 'Ponpon should settle smoothly back to idle after hug ends');
  assert.equal(m.hugPhase, 'NONE');
  assert.ok(maxYawDrift < 0.02, `Body root yaw must stay planted during hug, got ${maxYawDrift}`);
  assert.ok(
    Math.max(...hipLXSamples) - Math.min(...hipLXSamples) < 0.01,
    'Hindquarters must stay grounded without sliding'
  );
  assert.ok(maxFrontPawY > 0.45, `Both forepaws should raise noticeably, got y=${maxFrontPawY}`);
  assert.ok(maxPawInward > 0.75, `Paws should turn gently inward toward user, got ${maxPawInward}`);
  assert.ok(maxSniffBob > 0.015, 'Should include subtle nose/whisker affectionate movement');

  const gapSpan = Math.max(...pawGapSamples) - Math.min(...pawGapSamples);
  const diffSpan = Math.max(...pawDiffSamples) - Math.min(...pawDiffSamples);
  assert.ok(gapSpan > 0.035, `Paws should open and gently gather closer during wiggle, got gapSpan=${gapSpan}`);
  assert.ok(diffSpan > 0.012, `Wiggle should include subtle alternating forelimb asymmetry, got diffSpan=${diffSpan}`);

  const avgEyeOpen = wiggleEyeOpenSamples.reduce((a, b) => a + b, 0) / wiggleEyeOpenSamples.length;
  const maxHappy = Math.max(...wiggleHappySamples);
  assert.ok(avgEyeOpen > 0.48 && avgEyeOpen < 0.82, `Expected soft relaxed affectionate eyelids, got avg=${avgEyeOpen}`);
  assert.ok(maxHappy > 0.2, `Expected subtle affectionate eye warmth, got ${maxHappy}`);
});

test('Affectionate Hug: rejects rear orientation and fast pass-throughs; detects front/3Q/side chest; respects cooldown', () => {
  // 1. Rear orientation (facing away, yaw = PI): chest is occluded, cursor over body must NOT trigger hug
  const mRear = new PonponStateMachine(1280, 720);
  mRear.autonomous.reset(999);
  mRear.yaw = Math.PI;
  mRear.targetYaw = Math.PI;
  for (let i = 0; i < 18; i++) {
    mRear.onPointerMove(mRear.x + Math.sin(i * 0.7) * 8, mRear.y - 60, true);
    mRear.update(1 / 60);
  }
  assert.equal(mRear.hugPhase, 'NONE', 'Rear view must never trigger chest/belly hug');

  // 2. Rapid swipe passing straight through Ponpon must NOT trigger hug
  const mFast = new PonponStateMachine(1280, 720);
  mFast.autonomous.reset(999);
  const swipeXs = [mFast.x - 160, mFast.x - 75, mFast.x, mFast.x + 75, mFast.x + 160];
  for (const sx of swipeXs) {
    mFast.onPointerMove(sx, mFast.y - 60, Math.abs(sx - mFast.x) < 60);
    mFast.update(1 / 60);
  }
  assert.equal(mFast.hugPhase, 'NONE', 'Fast cursor pass-through must not trigger hug');

  // 3. Three-quarter (0.65 rad) and Side (PI/2) chest proximity detects chestBelly properly
  for (const angle of [0.65, Math.PI * 0.48]) {
    const mAngle = new PonponStateMachine(1280, 720);
    mAngle.autonomous.reset(999);
    mAngle.yaw = angle;
    mAngle.targetYaw = angle;
    // Project chest center forward along +X in screen space for positive yaw
    const forwardShift = Math.sin(angle) * 26;
    for (let i = 0; i < 16; i++) {
      mAngle.onPointerMove(mAngle.x + forwardShift + Math.sin(i * 0.6) * 5, mAngle.y - 58, true);
      mAngle.update(1 / 60);
    }
    assert.notEqual(mAngle.hugPhase, 'NONE', `Should detect 3D chest/belly zone at yaw=${angle.toFixed(2)}`);
  }

  // 4. Cooldown prevents immediate re-trigger from tiny micro-jitter right after ending
  const mCool = new PonponStateMachine(1280, 720);
  mCool.autonomous.reset(999);
  mCool.startHugAffection();
  mCool.cancelHugPose(true); // sets 2.0s cooldown
  mCool.transitionTo('idle', 2.0);
  for (let i = 0; i < 10; i++) {
    mCool.onPointerMove(mCool.x + (i % 2 === 0 ? 4 : -4), mCool.y - 60, true);
    mCool.update(1 / 60);
  }
  assert.equal(mCool.hugPhase, 'NONE', 'Cooldown must prevent immediate re-trigger from tiny movements');
});

test('Affectionate Hug: smooth transitions for region switch (head/back), pickup interrupt, and sleeping wake-up', () => {
  // 1. Moving from chest/belly to head petting smoothly lowers forepaws into ordinary petting without snapping to idle
  const mSwitch = new PonponStateMachine(1280, 720);
  mSwitch.autonomous.reset(999);
  mSwitch.startHugAffection();
  stepSeconds(mSwitch, 0.9); // Now inside AFFECTIONATE_WIGGLE
  assert.equal(mSwitch.hugPhase, 'AFFECTIONATE_WIGGLE');

  let sawIdleSnap = false;
  for (let i = 0; i < 45; i++) {
    // Pet top of head continuously
    mSwitch.onPointerMove(mSwitch.x + (i % 2 === 0 ? 12 : -12), mSwitch.y - 124, true);
    const snap = mSwitch.update(1 / 60);
    if (snap.state === 'idle') sawIdleSnap = true;
  }
  assert.equal(sawIdleSnap, false, 'Switching from chest hug to head petting must not snap through idle');
  assert.equal(mSwitch.state, 'pet');
  assert.equal(mSwitch.petRegion, 'head');
  assert.equal(mSwitch.hugPhase, 'NONE');

  // 2. Picking up Ponpon during affectionate hug smoothly cancels hug into pickup/drag
  const mPick = new PonponStateMachine(1280, 720);
  mPick.autonomous.reset(999);
  mPick.startHugAffection();
  stepSeconds(mPick, 0.9);
  mPick.onPointerDown(mPick.x, mPick.y - 60, true);
  assert.equal(mPick.state, 'pickup');
  assert.equal(mPick.hugPhase, 'NONE');

  // 3. Gently rubbing belly while asleep wakes Ponpon gently first before opening into hug
  const mSleep = new PonponStateMachine(1280, 720);
  mSleep.commandNap();
  stepSeconds(mSleep, 1.0);
  assert.equal(mSleep.state, 'sleep');

  for (let i = 0; i < 16; i++) {
    mSleep.onPointerMove(mSleep.x + Math.sin(i * 0.7) * 8, mSleep.y - 24, true);
    mSleep.update(1 / 60);
  }
  assert.equal(mSleep.state, 'wake', 'Gently touching belly while sleeping must wake gently first');
  assert.equal(mSleep.hugPhase, 'NONE', 'Must not jump directly into hug while still sleeping');
});

test('Quadruped walking articulates both forelimbs and zoomies runs long dashes without rapid in-place turns', () => {
  // 1. Both forepaws & elbows visibly alternate while walking on four legs
  const mw = new PonponStateMachine(1280, 720);
  mw.x = 180;
  mw.moveTargetX = 950;
  mw.transitionTo('walk', 5.0);
  stepSeconds(mw, 0.45);

  const elbowLZs = [];
  const elbowRZs = [];
  let maxAbsYawWalk = 0;
  for (let i = 0; i < 50; i++) {
    const snap = mw.update(1 / 60);
    elbowLZs.push(snap.pose.frontElbowL.z);
    elbowRZs.push(snap.pose.frontElbowR.z);
    maxAbsYawWalk = Math.max(maxAbsYawWalk, Math.abs(snap.yaw));
  }
  const elbowSpanL = Math.max(...elbowLZs) - Math.min(...elbowLZs);
  const elbowSpanR = Math.max(...elbowRZs) - Math.min(...elbowRZs);
  assert.ok(elbowSpanL > 0.04 && elbowSpanR > 0.04, `Both elbows must pump visibly while walking, got L=${elbowSpanL}, R=${elbowSpanR}`);
  assert.ok(maxAbsYawWalk < 1.40, `Walking should keep slight 3/4 separation (~0.42*PI) so far forelimb stays visible, got ${maxAbsYawWalk}`);

  // 2. Zoomies dashes span long horizontal distances without rapid back-to-back direction reversals
  const mz = new PonponStateMachine(1280, 720);
  let seed = 1337;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  mz.commandZoomies(rng);

  let prevPhase = mz.zoomies.phase;
  const turnStartTimes = [];
  const turnXs = [];
  for (let i = 0; i < 60 * 14; i++) {
    const snap = mz.update(1 / 60);
    if (snap.state !== 'zoomies') break;
    if (mz.zoomies.phase === 'turning' && prevPhase !== 'turning') {
      turnStartTimes.push(mz.zoomies.totalTime);
      turnXs.push(snap.x);
    }
    prevPhase = mz.zoomies.phase;
  }

  assert.ok(turnStartTimes.length >= 2, `Expected multiple long cross-screen runs during zoomies, got ${turnStartTimes.length} turns`);
  for (let i = 1; i < turnStartTimes.length; i++) {
    const gapSec = turnStartTimes[i] - turnStartTimes[i - 1];
    const spanPx = Math.abs(turnXs[i] - turnXs[i - 1]);
    assert.ok(gapSec >= 1.2, `Zoomies turns must not happen in short intervals (gap=${gapSec.toFixed(2)}s)`);
    assert.ok(spanPx >= 260, `Zoomies must dash across space between turns instead of rotating in place (span=${spanPx.toFixed(0)}px)`);
  }
});

test('Anticipatory Hug: approaching front tummy opens arms with chest lift & forward lean, never triggers on feet/head, handles retreat & pickup, and prevents stationary retrigger', () => {
  // 1. Hovering near feet or head does NOT trigger hug anticipation
  const mIgnore = new PonponStateMachine(1280, 720);
  mIgnore.autonomous.reset(999);
  for (let i = 0; i < 18; i++) {
    // Near feet/floor
    mIgnore.onPointerMove(mIgnore.x + (i % 2 === 0 ? 4 : -4), mIgnore.y - 6, true);
    mIgnore.update(1 / 60);
  }
  assert.equal(mIgnore.hugPhase, 'NONE', 'Hovering near feet must not trigger anticipatory hug');

  for (let i = 0; i < 18; i++) {
    // Near top of head
    mIgnore.onPointerMove(mIgnore.x + (i % 2 === 0 ? 4 : -4), mIgnore.y - 108, true);
    mIgnore.update(1 / 60);
  }
  assert.equal(mIgnore.hugPhase, 'NONE', 'Hovering near head must not trigger anticipatory hug');

  // 2. Approaching tummy from outside silhouette (overPet=false) enters anticipatory hug without auto-picking up
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 640;
  m.yaw = 0.25; // slight 3/4 front
  const tummyY = m.y - 54;

  // Approach gently from 96px outside toward front tummy edge (~41px from center, still overPet=false)
  for (let i = 0; i < 18; i++) {
    const px = 640 + 96 - i * 3.2;
    m.onPointerMove(px, tummyY, false);
    m.update(1 / 60);
  }

  assert.equal(m.state, 'pet', 'Approaching tummy should trigger anticipatory hug state without requiring touch');
  assert.notEqual(m.hugPhase, 'NONE');

  // Step through RAISE_FOREPAWS & OPEN_HUG_POSE while cursor stays gently hovering near tummy
  let maxChestY = 0;
  let maxChestZ = 0;
  let maxTorsoPitch = -Infinity;
  let maxPawLiftY = 0;
  let maxPawSpreadX = 0;
  let openEyeOpen = 0;
  const openPhases = new Set();

  for (let i = 0; i < 56; i++) {
    const snap = m.update(1 / 60);
    openPhases.add(snap.hugPhase);
    maxChestY = Math.max(maxChestY, snap.pose.chestPos.y);
    maxChestZ = Math.max(maxChestZ, snap.pose.chestPos.z);
    maxTorsoPitch = Math.max(maxTorsoPitch, snap.pose.torsoPitch);
    maxPawLiftY = Math.max(maxPawLiftY, snap.pose.frontPawL.y, snap.pose.frontPawR.y);
    maxPawSpreadX = Math.max(maxPawSpreadX, snap.pose.frontPawR.x - snap.pose.frontPawL.x);
    if (snap.hugPhase === 'OPEN_HUG_POSE') {
      openEyeOpen = Math.max(openEyeOpen, snap.pose.eyeOpen);
    }
    assert.notEqual(snap.state, 'pickup', 'Anticipatory hug must never auto-initiate pickup/drag');
    assert.notEqual(snap.state, 'drag', 'Anticipatory hug must never auto-initiate pickup/drag');
  }

  assert.ok(openPhases.has('OPEN_HUG_POSE'), 'Should smoothly reach OPEN_HUG_POSE');
  assert.ok(maxChestY > 0.432, `Chest should lift subtly during anticipation, got y=${maxChestY}`);
  assert.ok(maxChestZ > 0.025, `Chest should lean/shift slightly forward, got z=${maxChestZ}`);
  assert.ok(maxTorsoPitch > 0.03, `Upper torso should lean gently forward, got torsoPitch=${maxTorsoPitch}`);
  assert.ok(maxPawLiftY > 0.45, `Forepaws should raise upward, got y=${maxPawLiftY}`);
  assert.ok(maxPawSpreadX > 0.41, `Forepaws should open wider outward, got spread=${maxPawSpreadX}`);
  assert.ok(openEyeOpen >= 0.80, `Expression should stay bright & expectant during open hug, got eyeOpen=${openEyeOpen}`);

  // 3. Cursor retreats without picking up -> waits briefly, gently lowers paws, and settles back to idle
  m.onPointerMove(320, m.y - 200, false);
  let sawLower = false;
  for (let i = 0; i < 200; i++) {
    const snap = m.update(1 / 60);
    if (snap.hugPhase === 'LOWER_FOREPAWS') sawLower = true;
    if (snap.state === 'idle' && snap.hugPhase === 'NONE') break;
  }
  assert.ok(sawLower, 'Retreating cursor should gently pass through LOWER_FOREPAWS');
  assert.equal(m.state, 'idle', 'Ponpon must return cleanly to idle without getting stuck');
  assert.equal(m.hugPhase, 'NONE');

  // 4. Cursor stationary inside proximity zone after hug finishes must NOT repeatedly retrigger
  const mStat = new PonponStateMachine(1280, 720);
  mStat.autonomous.reset(999);
  mStat.x = 640;
  for (let i = 0; i < 16; i++) {
    mStat.onPointerMove(640 + 78 - i * 2.8, mStat.y - 54, false);
    mStat.update(1 / 60);
  }
  assert.notEqual(mStat.hugPhase, 'NONE');
  // Hold cursor completely still at tummy until hug finishes + cooldown expires (7s total)
  stepSeconds(mStat, 7.0);
  assert.equal(mStat.hugPhase, 'NONE', 'Hug must not remain stuck while cursor stays stationary');
  // Even after cooldown elapses, tiny stationary micro-jitter must NOT retrigger until cursor leaves & returns
  for (let i = 0; i < 20; i++) {
    mStat.onPointerMove(640 + 36 + (i % 2 === 0 ? 1.5 : -1.5), mStat.y - 54, false);
    mStat.update(1 / 60);
  }
  assert.equal(mStat.hugPhase, 'NONE', 'Stationary cursor must not repeatedly retrigger hug without leaving');

  // Leaving outer exit boundary then returning triggers cleanly again
  mStat.onPointerMove(260, mStat.y - 200, false);
  stepSeconds(mStat, 0.4);
  mStat.onPointerMove(640 + 96, mStat.y - 54, false);
  stepSeconds(mStat, 0.35);
  for (let i = 0; i < 18; i++) {
    mStat.onPointerMove(640 + 96 - i * 3.2, mStat.y - 54, false);
    mStat.update(1 / 60);
  }
  assert.notEqual(mStat.hugPhase, 'NONE', 'Re-approaching after leaving should trigger hug again cleanly');

  // 5. Clicking during open hug transitions seamlessly into pickup/carry
  mStat.onPointerDown(mStat.x, mStat.y - 54, true);
  assert.equal(mStat.state, 'pickup');
  assert.equal(mStat.hugPhase, 'NONE');

  // 6. Priority state check: hovering near sleeping Ponpon's tummy (overPet=false) must NOT wake him
  const mSleep = new PonponStateMachine(1280, 720);
  mSleep.commandNap();
  stepSeconds(mSleep, 1.0);
  assert.equal(mSleep.state, 'sleep');
  for (let i = 0; i < 16; i++) {
    mSleep.onPointerMove(mSleep.x + 70 - i * 2.5, mSleep.y - 48, false);
    mSleep.update(1 / 60);
  }
  assert.equal(mSleep.state, 'sleep', 'Approaching near sleeping Ponpon without touching must not wake him');
  assert.equal(mSleep.hugPhase, 'NONE');
});

