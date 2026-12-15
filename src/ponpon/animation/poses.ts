import type { HamsterPose, HugAffectionPhase, PetRegion, Vec3 } from '../types';
import { clamp, lerp, lerpPose, lerpVec3 } from './transitions';

function smoothstep01(u: number): number {
  const t = clamp(u, 0, 1);
  return t * t * (3 - 2 * t);
}

export function v3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export function createQuadrupedPose(): HamsterPose {
  return {
    upright: 0,
    sleepCurl: 0,
    dangle: 0,
    squash: 0,

    // Authentic arched hamster side profile: low sloped head/chest rising into high plump rear-mid arch, flat ground-hugging belly
    rumpPos: v3(0, 0.205, -0.195),
    rumpRadius: v3(0.244, 0.190, 0.205),
    midPos: v3(0, 0.224, -0.065),
    midRadius: v3(0.225, 0.198, 0.218),
    chestPos: v3(0, 0.188, 0.085),
    chestRadius: v3(0.185, 0.175, 0.175),
    bellyPos: v3(0, 0.098, -0.035),
    bellyRadius: v3(0.205, 0.088, 0.245),

    // Lower nestled head tilted slightly nose-down so forehead slopes ~40deg smoothly up into crown & back arch
    headPos: v3(0, 0.194, 0.212),
    headYaw: 0,
    headPitch: -0.14,
    headRoll: 0,
    neckYaw: 0,
    neckPitch: 0,
    torsoYaw: 0,
    torsoPitch: 0,
    torsoRoll: 0,
    cheekPuff: 0.14,

    earTwitchL: 0,
    earTwitchR: 0,

    eyeClose: 0,
    eyeOpen: 1,
    eyeGazeX: 0,
    eyeGazeY: 0,
    happyEyes: 0,

    sniffBob: 0,
    chewPhase: 0,
    breathPhase: 0,

    // Shoulders & forepaws positioned slightly wider & forward under chest so both alternating forelimbs stay clearly visible
    frontShoulderL: v3(-0.128, 0.082, 0.118),
    frontShoulderR: v3(0.128, 0.082, 0.118),
    frontElbowL: v3(-0.136, 0.050, 0.155),
    frontElbowR: v3(0.136, 0.050, 0.155),
    frontPawL: v3(-0.128, 0.018, 0.202),
    frontPawR: v3(0.128, 0.018, 0.202),
    frontPawInward: 0,

    hindHipL: v3(-0.145, 0.082, -0.225),
    hindHipR: v3(0.145, 0.082, -0.225),
    hindPawL: v3(-0.142, 0.018, -0.175),
    hindPawR: v3(0.142, 0.018, -0.175),

    // Plump stubby fur-cream tail nubbin sitting neatly at lower-mid rear rump
    tailPos: v3(0, 0.118, -0.382),
    tailDir: v3(0, 0.012, -0.022),

    heldSeedAmount: 0,
    heldSeedSpin: 0,
    heldSeedPos: v3(0, 0.38, 0.23),
    heldSeedTilt: 0.65,
    seedBite: 0,
    mouthOpen: 0,
  };
}

export function createUprightPose(): HamsterPose {
  return {
    upright: 1,
    sleepCurl: 0,
    dangle: 0,
    squash: 0,

    rumpPos: v3(0, 0.195, -0.02),
    rumpRadius: v3(0.282, 0.195, 0.248),
    midPos: v3(0, 0.312, 0.0),
    midRadius: v3(0.244, 0.178, 0.214),
    chestPos: v3(0, 0.422, 0.015),
    chestRadius: v3(0.204, 0.142, 0.184),
    bellyPos: v3(0, 0.222, 0.065),
    bellyRadius: v3(0.252, 0.184, 0.200),

    headPos: v3(0, 0.558, 0.042),
    headYaw: 0,
    headPitch: 0,
    headRoll: 0,
    neckYaw: 0,
    neckPitch: 0,
    torsoYaw: 0,
    torsoPitch: 0,
    torsoRoll: 0,
    cheekPuff: 0.08,

    earTwitchL: 0,
    earTwitchR: 0,

    eyeClose: 0,
    eyeOpen: 1,
    eyeGazeX: 0,
    eyeGazeY: 0,
    happyEyes: 0,

    sniffBob: 0,
    chewPhase: 0,
    breathPhase: 0,

    frontShoulderL: v3(-0.172, 0.392, 0.105),
    frontShoulderR: v3(0.172, 0.392, 0.105),
    frontElbowL: v3(-0.158, 0.342, 0.152),
    frontElbowR: v3(0.158, 0.342, 0.152),
    frontPawL: v3(-0.105, 0.318, 0.205),
    frontPawR: v3(0.105, 0.318, 0.205),
    frontPawInward: 0,

    hindHipL: v3(-0.165, 0.145, 0.055),
    hindHipR: v3(0.165, 0.145, 0.055),
    hindPawL: v3(-0.145, 0.022, 0.175),
    hindPawR: v3(0.145, 0.022, 0.175),

    tailPos: v3(0, 0.095, -0.245),
    tailDir: v3(0, 0.016, -0.032),

    heldSeedAmount: 0,
    heldSeedSpin: 0,
    heldSeedPos: v3(0, 0.38, 0.23),
    heldSeedTilt: 0.65,
    seedBite: 0,
    mouthOpen: 0,
  };
}

export function createSleepPose(): HamsterPose {
  const base = createQuadrupedPose();
  return {
    ...base,
    upright: 0.06,
    sleepCurl: 1,
    rumpPos: v3(-0.042, 0.184, -0.14),
    rumpRadius: v3(0.268, 0.174, 0.235),
    midPos: v3(-0.016, 0.194, 0.01),
    midRadius: v3(0.250, 0.176, 0.220),
    chestPos: v3(0.010, 0.178, 0.14),
    chestRadius: v3(0.212, 0.150, 0.180),
    bellyPos: v3(0.0, 0.116, 0.0),
    bellyRadius: v3(0.245, 0.090, 0.260),

    headPos: v3(0.028, 0.192, 0.220),
    headYaw: 0.20,
    headPitch: -0.07,
    headRoll: -0.12,
    cheekPuff: 0.16,

    eyeClose: 1,
    eyeOpen: 0,
    eyeGazeX: 0,
    eyeGazeY: -0.05,
    happyEyes: 0.24,

    frontPawL: v3(-0.105, 0.020, 0.21),
    frontPawR: v3(0.105, 0.020, 0.21),
    hindPawL: v3(-0.16, 0.020, -0.14),
    hindPawR: v3(0.16, 0.020, -0.14),
  };
}

export interface DanglePoseOptions {
  state?: 'pickup' | 'drag' | 'fall';
  stateTime?: number;
  dragVx?: number;
}

