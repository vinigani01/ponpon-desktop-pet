import assert from 'node:assert/strict';
import test from 'node:test';
import { PonponStateMachine } from '../src/ponpon/animation/stateMachine.ts';

function stepSeconds(machine, seconds, dt = 1 / 60) {
  const steps = Math.round(seconds / dt);
  let snap;
  for (let i = 0; i < steps; i++) {
    snap = machine.update(dt);
  }
  return snap;
}

test('Kick the Ball: full 3D corner entrance, kick contact sync, glass rebound, bounces, opposite-corner exit, and cleanup', () => {
  const m = new PonponStateMachine(1280, 720);
  m.x = 760; // >= 0.48 * width -> enters from left corner, kicks toward right corner
  const started = m.commandKickBall(() => 0.35);
  assert.equal(started, true);
  assert.equal(m.kickBall.entrySide, 'left');
  assert.equal(m.kickBall.exitSide, 'right');
  assert.equal(m.kickBall.phase, 'CORNER_ENTER');
  assert.equal(m.ball.active, true);
  assert.ok(m.ball.x < 0, `Ball must enter from outside left screen corner, got x=${m.ball.x}`);

  const phasesSeen = new Set([m.kickBall.phase]);
  let maxEnterSpeed = 0;
  let settleSpeed = 0;
  let preKickVz = 0;
  let launchVz = 0;
  let launchStep = -1;
  let strikeStep = -1;
  let maxRenderScale = 0;
  let minReboundScale = 10;
  let sawImpactPulse = false;
  let minSquashZAtImpact = 10;
  let maxShadowSeparation = 0;
  let sawFloorBounceUp = false;
  let prevReboundVy = 0;
  let sawExitRollOnFloor = false;
  let sawDeactivateOnExit = false;
  let maxKickFootLift = 0;
  let supportFootMinY = 10;
  let supportFootMaxY = 0;
  let finishedToIdle = false;
  let prevRotZ = m.ball.rotZ;
  let totalRotDelta = 0;

  for (let i = 0; i < 60 * 12; i++) {
    const snap = m.update(1 / 60);
    const kp = snap.kickBallPhase;
    if (kp !== 'IDLE') phasesSeen.add(kp);

    assert.ok(Number.isFinite(snap.ball.x) && Number.isFinite(snap.ball.y), 'Ball coordinates must remain finite');
    assert.ok(Number.isFinite(snap.ball.renderScale ?? 1), 'Ball renderScale must remain finite');

    totalRotDelta += Math.abs(snap.ball.rotZ - prevRotZ);
    prevRotZ = snap.ball.rotZ;

    if (kp === 'CORNER_ENTER' || kp === 'NOTICE_AND_APPROACH' || kp === 'PREPARE_STANCE' || kp === 'KICK_WINDUP') {
      const horizSpeed = Math.hypot(snap.ball.vx, snap.ball.vz ?? 0);
      maxEnterSpeed = Math.max(maxEnterSpeed, horizSpeed);
      settleSpeed = horizSpeed;
    }

    if (kp === 'KICK_WINDUP') {
      preKickVz = Math.max(preKickVz, Math.abs(snap.ball.vz ?? 0));
      const kickSide = m.kickBall.kickSide;
      const kickPaw = kickSide < 0 ? snap.pose.hindPawL : snap.pose.hindPawR;
      const supPaw = kickSide < 0 ? snap.pose.hindPawR : snap.pose.hindPawL;
      maxKickFootLift = Math.max(maxKickFootLift, kickPaw.y);
      supportFootMinY = Math.min(supportFootMinY, supPaw.y);
      supportFootMaxY = Math.max(supportFootMaxY, supPaw.y);
    }

    if (kp === 'KICK_STRIKE' && strikeStep === -1) {
      strikeStep = i;
    }

    if (kp === 'KICK_FOLLOW_THROUGH' || kp === 'FLY_TO_SCREEN') {
      if (launchStep === -1 && (snap.ball.vz ?? 0) > 100) {
        launchStep = i;
        launchVz = snap.ball.vz ?? 0;
      }
      maxRenderScale = Math.max(maxRenderScale, snap.ball.renderScale ?? 1);
      const ballCenterY = snap.ball.y - snap.ball.radiusPx * (snap.ball.renderScale ?? 1);
      if (snap.ball.shadowY !== undefined) {
        maxShadowSeparation = Math.max(maxShadowSeparation, snap.ball.shadowY - ballCenterY);
      }
    }

    if (kp === 'SCREEN_IMPACT') {
      if (snap.ballGlassImpact.active) sawImpactPulse = true;
      minSquashZAtImpact = Math.min(minSquashZAtImpact, snap.ball.squashZ ?? 1);
    }

    if (kp === 'REBOUND_BOUNCE_AND_ROLL') {
      const curVy = -(snap.ball.vy ?? 0); // +wy upward velocity
      if (prevReboundVy < -80 && curVy > 50) {
        sawFloorBounceUp = true;
      }
      prevReboundVy = curVy;
      if ((snap.ball.wy ?? 0) <= 0.1 && Math.abs(curVy) < 1 && Math.abs(snap.ball.vx) > 60) {
        sawExitRollOnFloor = true;
      }
      minReboundScale = Math.min(minReboundScale, snap.ball.renderScale ?? 1);
      // Must stay active while visibly inside screen
      if (snap.ball.x > 0 && snap.ball.x < m.width && !sawDeactivateOnExit) {
        assert.equal(snap.ball.active, true, 'Ball should remain active while still inside screen');
      }
    }

    if (kp === 'PET_RECOVER' && !snap.ball.active) {
      sawDeactivateOnExit = true;
    }

    if (i > 90 && kp === 'IDLE' && snap.state === 'idle') {
      finishedToIdle = true;
      break;
    }
  }

  for (const reqPhase of [
    'CORNER_ENTER',
    'NOTICE_AND_APPROACH',
    'PREPARE_STANCE',
    'KICK_WINDUP',
    'KICK_STRIKE',
    'KICK_FOLLOW_THROUGH',
    'FLY_TO_SCREEN',
    'SCREEN_IMPACT',
    'REBOUND_BOUNCE_AND_ROLL',
    'PET_RECOVER',
  ]) {
    assert.ok(phasesSeen.has(reqPhase), `Expected kickBall lifecycle to visit ${reqPhase}`);
  }

  assert.ok(maxEnterSpeed > Math.max(settleSpeed, 1) * 4, `Expected natural entrance deceleration, max=${maxEnterSpeed}, end=${settleSpeed}`);
  assert.ok(totalRotDelta > 6.0, `Expected visible ball rolling spin across motion, got ${totalRotDelta}`);
  assert.ok(preKickVz < 220, `Ball should decelerate naturally during KICK_WINDUP into contact, got vz=${preKickVz}`);
  assert.ok(strikeStep !== -1 && launchStep >= strikeStep, 'Ball must only launch once KICK_STRIKE contacts it');
  assert.ok(launchVz > 600, `Kick impulse must propel ball strongly toward viewer (+Z), got vz=${launchVz}`);
  assert.ok(maxKickFootLift > 0.08, `Kicking foot must visibly wind up and swing, got y=${maxKickFootLift}`);
  assert.ok(
    supportFootMinY >= 0.018 && supportFootMaxY <= 0.032,
    `Support hind foot must stay firmly planted on floor during kick, got [${supportFootMinY}, ${supportFootMaxY}]`
  );
  assert.ok(maxRenderScale > 2.2, `Ball approaching glass should scale dramatically (>2.2x), got ${maxRenderScale}`);
  assert.ok(maxShadowSeparation > 120, `Floor shadow must remain anchored below lofted ball, got sep=${maxShadowSeparation}`);
  assert.equal(sawImpactPulse, true, 'Screen glass impact must trigger glass impact shockwave pulse');
  assert.ok(minSquashZAtImpact < 0.9, `Ball should flatten along Z on glass impact, got squashZ=${minSquashZAtImpact}`);
  assert.equal(sawFloorBounceUp, true, 'Rebounding ball should physically bounce off the floor with restitution');
  assert.equal(sawExitRollOnFloor, true, 'Ball should transition from floor bounces into smooth exit rolling');
  assert.ok(minReboundScale < 0.88, `Rebounded ball moving into -Z corner must shrink noticeably, got ${minReboundScale}`);
  assert.equal(sawDeactivateOnExit, true, 'Ball must deactivate cleanly after exiting opposite screen edge');
  assert.equal(finishedToIdle, true, 'Ponpon should recover smoothly back to idle');
  assert.equal(m.ball.active, false);
});

