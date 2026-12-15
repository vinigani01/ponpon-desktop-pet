import { PONPON_CONFIG } from '../config';
import { computeSeedTargetRelative } from '../behaviour/feeding';
import { clamp, lerp, normalizeAngle } from './transitions';
import type { BallSessionPhase, FeedingPhase, HamsterState, HugAffectionPhase, SeedEntity } from '../types';
import type { ZoomiesPhase, ZoomiesRecoveryStep } from '../behaviour/zoomies';

export type BlinkKind = 'normal' | 'slowSleepy' | 'double' | 'affectionate' | 'startle';
export type EmotionMood = 'calm' | 'curious' | 'relaxed' | 'petted' | 'affectionate' | 'startled' | 'sleepy' | 'sleeping';
export type AttentionKind = 'none' | 'cursor' | 'seed' | 'ball' | 'autonomous';
export type AttentionStage =
  | 'IDLE'
  | 'NOTICE_TARGET'
  | 'EYE_TRACK'
  | 'HEAD_TRACK'
  | 'NECK_ADJUST'
  | 'OPTIONAL_BODY_REORIENT'
  | 'RETURN_TO_RELAXED_POSE';

export interface EyeUpdateInput {
  dt: number;
  state: HamsterState;
  stateTime: number;
  totalTime: number;
  petX: number;
  petY: number;
  petYaw: number;
  petScale: number;
  headPosY: number;
  headPosZ: number;
  cursorX: number;
  cursorY: number;
  cursorInsidePet: boolean;
  cursorIdleSec: number;
  activeSeed: SeedEntity | null;
  seedHandoverProgress: number;
  feedingPhase?: FeedingPhase;
  feedingPhaseTime?: number;
  ballX: number;
  ballY: number;
  ballZ?: number;
  ballActive?: boolean;
  ballSessionPhase?: BallSessionPhase;
  ballPhaseTime?: number;
  kickBallPhase?: import('../types').KickBallPhase;
  kickBallPhaseTime?: number;
  sleepInactivitySec: number;
  hugPhase?: HugAffectionPhase;
  hugPhaseTime?: number;
  hugActiveRubbing?: boolean;
  zoomiesPhase?: ZoomiesPhase;
  zoomiesHeadYaw?: number;
  zoomiesRecoveryStep?: ZoomiesRecoveryStep;
  focusQuietMode?: boolean;
  firstArrivalCurious?: boolean;
  dragVx?: number;
  rng?: () => number;
}

export interface EyeControlOutput {
  eyeGazeX: number;
  eyeGazeY: number;
  eyeOpen: number;
  eyeClose: number;
  happyEyes: number;
  headYawOffset: number;
  headPitchOffset: number;
  headRollOffset: number;
  neckYaw: number;
  neckPitch: number;
  torsoYaw: number;
  torsoPitch: number;
  torsoRoll: number;
  earReactL: number;
  earReactR: number;
  bodyAttentionYaw: number; // Always 0: stationary root must never slide; use requestedBodyTurnYaw for stepped turns
  requestedBodyTurnYaw: number | null;
  targetAzimuth: number;
  attentionStage: AttentionStage;
  mood: EmotionMood;
  attention: AttentionKind;
}

interface BlinkSchedule {
  active: boolean;
  kind: BlinkKind;
  elapsed: number;
  closeDur: number;
  holdDur: number;
  openDur: number;
  pendingDouble: boolean;
  doubleGap: number;
  nextTimer: number;
}

export class EyeBehaviorController {
  private gazeX = 0;
  private gazeY = 0;
  private headYaw = 0;
  private headPitch = 0;
  private headRoll = 0;
  private neckYaw = 0;
  private neckPitch = 0;
  private torsoYaw = 0;
  private torsoPitch = 0;
  private torsoRoll = 0;
  private eyeOpenness = 1.0;
  private happyFactor = 0.0;

  // Filtered target tracking (deadzone + velocity-damped smoothing to prevent rapid cursor jitter)
  private stableCursorX = 0;
  private stableCursorY = 0;
  private hasStableCursor = false;
  private cursorNoticeSec = 0;
  private earPerkPulse = 0;
  private prevAttention: AttentionKind = 'none';

  // Natural non-robotic attention rhythm (micro-exploration, pauses, brief look-away & return)
  private exploreX = 0;
  private exploreY = 0;
  private exploreRoll = 0;
  private exploreTimer = 1.2;
  private watchFocusSec = 0;
  private lookAwayTimer = 0;
  private lookAwayCooldown = 2.5;
  private lookAwayDirX = 0.14;
  private lookAwayDirY = -0.04;

  // Hysteresis for optional full-body stepped reorientation
  private offAxisDwellSec = 0;
  private reorientCooldownSec = 0;
  private seedSideMode: -1 | 0 | 1 = 0;
  private seedSpinSide: -1 | 1 = 1;
  private seedTurnActive = false;
  private attentionStage: AttentionStage = 'IDLE';

  // Autonomous subtle ambient glance
  private ambientTargetX = 0;
  private ambientTargetY = 0;
  private ambientTimer = 2.4;

  // Startle impulse timer (wide eyes briefly then reflex blink)
  private startleTimer = 0;

  private blink: BlinkSchedule = {
    active: false,
    kind: 'normal',
    elapsed: 0,
    closeDur: 0.065,
    holdDur: 0.025,
    openDur: 0.115,
    pendingDouble: false,
    doubleGap: 0,
    nextTimer: 3.1,
  };

