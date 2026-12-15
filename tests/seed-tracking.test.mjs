import assert from 'node:assert/strict';
import test from 'node:test';
import { PonponStateMachine } from '../src/ponpon/animation/stateMachine.ts';
import { computeSeedTargetRelative } from '../src/ponpon/behaviour/feeding.ts';
import { PONPON_CONFIG } from '../src/ponpon/config.ts';

function stepSeconds(machine, seconds, dt = 1 / 60) {
  const steps = Math.round(seconds / dt);
  let snap;
  for (let i = 0; i < steps; i++) {
    snap = machine.update(dt);
  }
  return snap;
}

function normalizeAng(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

test('computeSeedTargetRelative maps front/side/behind/left/right cleanly in pet-local frame regardless of spawn yaw', () => {
  // Ponpon facing right (+PI/2)
  const facingRightFront = computeSeedTargetRelative({
    petX: 600,
    petY: 692,
    petYaw: Math.PI * 0.5,
    petScale: 1,
    headPosY: 0.558,
    seedX: 740,
    seedY: 692,
  });
  assert.equal(facingRightFront.sector, 'front');
  assert.equal(facingRightFront.needsBodyTurn, false);

  const facingRightBehind = computeSeedTargetRelative({
    petX: 600,
    petY: 692,
    petYaw: Math.PI * 0.5,
    petScale: 1,
    headPosY: 0.558,
    seedX: 460,
    seedY: 692,
  });
  assert.equal(facingRightBehind.sector, 'behind');
  assert.equal(facingRightBehind.needsBodyTurn, true);
  assert.ok(facingRightBehind.desiredBodyYaw < -0.9, 'Behind-left target must desire negative yaw toward left');

  // Ponpon facing left (-PI/2): left seed is now in front, right seed is behind
  const facingLeftFront = computeSeedTargetRelative({
    petX: 600,
    petY: 692,
    petYaw: -Math.PI * 0.5,
    petScale: 1,
    headPosY: 0.558,
    seedX: 460,
    seedY: 692,
  });
  assert.equal(facingLeftFront.sector, 'front');
  assert.equal(facingLeftFront.needsBodyTurn, false);

  const facingLeftBehind = computeSeedTargetRelative({
    petX: 600,
    petY: 692,
    petYaw: -Math.PI * 0.5,
    petScale: 1,
    headPosY: 0.558,
    seedX: 740,
    seedY: 692,
  });
  assert.equal(facingLeftBehind.sector, 'behind');
  assert.equal(facingLeftBehind.needsBodyTurn, true);
  assert.ok(facingLeftBehind.desiredBodyYaw > 0.9, 'Behind-right target must desire positive yaw toward right');
});

test('Scenario 1 & 2: Seed directly in front and slightly left/right tracks via eyes/head/neck without spinning body', () => {
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 640;
  m.yaw = 0;

  const seed = m.feeding.spawnSeed(644, m.floorY - 60, 0);
  seed.dragging = true;

  // Scenario 1: Directly in front
  const frontSnap = stepSeconds(m, 0.35);
  assert.ok(Math.abs(frontSnap.yaw) < 0.04, `Front seed should keep body stationary, got yaw=${frontSnap.yaw}`);
  assert.equal(frontSnap.y, frontSnap.floorY);

  // Scenario 2: Slight left and slight right in front
  seed.x = 640 + 58;
  const slightRight = stepSeconds(m, 0.35);
  assert.ok(slightRight.pose.eyeGazeX > 0.08 && slightRight.pose.headYaw > 0.14);
  assert.ok(Math.abs(slightRight.yaw) < 0.04, `Slight right offset must not rotate body, got ${slightRight.yaw}`);

  seed.x = 640 - 58;
  const slightLeft = stepSeconds(m, 0.4);
  assert.ok(slightLeft.pose.eyeGazeX < -0.08 && slightLeft.pose.headYaw < -0.14);
  assert.ok(Math.abs(slightLeft.yaw) < 0.04, `Slight left offset must not rotate body, got ${slightLeft.yaw}`);
});

test('Scenario 3: Seed moved directly beside Ponpon leads with eyes/head then turns body naturally if outside comfort limit', () => {
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 640;
  m.yaw = 0;

  const seed = m.feeding.spawnSeed(640 + 210, m.floorY - 70, 0);
  seed.dragging = true;

  // First ~80ms: eyes and head lead before body finishes rotating
  const earlySnap = stepSeconds(m, 0.08);
  assert.ok(earlySnap.pose.eyeGazeX > 0.08, 'Eyes must lead first toward side seed');
  assert.ok(earlySnap.yaw < 0.12, 'Body must not snap instantaneously on frame 1');

  // After turn settles: body rotates smoothly toward right side and keeps upright balance
  const settledSnap = stepSeconds(m, 0.75);
  assert.ok(settledSnap.yaw > 0.9, `Body should turn smoothly toward right-side seed, got yaw=${settledSnap.yaw}`);
  assert.equal(settledSnap.tilt, 0);
  assert.equal(settledSnap.pitch, 0);
  assert.equal(settledSnap.y, settledSnap.floorY);
});

test('Scenario 4 & 10: Seed behind Ponpon while facing opposite direction turns head & stepped body around cleanly', () => {
  // Mirrors supplied screen recording: Ponpon facing right toward house, seed dragged behind on left
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 560;
  m.yaw = Math.PI * 0.42;
  m.targetYaw = Math.PI * 0.42;

  const seed = m.feeding.spawnSeed(420, m.floorY - 85, 0);
  seed.dragging = true;

  // Verify stepped foot articulation during the in-place turn & smooth non-instantaneous angular velocity
  let maxHindLift = 0;
  let maxDeltaYawPerStep = 0;
  let prevYaw = m.yaw;
  for (let i = 0; i < 55; i++) {
    const snap = m.update(1 / 60);
    maxHindLift = Math.max(maxHindLift, snap.pose.hindPawL.y, snap.pose.hindPawR.y);
    maxDeltaYawPerStep = Math.max(maxDeltaYawPerStep, Math.abs(normalizeAng(snap.yaw - prevYaw)));
    prevYaw = snap.yaw;
    assert.ok(Math.abs(snap.tilt) < 0.05 && Math.abs(snap.pitch) < 0.05, 'Body must remain upright, never tipped sideways');
    assert.equal(snap.y, snap.floorY, 'Feet must preserve ground contact during turn');
  }

  assert.ok(m.yaw < -0.95, `Ponpon must turn around to face left seed, got yaw=${m.yaw}`);
  assert.ok(maxHindLift > 0.026, `In-place body turn must lift feet cleanly instead of sliding, got ${maxHindLift}`);
  assert.ok(maxDeltaYawPerStep < 0.35, `Turning must be smooth rather than an instant flip, got maxStep=${maxDeltaYawPerStep}`);
});

test('Scenario 5: Seed moved from behind Ponpon to the opposite side reverses turn smoothly', () => {
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 640;
  m.yaw = Math.PI * 0.42;
  m.targetYaw = Math.PI * 0.42;

  const seed = m.feeding.spawnSeed(490, m.floorY - 80, 0);
  seed.dragging = true;
  stepSeconds(m, 0.8);
  assert.ok(m.yaw < -0.9, `Expected Ponpon facing left toward behind seed, got ${m.yaw}`);

  // Move seed behind him again on the opposite (right) side
  seed.x = 810;
  const oppSnap = stepSeconds(m, 0.85);
  assert.ok(oppSnap.yaw > 0.9, `Ponpon must turn cleanly to opposite side, got yaw=${oppSnap.yaw}`);
});

test('Scenario 6: Seed dragged continuously 360/lateral sweep around Ponpon tracks smoothly without getting stuck', () => {
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 640;
  m.yaw = Math.PI * 0.42;
  m.targetYaw = Math.PI * 0.42;

  const seed = m.feeding.spawnSeed(640, m.floorY - 90, 0);
  seed.dragging = true;

  // Continuous sweep: right -> center -> far left -> back through center -> far right
  const phases = [
    { targetX: 640 - 170, dur: 0.9, expectMaxYaw: -0.8 },
    { targetX: 640 + 170, dur: 1.1, expectMinYaw: 0.8 },
    { targetX: 640 - 150, dur: 1.1, expectMaxYaw: -0.8 },
  ];

  for (const ph of phases) {
    const startX = seed.x;
    const steps = Math.round(ph.dur * 60);
    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      seed.x = startX + (ph.targetX - startX) * u;
      seed.y = m.floorY - 90 - Math.sin(u * Math.PI) * 50;
      const snap = m.update(1 / 60);
      assert.equal(snap.y, snap.floorY);
    }
    stepSeconds(m, 0.25);
    if (ph.expectMaxYaw !== undefined) {
      assert.ok(m.yaw < ph.expectMaxYaw, `Expected yaw < ${ph.expectMaxYaw} at x=${ph.targetX}, got ${m.yaw}`);
    }
    if (ph.expectMinYaw !== undefined) {
      assert.ok(m.yaw > ph.expectMinYaw, `Expected yaw > ${ph.expectMinYaw} at x=${ph.targetX}, got ${m.yaw}`);
    }
  }
});