test('Kick the Ball: opposite corner symmetry when Ponpon starts on left half', () => {
  const m = new PonponStateMachine(1280, 720);
  m.x = 310; // < 0.48 * width -> enters from right corner, kicks toward left corner
  const started = m.commandKickBall(() => 0.5);
  assert.equal(started, true);
  assert.equal(m.kickBall.entrySide, 'right');
  assert.equal(m.kickBall.exitSide, 'left');
  assert.ok(m.ball.x > m.width, `Ball must enter from outside right screen corner, got x=${m.ball.x}`);

  // Step through entire cycle and ensure ball rebounds left (vx < 0) and exits cleanly
  let sawNegativeReboundVx = false;
  for (let i = 0; i < 60 * 11; i++) {
    const snap = m.update(1 / 60);
    if (snap.kickBallPhase === 'REBOUND_BOUNCE_AND_ROLL' && snap.ball.vx < -100) {
      sawNegativeReboundVx = true;
    }
    if (i > 90 && snap.kickBallPhase === 'IDLE') break;
  }
  assert.equal(sawNegativeReboundVx, true, 'Ball must rebound leftward toward opposite left corner');
  assert.equal(m.kickBall.phase, 'IDLE');
  assert.equal(m.ball.active, false);
});

test('Kick the Ball: mutual exclusion, click-through protection, Focus restriction, and pickup suspension', () => {
  const m = new PonponStateMachine(1280, 720);

  // 1. Focus mode blocks Kick the Ball
  m.setBreakBehavior({
    active: true,
    phase: 'focus',
    paused: false,
    personality: 'quiet',
    enableBreakActivities: true,
  });
  assert.equal(m.commandKickBall(), false, 'Focus mode must disallow starting Kick the Ball');

  m.setBreakBehavior({
    active: false,
    phase: 'idle',
    paused: false,
    personality: 'quiet',
    enableBreakActivities: true,
  });

  // 2. Starting Play with Ball then triggering Kick the Ball cancels Play with Ball cleanly
  assert.equal(m.commandPlayBall(() => 0.4), true);
  stepSeconds(m, 0.5);
  assert.equal(m.ballPlay.isActive(), true);
  assert.equal(m.commandKickBall(() => 0.4), true);
  assert.equal(m.ballPlay.isActive(), false, 'Kick the Ball must replace Play with Ball cleanly');
  assert.equal(m.kickBall.isActive(), true);

  // 3. Cannot start Play with Ball or Feed Seed while Kick the Ball is active
  assert.equal(m.commandPlayBall(), false, 'Play with Ball must be blocked during Kick the Ball');
  m.commandFeedSeed(true);
  assert.equal(m.feeding.hasActiveSeed(), false, 'Seed feeding must be blocked during Kick the Ball');

  // 4. Foreground ball during kickBall must NEVER capture pointer clicks
  const hitBall = m.onPointerDown(m.ball.x, m.ball.y - m.ball.radiusPx, false);
  assert.equal(hitBall, 'none', 'Ball during Kick the Ball must remain click-through');

  // 5. Picking up Ponpon before kick pauses kick choreography cleanly, then resumes on land
  stepSeconds(m, 0.6);
  const pickHit = m.onPointerDown(m.x, m.y - 50, true);
  assert.equal(pickHit, 'pet');
  m.onPointerMove(m.x, m.floorY - 120, true);
  stepSeconds(m, 0.35);
  assert.equal(m.state, 'drag');
  assert.equal(m.kickBall.isActive(), true);
  m.onPointerUp();
  stepSeconds(m, 1.2);
  assert.notEqual(m.state, 'drag');

  // 6. Dismiss / Nap / Restore cleanly cancel kickBall
  m.commandDismissBall();
  assert.equal(m.kickBall.isActive(), false);
  assert.equal(m.ball.active, false);

  m.commandKickBall(() => 0.5);
  assert.equal(m.kickBall.isActive(), true);
  m.commandNap();
  assert.equal(m.kickBall.isActive(), false);
  assert.equal(m.ball.active, false);
  assert.equal(m.state, 'sleep');

  m.commandKickBall(() => 0.5);
  assert.equal(m.kickBall.isActive(), true);
  m.restoreToCenter();
  assert.equal(m.kickBall.isActive(), false);
  assert.equal(m.ball.active, false);
  assert.equal(m.state, 'idle');
});