export function createDanglePose(timeSec = 0, options?: DanglePoseOptions): HamsterPose {
  const base = createUprightPose();
  const state = options?.state ?? 'drag';
  const stateTime = options?.stateTime ?? 1.0;
  const dragNorm = clamp((options?.dragVx ?? 0) / 520, -1, 1);
  const isPickup = state === 'pickup';
  const isFall = state === 'fall';

  // Crisp initial grab burst that settles into lively, alert mid-air paddling without capsule pinching
  const grabBurst = isPickup ? Math.exp(-stateTime * 2.8) : Math.exp(-stateTime * 1.4) * 0.45;
  const swingFactor = clamp(Math.abs(dragNorm), 0, 1);
  const energy = 1.0 + 0.38 * grabBurst + 0.28 * swingFactor;

  const w1 = Math.sin(timeSec * 11.8);
  const w2 = Math.sin(timeSec * 6.4 + 0.7);
  const kickL = Math.sin(timeSec * 15.6) * 0.054 * energy;
  const kickR = Math.sin(timeSec * 15.6 + Math.PI) * 0.054 * energy;
  const waveArmL = Math.sin(timeSec * 13.8) * 0.044 * energy;
  const waveArmR = Math.sin(timeSec * 13.8 + Math.PI * 0.85) * 0.044 * energy;

  const chestSway = w1 * 0.010;
  const midSway = w1 * 0.022 + w2 * 0.008;
  const rumpSway = w1 * 0.036 + w2 * 0.012;

  return {
    ...base,
    upright: 0.92,
    dangle: 1,

    rumpPos: v3(rumpSway, 0.194 + Math.abs(w1) * 0.009, -0.02),
    rumpRadius: v3(0.268, 0.214, 0.234),
    midPos: v3(midSway, 0.340, 0.0),
    midRadius: v3(0.236, 0.198, 0.205),
    chestPos: v3(chestSway, 0.466, 0.015),
    chestRadius: v3(0.200, 0.158, 0.178),
    bellyPos: v3(midSway * 0.85, 0.238, 0.058),
    bellyRadius: v3(0.240, 0.200, 0.192),

    headPos: v3(chestSway * 0.45, 0.608, 0.040),
    headPitch: isFall ? -0.10 + 0.03 * w2 : 0.055 + 0.055 * grabBurst + 0.045 * Math.sin(timeSec * 5.2),
    headYaw: w2 * 0.18 + dragNorm * 0.14,
    headRoll: -w1 * 0.11 - dragNorm * 0.09,
    neckYaw: w2 * 0.08 + dragNorm * 0.06,
    neckPitch: isFall ? -0.04 : 0.035,
    cheekPuff: 0.11,
    earTwitchL: 0.11 + 0.08 * Math.sin(timeSec * 14.2) + 0.06 * grabBurst,
    earTwitchR: 0.11 + 0.08 * Math.sin(timeSec * 13.1 + 1.4) + 0.06 * grabBurst,
    eyeClose: 0,
    eyeOpen: 1.04,
    eyeGazeX: 0,
    eyeGazeY: isFall ? -0.12 : 0.06,
    happyEyes: 0,

    frontShoulderL: v3(-0.164 + chestSway, 0.432, 0.102),
    frontShoulderR: v3(0.164 + chestSway, 0.432, 0.102),
    frontElbowL: v3(-0.172 + chestSway - waveArmL * 0.45, 0.392 + Math.max(0, waveArmL) * 0.55, 0.146),
    frontElbowR: v3(0.172 + chestSway + waveArmR * 0.45, 0.392 + Math.max(0, waveArmR) * 0.55, 0.146),
    frontPawL: v3(-0.142 + chestSway - waveArmL * 0.85, 0.364 + waveArmL * 0.95 + 0.025 * grabBurst, 0.194 + Math.abs(waveArmL) * 0.35),
    frontPawR: v3(0.142 + chestSway + waveArmR * 0.85, 0.364 + waveArmR * 0.95 + 0.025 * grabBurst, 0.194 + Math.abs(waveArmR) * 0.35),

    hindHipL: v3(-0.155 + rumpSway, 0.145, 0.048),
    hindHipR: v3(0.155 + rumpSway, 0.145, 0.048),
    hindPawL: v3(-0.134 + rumpSway * 1.15 - kickL * 0.18, 0.020 + Math.max(0, kickL * 1.15), 0.145 + kickL * 0.65),
    hindPawR: v3(0.134 + rumpSway * 1.15 + kickR * 0.18, 0.020 + Math.max(0, kickR * 1.15), 0.145 + kickR * 0.65),

    tailPos: v3(rumpSway * 1.15, 0.098, -0.228),
    tailDir: v3(w1 * 0.024, -0.012 + 0.010 * w2, -0.030),
  };
}

export function createInspectingPose(timeSec: number, headYaw = 0): HamsterPose {
  const quad = createQuadrupedPose();
  const lean = 0.014 * Math.sin(timeSec * 4.5);
  const sniff = Math.sin(timeSec * 18.5);
  return {
    ...quad,
    squash: 0.018 + 0.008 * Math.sin(timeSec * 6.0),
    midPos: v3(quad.midPos.x, quad.midPos.y - 0.008, quad.midPos.z + 0.010),
    chestPos: v3(quad.chestPos.x, quad.chestPos.y - 0.012, quad.chestPos.z + 0.014),
    headPos: v3(0, 0.164, 0.186 + lean * 0.5),
    headYaw,
    headPitch: -0.25 + 0.032 * sniff,
    sniffBob: sniff * 0.95,
    earTwitchL: 0.07 * Math.sin(timeSec * 8.5),
    earTwitchR: 0.07 * Math.cos(timeSec * 7.8),
    frontPawL: v3(-0.106, 0.018, 0.194),
    frontPawR: v3(0.106, 0.018, 0.194),
  };
}

export function createPickingUpPose(
  progress: number,
  seedLocalPos: Vec3,
  seedStartRot: number
): HamsterPose {
  const p = clamp(progress, 0, 1);
  const quad = createQuadrupedPose();
  const upright = createUprightPose();
  const reachU = clamp(p / 0.38, 0, 1);
  const reachEase = reachU * reachU * (3 - 2 * reachU);
  const liftU = clamp((p - 0.38) / 0.62, 0, 1);
  const liftEase = liftU * liftU * (3 - 2 * liftU);

  // Mid-crouch posture where hind legs settle down and forelimbs can comfortably reach the ground seed
  const crouchPose = lerpPose(quad, upright, 0.38);
  const baseBody =
    p < 0.38
      ? lerpPose(quad, crouchPose, reachEase)
      : lerpPose(crouchPose, upright, liftEase);

  const holdTargetPos = v3(0, 0.396, 0.228);
  const arcOut = Math.sin(liftEase * Math.PI) * 0.028;
  const carrySeedPos =
    p < 0.38
      ? { ...seedLocalPos }
      : {
          x: lerp(seedLocalPos.x, holdTargetPos.x, liftEase),
          y: lerp(seedLocalPos.y, holdTargetPos.y, liftEase),
          z: lerp(seedLocalPos.z, holdTargetPos.z, liftEase) + arcOut,
        };

  const gripWidth = p < 0.38 ? lerp(0.095, 0.068, reachEase) : lerp(0.068, 0.064, liftEase);
  const pawY = p < 0.38 ? lerp(0.022, seedLocalPos.y, reachEase) : carrySeedPos.y - 0.014;
  const pawZ = p < 0.38 ? lerp(0.188, seedLocalPos.z - 0.004, reachEase) : carrySeedPos.z - 0.006;
  const headPos =
    p < 0.38
      ? lerpVec3(v3(0, 0.170, 0.185), v3(0, 0.355, 0.115), reachEase)
      : lerpVec3(v3(0, 0.355, 0.115), upright.headPos, liftEase);
  const headPitch =
    p < 0.38 ? lerp(-0.25, -0.32, reachEase) : lerp(-0.32, -0.10, liftEase);

  return {
    ...baseBody,
    headPos,
    headPitch,
    frontPawL: v3(carrySeedPos.x - gripWidth, pawY, pawZ),
    frontPawR: v3(carrySeedPos.x + gripWidth, pawY, pawZ),
    heldSeedAmount: 1.0,
    heldSeedPos: carrySeedPos,
    heldSeedSpin: p < 0.38 ? seedStartRot : lerp(seedStartRot, 0.24, liftEase),
    heldSeedTilt: p < 0.38 ? 0.14 : lerp(0.14, -1.32, liftEase),
    seedBite: 0,
    mouthOpen: 0,
  };
}