test('Scenario 7: Ponpon approaching a seed dropped behind him turns toward travel direction BEFORE walking forward (no moonwalk)', () => {
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 760;
  m.yaw = Math.PI * 0.42; // facing right
  m.targetYaw = Math.PI * 0.42;

  // Drop seed far behind on the left
  const seed = m.feeding.spawnSeed(420, m.floorY, 0);
  seed.grounded = true;
  seed.y = m.floorY;

  let sawApproach = false;
  let slidBackward = false;
  let prevX = m.x;
  let reachedInspect = false;

  for (let i = 0; i < 420; i++) {
    const snap = m.update(1 / 60);
    if (snap.feedingPhase === 'APPROACHING') {
      sawApproach = true;
      const dxMove = snap.x - prevX;
      // Moving noticeably left while body yaw still points right (yaw > 0.35) would be backward sliding!
      if (dxMove < -0.25 && snap.yaw > 0.35) {
        slidBackward = true;
      }
      // Never overshoot / walk past the seed on the left
      assert.ok(snap.x > seed.x + 24 * snap.scale, `Should stop before walking through seed: petX=${snap.x}, seedX=${seed.x}`);
    }
    if (snap.feedingPhase === 'INSPECTING' || snap.feedingPhase === 'PICKING_UP') {
      reachedInspect = true;
      break;
    }
    prevX = snap.x;
  }

  assert.ok(sawApproach, 'Should enter APPROACHING phase for distant behind seed');
  assert.equal(slidBackward, false, 'Ponpon must turn toward travel direction before walking (zero backward sliding)');
  assert.ok(reachedInspect, 'Ponpon should arrive at comfortable stopping distance and inspect seed');
  assert.ok(m.yaw < -0.5, `Ponpon should end approach facing left toward seed, got yaw=${m.yaw}`);
});