  public triggerBlink(kind: BlinkKind, rng: () => number = Math.random): void {
    this.blink.active = true;
    this.blink.kind = kind;
    this.blink.elapsed = 0;
    this.blink.pendingDouble = false;
    this.blink.doubleGap = 0;

    switch (kind) {
      case 'slowSleepy':
        this.blink.closeDur = 0.17;
        this.blink.holdDur = 0.14;
        this.blink.openDur = 0.25;
        break;
      case 'affectionate':
        this.blink.closeDur = 0.14;
        this.blink.holdDur = 0.10;
        this.blink.openDur = 0.20;
        break;
      case 'startle':
        this.blink.closeDur = 0.055;
        this.blink.holdDur = 0.025;
        this.blink.openDur = 0.105;
        break;
      case 'double':
        this.blink.closeDur = 0.06;
        this.blink.holdDur = 0.02;
        this.blink.openDur = 0.095;
        this.blink.pendingDouble = true;
        this.blink.doubleGap = 0.09;
        break;
      case 'normal':
      default:
        this.blink.closeDur = 0.06 + rng() * 0.015;
        this.blink.holdDur = 0.02 + rng() * 0.015;
        this.blink.openDur = 0.105 + rng() * 0.025;
        break;
    }
  }

  public triggerStartle(): void {
    this.startleTimer = 0.28;
    this.blink.active = false;
    this.blink.pendingDouble = false;
  }

  public resetReorientDwell(): void {
    this.offAxisDwellSec = 0;
    this.reorientCooldownSec = 2.0;
  }

  public triggerCuriousPerk(): void {
    this.earPerkPulse = Math.max(this.earPerkPulse, 0.85);
  }

  private evaluateBlinkClosure(dt: number, mood: EmotionMood, rng: () => number): number {
    if (mood === 'sleeping') {
      this.blink.active = false;
      this.blink.pendingDouble = false;
      return 0;
    }

    if (this.startleTimer > 0) {
      const prev = this.startleTimer;
      this.startleTimer = Math.max(0, this.startleTimer - dt);
      if (prev > 0.12 && this.startleTimer <= 0.12) {
        this.triggerBlink('startle', rng);
      }
    }

    if (!this.blink.active) {
      if (this.blink.doubleGap > 0) {
        this.blink.doubleGap -= dt;
        if (this.blink.doubleGap <= 0) {
          this.triggerBlink('normal', rng);
        }
        return 0;
      }

      this.blink.nextTimer -= dt;
      if (this.blink.nextTimer <= 0) {
        if (mood === 'sleepy') {
          this.triggerBlink('slowSleepy', rng);
          this.blink.nextTimer = 1.6 + rng() * 1.9;
        } else if (mood === 'petted' || mood === 'affectionate') {
          this.triggerBlink('affectionate', rng);
          this.blink.nextTimer = 1.9 + rng() * 2.2;
        } else if (mood === 'relaxed') {
          this.triggerBlink(rng() < 0.22 ? 'double' : 'normal', rng);
          this.blink.nextTimer = 3.4 + rng() * 3.4;
        } else {
          this.triggerBlink(rng() < 0.14 ? 'double' : 'normal', rng);
          this.blink.nextTimer = 2.6 + rng() * 3.8;
        }
      }
      return 0;
    }

    this.blink.elapsed += dt;
    const { closeDur, holdDur, openDur } = this.blink;
    const total = closeDur + holdDur + openDur;

    if (this.blink.elapsed >= total) {
      this.blink.active = false;
      if (this.blink.pendingDouble) {
        this.blink.pendingDouble = false;
        this.blink.doubleGap = 0.085;
      }
      return 0;
    }

    if (this.blink.elapsed < closeDur) {
      const u = this.blink.elapsed / closeDur;
      return u * u * (3 - 2 * u);
    }
    if (this.blink.elapsed < closeDur + holdDur) {
      return 1;
    }
    const u = (this.blink.elapsed - closeDur - holdDur) / openDur;
    const easeOut = 1 - Math.pow(1 - u, 2.2);
    return 1 - easeOut;
  }