export function createHoldingPose(timeSec: number): HamsterPose {
  const base = createUprightPose();
  const settle = Math.sin(timeSec * 5.2) * 0.005;
  const sniff = Math.sin(timeSec * 15.0) * 0.65;
  const seedPos = v3(0, 0.402 + settle, 0.228);
  return {
    ...base,
    headPitch: -0.11 + 0.02 * Math.sin(timeSec * 6.5),
    sniffBob: sniff,
    frontPawL: v3(-0.064, seedPos.y - 0.014, seedPos.z - 0.006),
    frontPawR: v3(0.064, seedPos.y - 0.014, seedPos.z - 0.006),
    heldSeedAmount: 1.0,
    heldSeedPos: seedPos,
    heldSeedSpin: 0.24 + 0.07 * Math.sin(timeSec * 3.0),
    heldSeedTilt: -1.32,
    seedBite: 0,
    mouthOpen: 0.05,
  };
}

export function createEatingPose(chewTime: number, eatenProgress = 0): HamsterPose {
  const base = createUprightPose();
  const prog = clamp(eatenProgress, 0, 1);
  // Multi-beat nibbling cadence: rapid nibbles punctuated by brief paw-reposition beats
  const burstEnv = 0.56 + 0.44 * Math.sin(chewTime * 2.4 + Math.sin(chewTime * 0.85));
  const nibble = Math.sin(chewTime * 16.5) * burstEnv;
  const pawShift = Math.sin(chewTime * 4.3) * 0.009;
  const tiltVar = Math.sin(chewTime * 2.1) * 0.055;

  // Gradually nibble away from top until final fragment tucks cleanly into the mouth
  const seedBite = clamp(prog / 0.92, 0, 1);
  const finalFade = prog < 0.88 ? 1.0 : clamp(1.0 - (prog - 0.88) / 0.12, 0, 1);
  const tuckToMouth = prog < 0.85 ? 0 : (prog - 0.85) / 0.15;

  const seedPos = v3(
    0.006 * Math.sin(chewTime * 3.1) * (1 - tuckToMouth),
    lerp(0.412 + 0.036 * prog + 0.006 * nibble, 0.474, tuckToMouth),
    lerp(0.222 - 0.010 * prog, 0.205, tuckToMouth)
  );
  const pawSpread = lerp(0.064, 0.072, tuckToMouth);

  return {
    ...base,
    headPitch: -0.13 + 0.042 * nibble,
    headYaw: 0.045 * Math.sin(chewTime * 1.7),
    headRoll: tiltVar,
    // Modest, believable cheek fullness (never cartoon balloons)
    cheekPuff: 0.14 + 0.27 * Math.sin(Math.min(1, prog * 1.35) * Math.PI * 0.5) + 0.06 * Math.sin(chewTime * 10.0),
    chewPhase: chewTime * 7.8,
    sniffBob: nibble * 0.65,
    eyeOpen: 0.90,
    eyeClose: 0.10,
    eyeGazeY: -0.14,
    happyEyes: 0.14,
    frontPawL: v3(-pawSpread + pawShift * 0.35, seedPos.y - 0.016 + pawShift, seedPos.z - 0.006),
    frontPawR: v3(pawSpread + pawShift * 0.35, seedPos.y - 0.016 - pawShift, seedPos.z - 0.006),
    heldSeedAmount: finalFade,
    heldSeedSpin: 0.24 + Math.sin(chewTime * 3.1) * 0.26 + prog * 0.30,
    heldSeedPos: seedPos,
    heldSeedTilt: -1.32 + 0.12 * Math.sin(chewTime * 2.6),
    seedBite,
    mouthOpen: burstEnv * (0.42 + 0.58 * Math.max(0, Math.sin(chewTime * 16.5))),
  };
}

export function createFinishingPose(progress: number, timeSec: number): HamsterPose {
  const base = createUprightPose();
  const u = clamp(progress, 0, 1);

  if (u < 0.38) {
    // Final finishing chew & swallow
    const cu = u / 0.38;
    const chewEnv = 1 - cu;
    const nibble = Math.sin(timeSec * 14.0) * chewEnv;
    return {
      ...base,
      headPitch: -0.10 + 0.025 * nibble,
      cheekPuff: lerp(0.38, 0.18, cu),
      chewPhase: timeSec * 6.5,
      mouthOpen: 0.45 * chewEnv,
      frontPawL: v3(-0.082, lerp(0.425, 0.375, cu), lerp(0.220, 0.210, cu)),
      frontPawR: v3(0.082, lerp(0.425, 0.375, cu), lerp(0.220, 0.210, cu)),
    };
  }

  if (u < 0.78) {
    // Brief mouth/whisker paw clean
    const gu = (u - 0.38) / 0.40;
    const rubL = Math.sin(timeSec * 13.5);
    const rubR = Math.cos(timeSec * 13.5);
    return {
      ...base,
      headPitch: -0.11 + 0.03 * Math.sin(timeSec * 6.5),
      headRoll: 0.07 * Math.sin(timeSec * 3.5),
      cheekPuff: lerp(0.18, 0.10, gu),
      frontPawL: v3(-0.086 + 0.024 * rubL, 0.468 + 0.034 * rubR, 0.214),
      frontPawR: v3(0.086 - 0.024 * rubL, 0.468 - 0.034 * rubR, 0.214),
    };
  }

  // Lower paws gracefully down to relaxed upright stance
  const lu = (u - 0.78) / 0.22;
  const ease = lu * lu * (3 - 2 * lu);
  return {
    ...base,
    headPitch: lerp(-0.10, -0.02, ease),
    cheekPuff: 0.10,
    frontPawL: lerpVec3(v3(-0.090, 0.455, 0.214), base.frontPawL, ease),
    frontPawR: lerpVec3(v3(0.090, 0.455, 0.214), base.frontPawR, ease),
  };
}

export function createSatisfiedPose(timeSec: number): HamsterPose {
  const base = createUprightPose();
  return {
    ...base,
    squash: 0.022 + 0.008 * Math.sin(timeSec * 3.2),
    headPitch: -0.02 + 0.015 * Math.sin(timeSec * 2.8),
    cheekPuff: 0.10,
    earTwitchL: 0.04 * Math.sin(timeSec * 3.5),
    earTwitchR: 0.04 * Math.cos(timeSec * 3.1),
  };
}

export function createGroomingPose(time: number): HamsterPose {
  const base = createUprightPose();
  const rubL = Math.sin(time * 13.0);
  const rubR = Math.cos(time * 13.0);
  return {
    ...base,
    headPitch: -0.14 + 0.05 * Math.sin(time * 6.5),
    headYaw: 0.12 * Math.sin(time * 3.2),
    headRoll: 0.10 * Math.sin(time * 3.2),
    eyeClose: 0.92,
    eyeOpen: 0.08,
    happyEyes: 0.25,
    frontPawL: v3(-0.095 + 0.028 * rubL, 0.485 + 0.042 * rubR, 0.215),
    frontPawR: v3(0.095 - 0.028 * rubL, 0.485 - 0.042 * rubR, 0.215),
  };
}