test('Scenario 8: Seed moved behind Ponpon while he is already approaching dynamically recalculates path and facing', () => {
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 500;
  m.yaw = 0;

  const seed = m.feeding.spawnSeed(900, m.floorY, 0);
  seed.grounded = true;
  seed.y = m.floorY;

  // Advance until actively walking right in APPROACHING
  let walkingRight = false;
  for (let i = 0; i < 120; i++) {
    const snap = m.update(1 / 60);
    if (snap.feedingPhase === 'APPROACHING' && snap.x > 540) {
      walkingRight = true;
      break;
    }
  }
  assert.ok(walkingRight, 'Should be walking right toward initial seed');
  const pivotX = m.x;
  assert.ok(m.yaw > 0.8, 'Should be facing right before seed relocates');

  // Relocate seed behind Ponpon on the left while he is walking right
  seed.x = pivotX - 240;

  let slidBackwardOnReverse = false;
  let reachedNewSeed = false;
  let prevX = m.x;
  for (let i = 0; i < 360; i++) {
    const snap = m.update(1 / 60);
    const dxMove = snap.x - prevX;
    if (snap.feedingPhase === 'APPROACHING' && dxMove < -0.25 && snap.yaw > 0.35) {
      slidBackwardOnReverse = true;
    }
    if (snap.feedingPhase === 'INSPECTING' || snap.feedingPhase === 'HOLDING' || snap.feedingPhase === 'EATING') {
      reachedNewSeed = true;
      break;
    }
    prevX = snap.x;
  }

  assert.equal(slidBackwardOnReverse, false, 'Mid-approach reversal must turn before walking left');
  assert.ok(reachedNewSeed, 'Should reach relocated seed smoothly');
  assert.ok(m.x > seed.x + 24 && m.x < seed.x + 95, `Expected stop near new seed, petX=${m.x}, seedX=${seed.x}`);
  assert.ok(m.yaw < -0.6, `Should end facing left toward relocated seed, got yaw=${m.yaw}`);
});

