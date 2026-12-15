import type { HamsterPose } from '../types';

/**
 * Applies anatomically coordinated quadruped forward gait:
 * - During swing phase (sin(ph) > 0, foot lifted), paw moves FORWARD (-cos(ph): -stride -> +stride)
 * - During stance phase (sin(ph) <= 0, foot planted), paw pushes BACKWARD (+stride -> -stride)
 * - Articulated shoulders & elbows follow each paw's stride so BOTH forelimbs visibly pump and step.
 */
export function applyQuadrupedGait(
  pose: HamsterPose,
  gaitPhase: number,
  intensity: number, // 0 = still, 1 = walk, >1.4 = run/zoomies
  isRunning: boolean
): HamsterPose {
  if (intensity <= 0.01) return pose;

  const amp = Math.min(intensity, 1.8);
  const strideZ = (isRunning ? 0.120 : 0.104) * Math.min(amp, 1.35);
  const liftY = (isRunning ? 0.034 : 0.028) * Math.min(amp, 1.35);

  // Diagonal trot for walking; tighter bounding-trot offset for fast running/zoomies
  const phaseFL = gaitPhase;
  const phaseBR = gaitPhase + (isRunning ? 0.30 : 0.22);
  const phaseFR = gaitPhase + Math.PI;
  const phaseBL = gaitPhase + Math.PI + (isRunning ? 0.30 : 0.22);

  // Negative cosine swings paw forward while lifted in the air and pushes backward while planted
  const swingZ = (ph: number, forwardBias: number) => -Math.cos(ph) * strideZ + forwardBias;
  const swingY = (ph: number) => Math.max(0, Math.sin(ph)) * liftY;

  const zFL = swingZ(phaseFL, 0.022);
  const zFR = swingZ(phaseFR, 0.022);
  const yFL = swingY(phaseFL);
  const yFR = swingY(phaseFR);

  // Subtle dorsal arch flex twice per stride + natural lateral weight shift over planted foreleg
  const bob = Math.abs(Math.sin(gaitPhase)) * (isRunning ? 0.018 : 0.011) * Math.min(amp, 1.2);
  const swayX = Math.sin(gaitPhase) * (isRunning ? 0.012 : 0.008) * Math.min(amp, 1.2);
  const roll = Math.sin(gaitPhase) * (isRunning ? 0.038 : 0.024);
  const headCounterPitch = isRunning ? -0.04 + 0.035 * Math.sin(gaitPhase * 2) : 0.025 * Math.sin(gaitPhase * 2);

  return {
    ...pose,
    rumpPos: { ...pose.rumpPos, x: pose.rumpPos.x - swayX * 0.5, y: pose.rumpPos.y + bob * 0.75 },
    midPos: { ...pose.midPos, x: pose.midPos.x + swayX * 0.4, y: pose.midPos.y + bob * 1.15 },
    chestPos: { ...pose.chestPos, x: pose.chestPos.x + swayX, y: pose.chestPos.y + bob * 0.65 },
    bellyPos: { ...pose.bellyPos, y: pose.bellyPos.y + bob * 0.35 },
    headPos: {
      ...pose.headPos,
      x: pose.headPos.x + swayX * 0.6,
      y: pose.headPos.y + bob * 0.45,
      z: pose.headPos.z + (isRunning ? 0.018 : 0),
    },
    headPitch: pose.headPitch + headCounterPitch,
    headRoll: pose.headRoll + roll * 0.45,

    frontShoulderL: {
      x: pose.frontShoulderL.x + swayX * 0.4,
      y: pose.frontShoulderL.y + yFL * 0.22,
      z: pose.frontShoulderL.z + zFL * 0.28,
    },
    frontShoulderR: {
      x: pose.frontShoulderR.x + swayX * 0.4,
      y: pose.frontShoulderR.y + yFR * 0.22,
      z: pose.frontShoulderR.z + zFR * 0.28,
    },
    frontElbowL: {
      x: pose.frontElbowL.x + swayX * 0.25,
      y: Math.max(0.036, pose.frontElbowL.y + yFL * 0.58),
      z: pose.frontElbowL.z + zFL * 0.58,
    },
    frontElbowR: {
      x: pose.frontElbowR.x + swayX * 0.25,
      y: Math.max(0.036, pose.frontElbowR.y + yFR * 0.58),
      z: pose.frontElbowR.z + zFR * 0.58,
    },
    frontPawL: {
      x: pose.frontPawL.x,
      y: Math.max(0.018, pose.frontPawL.y + yFL),
      z: pose.frontPawL.z + zFL,
    },
    frontPawR: {
      x: pose.frontPawR.x,
      y: Math.max(0.018, pose.frontPawR.y + yFR),
      z: pose.frontPawR.z + zFR,
    },
    hindPawL: {
      x: pose.hindPawL.x,
      y: Math.max(0.018, pose.hindPawL.y + swingY(phaseBL)),
      z: pose.hindPawL.z + swingZ(phaseBL, -0.008),
    },
    hindPawR: {
      x: pose.hindPawR.x,
      y: Math.max(0.018, pose.hindPawR.y + swingY(phaseBR)),
      z: pose.hindPawR.z + swingZ(phaseBR, -0.008),
    },
  };
}