export function createPettingPose(
  time: number,
  lookYaw: number,
  region: PetRegion = 'head'
): HamsterPose {
  const base = createUprightPose();
  if (region === 'back' || region === 'side') {
    const leanSway = region === 'side' ? 0.045 * Math.sin(time * 2.4) : 0;
    return {
      ...base,
      squash: 0.024 + 0.008 * Math.sin(time * 3.1),
      headYaw: lookYaw * 0.35,
      headPitch: 0.03 + 0.02 * Math.sin(time * 3.8),
      headRoll: 0.09 * Math.sin(time * 2.5) + leanSway,
      torsoRoll: leanSway * 0.6,
      eyeClose: 0.84,
      eyeOpen: 0.16,
      happyEyes: 0.45,
      cheekPuff: 0.20,
      earTwitchL: 0.08 * Math.sin(time * 5.2),
      earTwitchR: 0.08 * Math.cos(time * 4.9),
      frontPawL: v3(-0.108, 0.328, 0.208),
      frontPawR: v3(0.108, 0.328, 0.208),
    };
  }
  return {
    ...base,
    headYaw: lookYaw * 0.45,
    headPitch: 0.075 + 0.025 * Math.sin(time * 4.2),
    headRoll: 0.11 * Math.sin(time * 2.8),
    eyeClose: 0.84,
    eyeOpen: 0.16,
    happyEyes: 0.45,
    cheekPuff: 0.22,
    earTwitchL: 0.10 * Math.sin(time * 6.0),
    earTwitchR: 0.10 * Math.cos(time * 5.6),
    frontPawL: v3(-0.11, 0.335, 0.21),
    frontPawR: v3(0.11, 0.335, 0.21),
  };
}

export interface HugPoseParams {
  phase: HugAffectionPhase;
  progress: number;
  time: number;
  wiggleTime: number;
  variation: number;
  lookYaw: number;
  lookPitch: number;
  lookRoll: number;
  neckYaw: number;
  neckPitch: number;
  torsoYaw: number;
  torsoPitch: number;
  torsoRoll: number;
  earReactL: number;
  earReactR: number;
  targetPetRegion: PetRegion;
}

/**
 * Generates the 7-phase affectionate chest/belly hugging animation:
 * NOTICE_AFFECTION -> RAISE_FOREPAWS -> OPEN_HUG_POSE -> AFFECTIONATE_WIGGLE
 * -> HOLD_POSE -> LOWER_FOREPAWS -> RETURN_TO_IDLE
 * Keeps hindquarters stably planted on the ground while upper forelimbs raise,
 * bend naturally at shoulders/elbows/wrists, open inward toward the user, and wiggle gently.
 */