test('Scenario 9: Seed oscillating near Ponpon centerline causes zero left/right yaw jitter', () => {
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 640;
  m.yaw = Math.PI * 0.42;
  m.targetYaw = Math.PI * 0.42;

  const seed = m.feeding.spawnSeed(640, m.floorY - 85, 0);
  seed.dragging = true;
  // Let Ponpon turn toward the centerline seed first
  stepSeconds(m, 0.85);

  let signFlips = 0;
  let prevSideSign = 0;
  const yawSamples = [];

  for (let i = 0; i < 90; i++) {
    // Oscillate ±12px across centerline (inside hysteresis deadzone)
    seed.x = 640 + Math.sin(i * 0.55) * 12;
    const snap = m.update(1 / 60);
    yawSamples.push(snap.yaw);
    const s = Math.abs(snap.yaw) > 0.08 ? Math.sign(snap.yaw) : 0;
    if (s !== 0 && prevSideSign !== 0 && s !== prevSideSign) {
      signFlips++;
    }
    if (s !== 0) prevSideSign = s;
  }

  const yawSpan = Math.max(...yawSamples) - Math.min(...yawSamples);
  assert.equal(signFlips, 0, 'Must never flip left/right while oscillating near centerline');
  assert.ok(yawSpan < 0.08, `Expected negligible body yaw wobble near centerline, got span=${yawSpan}`);
});

test('Focus mode, holding/eating seed, and manual pickup remain unaffected by seed tracking changes', () => {
  // Holding/eating keeps paws & body steady without spinning
  const mEat = new PonponStateMachine(1280, 720);
  mEat.x = 600;
  mEat.yaw = Math.PI * 0.36;
  mEat.targetYaw = Math.PI * 0.36;
  const sEat = mEat.feeding.spawnSeed(630, mEat.floorY, 0);
  sEat.grounded = true;
  sEat.y = mEat.floorY;

  let eatingYawDrift = 0;
  let baseEatYaw = null;
  for (let i = 0; i < 360; i++) {
    const snap = mEat.update(1 / 60);
    if (snap.feedingPhase === 'EATING') {
      if (baseEatYaw === null) baseEatYaw = snap.yaw;
      eatingYawDrift = Math.max(eatingYawDrift, Math.abs(snap.yaw - baseEatYaw));
    }
  }
  assert.ok(baseEatYaw !== null, 'Should enter EATING cleanly');
  assert.ok(eatingYawDrift < 0.05, `Body should stay stable while nibbling seed, got drift=${eatingYawDrift}`);

  // Focus mode still suppresses seed feeding/turning cleanly
  const mFocus = new PonponStateMachine(1280, 720);
  mFocus.setBreakBehavior({
    active: true,
    phase: 'focus',
    paused: false,
    personality: 'sleepy',
    enableBreakActivities: true,
  });
  mFocus.commandFeedSeed(false);
  assert.equal(mFocus.feeding.seeds.length, 0);
  assert.equal(PONPON_CONFIG.SEED_BODY_TURN_ENTER_RAD > PONPON_CONFIG.SEED_BODY_TURN_EXIT_RAD, true);
});

function toWorldXZ(yaw, paw) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: c * paw.x + s * paw.z,
    z: -s * paw.x + c * paw.z,
  };
}

test('In-place upright turn plants stance foot in world space and lifts swing foot visibly without sliding', () => {
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 640;
  m.yaw = Math.PI * 0.45;
  m.targetYaw = Math.PI * 0.45;

  const seed = m.feeding.spawnSeed(450, m.floorY - 90, 0);
  seed.dragging = true;

  let maxHindLiftL = 0;
  let maxHindLiftR = 0;
  let plantedSamplesL = 0;
  let plantedSamplesR = 0;
  let maxPlantedStepSlip = 0;
  let prevWorldL = null;
  let prevWorldR = null;

  for (let i = 0; i < 70; i++) {
    const snap = m.update(1 / 60);
    const wL = toWorldXZ(snap.yaw, snap.pose.hindPawL);
    const wR = toWorldXZ(snap.yaw, snap.pose.hindPawR);

    maxHindLiftL = Math.max(maxHindLiftL, snap.pose.hindPawL.y);
    maxHindLiftR = Math.max(maxHindLiftR, snap.pose.hindPawR.y);

    // While a foot is solidly planted near the floor during active rotation, check per-frame world-space slip
    if (prevWorldL && snap.pose.hindPawL.y <= 0.025 && snap.pose.hindPawR.y > 0.04) {
      plantedSamplesL++;
      maxPlantedStepSlip = Math.max(maxPlantedStepSlip, Math.hypot(wL.x - prevWorldL.x, wL.z - prevWorldL.z));
    }
    if (prevWorldR && snap.pose.hindPawR.y <= 0.025 && snap.pose.hindPawL.y > 0.04) {
      plantedSamplesR++;
      maxPlantedStepSlip = Math.max(maxPlantedStepSlip, Math.hypot(wR.x - prevWorldR.x, wR.z - prevWorldR.z));
    }

    prevWorldL = wL;
    prevWorldR = wR;
  }

  assert.ok(maxHindLiftL > 0.055, `Expected crisp visible left hind foot lift, got ${maxHindLiftL}`);
  assert.ok(maxHindLiftR > 0.055, `Expected crisp visible right hind foot lift, got ${maxHindLiftR}`);
  assert.ok(plantedSamplesL >= 2 && plantedSamplesR >= 2, `Expected alternating planted steps L=${plantedSamplesL}, R=${plantedSamplesR}`);
  assert.ok(maxPlantedStepSlip < 0.015, `Planted stance foot must stay world-pinned without skating, got slip=${maxPlantedStepSlip}`);
});