/**
 * Dedicated high-energy zoomies gallop/bounding-trot animation:
 * - Distinct asymmetric 4-limb phase timing (fast alternating forelimb reach + strong hind push)
 * - Articulated shoulders & elbows moving coherently with both forepaws
 * - Dynamic spine extension/compression & back arch pumping
 * - Smooth lateral spine curvature into turns (spineFlex)
 * - Natural paw tucking & torso arch while airborne during playful hops (hopAirFactor)
 */
export function applyZoomiesRunGait(
  pose: HamsterPose,
  gaitPhase: number,
  speedNorm: number,
  spineFlex: number,
  hopAirFactor: number
): HamsterPose {
  const spd = Math.min(Math.max(speedNorm, 0), 1.4);
  const runScale = Math.min(1, spd * 1.15);

  // Distinct half-bound / asymmetric gallop limb timing
  const phaseFL = gaitPhase;
  const phaseFR = gaitPhase + Math.PI * 0.85;
  const phaseBL = gaitPhase + Math.PI * 1.15;
  const phaseBR = gaitPhase + Math.PI * 1.72;

  const strideFront = 0.132 * runScale;
  const strideHind = 0.138 * runScale;
  const liftFront = 0.038 * runScale;
  const liftHind = 0.038 * runScale;

  const groundMix = 1 - hopAirFactor;
  const swingZ = (ph: number, stride: number, bias: number) =>
    (-Math.cos(ph) * stride + bias) * groundMix;
  const swingY = (ph: number, lift: number) =>
    Math.max(0, Math.sin(ph)) * lift * groundMix;

  const zFL = swingZ(phaseFL, strideFront, 0.022);
  const zFR = swingZ(phaseFR, strideFront, 0.022);
  const yFL = swingY(phaseFL, liftFront);
  const yFR = swingY(phaseFR, liftFront);

  // Dynamic spine pumping & extension at speed
  const spineWave = Math.sin(gaitPhase) * 0.016 * spd * groundMix;
  const backPump = Math.abs(Math.sin(gaitPhase)) * 0.022 * spd * groundMix + 0.014 * hopAirFactor;
  const leanRoll = Math.sin(gaitPhase) * 0.042 * spd * groundMix;

  // Smooth curve alignment during turns: head leads in, hindquarters trail outward
  const headCurveX = spineFlex * 0.024;
  const chestCurveX = spineFlex * 0.014;
  const rumpCurveX = -spineFlex * 0.022;
  const tailCurveX = -spineFlex * 0.032;

  // Airborne hop tuck brings paws softly underneath body
  const tuckY = 0.038 * hopAirFactor;
  const tuckFrontZ = -0.028 * hopAirFactor;
  const tuckHindZ = 0.034 * hopAirFactor;

  return {
    ...pose,
    rumpPos: {
      x: pose.rumpPos.x + rumpCurveX,
      y: pose.rumpPos.y + backPump * 0.75,
      z: pose.rumpPos.z - spineWave * 0.75,
    },
    midPos: {
      x: pose.midPos.x + chestCurveX * 0.35,
      y: pose.midPos.y + backPump * 1.15,
      z: pose.midPos.z + spineWave * 0.25,
    },
    chestPos: {
      x: pose.chestPos.x + chestCurveX,
      y: pose.chestPos.y + backPump * 0.65,
      z: pose.chestPos.z + spineWave * 0.85 + 0.012 * spd,
    },
    bellyPos: {
      x: pose.bellyPos.x,
      y: pose.bellyPos.y + backPump * 0.45,
      z: pose.bellyPos.z + spineWave * 0.35,
    },
    headPos: {
      x: pose.headPos.x + headCurveX,
      y: pose.headPos.y + backPump * 0.45 - 0.010 * spd,
      z: pose.headPos.z + 0.024 * spd + spineWave * 0.55,
    },
    headPitch: pose.headPitch - 0.04 * spd + 0.04 * Math.sin(gaitPhase * 2) * groundMix,
    headRoll: pose.headRoll + leanRoll * 0.45,

    frontShoulderL: {
      x: pose.frontShoulderL.x + chestCurveX,
      y: pose.frontShoulderL.y + yFL * 0.22,
      z: pose.frontShoulderL.z + spineWave * 0.6 + zFL * 0.25,
    },
    frontShoulderR: {
      x: pose.frontShoulderR.x + chestCurveX,
      y: pose.frontShoulderR.y + yFR * 0.22,
      z: pose.frontShoulderR.z + spineWave * 0.6 + zFR * 0.25,
    },
    frontElbowL: {
      x: pose.frontElbowL.x + chestCurveX * 0.9,
      y: Math.max(0.036, pose.frontElbowL.y + yFL * 0.55 + tuckY * 0.6),
      z: pose.frontElbowL.z + zFL * 0.55 + tuckFrontZ * 0.6,
    },
    frontElbowR: {
      x: pose.frontElbowR.x + chestCurveX * 0.9,
      y: Math.max(0.036, pose.frontElbowR.y + yFR * 0.55 + tuckY * 0.6),
      z: pose.frontElbowR.z + zFR * 0.55 + tuckFrontZ * 0.6,
    },
    frontPawL: {
      x: pose.frontPawL.x + chestCurveX * 0.8,
      y: Math.max(0.018, pose.frontPawL.y + yFL + tuckY),
      z: pose.frontPawL.z + zFL + tuckFrontZ,
    },
    frontPawR: {
      x: pose.frontPawR.x + chestCurveX * 0.8,
      y: Math.max(0.018, pose.frontPawR.y + yFR + tuckY),
      z: pose.frontPawR.z + zFR + tuckFrontZ,
    },

    hindHipL: {
      ...pose.hindHipL,
      x: pose.hindHipL.x + rumpCurveX,
      z: pose.hindHipL.z - spineWave * 0.6,
    },
    hindHipR: {
      ...pose.hindHipR,
      x: pose.hindHipR.x + rumpCurveX,
      z: pose.hindHipR.z - spineWave * 0.6,
    },
    hindPawL: {
      x: pose.hindPawL.x + rumpCurveX * 0.8,
      y: Math.max(0.018, pose.hindPawL.y + swingY(phaseBL, liftHind) + tuckY * 1.15),
      z: pose.hindPawL.z + swingZ(phaseBL, strideHind, -0.012) + tuckHindZ,
    },
    hindPawR: {
      x: pose.hindPawR.x + rumpCurveX * 0.8,
      y: Math.max(0.018, pose.hindPawR.y + swingY(phaseBR, liftHind) + tuckY * 1.15),
      z: pose.hindPawR.z + swingZ(phaseBR, strideHind, -0.012) + tuckHindZ,
    },

    tailPos: {
      x: pose.tailPos.x + tailCurveX,
      y: pose.tailPos.y + backPump * 0.75 + 0.008 * Math.sin(gaitPhase * 2),
      z: pose.tailPos.z - spineWave * 0.85,
    },
    tailDir: {
      x: tailCurveX * 0.4,
      y: pose.tailDir.y + 0.012 * spd,
      z: pose.tailDir.z - 0.008 * spd,
    },
  };
}