test('Kick the Ball: adapts across window dimensions and pet scales cleanly without NaNs', () => {
  const configs = [
    { w: 800, h: 600, scale: 0.75 },
    { w: 1280, h: 720, scale: 1.0 },
    { w: 1920, h: 1080, scale: 1.5 },
  ];

  for (const cfg of configs) {
    const m = new PonponStateMachine(cfg.w, cfg.h);
    m.setScale(cfg.scale);
    m.x = cfg.w * 0.6;
    assert.equal(m.commandKickBall(() => 0.4), true);

    let peakScale = 0;
    let reachedImpact = false;
    let finished = false;
    for (let i = 0; i < 60 * 12; i++) {
      const snap = m.update(1 / 60);
      assert.ok(Number.isFinite(snap.ball.x) && Number.isFinite(snap.ball.y));
      assert.ok(Number.isFinite(snap.pose.hindPawL.y) && Number.isFinite(snap.pose.hindPawR.y));
      peakScale = Math.max(peakScale, snap.ball.renderScale ?? 1);
      if (snap.kickBallPhase === 'SCREEN_IMPACT') reachedImpact = true;
      if (i > 90 && snap.kickBallPhase === 'IDLE') {
        finished = true;
        break;
      }
    }
    assert.ok(peakScale > 2.0, `Expected foreground perspective enlargement at ${cfg.w}x${cfg.h}, got ${peakScale}`);
    assert.equal(reachedImpact, true, `Expected screen glass impact at ${cfg.w}x${cfg.h}`);
    assert.equal(finished, true, `Expected clean completion at ${cfg.w}x${cfg.h} scale=${cfg.scale}`);
  }
});