test('Quadruped APPROACHING pivot turn alternates diagonal 4-paw steps before forward walking', () => {
  const m = new PonponStateMachine(1280, 720);
  m.autonomous.reset(999);
  m.x = 500;
  m.yaw = 0;

  const seed = m.feeding.spawnSeed(900, m.floorY, 0);
  seed.grounded = true;
  seed.y = m.floorY;

  // Advance until crouched and actively walking right in APPROACHING
  let readyQuadWalk = false;
  for (let i = 0; i < 120; i++) {
    const snap = m.update(1 / 60);
    if (snap.feedingPhase === 'APPROACHING' && snap.pose.upright < 0.2 && snap.yaw > 0.8 && m.x > 540) {
      readyQuadWalk = true;
      break;
    }
  }
  assert.ok(readyQuadWalk, 'Expected crouched quadruped APPROACHING walk right');

  // Move seed behind Ponpon on the left to trigger a full quadruped 4-paw diagonal pivot turn
  seed.x = m.x - 260;

  let maxFrontLiftDuringPivot = 0;
  let maxHindLiftDuringPivot = 0;
  let pivotFrames = 0;
  let maxQuadStanceSlip = 0;
  let prevWorldFL = null;
  let prevWorldFR = null;

  for (let i = 0; i < 120; i++) {
    const snap = m.update(1 / 60);
    if (snap.feedingPhase === 'APPROACHING' && Math.abs(m.vx) < 1 && snap.pose.upright < 0.3) {
      pivotFrames++;
      maxFrontLiftDuringPivot = Math.max(maxFrontLiftDuringPivot, snap.pose.frontPawL.y, snap.pose.frontPawR.y);
      maxHindLiftDuringPivot = Math.max(maxHindLiftDuringPivot, snap.pose.hindPawL.y, snap.pose.hindPawR.y);

      const wFL = toWorldXZ(snap.yaw, snap.pose.frontPawL);
      const wFR = toWorldXZ(snap.yaw, snap.pose.frontPawR);
      if (prevWorldFL && snap.pose.frontPawL.y <= 0.021 && snap.pose.frontPawR.y > 0.032) {
        maxQuadStanceSlip = Math.max(maxQuadStanceSlip, Math.hypot(wFL.x - prevWorldFL.x, wFL.z - prevWorldFL.z));
      }
      if (prevWorldFR && snap.pose.frontPawR.y <= 0.021 && snap.pose.frontPawL.y > 0.032) {
        maxQuadStanceSlip = Math.max(maxQuadStanceSlip, Math.hypot(wFR.x - prevWorldFR.x, wFR.z - prevWorldFR.z));
      }
      prevWorldFL = wFL;
      prevWorldFR = wFR;
    } else {
      prevWorldFL = null;
      prevWorldFR = null;
    }
  }

  assert.ok(pivotFrames >= 12, `Expected quadruped in-place pivot before walking, got ${pivotFrames} frames`);
  assert.ok(maxFrontLiftDuringPivot > 0.042, `Expected lifted forepaws during quad pivot turn, got ${maxFrontLiftDuringPivot}`);
  assert.ok(maxHindLiftDuringPivot > 0.042, `Expected lifted hindpaws during quad pivot turn, got ${maxHindLiftDuringPivot}`);
  assert.ok(maxQuadStanceSlip < 0.015, `Quadruped stance forepaw must stay pinned during pivot, got slip=${maxQuadStanceSlip}`);
});