export function createHugAffectionPose(params: HugPoseParams): HamsterPose {
  const {
    phase,
    progress,
    time,
    wiggleTime,
    variation,
    lookYaw,
    lookPitch,
    lookRoll,
    neckYaw,
    neckPitch,
    torsoYaw,
    torsoPitch,
    torsoRoll,
    earReactL,
    earReactR,
    targetPetRegion,
  } = params;

  const base = createUprightPose();
  const u = smoothstep01(progress);

  // Anatomical reference keypoints for welcoming open-hug pose (hindquarters stay strictly grounded)
  const restShoulderL = base.frontShoulderL;
  const restShoulderR = base.frontShoulderR;
  const restElbowL = base.frontElbowL;
  const restElbowR = base.frontElbowR;
  const restPawL = base.frontPawL;
  const restPawR = base.frontPawR;

  const noticeShoulderL = v3(-0.173, 0.396, 0.109);
  const noticeShoulderR = v3(0.173, 0.396, 0.109);
  const noticeElbowL = v3(-0.176, 0.358, 0.156);
  const noticeElbowR = v3(0.176, 0.358, 0.156);
  const noticePawL = v3(-0.136, 0.348, 0.218);
  const noticePawR = v3(0.136, 0.348, 0.218);

  const raiseMidShoulderL = v3(-0.176, 0.400, 0.114);
  const raiseMidShoulderR = v3(0.176, 0.400, 0.114);
  const raiseMidElbowL = v3(-0.208, 0.384, 0.162);
  const raiseMidElbowR = v3(0.208, 0.384, 0.162);
  const raiseMidPawL = v3(-0.184, 0.412, 0.228);
  const raiseMidPawR = v3(0.184, 0.412, 0.228);

  const openShoulderL = v3(-0.180, 0.412, 0.122);
  const openShoulderR = v3(0.180, 0.412, 0.122);
  const openElbowL = v3(-0.236, 0.416, 0.174);
  const openElbowR = v3(0.236, 0.416, 0.174);
  const openPawL = v3(-0.224, 0.472, 0.246);
  const openPawR = v3(0.224, 0.472, 0.246);

  let shoulderL = { ...restShoulderL };
  let shoulderR = { ...restShoulderR };
  let elbowL = { ...restElbowL };
  let elbowR = { ...restElbowR };
  let pawL = { ...restPawL };
  let pawR = { ...restPawR };
  let pawInward = 0;

  let chestShiftY = 0;
  let chestShiftZ = 0;
  let chestSwayX = 0;
  let midSwayX = 0;
  let hugTorsoPitch = 0;
  let hugTorsoRoll = 0;
  let hugHeadRoll = 0;
  let hugHeadPitch = 0;
  let sniff = 0;
  let squash = 0;
  let cheekPuff = 0.12;
  let earL = earReactL;
  let earR = earReactR;

  switch (phase) {
    case 'NOTICE_AFFECTION': {
      shoulderL = lerpVec3(restShoulderL, noticeShoulderL, u);
      shoulderR = lerpVec3(restShoulderR, noticeShoulderR, u);
      elbowL = lerpVec3(restElbowL, noticeElbowL, u);
      elbowR = lerpVec3(restElbowR, noticeElbowR, u);
      pawL = lerpVec3(restPawL, noticePawL, u);
      pawR = lerpVec3(restPawR, noticePawR, u);
      pawInward = 0.28 * u;
      chestShiftY = 0.010 * u;
      chestShiftZ = 0.008 * u;
      hugTorsoPitch = 0.032 * u;
      squash = -0.022 * Math.sin(u * Math.PI);
      hugHeadPitch = 0.045 * u;
      hugHeadRoll = lookYaw * 0.12 * u + 0.045 * u;
      sniff = 0.38 * Math.sin(wiggleTime * 11.0) * u;
      earL += 0.095 * Math.sin(u * Math.PI);
      earR += 0.095 * Math.sin(u * Math.PI);
      break;
    }

    case 'RAISE_FOREPAWS': {
      shoulderL = lerpVec3(noticeShoulderL, raiseMidShoulderL, u);
      shoulderR = lerpVec3(noticeShoulderR, raiseMidShoulderR, u);
      elbowL = lerpVec3(noticeElbowL, raiseMidElbowL, u);
      elbowR = lerpVec3(noticeElbowR, raiseMidElbowR, u);
      pawL = lerpVec3(noticePawL, raiseMidPawL, u);
      pawR = lerpVec3(noticePawR, raiseMidPawR, u);
      pawInward = lerp(0.28, 0.74, u);
      chestShiftY = lerp(0.010, 0.016, u);
      chestShiftZ = lerp(0.008, 0.015, u);
      hugTorsoPitch = lerp(0.032, 0.058, u);
      squash = -0.014 * Math.sin(u * Math.PI);
      hugHeadPitch = lerp(0.045, 0.055, u);
      hugHeadRoll = 0.055 + lookYaw * 0.14;
      sniff = 0.34 * Math.sin(wiggleTime * 10.5);
      cheekPuff = 0.14;
      earL += 0.04 * (1 - u * 0.4);
      earR += 0.04 * (1 - u * 0.4);
      break;
    }

    case 'OPEN_HUG_POSE': {
      const bounce = -0.012 * Math.sin(u * Math.PI);
      shoulderL = lerpVec3(raiseMidShoulderL, openShoulderL, u);
      shoulderR = lerpVec3(raiseMidShoulderR, openShoulderR, u);
      elbowL = lerpVec3(raiseMidElbowL, openElbowL, u);
      elbowR = lerpVec3(raiseMidElbowR, openElbowR, u);
      pawL = lerpVec3(raiseMidPawL, openPawL, u);
      pawR = lerpVec3(raiseMidPawR, openPawR, u);
      pawInward = lerp(0.74, 0.96, u);
      chestShiftY = lerp(0.016, 0.019, u);
      chestShiftZ = lerp(0.015, 0.018, u);
      hugTorsoPitch = lerp(0.058, 0.068, u);
      squash = bounce;
      hugHeadPitch = 0.055;
      hugHeadRoll = 0.065 + lookYaw * 0.15;
      sniff = 0.40 * Math.sin(wiggleTime * 10.0);
      cheekPuff = 0.15;
      earL += 0.045;
      earR += 0.045;
      break;
    }

    case 'AFFECTIONATE_WIGGLE': {
      const wt = wiggleTime + variation * 1.35;
      // Soft, irregular dual-frequency timing with asymmetric L/R offset so arms feel alive
      const waveL = Math.sin(wt * 4.8 + Math.sin(wt * 1.65) * 0.65);
      const waveR = Math.sin(wt * 5.05 + 1.18 + Math.cos(wt * 1.45) * 0.58);
      const liftL = Math.sin(wt * 6.1 + 0.45) * 0.015;
      const liftR = Math.sin(wt * 6.35 + 2.25) * 0.015;
      const fwdL = Math.cos(wt * 4.4) * 0.009;
      const fwdR = Math.cos(wt * 4.65 + 1.35) * 0.009;

      // Occasional gentle squeeze slightly closer together, then warmly open again
      const gatherWave = Math.max(0, Math.sin(wt * 1.55 - 0.35));
      const gatherIn = Math.pow(gatherWave, 2.6) * 0.036;

      // Subtle shoulder roll & tiny upper-body sway (hindquarters remain completely stable)
      const shShiftYL = waveL * 0.006 + liftL * 0.35;
      const shShiftYR = waveR * 0.006 + liftR * 0.35;
      const bodySway = Math.sin(wt * 2.25) * 0.007 + (waveL - waveR) * 0.002;
      chestSwayX = bodySway;
      midSwayX = bodySway * 0.55;
      hugTorsoPitch = 0.062 + 0.012 * Math.sin(wt * 2.4);
      hugTorsoRoll = Math.sin(wt * 2.25) * 0.030 + (waveL - waveR) * 0.010;

      shoulderL = v3(
        openShoulderL.x + bodySway + gatherIn * 0.14,
        openShoulderL.y + shShiftYL,
        openShoulderL.z + fwdL * 0.35
      );
      shoulderR = v3(
        openShoulderR.x + bodySway - gatherIn * 0.14,
        openShoulderR.y + shShiftYR,
        openShoulderR.z + fwdR * 0.35
      );

      elbowL = v3(
        openElbowL.x + bodySway + waveL * 0.011 + gatherIn * 0.45,
        openElbowL.y + liftL * 0.55,
        openElbowL.z + fwdL * 0.55
      );
      elbowR = v3(
        openElbowR.x + bodySway - waveR * 0.011 - gatherIn * 0.45,
        openElbowR.y + liftR * 0.55,
        openElbowR.z + fwdR * 0.55
      );

      pawL = v3(
        openPawL.x + bodySway + waveL * 0.017 + gatherIn,
        openPawL.y + liftL,
        openPawL.z + fwdL + gatherIn * 0.25
      );
      pawR = v3(
        openPawR.x + bodySway - waveR * 0.017 - gatherIn,
        openPawR.y + liftR,
        openPawR.z + fwdR + gatherIn * 0.25
      );

      pawInward = 0.92 + 0.08 * Math.min(1, gatherWave * 1.4);
      chestShiftY = 0.016 + Math.sin(wt * 2.8) * 0.004;
      chestShiftZ = 0.018;
      squash = 0.006 + 0.008 * Math.sin(wt * 2.8);
      hugHeadPitch = 0.05 + 0.020 * Math.sin(wt * 2.4);
      hugHeadRoll = 0.065 * Math.sin(wt * 1.85 + 0.4) + lookYaw * 0.16;
      sniff = 0.48 * Math.sin(wt * 10.5) * (0.65 + 0.35 * Math.sin(wt * 2.7));
      cheekPuff = 0.16;
      earL += 0.05 * Math.sin(wt * 4.4);
      earR += 0.05 * Math.cos(wt * 4.1);
      break;
    }

    case 'HOLD_POSE': {
      const breathe = Math.sin(time * 2.8) * 0.0045;
      shoulderL = v3(openShoulderL.x, openShoulderL.y + breathe * 0.5, openShoulderL.z);
      shoulderR = v3(openShoulderR.x, openShoulderR.y + breathe * 0.5, openShoulderR.z);
      elbowL = v3(openElbowL.x + 0.004, openElbowL.y + breathe * 0.7, openElbowL.z);
      elbowR = v3(openElbowR.x - 0.004, openElbowR.y + breathe * 0.7, openElbowR.z);
      pawL = v3(openPawL.x + 0.004, openPawL.y + breathe, openPawL.z);
      pawR = v3(openPawR.x - 0.004, openPawR.y + breathe, openPawR.z);
      pawInward = 0.90;
      chestShiftY = 0.015 + breathe * 0.6;
      chestShiftZ = 0.016;
      hugTorsoPitch = 0.055;
      squash = 0.006 * Math.sin(time * 2.6);
      hugHeadPitch = 0.045 + 0.012 * Math.sin(time * 2.2);
      hugHeadRoll = 0.06 + lookYaw * 0.16;
      sniff = 0.24 * Math.sin(time * 8.5);
      cheekPuff = 0.15;
      earL += 0.04;
      earR += 0.04;
      break;
    }

    case 'LOWER_FOREPAWS': {
      const endPose =
        targetPetRegion !== 'chestBelly' && targetPetRegion !== 'none'
          ? createPettingPose(time, lookYaw, targetPetRegion)
          : base;
      shoulderL = lerpVec3(openShoulderL, endPose.frontShoulderL, u);
      shoulderR = lerpVec3(openShoulderR, endPose.frontShoulderR, u);
      elbowL = lerpVec3(openElbowL, endPose.frontElbowL, u);
      elbowR = lerpVec3(openElbowR, endPose.frontElbowR, u);
      pawL = lerpVec3(openPawL, endPose.frontPawL, u);
      pawR = lerpVec3(openPawR, endPose.frontPawR, u);
      pawInward = 0.90 * (1 - u);
      chestShiftY = 0.015 * (1 - u);
      chestShiftZ = 0.016 * (1 - u);
      hugTorsoPitch = lerp(0.055, endPose.torsoPitch, u);
      hugHeadPitch = lerp(0.045, endPose.headPitch, u);
      hugHeadRoll = lerp(0.06 + lookYaw * 0.14, endPose.headRoll, u);
      cheekPuff = lerp(0.15, endPose.cheekPuff, u);
      break;
    }

    case 'RETURN_TO_IDLE':
    default: {
      shoulderL = { ...restShoulderL };
      shoulderR = { ...restShoulderR };
      elbowL = { ...restElbowL };
      elbowR = { ...restElbowR };
      pawL = { ...restPawL };
      pawR = { ...restPawR };
      pawInward = 0;
      cheekPuff = lerp(0.12, base.cheekPuff, u);
      break;
    }
  }

  return {
    ...base,
    squash,
    midPos: v3(base.midPos.x + midSwayX, base.midPos.y, base.midPos.z),
    chestPos: v3(base.chestPos.x + chestSwayX, base.chestPos.y + chestShiftY, base.chestPos.z + chestShiftZ),
    headPos: v3(base.headPos.x + chestSwayX * 0.85, base.headPos.y + chestShiftY * 0.85, base.headPos.z + chestShiftZ * 0.65),
    headYaw: lookYaw * 0.82,
    headPitch: hugHeadPitch + lookPitch * 0.72,
    headRoll: hugHeadRoll + lookRoll * 0.7,
    neckYaw: neckYaw * 0.7,
    neckPitch: neckPitch * 0.65,
    torsoYaw: torsoYaw * 0.45,
    torsoPitch: torsoPitch * 0.45 + hugTorsoPitch,
    torsoRoll: torsoRoll * 0.45 + hugTorsoRoll,
    cheekPuff,
    sniffBob: sniff,
    earTwitchL: earL,
    earTwitchR: earR,
    frontShoulderL: shoulderL,
    frontShoulderR: shoulderR,
    frontElbowL: elbowL,
    frontElbowR: elbowR,
    frontPawL: pawL,
    frontPawR: pawR,
    frontPawInward: pawInward,
  };
}