test('Kick the Ball arrival physics: grounded curved roll, monotonic friction, no-slip spin, kick sync, and 30/60/120Hz consistency', () => {
  const collectArrivalMetrics = (petX, dt) => {
    const m = new PonponStateMachine(1280, 720);
    m.x = petX;
    assert.equal(m.commandKickBall(() => 0.4), true);

    const startWx = m.ball.wx ?? 0;
    const startWz = m.ball.wz ?? 0;
    let prevWx = startWx;
    let prevWz = startWz;
    let prevRx = m.ball.rotX;
    let prevRz = m.ball.rotZ;
    let prevSpeed = Math.hypot(m.ball.vx, m.ball.vz ?? 0);

    let maxWy = 0;
    let speedIncreaseCount = 0;
    let maxStepSpeedDrop = 0;
    let maxNoSlipErr = 0;
    let maxCurveDeviation = 0;
    let zeroSpeedWaitSec = 0;
    let speedAtPrepare = 0;
    let speedAtStrikeStart = 0;
    let strikeTime = 0;
    let settleWx = 0;
    let settleWz = 0;
    const samples = [];

    let elapsed = 0;
    let prevPhase = m.kickBall.phase;
    for (let i = 0; i < Math.round(6 / dt); i++) {
      const snap = m.update(dt);
      elapsed += dt;
      const spd = Math.hypot(snap.ball.vx, snap.ball.vz ?? 0);

      if (m.kickBall.isBallPreLaunch()) {
        maxWy = Math.max(maxWy, snap.ball.wy ?? 0);
        if (spd > prevSpeed + 0.05) speedIncreaseCount += 1;
        maxStepSpeedDrop = Math.max(maxStepSpeedDrop, prevSpeed - spd);
        prevSpeed = spd;
        if (spd < 0.5) zeroSpeedWaitSec += dt;

        const wx = snap.ball.wx ?? 0;
        const wz = snap.ball.wz ?? 0;
        const ds = Math.hypot(wx - prevWx, wz - prevWz);
        const dRot = Math.hypot(snap.ball.rotX - prevRx, snap.ball.rotZ - prevRz) * snap.ball.radiusPx;
        if (ds > 0.01) {
          maxNoSlipErr = Math.max(maxNoSlipErr, Math.abs(dRot - ds));
        }
        prevWx = wx;
        prevWz = wz;
        prevRx = snap.ball.rotX;
        prevRz = snap.ball.rotZ;

        samples.push({ wx, wz });
      }

      if (snap.kickBallPhase !== prevPhase) {
        if (snap.kickBallPhase === 'PREPARE_STANCE') speedAtPrepare = spd;
        if (snap.kickBallPhase === 'KICK_STRIKE') {
          speedAtStrikeStart = spd;
          strikeTime = elapsed;
          settleWx = snap.ball.wx ?? 0;
          settleWz = snap.ball.wz ?? 0;
          break;
        }
        prevPhase = snap.kickBallPhase;
      }
    }

    const chordX = settleWx - startWx;
    const chordZ = settleWz - startWz;
    const chordLen = Math.max(1, Math.hypot(chordX, chordZ));
    for (const s of samples) {
      const cross = Math.abs((s.wx - startWx) * chordZ - (s.wz - startWz) * chordX);
      maxCurveDeviation = Math.max(maxCurveDeviation, cross / chordLen);
    }

    return {
      maxWy,
      speedIncreaseCount,
      maxStepSpeedDrop,
      maxNoSlipErr,
      maxCurveDeviation,
      zeroSpeedWaitSec,
      speedAtPrepare,
      speedAtStrikeStart,
      strikeTime,
      settleWx,
      settleWz,
    };
  };

  for (const petX of [760, 310, 1120]) {
    const r60 = collectArrivalMetrics(petX, 1 / 60);
    assert.equal(r60.maxWy, 0, `Ball must remain grounded on surface throughout arrival (petX=${petX})`);
    assert.equal(r60.speedIncreaseCount, 0, `Arrival deceleration must be strictly monotonic (petX=${petX})`);
    assert.ok(r60.maxStepSpeedDrop < 15, `Arrival friction must not abruptly brake per frame (petX=${petX}, drop=${r60.maxStepSpeedDrop})`);
    assert.ok(r60.maxNoSlipErr < 0.01, `Rolling spin must match ground travel without slipping (petX=${petX}, err=${r60.maxNoSlipErr})`);
    assert.ok(r60.maxCurveDeviation > 15, `Entrance path should follow smooth ground curvature (petX=${petX}, curve=${r60.maxCurveDeviation})`);
    assert.ok(r60.zeroSpeedWaitSec < 0.25, `Ball must not freeze idle before kick (petX=${petX}, wait=${r60.zeroSpeedWaitSec})`);
    assert.ok(r60.speedAtPrepare > 40, `Ponpon should begin PREPARE_STANCE dynamically while ball is still rolling in (petX=${petX}, spd=${r60.speedAtPrepare})`);
    assert.ok(r60.speedAtStrikeStart <= 65, `Ball should be nearly settled as KICK_STRIKE begins (petX=${petX}, spd=${r60.speedAtStrikeStart})`);
  }

  // Verify framerate independence across 30Hz, 60Hz, and 120Hz
  const r30 = collectArrivalMetrics(760, 1 / 30);
  const r60 = collectArrivalMetrics(760, 1 / 60);
  const r120 = collectArrivalMetrics(760, 1 / 120);
  assert.ok(Math.abs(r30.settleWx - r120.settleWx) < 2.0, `Settle X must be framerate-independent: 30Hz=${r30.settleWx}, 120Hz=${r120.settleWx}`);
  assert.ok(Math.abs(r30.settleWz - r120.settleWz) < 2.0, `Settle Z must be framerate-independent: 30Hz=${r30.settleWz}, 120Hz=${r120.settleWz}`);
  assert.ok(Math.abs(r30.strikeTime - r60.strikeTime) < 0.08 && Math.abs(r60.strikeTime - r120.strikeTime) < 0.08,
    `Kick sync timing must be consistent across 30/60/120Hz: ${r30.strikeTime}s / ${r60.strikeTime}s / ${r120.strikeTime}s`);
});
