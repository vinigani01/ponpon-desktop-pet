import type { HamsterPose, Vec3 } from '../types';

export function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

export function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function lerpAngle(a: number, b: number, t: number): number {
  const diff = normalizeAngle(b - a);
  return normalizeAngle(a + diff * t);
}

/**
 * Exponential smoothing factor independent of frame rate.
 */
export function smoothFactor(speed: number, dt: number): number {
  return 1 - Math.exp(-Math.max(0.01, speed) * Math.max(0, dt));
}

export function lerpPose(a: HamsterPose, b: HamsterPose, rawT: number): HamsterPose {
  const t = clamp(rawT, 0, 1);
  return {
    upright: lerp(a.upright, b.upright, t),
    sleepCurl: lerp(a.sleepCurl, b.sleepCurl, t),
    dangle: lerp(a.dangle, b.dangle, t),
    squash: lerp(a.squash, b.squash, t),

    rumpPos: lerpVec3(a.rumpPos, b.rumpPos, t),
    rumpRadius: lerpVec3(a.rumpRadius, b.rumpRadius, t),
    midPos: lerpVec3(a.midPos, b.midPos, t),
    midRadius: lerpVec3(a.midRadius, b.midRadius, t),
    chestPos: lerpVec3(a.chestPos, b.chestPos, t),
    chestRadius: lerpVec3(a.chestRadius, b.chestRadius, t),
    bellyPos: lerpVec3(a.bellyPos, b.bellyPos, t),
    bellyRadius: lerpVec3(a.bellyRadius, b.bellyRadius, t),

    headPos: lerpVec3(a.headPos, b.headPos, t),
    headYaw: lerpAngle(a.headYaw, b.headYaw, t),
    headPitch: lerp(a.headPitch, b.headPitch, t),
    headRoll: lerp(a.headRoll, b.headRoll, t),
    neckYaw: lerpAngle(a.neckYaw, b.neckYaw, t),
    neckPitch: lerp(a.neckPitch, b.neckPitch, t),
    torsoYaw: lerpAngle(a.torsoYaw, b.torsoYaw, t),
    torsoPitch: lerp(a.torsoPitch, b.torsoPitch, t),
    torsoRoll: lerp(a.torsoRoll, b.torsoRoll, t),
    cheekPuff: lerp(a.cheekPuff, b.cheekPuff, t),

    earTwitchL: lerp(a.earTwitchL, b.earTwitchL, t),
    earTwitchR: lerp(a.earTwitchR, b.earTwitchR, t),

    eyeClose: lerp(a.eyeClose, b.eyeClose, t),
    eyeOpen: lerp(a.eyeOpen, b.eyeOpen, t),
    eyeGazeX: lerp(a.eyeGazeX, b.eyeGazeX, t),
    eyeGazeY: lerp(a.eyeGazeY, b.eyeGazeY, t),
    happyEyes: lerp(a.happyEyes, b.happyEyes, t),

    sniffBob: lerp(a.sniffBob, b.sniffBob, t),
    chewPhase: lerp(a.chewPhase, b.chewPhase, t),
    breathPhase: lerp(a.breathPhase, b.breathPhase, t),

    frontShoulderL: lerpVec3(a.frontShoulderL, b.frontShoulderL, t),
    frontShoulderR: lerpVec3(a.frontShoulderR, b.frontShoulderR, t),
    frontElbowL: lerpVec3(a.frontElbowL, b.frontElbowL, t),
    frontElbowR: lerpVec3(a.frontElbowR, b.frontElbowR, t),
    frontPawL: v3ClampGround(lerpVec3(a.frontPawL, b.frontPawL, t)),
    frontPawR: v3ClampGround(lerpVec3(a.frontPawR, b.frontPawR, t)),
    frontPawInward: lerp(a.frontPawInward, b.frontPawInward, t),

    hindHipL: lerpVec3(a.hindHipL, b.hindHipL, t),
    hindHipR: lerpVec3(a.hindHipR, b.hindHipR, t),
    hindPawL: v3ClampGround(lerpVec3(a.hindPawL, b.hindPawL, t)),
    hindPawR: v3ClampGround(lerpVec3(a.hindPawR, b.hindPawR, t)),

    tailPos: lerpVec3(a.tailPos, b.tailPos, t),
    tailDir: lerpVec3(a.tailDir, b.tailDir, t),

    heldSeedAmount: lerp(a.heldSeedAmount, b.heldSeedAmount, t),
    heldSeedSpin: lerp(a.heldSeedSpin, b.heldSeedSpin, t),
    heldSeedPos: lerpVec3(a.heldSeedPos, b.heldSeedPos, t),
    heldSeedTilt: lerp(a.heldSeedTilt, b.heldSeedTilt, t),
    seedBite: lerp(a.seedBite, b.seedBite, t),
    mouthOpen: lerp(a.mouthOpen, b.mouthOpen, t),
  };
}

function v3ClampGround(v: Vec3): Vec3 {
  return { x: v.x, y: Math.max(0.018, v.y), z: v.z };
}