export const TURN_STEP_ARC_RAD = 0.58;

function rotateXZ(p: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return {
    x: p.x * c + p.z * s,
    y: p.y,
    z: -p.x * s + p.z * c,
  };
}

/**
 * Applies alternating stepped foot lifts with world-pinned stance feet during
 * stationary/in-place body turns so paws plant, support weight transfer, lift,
 * and step cleanly without skating across the floor.
 */
export function applySteppedTurnPose(
  base: HamsterPose,
  turnStepPhase: number,
  turnDir: number,
  turnActivity: number
): HamsterPose {
  const amp = clamp(turnActivity, 0, 1);
  if (amp <= 0.02) return base;

  const isQuad = base.upright < 0.55;
  const dir = turnDir >= 0 ? 1 : -1;
  const twoPi = Math.PI * 2;
  const cycle = ((turnStepPhase % twoPi) + twoPi) % twoPi;
  const isLeftSwing = cycle < Math.PI;
  const u = isLeftSwing ? cycle / Math.PI : (cycle - Math.PI) / Math.PI;

  // Stance paw counter-rotates at exact negative body rotation so world position stays pinned;
  // Swing paw lifts and arcs smoothly forward from (-0.5 -> +0.5) * stepArc so step transitions are continuous.
  const thetaStance = dir * TURN_STEP_ARC_RAD * (0.5 - u) * amp;
  const thetaSwing = dir * TURN_STEP_ARC_RAD * (-0.5 + smoothstep01(u)) * amp;

  const swingBell = Math.sin(Math.PI * u);
  const liftAmt = (isQuad ? 0.052 : 0.064) * amp * swingBell;
  const clearOut = 0.014 * amp * swingBell;
  const weightDir = isLeftSwing ? 1 : -1; // shift weight toward planted foot
  const swayX = weightDir * (isQuad ? 0.011 : 0.016) * amp * swingBell;
  const bobY = (isQuad ? 0.008 : 0.012) * amp * swingBell;
  const rollShift = weightDir * 0.030 * amp * swingBell;

  const thetaBL = isLeftSwing ? thetaSwing : thetaStance;
  const thetaBR = isLeftSwing ? thetaStance : thetaSwing;
  const liftBL = isLeftSwing ? liftAmt : 0;
  const liftBR = isLeftSwing ? 0 : liftAmt;

  const rotHindL = rotateXZ(base.hindPawL, thetaBL);
  const rotHindR = rotateXZ(base.hindPawR, thetaBR);
  const minPawY = isQuad ? 0.018 : 0.022;

  const hindPawL: Vec3 = {
    x: rotHindL.x - (isLeftSwing ? clearOut : 0),
    y: Math.max(minPawY, rotHindL.y + liftBL),
    z: rotHindL.z,
  };
  const hindPawR: Vec3 = {
    x: rotHindR.x + (isLeftSwing ? 0 : clearOut),
    y: Math.max(minPawY, rotHindR.y + liftBR),
    z: rotHindR.z,
  };

  if (isQuad) {
    // Quadruped pivot: diagonal pairs alternate (FL + BR swing while FR + BL stay world-pinned, then swap)
    const thetaFL = isLeftSwing ? thetaSwing : thetaStance;
    const thetaFR = isLeftSwing ? thetaStance : thetaSwing;
    const liftFL = isLeftSwing ? liftAmt : 0;
    const liftFR = isLeftSwing ? 0 : liftAmt;

    const rotFL = rotateXZ(base.frontPawL, thetaFL);
    const rotFR = rotateXZ(base.frontPawR, thetaFR);
    const rotElbowL = rotateXZ(base.frontElbowL, thetaFL * 0.62);
    const rotElbowR = rotateXZ(base.frontElbowR, thetaFR * 0.62);
    const rotShoulderL = rotateXZ(base.frontShoulderL, thetaFL * 0.25);
    const rotShoulderR = rotateXZ(base.frontShoulderR, thetaFR * 0.25);

    return {
      ...base,
      rumpPos: { ...base.rumpPos, x: base.rumpPos.x - swayX * 0.55, y: base.rumpPos.y + bobY * 0.7 },
      midPos: { ...base.midPos, x: base.midPos.x + swayX * 0.45, y: base.midPos.y + bobY },
      chestPos: { ...base.chestPos, x: base.chestPos.x + swayX * 0.9, y: base.chestPos.y + bobY * 0.65 },
      headPos: { ...base.headPos, x: base.headPos.x + swayX * 0.55, y: base.headPos.y + bobY * 0.45 },
      torsoRoll: base.torsoRoll + rollShift * 0.75,
      hindHipL: { ...base.hindHipL, x: base.hindHipL.x - swayX * 0.35, y: base.hindHipL.y + bobY * 0.35 },
      hindHipR: { ...base.hindHipR, x: base.hindHipR.x - swayX * 0.35, y: base.hindHipR.y + bobY * 0.35 },
      frontShoulderL: {
        x: rotShoulderL.x + swayX * 0.35,
        y: rotShoulderL.y + liftFL * 0.20,
        z: rotShoulderL.z,
      },
      frontShoulderR: {
        x: rotShoulderR.x + swayX * 0.35,
        y: rotShoulderR.y + liftFR * 0.20,
        z: rotShoulderR.z,
      },
      frontElbowL: {
        x: rotElbowL.x - (isLeftSwing ? clearOut * 0.55 : 0) + swayX * 0.2,
        y: Math.max(0.036, rotElbowL.y + liftFL * 0.58),
        z: rotElbowL.z,
      },
      frontElbowR: {
        x: rotElbowR.x + (isLeftSwing ? 0 : clearOut * 0.55) + swayX * 0.2,
        y: Math.max(0.036, rotElbowR.y + liftFR * 0.58),
        z: rotElbowR.z,
      },
      frontPawL: {
        x: rotFL.x - (isLeftSwing ? clearOut : 0),
        y: Math.max(0.018, rotFL.y + liftFL),
        z: rotFL.z,
      },
      frontPawR: {
        x: rotFR.x + (isLeftSwing ? 0 : clearOut),
        y: Math.max(0.018, rotFR.y + liftFR),
        z: rotFR.z,
      },
      hindPawL,
      hindPawR,
    };
  }

  // Upright pivot: subtle weight shift over planted leg, gentle hip/torso counter-balance, crisp hind foot steps
  return {
    ...base,
    rumpPos: { ...base.rumpPos, x: base.rumpPos.x + swayX, y: base.rumpPos.y + bobY * 0.7 },
    midPos: { ...base.midPos, x: base.midPos.x + swayX * 0.78, y: base.midPos.y + bobY },
    chestPos: { ...base.chestPos, x: base.chestPos.x + swayX * 0.55, y: base.chestPos.y + bobY * 0.75 },
    bellyPos: { ...base.bellyPos, x: base.bellyPos.x + swayX * 0.7, y: base.bellyPos.y + bobY * 0.45 },
    headPos: { ...base.headPos, x: base.headPos.x + swayX * 0.35, y: base.headPos.y + bobY * 0.55 },
    torsoRoll: base.torsoRoll + rollShift,
    hindHipL: { ...base.hindHipL, x: base.hindHipL.x + swayX * 0.45, y: base.hindHipL.y + bobY * 0.35 },
    hindHipR: { ...base.hindHipR, x: base.hindHipR.x + swayX * 0.45, y: base.hindHipR.y + bobY * 0.35 },
    frontPawL: {
      ...base.frontPawL,
      x: base.frontPawL.x + swayX * 0.45,
      y: base.frontPawL.y + bobY * 0.65,
      z: base.frontPawL.z + (isLeftSwing ? -0.008 : 0.008) * swingBell * amp,
    },
    frontPawR: {
      ...base.frontPawR,
      x: base.frontPawR.x + swayX * 0.45,
      y: base.frontPawR.y + bobY * 0.65,
      z: base.frontPawR.z + (isLeftSwing ? 0.008 : -0.008) * swingBell * amp,
    },
    hindPawL,
    hindPawR,
  };
}