  public update(input: EyeUpdateInput): EyeControlOutput {
    const rng = input.rng ?? Math.random;
    const { dt, state, stateTime, totalTime } = input;
    const unitPx = Math.max(24, PONPON_CONFIG.BASE_PET_HEIGHT_PX * input.petScale);
    this.reorientCooldownSec = Math.max(0, this.reorientCooldownSec - dt);
    this.earPerkPulse = Math.max(0, this.earPerkPulse - dt * 2.4);

    // 1. Determine emotional state & eyelid mood
    const sleepRatio = clamp(
      (input.sleepInactivitySec - PONPON_CONFIG.SLEEP_INACTIVITY_SEC * 0.62) /
        (PONPON_CONFIG.SLEEP_INACTIVITY_SEC * 0.38),
      0,
      1
    );

    let mood: EmotionMood = 'calm';
    const isHugging = Boolean(
      input.hugPhase && input.hugPhase !== 'NONE' && input.hugPhase !== 'RETURN_TO_IDLE'
    );
    if (state === 'sleep') {
      mood = 'sleeping';
    } else if (state === 'pet' && isHugging) {
      mood = 'affectionate';
    } else if (state === 'pet') {
      mood = 'petted';
    } else if (state === 'flinch' || this.startleTimer > 0) {
      mood = 'startled';
    } else if (state === 'pickup') {
      mood = stateTime < 0.28 ? 'startled' : 'curious';
    } else if (state === 'drag') {
      mood = 'curious';
    } else if (state === 'fall') {
      mood = 'startled';
    } else if (state === 'wake') {
      mood = stateTime < 0.45 ? 'sleepy' : 'calm';
    } else if (input.feedingPhase === 'FINISHING' || input.feedingPhase === 'SATISFIED') {
      mood = 'relaxed';
    } else if (
      input.feedingPhase &&
      ['NOTICING', 'APPROACHING', 'INSPECTING', 'PICKING_UP', 'HOLDING'].includes(input.feedingPhase)
    ) {
      mood = 'curious';
    } else if (input.feedingPhase === 'EATING') {
      mood = 'calm';
    } else if (state === 'zoomies') {
      if (input.zoomiesPhase === 'decelerating' || input.zoomiesPhase === 'recovering') {
        mood = input.zoomiesRecoveryStep === 'steady' ? 'calm' : 'relaxed';
      } else {
        mood = 'curious';
      }
    } else if (sleepRatio > 0.12 && ['idle', 'sniff', 'lookAround', 'groom'].includes(state)) {
      mood = 'sleepy';
    } else if (
      state === 'sniff' ||
      state === 'lookAround' ||
      state === 'greet' ||
      state === 'playBall' ||
      state === 'kickBall' ||
      (input.kickBallPhase && input.kickBallPhase !== 'IDLE') ||
      (input.ballActive &&
        input.ballSessionPhase &&
        ['BALL_ENTERING', 'NOTICE_BALL', 'INSPECT_BALL', 'PLAYING', 'FINAL_PUSH', 'BALL_EXITING'].includes(
          input.ballSessionPhase
        )) ||
      Boolean(input.activeSeed && input.activeSeed.state !== 'eating') ||
      (input.cursorIdleSec < 2.2 && !input.cursorInsidePet) ||
      Boolean(input.firstArrivalCurious && state === 'idle')
    ) {
      mood = 'curious';
    } else if (state === 'idle' && stateTime > 1.8) {
      mood = 'relaxed';
    }

    // 2. Stabilize cursor target (deadzone + velocity-damped filter eliminates jitter during rapid sweeps)
    let cursorDeltaPx = 0;
    if (!this.hasStableCursor) {
      this.stableCursorX = input.cursorX;
      this.stableCursorY = input.cursorY;
      this.hasStableCursor = true;
    } else {
      cursorDeltaPx = Math.hypot(input.cursorX - this.stableCursorX, input.cursorY - this.stableCursorY);
      if (cursorDeltaPx > 4.0 * input.petScale) {
        // Slightly firmer damping on very fast sweeps so head/eyes track smoothly without erratic snap
        const speedNorm = clamp(cursorDeltaPx / (220 * input.petScale), 0, 1);
        const filterRate = lerp(14.0, 9.2, speedNorm);
        const s = 1 - Math.exp(-filterRate * dt);
        this.stableCursorX = lerp(this.stableCursorX, input.cursorX, s);
        this.stableCursorY = lerp(this.stableCursorY, input.cursorY, s);
      }
    }

    // 3. Natural non-robotic exploratory offsets & brief look-away cadence
    this.exploreTimer -= dt;
    if (this.exploreTimer <= 0) {
      this.exploreTimer = 1.15 + rng() * 1.1;
      this.exploreX = (rng() - 0.5) * 0.042;
      this.exploreY = (rng() - 0.5) * 0.030;
      this.exploreRoll = (rng() - 0.5) * 0.055;
    }

    // 4. Compute hierarchical targets: Eyes -> Head -> Neck -> Upper Torso -> Optional Body Reorient
    let attention: AttentionKind = 'none';
    let targetGazeX = 0;
    let targetGazeY = 0;
    let targetHeadYaw = 0;
    let targetHeadPitch = 0;
    let targetHeadRoll = 0;
    let targetNeckYaw = 0;
    let targetNeckPitch = 0;
    let targetTorsoYaw = 0;
    let targetTorsoPitch = 0;
    let targetTorsoRoll = 0;
    let rawTargetAzimuth = 0;
    let requestedBodyTurnYaw: number | null = null;

    // Exact match with fragment.glsl rot2(-uPetYaw) projection (world -> pet root local)
    const projectTargetAngles = (sx: number, sy: number, assumedWorldZ: number) => {
      const wx = (sx - input.petX) / unitPx;
      const wy = (input.petY - sy) / unitPx;
      const wz = assumedWorldZ;

      const c = Math.cos(input.petYaw);
      const s = Math.sin(input.petYaw);
      const lx = wx * c - wz * s;
      const lz = wx * s + wz * c;

      const relX = lx;
      const relY = wy - input.headPosY;
      const relZ = lz - input.headPosZ * 0.4 + 0.24;

      const az = Math.atan2(relX, relZ); // full -PI .. +PI
      const el = Math.atan2(relY, Math.max(0.28, Math.hypot(relX, relZ)));
      return { az, el };
    };

    const applyHierarchy = (
      az: number,
      el: number,
      options: {
        gazeGain: number;
        headGain: number;
        neckGain: number;
        torsoGain: number;
        rollGain: number;
        allowTorso: boolean;
        applyExploratory: boolean;
      }
    ) => {
      rawTargetAzimuth = az;
      const absAz = Math.abs(az);

      // Continuous comfortable roll-off when target goes far behind Ponpon (never twist neck unnaturally 180 deg)
      const effectiveAz =
        absAz <= 1.25
          ? az
          : Math.sign(az) * lerp(1.25, 0.72, clamp((absAz - 1.25) / 1.65, 0, 1));
      const absEff = Math.abs(effectiveAz);
      const signEff = effectiveAz >= 0 ? 1 : -1;

      const expX = options.applyExploratory ? this.exploreX : 0;
      const expY = options.applyExploratory ? this.exploreY : 0;
      const expR = options.applyExploratory ? this.exploreRoll : 0;

      // Tier 1: Eyes track immediately across full cone, staying natural & non-extreme
      targetGazeX = clamp(effectiveAz * 0.34 * options.gazeGain + expX, -0.24, 0.24);
      targetGazeY = clamp(el * 0.36 * options.gazeGain + expY, -0.18, 0.18);

      // Tier 2: Head follows after small eye-only central band (~3.2 deg)
      const headExcess = Math.max(0, absEff - 0.055);
      targetHeadYaw = clamp(signEff * headExcess * 0.56 * options.headGain + expX * 0.45, -0.44, 0.44);
      targetHeadPitch = clamp(el * 0.44 * options.headGain + expY * 0.4, -0.22, 0.24);
      targetHeadRoll = clamp(targetHeadYaw * 0.16 * options.rollGain + expR, -0.14, 0.14);

      // Tier 3: Neck bends subtly to support head beyond ~11.5 deg
      const neckExcess = Math.max(0, absEff - 0.20);
      targetNeckYaw = clamp(signEff * neckExcess * 0.27 * options.neckGain, -0.16, 0.16);
      const elNeckExcess = Math.sign(el) * Math.max(0, Math.abs(el) - 0.08);
      targetNeckPitch = clamp(elNeckExcess * 0.18 * options.neckGain, -0.09, 0.09);

      // Tier 4: Upper torso rotates mildly ONLY outside comfortable head+neck range (> ~30 deg)
      if (options.allowTorso) {
        const torsoExcess = Math.max(0, absEff - 0.52);
        targetTorsoYaw = clamp(signEff * torsoExcess * 0.36 * options.torsoGain, -0.22, 0.22);
        const elTorsoExcess = Math.sign(el) * Math.max(0, Math.abs(el) - 0.18);
        targetTorsoPitch = clamp(elTorsoExcess * 0.16 * options.torsoGain, -0.08, 0.09);
        targetTorsoRoll = clamp(targetTorsoYaw * 0.12, -0.04, 0.04);
      }

      // Classify current least-effort hierarchical stage
      if (absAz > 1.32 && this.offAxisDwellSec > 0.55) {
        this.attentionStage = 'OPTIONAL_BODY_REORIENT';
      } else if (options.allowTorso && Math.abs(targetTorsoYaw) > 0.025) {
        this.attentionStage = 'NECK_ADJUST';
      } else if (Math.abs(targetNeckYaw) > 0.02) {
        this.attentionStage = 'NECK_ADJUST';
      } else if (Math.abs(targetHeadYaw) > 0.025 || Math.abs(targetHeadPitch) > 0.025) {
        this.attentionStage = 'HEAD_TRACK';
      } else {
        this.attentionStage = 'EYE_TRACK';
      }
    };

    const cursorAssumedZ = 0.14 + 0.70 * Math.abs(Math.cos(input.petYaw));
    const seedAssumedZ = 0.08 + 0.26 * Math.abs(Math.cos(input.petYaw));

    if (state === 'sleep') {
      attention = 'none';
      this.attentionStage = 'IDLE';
      targetGazeY = -0.06;
    } else if (state === 'groom') {
      attention = 'none';
      this.attentionStage = 'RETURN_TO_RELAXED_POSE';
      targetGazeY = -0.09;
    } else if (state === 'pickup' || state === 'drag') {
      attention = 'autonomous';
      this.attentionStage = state === 'pickup' ? 'NOTICE_TARGET' : 'EYE_TRACK';
      const dragNorm = clamp((input.dragVx ?? 0) / 520, -1, 1);
      targetGazeX = clamp(dragNorm * 0.22 + 0.11 * Math.sin(totalTime * 3.1), -0.26, 0.26);
      targetGazeY = clamp(0.06 + 0.045 * Math.sin(totalTime * 2.4) + (state === 'pickup' && stateTime < 0.25 ? 0.04 : 0), -0.14, 0.18);
    } else if (state === 'fall') {
      attention = 'autonomous';
      this.attentionStage = 'EYE_TRACK';
      targetGazeX = clamp((input.dragVx ?? 0) / 600, -0.22, 0.22);
      targetGazeY = -0.15;
    } else if (input.feedingPhase === 'FINISHING') {
      attention = 'none';
      this.attentionStage = 'RETURN_TO_RELAXED_POSE';
      targetGazeY = -0.06;
    } else if (input.feedingPhase === 'SATISFIED') {
      attention = 'cursor';
      const { az, el } = projectTargetAngles(this.stableCursorX, this.stableCursorY, cursorAssumedZ);
      applyHierarchy(az, el, {
        gazeGain: 0.9,
        headGain: 0.75,
        neckGain: 0.65,
        torsoGain: 0.5,
        rollGain: 0.9,
        allowTorso: true,
        applyExploratory: false,
      });
    } else if (state === 'eat' || input.feedingPhase === 'HOLDING' || input.feedingPhase === 'EATING') {
      attention = 'seed';
      if (input.feedingPhase === 'PICKING_UP' && input.activeSeed) {
        const seedRel = computeSeedTargetRelative({
          petX: input.petX,
          petY: input.petY,
          petYaw: input.petYaw,
          petScale: input.petScale,
          headPosY: input.headPosY,
          seedX: input.activeSeed.x,
          seedY: input.activeSeed.y,
          committedSideMode: this.seedSideMode,
          committedSpinSide: this.seedSpinSide,
          turnWasActive: this.seedTurnActive,
        });
        this.seedSideMode = seedRel.sideMode;
        this.seedSpinSide = seedRel.spinSide;
        applyHierarchy(seedRel.bodyAzimuth, seedRel.headElevation, {
          gazeGain: 1.0,
          headGain: 0.85,
          neckGain: 0.7,
          torsoGain: 0.0,
          rollGain: 0.4,
          allowTorso: false,
          applyExploratory: false,
        });
      } else if (input.feedingPhase === 'INSPECTING' && input.activeSeed) {
        const seedRel = computeSeedTargetRelative({
          petX: input.petX,
          petY: input.petY,
          petYaw: input.petYaw,
          petScale: input.petScale,
          headPosY: input.headPosY,
          seedX: input.activeSeed.x,
          seedY: input.activeSeed.y,
          committedSideMode: this.seedSideMode,
          committedSpinSide: this.seedSpinSide,
          turnWasActive: this.seedTurnActive,
        });
        this.seedSideMode = seedRel.sideMode;
        this.seedSpinSide = seedRel.spinSide;
        applyHierarchy(seedRel.bodyAzimuth, seedRel.headElevation, {
          gazeGain: 1.0,
          headGain: 0.95,
          neckGain: 0.9,
          torsoGain: 0.75,
          rollGain: 0.7,
          allowTorso: true,
          applyExploratory: true,
        });
        if (!input.focusQuietMode && seedRel.needsBodyTurn) {
          this.attentionStage = 'OPTIONAL_BODY_REORIENT';
        }
      } else {
        // Holding/nibbling seed cleanly in paws: eyes & subtle head follow paws/seed only (no body spin)
        const relax = input.activeSeed ? clamp(input.activeSeed.eatenProgress * 0.7, 0, 0.6) : 0;
        targetGazeX = 0;
        targetGazeY = lerp(-0.15, -0.05, relax);
        this.attentionStage = 'HEAD_TRACK';
      }
    } else if (input.activeSeed) {
      attention = 'seed';
      const seedRel = computeSeedTargetRelative({
        petX: input.petX,
        petY: input.petY,
        petYaw: input.petYaw,
        petScale: input.petScale,
        headPosY: input.headPosY,
        seedX: input.activeSeed.x,
        seedY: input.activeSeed.y,
        committedSideMode: this.seedSideMode,
        committedSpinSide: this.seedSpinSide,
        turnWasActive: this.seedTurnActive,
      });
      this.seedSideMode = seedRel.sideMode;
      this.seedSpinSide = seedRel.spinSide;

      applyHierarchy(seedRel.bodyAzimuth, seedRel.headElevation, {
        gazeGain: 1.05,
        headGain: 1.0,
        neckGain: 1.0,
        torsoGain: 0.95,
        rollGain: 0.85,
        allowTorso: state !== 'walk' && state !== 'run',
        applyExploratory: false,
      });

      if (input.feedingPhase === 'NOTICING' && !input.activeSeed.dragging && (input.feedingPhaseTime ?? 0) < 0.16) {
        this.attentionStage = 'NOTICE_TARGET';
      }

      if (!input.focusQuietMode && seedRel.needsBodyTurn) {
        this.offAxisDwellSec += dt;
        if (this.offAxisDwellSec >= PONPON_CONFIG.SEED_TURN_DWELL_SEC) {
          this.seedTurnActive = true;
          requestedBodyTurnYaw = seedRel.desiredBodyYaw;
          this.attentionStage = 'OPTIONAL_BODY_REORIENT';
        }
      } else {
        this.seedTurnActive = false;
        this.offAxisDwellSec = Math.max(0, this.offAxisDwellSec - dt * 3.0);
      }
    } else if (state === 'zoomies') {
      attention = 'autonomous';
      this.attentionStage = 'IDLE';
      targetGazeX = input.zoomiesRecoveryStep === 'exhale' ? 0 : clamp((input.zoomiesHeadYaw ?? 0) * 0.65, -0.22, 0.22);
      targetGazeY =
        input.zoomiesRecoveryStep === 'groom'
          ? -0.09
          : input.zoomiesRecoveryStep === 'exhale'
          ? -0.06
          : 0.03;
    } else if (
      state === 'kickBall' ||
      (input.kickBallPhase && input.kickBallPhase !== 'IDLE')
    ) {
      attention = 'ball';
      if (this.prevAttention !== 'ball' || input.kickBallPhase === 'SCREEN_IMPACT') {
        this.earPerkPulse = Math.max(this.earPerkPulse, 1.0);
      }
      const ballAssumedZ = clamp((input.ballZ ?? 0) / unitPx + 0.16, -0.95, 2.2);
      const { az, el } = projectTargetAngles(input.ballX, input.ballY - 18 * input.petScale, ballAssumedZ);
      const isLocomoting = state === 'walk' || state === 'run';
      const allowTorsoHere = !isLocomoting && state !== 'kickBall';
      applyHierarchy(az, el, {
        gazeGain: 1.05,
        headGain: 0.96,
        neckGain: 0.85,
        torsoGain: allowTorsoHere ? 0.55 : 0.0,
        rollGain: 0.65,
        allowTorso: allowTorsoHere,
        applyExploratory: false,
      });
      if (
        input.kickBallPhase === 'CORNER_ENTER' ||
        (input.kickBallPhase === 'NOTICE_AND_APPROACH' && (input.kickBallPhaseTime ?? 0) < 0.25)
      ) {
        this.attentionStage = 'NOTICE_TARGET';
      }
    } else if (
      state === 'playBall' ||
      (input.ballActive &&
        input.ballSessionPhase &&
        ['BALL_ENTERING', 'NOTICE_BALL', 'INSPECT_BALL', 'PLAYING', 'FINAL_PUSH', 'BALL_EXITING'].includes(
          input.ballSessionPhase
        ))
    ) {
      attention = 'ball';
      if (this.prevAttention !== 'ball') {
        this.earPerkPulse = Math.max(this.earPerkPulse, 0.9);
      }
      const { az, el } = projectTargetAngles(input.ballX, input.ballY - 18 * input.petScale, seedAssumedZ);
      const isLocomoting = state === 'walk' || state === 'run' || state === 'playBall';
      applyHierarchy(az, el, {
        gazeGain: 1.0,
        headGain: 0.92,
        neckGain: 0.78,
        torsoGain: isLocomoting ? 0.0 : 0.65,
        rollGain: 0.65,
        allowTorso: !isLocomoting,
        applyExploratory: false,
      });
      if (
        input.ballSessionPhase === 'BALL_ENTERING' ||
        (input.ballSessionPhase === 'NOTICE_BALL' && (input.ballPhaseTime ?? 0) < 0.25)
      ) {
        this.attentionStage = 'NOTICE_TARGET';
      }
    } else if (state === 'pet' && isHugging) {
      attention = 'cursor';
      if (input.hugPhase === 'NOTICE_AFFECTION' && (input.hugPhaseTime ?? 0) < 0.08) {
        this.earPerkPulse = Math.max(this.earPerkPulse, 0.72);
      }
      const { az, el } = projectTargetAngles(this.stableCursorX, this.stableCursorY, cursorAssumedZ);
      applyHierarchy(az, el, {
        gazeGain: 0.92,
        headGain: 0.78,
        neckGain: 0.55,
        torsoGain: 0.28,
        rollGain: 0.95,
        allowTorso: true,
        applyExploratory: false,
      });
      if (input.hugPhase === 'NOTICE_AFFECTION' && (input.hugPhaseTime ?? 0) < 0.18) {
        this.attentionStage = 'NOTICE_TARGET';
      }
    } else if (state === 'pet') {
      attention = 'cursor';
      const { az, el } = projectTargetAngles(this.stableCursorX, this.stableCursorY, cursorAssumedZ);
      applyHierarchy(az, el, {
        gazeGain: 0.7,
        headGain: 0.6,
        neckGain: 0.45,
        torsoGain: 0.35,
        rollGain: 1.0,
        allowTorso: true,
        applyExploratory: false,
      });
    } else if (
      ['idle', 'sniff', 'lookAround', 'greet', 'turn', 'wake', 'flinch', 'land'].includes(state) &&
      input.cursorIdleSec < (input.focusQuietMode ? 1.4 : 5.0) &&
      Math.hypot(this.stableCursorX - input.petX, this.stableCursorY - (input.petY - 85 * input.petScale)) < 560 * input.petScale
    ) {
      attention = 'cursor';
      if (this.prevAttention !== 'cursor') {
        this.cursorNoticeSec = 0;
        this.earPerkPulse = input.focusQuietMode ? 0.35 : 1.0;
        this.watchFocusSec = 0;
        this.lookAwayTimer = 0;
      }
      this.cursorNoticeSec += dt;

      // Occasional natural brief look-away so cursor attention doesn't stare like a robot
      this.lookAwayCooldown = Math.max(0, this.lookAwayCooldown - dt);
      if (cursorDeltaPx > 22 * input.petScale) {
        // Cursor moved actively -> immediately regain curious focus
        this.lookAwayTimer = 0;
        this.watchFocusSec = 0;
        if (cursorDeltaPx > 90 * input.petScale && !input.focusQuietMode) {
          this.earPerkPulse = Math.max(this.earPerkPulse, 0.55);
        }
      } else {
        this.watchFocusSec += dt;
      }

      if (this.lookAwayTimer > 0) {
        this.lookAwayTimer -= dt;
        targetGazeX = this.lookAwayDirX;
        targetGazeY = this.lookAwayDirY;
        targetHeadYaw = this.lookAwayDirX * 1.1;
        targetHeadPitch = this.lookAwayDirY * 0.7;
        targetHeadRoll = this.lookAwayDirX * 0.25;
        this.attentionStage = 'RETURN_TO_RELAXED_POSE';
      } else {
        if (this.watchFocusSec > 3.2 && this.lookAwayCooldown <= 0 && input.cursorIdleSec > 1.1) {
          this.lookAwayTimer = 0.65 + rng() * 0.45;
          this.lookAwayCooldown = 3.2 + rng() * 2.5;
          this.lookAwayDirX = (rng() < 0.5 ? -1 : 1) * (0.12 + rng() * 0.08);
          this.lookAwayDirY = -0.04 + (rng() - 0.5) * 0.06;
          if (!this.blink.active && rng() < 0.6) {
            this.triggerBlink('normal', rng);
          }
        }

        const { az, el } = projectTargetAngles(this.stableCursorX, this.stableCursorY, cursorAssumedZ);
        if (input.focusQuietMode) {
          // Restrained brief eye/head glance only; torso & feet stay strictly grounded
          applyHierarchy(az, el, {
            gazeGain: 0.55,
            headGain: 0.35,
            neckGain: 0.15,
            torsoGain: 0.0,
            rollGain: 0.25,
            allowTorso: false,
            applyExploratory: false,
          });
        } else {
          applyHierarchy(az, el, {
            gazeGain: 1.0,
            headGain: 1.0,
            neckGain: 1.0,
            torsoGain: 0.95,
            rollGain: 1.0,
            allowTorso: state !== 'turn',
            applyExploratory: true,
          });
        }

        if (this.cursorNoticeSec < 0.18) {
          this.attentionStage = 'NOTICE_TARGET';
        }

        // Hysteresis for optional full-body stepped reorientation when cursor stays behind Ponpon
        const absAz = Math.abs(rawTargetAzimuth);
        if (!input.focusQuietMode && state === 'idle' && this.reorientCooldownSec <= 0 && absAz > 1.32) {
          this.offAxisDwellSec += dt;
          const dwellNeed = absAz > 1.65 ? 0.68 : 1.15;
          if (this.offAxisDwellSec >= dwellNeed) {
            // Turn naturally toward the side where cursor sits, settling within comfortable front/3-4 range
            const turnDelta = clamp(rawTargetAzimuth * 0.72, -Math.PI * 0.58, Math.PI * 0.58);
            requestedBodyTurnYaw = clamp(normalizeAngle(input.petYaw + turnDelta), -Math.PI * 0.55, Math.PI * 0.55);
            this.attentionStage = 'OPTIONAL_BODY_REORIENT';
          }
        } else if (absAz < 1.05 || input.focusQuietMode) {
          this.offAxisDwellSec = Math.max(0, this.offAxisDwellSec - dt * 2.5);
        }
      }
    } else {
      attention = 'autonomous';
      this.offAxisDwellSec = 0;
      this.attentionStage = 'IDLE';
      this.ambientTimer -= dt;
      if (this.ambientTimer <= 0) {
        this.ambientTimer = 2.0 + rng() * 3.0;
        this.ambientTargetX = (rng() - 0.5) * 0.24;
        this.ambientTargetY = (rng() - 0.5) * 0.14;
      }
      if (state === 'lookAround') {
        targetGazeX = 0.14 * Math.sin(stateTime * 2.1);
        targetGazeY = 0.05 * Math.cos(stateTime * 1.7);
      } else if (mood === 'relaxed') {
        targetGazeX = this.ambientTargetX * 0.45;
        targetGazeY = -0.03;
      } else {
        targetGazeX = this.ambientTargetX;
        targetGazeY = this.ambientTargetY;
      }
    }

    if (attention !== 'cursor') {
      this.cursorNoticeSec = 0;
      this.watchFocusSec = 0;
      this.lookAwayTimer = 0;
      if (attention !== 'seed') {
        this.offAxisDwellSec = Math.max(0, this.offAxisDwellSec - dt * 3.0);
      }
    }
    this.prevAttention = attention;

    // 5. Compute eyelid openness from emotion + blink curve
    let baseOpen = 1.0;
    let baseHappy = 0.0;

    switch (mood) {
      case 'sleeping':
        baseOpen = 0.0;
        baseHappy = 0.18;
        break;
      case 'petted':
        baseOpen = 0.16 + 0.08 * Math.sin(totalTime * 2.2);
        baseHappy = 0.45;
        break;
      case 'affectionate':
        baseOpen =
          input.hugPhase === 'NOTICE_AFFECTION'
            ? 0.96
            : input.hugPhase === 'RAISE_FOREPAWS'
            ? 0.91
            : input.hugPhase === 'OPEN_HUG_POSE'
            ? 0.86
            : input.hugPhase === 'HOLD_POSE'
            ? 0.82
            : input.hugPhase === 'LOWER_FOREPAWS'
            ? 0.88
            : input.hugActiveRubbing
            ? 0.62 + 0.05 * Math.sin(totalTime * 2.1)
            : 0.76 + 0.04 * Math.sin(totalTime * 2.4);
        baseHappy =
          input.hugPhase === 'NOTICE_AFFECTION'
            ? 0.20
            : input.hugPhase === 'RAISE_FOREPAWS'
            ? 0.26
            : input.hugPhase === 'OPEN_HUG_POSE'
            ? 0.30
            : input.hugPhase === 'HOLD_POSE'
            ? 0.28
            : input.hugPhase === 'LOWER_FOREPAWS'
            ? 0.18
            : input.hugActiveRubbing
            ? 0.36
            : 0.30;
        break;
      case 'startled':
        baseOpen = this.startleTimer > 0.12 ? 1.07 : 1.01;
        baseHappy = 0.0;
        break;
      case 'sleepy':
        baseOpen = lerp(0.86, 0.40, sleepRatio) + 0.08 * Math.max(0, Math.sin(totalTime * 1.3));
        baseHappy = 0.05;
        break;
      case 'curious':
        baseOpen = 1.03;
        baseHappy = 0.0;
        break;
      case 'relaxed':
        baseOpen = 0.90;
        baseHappy = 0.05;
        break;
      case 'calm':
      default:
        baseOpen = 0.98;
        baseHappy = 0.0;
        break;
    }

    if (state === 'groom' || (state === 'zoomies' && input.zoomiesRecoveryStep === 'groom')) {
      baseOpen = 0.08;
      baseHappy = 0.25;
    } else if (input.feedingPhase === 'FINISHING') {
      baseOpen = 0.28;
      baseHappy = 0.34;
    } else if (input.feedingPhase === 'SATISFIED') {
      const fTime = input.feedingPhaseTime ?? 0;
      baseOpen = fTime < 0.35 ? 0.38 : 0.88;
      baseHappy = fTime < 0.35 ? 0.40 : 0.22;
    } else if (input.feedingPhase === 'EATING') {
      baseOpen = 0.90;
      baseHappy = 0.14;
    } else if (state === 'zoomies' && input.zoomiesRecoveryStep === 'exhale') {
      baseOpen = 0.24;
      baseHappy = 0.40;
    } else if (state === 'pickup') {
      baseOpen = stateTime < 0.26 ? 1.07 : 1.03;
      baseHappy = 0.0;
    } else if (state === 'drag') {
      const swingAlert = clamp(Math.abs(input.dragVx ?? 0) / 480, 0, 1);
      baseOpen = clamp(1.0 + 0.05 * swingAlert + 0.02 * Math.sin(totalTime * 5.2), 0.96, 1.07);
      baseHappy = 0.0;
    } else if (state === 'fall') {
      baseOpen = 1.06;
      baseHappy = 0.0;
    } else if (input.kickBallPhase === 'SCREEN_IMPACT') {
      baseOpen = 1.07;
      baseHappy = 0.18;
    } else if (input.kickBallPhase === 'PET_RECOVER') {
      baseOpen = 0.84;
      baseHappy = 0.34;
    }

    const blinkClosure = this.evaluateBlinkClosure(dt, mood, rng);
    const targetOpenness = clamp(baseOpen * (1 - blinkClosure), 0, 1.08);

    // 6. Staged interpolation speeds: Eyes lead first -> Head follows -> Neck supports -> Upper Torso adjusts smoothly
    const isSeedNoticeFirst =
      input.feedingPhase === 'NOTICING' &&
      !input.activeSeed?.dragging &&
      (input.feedingPhaseTime ?? 0) < 0.20;
    const isBallNoticeFirst =
      attention === 'ball' &&
      (input.ballSessionPhase === 'BALL_ENTERING' ||
        (input.ballSessionPhase === 'NOTICE_BALL' && (input.ballPhaseTime ?? 0) < 0.22));
    const isCursorNoticeFirst = attention === 'cursor' && this.cursorNoticeSec < 0.18;
    const isNoticingFirst = isSeedNoticeFirst || isBallNoticeFirst || isCursorNoticeFirst;

    const gazeSpeed = isNoticingFirst
      ? 18.0
      : attention === 'seed' || attention === 'ball'
      ? 13.5
      : attention === 'cursor'
      ? 11.5
      : 4.8;
    const headSpeed = isNoticingFirst
      ? 2.2
      : attention === 'seed' || attention === 'ball'
      ? 7.2
      : attention === 'cursor'
      ? 5.6
      : 4.2;
    const neckSpeed = isNoticingFirst
      ? 1.1
      : attention === 'seed' || attention === 'ball'
      ? 5.2
      : attention === 'cursor'
      ? 4.0
      : 3.2;
    const torsoSpeed = isNoticingFirst
      ? 0.5
      : attention === 'seed' || attention === 'ball'
      ? 3.8
      : attention === 'cursor'
      ? 2.7
      : 2.4;

    const lidSpeed =
      this.startleTimer > 0.12
        ? 78.0
        : this.blink.active || this.startleTimer > 0
        ? 36.0
        : state === 'pickup' || state === 'drag' || state === 'fall'
        ? 32.0
        : state === 'zoomies' && input.zoomiesRecoveryStep === 'exhale'
        ? 6.2
        : mood === 'sleeping'
        ? 4.2
        : 8.5;

    this.gazeX = lerp(this.gazeX, targetGazeX, 1 - Math.exp(-gazeSpeed * dt));
    this.gazeY = lerp(this.gazeY, targetGazeY, 1 - Math.exp(-gazeSpeed * dt));
    this.headYaw = lerp(this.headYaw, targetHeadYaw, 1 - Math.exp(-headSpeed * dt));
    this.headPitch = lerp(this.headPitch, targetHeadPitch, 1 - Math.exp(-headSpeed * dt));
    this.headRoll = lerp(this.headRoll, targetHeadRoll, 1 - Math.exp(-headSpeed * 0.85 * dt));
    this.neckYaw = lerp(this.neckYaw, targetNeckYaw, 1 - Math.exp(-neckSpeed * dt));
    this.neckPitch = lerp(this.neckPitch, targetNeckPitch, 1 - Math.exp(-neckSpeed * dt));
    this.torsoYaw = lerp(this.torsoYaw, targetTorsoYaw, 1 - Math.exp(-torsoSpeed * dt));
    this.torsoPitch = lerp(this.torsoPitch, targetTorsoPitch, 1 - Math.exp(-torsoSpeed * dt));
    this.torsoRoll = lerp(this.torsoRoll, targetTorsoRoll, 1 - Math.exp(-torsoSpeed * dt));
    this.eyeOpenness = lerp(this.eyeOpenness, targetOpenness, 1 - Math.exp(-lidSpeed * dt));
    const happyRate = state === 'pickup' || state === 'drag' || state === 'fall' || mood === 'startled' ? 16.0 : 6.5;
    this.happyFactor = lerp(this.happyFactor, baseHappy, 1 - Math.exp(-happyRate * dt));

    const earDir = rawTargetAzimuth >= 0 ? 1 : -1;
    const earReactL = this.earPerkPulse * (earDir < 0 ? 0.11 : 0.06);
    const earReactR = this.earPerkPulse * (earDir > 0 ? 0.11 : 0.06);

    return {
      eyeGazeX: this.gazeX,
      eyeGazeY: this.gazeY,
      eyeOpen: this.eyeOpenness,
      eyeClose: clamp(1 - this.eyeOpenness, 0, 1),
      happyEyes: this.happyFactor,
      headYawOffset: this.headYaw,
      headPitchOffset: this.headPitch,
      headRollOffset: this.headRoll,
      neckYaw: this.neckYaw,
      neckPitch: this.neckPitch,
      torsoYaw: this.torsoYaw,
      torsoPitch: this.torsoPitch,
      torsoRoll: this.torsoRoll,
      earReactL,
      earReactR,
      bodyAttentionYaw: 0,
      requestedBodyTurnYaw,
      targetAzimuth: rawTargetAzimuth,
      attentionStage: this.attentionStage,
      mood,
      attention,
    };
  }
}