/**
 * Cozy Study Buddy posture: upright seated companion reading a miniature open book
 * with gentle line-scanning head motion, paw page-turn tap, and periodic glances at a tiny desk clock.
 */
export function createStudyPose(
  timeSec: number,
  clockGlanceFactor: number,
  pageTurnProgress: number
): HamsterPose {
  const base = createUprightPose();
  const glance = clamp(clockGlanceFactor, 0, 1);
  const flipSin = pageTurnProgress > 0 && pageTurnProgress < 1 ? Math.sin(pageTurnProgress * Math.PI) : 0;
  const lineScan = Math.sin(timeSec * 1.15);
  const nod = Math.sin(timeSec * 2.4) * 0.014;

  const readYaw = lineScan * 0.095;
  const readPitch = -0.175 + nod;
  const clockYaw = -0.36;
  const clockPitch = -0.05;

  return {
    ...base,
    squash: 0.014 + 0.005 * Math.sin(timeSec * 2.2),
    headYaw: lerp(readYaw, clockYaw, glance),
    headPitch: lerp(readPitch, clockPitch, glance),
    headRoll: lerp(lineScan * 0.04, -0.07, glance),
    neckYaw: lerp(readYaw * 0.35, -0.11, glance),
    neckPitch: lerp(-0.04, 0, glance),
    torsoPitch: lerp(0.055, 0.01, glance),
    eyeOpen: 0.94,
    eyeClose: 0.06,
    eyeGazeX: lerp(lineScan * 0.08, -0.19, glance),
    eyeGazeY: lerp(-0.14, -0.03, glance),
    earTwitchL: 0.04 * Math.sin(timeSec * 2.7) + glance * 0.07,
    earTwitchR: 0.04 * Math.cos(timeSec * 2.3),
    frontElbowL: v3(-0.146, 0.312, 0.168),
    frontElbowR: v3(0.146, 0.312 + flipSin * 0.025, 0.168),
    frontPawL: v3(-0.088, 0.256, 0.232),
    frontPawR: v3(0.088 - flipSin * 0.042, 0.256 + flipSin * 0.055, 0.232 + flipSin * 0.015),
    frontPawInward: 0.18,
  };
}

/**
 * Gentle forelimb stretch pose used on focus completion / wake-up / break transition.
 */
export function createStretchPose(progress01: number, timeSec: number): HamsterPose {
  const base = createUprightPose();
  const u = smoothstep01(progress01);
  const arc = Math.sin(u * Math.PI);
  const wiggle = Math.sin(timeSec * 7.5) * 0.008 * arc;

  return {
    ...base,
    squash: -0.048 * arc,
    chestPos: v3(base.chestPos.x, base.chestPos.y + 0.018 * arc, base.chestPos.z + 0.016 * arc),
    headPos: v3(base.headPos.x, base.headPos.y + 0.022 * arc, base.headPos.z + 0.012 * arc),
    headPitch: 0.12 * arc,
    headRoll: 0.06 * Math.sin(u * Math.PI * 2),
    torsoPitch: -0.06 * arc,
    eyeOpen: lerp(0.95, 0.22, arc),
    eyeClose: lerp(0.05, 0.78, arc),
    happyEyes: 0.38 * arc,
    earTwitchL: 0.10 * arc,
    earTwitchR: 0.10 * arc,
    frontShoulderL: v3(-0.168, 0.402 + 0.022 * arc, 0.112),
    frontShoulderR: v3(0.168, 0.402 + 0.022 * arc, 0.112),
    frontElbowL: v3(-0.175, 0.395 + 0.052 * arc, 0.165),
    frontElbowR: v3(0.175, 0.395 + 0.052 * arc, 0.165),
    frontPawL: v3(-0.132 + wiggle, 0.34 + 0.135 * arc, 0.225 + 0.02 * arc),
    frontPawR: v3(0.132 - wiggle, 0.34 + 0.135 * arc, 0.225 + 0.02 * arc),
    frontPawInward: 0.42 * arc,
  };
}

export function createKickPose(params: {
  phase: 'PREPARE' | 'WINDUP' | 'STRIKE' | 'FOLLOW_THROUGH' | 'RECOVER';
  progress: number;
  kickSide: -1 | 1;
  lookYaw: number;
  lookPitch: number;
  lookRoll: number;
  neckYaw: number;
  neckPitch: number;
  earReactL: number;
  earReactR: number;
}): HamsterPose {
  const base = createUprightPose();
  const s = params.kickSide;
  const sup = (-s) as -1 | 1;
  const u = clamp(params.progress, 0, 1);

  let weightShift = 0;
  let squash = 0;
  let torsoYaw = 0;
  let torsoPitch = 0;
  let torsoRoll = 0;
  let armSpread = 0;
  let kickHipForward = 0;
  let kickPaw: Vec3 = v3(s * 0.145, 0.022, 0.175);

  if (params.phase === 'PREPARE') {
    const e = smoothstep01(u);
    weightShift = sup * 0.024 * e;
    squash = 0.026 * e;
    torsoRoll = sup * 0.05 * e;
    armSpread = 0.35 * e;
  } else if (params.phase === 'WINDUP') {
    const e = smoothstep01(u);
    weightShift = sup * lerp(0.024, 0.052, e);
    squash = lerp(0.026, 0.044, e);
    torsoYaw = s * 0.24 * e;
    torsoPitch = -0.09 * e;
    torsoRoll = sup * lerp(0.05, 0.11, e);
    armSpread = lerp(0.35, 1.0, e);
    kickPaw = v3(
      s * lerp(0.145, 0.165, e),
      lerp(0.022, 0.145, e),
      lerp(0.175, -0.095, e)
    );
  } else if (params.phase === 'STRIKE') {
    const whip = Math.pow(u, 1.55);
    weightShift = sup * lerp(0.052, 0.058, whip);
    squash = lerp(0.044, -0.022, whip);
    torsoYaw = lerp(s * 0.24, -s * 0.18, whip);
    torsoPitch = lerp(-0.09, 0.14, whip);
    torsoRoll = sup * lerp(0.11, 0.15, whip);
    armSpread = lerp(1.0, 1.15, whip);
    kickHipForward = 0.042 * whip;
    kickPaw = v3(
      s * lerp(0.165, 0.085, whip),
      lerp(0.145, 0.095, whip),
      lerp(-0.095, 0.295, whip)
    );
  } else if (params.phase === 'FOLLOW_THROUGH') {
    if (u < 0.55) {
      const f = smoothstep01(u / 0.55);
      weightShift = sup * lerp(0.058, 0.048, f);
      squash = lerp(-0.022, -0.036, f);
      torsoYaw = -s * lerp(0.18, 0.22, f);
      torsoPitch = lerp(0.14, -0.05, f);
      torsoRoll = sup * lerp(0.15, 0.12, f);
      armSpread = lerp(1.15, 0.95, f);
      kickHipForward = lerp(0.042, 0.032, f);
      kickPaw = v3(
        s * lerp(0.085, 0.035, f),
        lerp(0.095, 0.195, f),
        lerp(0.295, 0.305, f)
      );
    } else {
      const r = smoothstep01((u - 0.55) / 0.45);
      weightShift = sup * lerp(0.048, 0.026, r);
      squash = lerp(-0.036, 0.014, r);
      torsoYaw = -s * lerp(0.22, 0.06, r);
      torsoPitch = lerp(-0.05, 0.02, r);
      torsoRoll = sup * lerp(0.12, 0.05, r);
      armSpread = lerp(0.95, 0.45, r);
      kickHipForward = lerp(0.032, 0.012, r);
      kickPaw = v3(
        s * lerp(0.035, 0.125, r),
        lerp(0.195, 0.085, r),
        lerp(0.305, 0.220, r)
      );
    }
  } else {
    const e = smoothstep01(u);
    weightShift = sup * lerp(0.026, 0, e);
    squash = lerp(0.014, 0, e);
    torsoYaw = -s * lerp(0.06, 0, e);
    torsoPitch = lerp(0.02, 0, e);
    torsoRoll = sup * lerp(0.05, 0, e);
    armSpread = lerp(0.45, 0, e);
    kickHipForward = lerp(0.012, 0, e);
    kickPaw = v3(
      s * lerp(0.125, 0.145, e),
      lerp(0.085, 0.022, e),
      lerp(0.220, 0.175, e)
    );
  }

  // Keep planted support foot anchored cleanly on floor (y = 0.022)
  const supportPaw = v3(sup * 0.145, 0.022, 0.175);
  const hindPawL = s < 0 ? kickPaw : supportPaw;
  const hindPawR = s > 0 ? kickPaw : supportPaw;

  const hipShiftX = weightShift * 0.45;
  const hindHipL = v3(
    base.hindHipL.x + hipShiftX,
    base.hindHipL.y,
    base.hindHipL.z + (s < 0 ? kickHipForward : 0)
  );
  const hindHipR = v3(
    base.hindHipR.x + hipShiftX,
    base.hindHipR.y,
    base.hindHipR.z + (s > 0 ? kickHipForward : 0)
  );

  // Athletic counterbalance for front paws
  const armCounterZ = torsoYaw * 0.12;
  const frontPawL = v3(
    base.frontPawL.x - 0.048 * armSpread + weightShift * 0.4,
    base.frontPawL.y + 0.055 * armSpread,
    base.frontPawL.z + 0.022 * armSpread - armCounterZ
  );
  const frontPawR = v3(
    base.frontPawR.x + 0.048 * armSpread + weightShift * 0.4,
    base.frontPawR.y + 0.055 * armSpread,
    base.frontPawR.z + 0.022 * armSpread + armCounterZ
  );

  return {
    ...base,
    squash,
    rumpPos: v3(base.rumpPos.x + weightShift, base.rumpPos.y - Math.max(0, squash) * 0.16, base.rumpPos.z),
    midPos: v3(base.midPos.x + weightShift * 0.85, base.midPos.y - Math.max(0, squash) * 0.14, base.midPos.z),
    chestPos: v3(base.chestPos.x + weightShift * 0.55, base.chestPos.y - Math.max(0, squash) * 0.10, base.chestPos.z),
    bellyPos: v3(base.bellyPos.x + weightShift * 0.72, base.bellyPos.y - Math.max(0, squash) * 0.12, base.bellyPos.z),
    headPos: v3(base.headPos.x + weightShift * 0.35, base.headPos.y - Math.max(0, squash) * 0.08, base.headPos.z),
    torsoYaw,
    torsoPitch,
    torsoRoll,
    headYaw: params.lookYaw * 0.78,
    headPitch: params.lookPitch * 0.78,
    headRoll: params.lookRoll * 0.65,
    neckYaw: params.neckYaw * 0.75,
    neckPitch: params.neckPitch * 0.75,
    earTwitchL: 0.09 * armSpread + params.earReactL,
    earTwitchR: 0.09 * armSpread + params.earReactR,
    frontElbowL: v3(
      base.frontElbowL.x - 0.024 * armSpread + weightShift * 0.4,
      base.frontElbowL.y + 0.025 * armSpread,
      base.frontElbowL.z
    ),
    frontElbowR: v3(
      base.frontElbowR.x + 0.024 * armSpread + weightShift * 0.4,
      base.frontElbowR.y + 0.025 * armSpread,
      base.frontElbowR.z
    ),
    frontPawL,
    frontPawR,
    hindHipL,
    hindHipR,
    hindPawL,
    hindPawR,
  };
}



