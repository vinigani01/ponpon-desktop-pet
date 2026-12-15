import { PONPON_CONFIG } from '../config';
import type { HamsterPose, PetRegion, Vec3 } from '../types';

export interface PointerZoneEvaluation {
  zone: PetRegion;
  chestScreenX: number;
  chestScreenY: number;
  chestNormDist: number;
  chestAccessible: boolean;
  isPetting: boolean;
  emitHeart: boolean;
  shouldTriggerHug: boolean;
  isChestBellyRubbing: boolean;
  isNearChestBelly: boolean;
  isWithinHugAnticipationZone: boolean;
  isWithinHugExitZone: boolean;
}

const CAM_PITCH = -0.20;
const COS_CAM = Math.cos(CAM_PITCH);
const SIN_CAM = Math.sin(CAM_PITCH);

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rotatePointAroundLocal(pt: Vec3, pivot: Vec3, yaw: number, pitch: number, roll: number): Vec3 {
  let x = pt.x - pivot.x;
  let y = pt.y - pivot.y;
  let z = pt.z - pivot.z;

  // Match GLSL applyRotYXZForward(pt - pivot, yaw, pitch, roll)
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = cy * x + sy * z;
  const z1 = -sy * x + cy * z;

  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y2 = cp * y + sp * z1;
  const z2 = -sp * y + cp * z1;

  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const x3 = cr * x1 + sr * y2;
  const y3 = -sr * x1 + cr * y2;

  return { x: pivot.x + x3, y: pivot.y + y3, z: pivot.z + z2 };
}

function projectLocalToView(
  localPt: Vec3,
  petYaw: number
): { vx: number; vy: number; depth: number } {
  const c = Math.cos(petYaw);
  const s = Math.sin(petYaw);
  const wx = localPt.x * c + localPt.z * s;
  const wy = localPt.y;
  const wz = -localPt.x * s + localPt.z * c;

  return {
    vx: wx,
    vy: 0.34 + (wy - 0.34) * COS_CAM + wz * SIN_CAM,
    depth: wz * COS_CAM - (wy - 0.34) * SIN_CAM,
  };
}

export class InteractionTracker {
  private clickTimestamps: number[] = [];
  private petMotionAccum = 0;
  private lastPetX = 0;
  private lastPetY = 0;
  private heartCooldown = 0;
  public timeSinceCursorActivitySec = 0;
  public greetedAfterAway = false;

  // 3D Chest/Belly approach & rub tracking
  private lastZone: PetRegion = 'none';
  private lastMoveX = 0;
  private lastMoveY = 0;
  private hasLastMove = false;
  private lastMoveTimeSec = 0;
  private lastMoveDirX = 0;
  private lastMoveDirY = 0;
  private lastSpeedPx = 0;
  private chestRubScore = 0;
  private chestApproachScore = 0;
  private chestZoneDwellSec = 0;
  private chestAwaySec = 0;
  private passThroughBlockSec = 0;
  private hugCooldownSec = 0;
  private lastNearChestBelly = false;
  private lastInAnticipationZone = false;
  private hugLockUntilExit = false;

  public tick(dt: number): boolean {
    this.heartCooldown = Math.max(0, this.heartCooldown - dt);
    this.petMotionAccum = Math.max(0, this.petMotionAccum - dt * 160);
    this.timeSinceCursorActivitySec += dt;
    this.hugCooldownSec = Math.max(0, this.hugCooldownSec - dt);
    this.passThroughBlockSec = Math.max(0, this.passThroughBlockSec - dt);

    // Decay chest/belly approach & rub accumulators when pointer isn't moving
    this.chestRubScore = Math.max(0, this.chestRubScore - dt * 28);
    this.chestApproachScore = Math.max(0, this.chestApproachScore - dt * 26);

    if (
      (this.lastZone === 'chestBelly' || this.lastInAnticipationZone) &&
      this.passThroughBlockSec <= 0 &&
      this.lastSpeedPx <= 460
    ) {
      this.chestZoneDwellSec = Math.min(1.5, this.chestZoneDwellSec + dt);
    } else {
      this.chestZoneDwellSec = Math.max(0, this.chestZoneDwellSec - dt * 2.4);
    }

    if (this.lastNearChestBelly) {
      this.chestAwaySec = 0;
    } else {
      this.chestAwaySec = Math.min(10, this.chestAwaySec + dt);
      if (this.chestAwaySec >= 0.22) {
        this.hugLockUntilExit = false;
      }
    }

    return false;
  }

  public startHugCooldown(seconds = PONPON_CONFIG.HUG_COOLDOWN_SEC): void {
    this.hugCooldownSec = Math.max(this.hugCooldownSec, seconds);
    this.chestRubScore = 0;
    this.chestApproachScore = 0;
    this.chestZoneDwellSec = 0;
  }

  public lockHugUntilExit(): void {
    if (this.lastNearChestBelly) {
      this.hugLockUntilExit = true;
    }
    this.chestApproachScore = 0;
    this.chestZoneDwellSec = 0;
  }

  public isCursorNearChest(): boolean {
    return this.lastNearChestBelly;
  }

  public resetHugAccumulators(): void {
    this.chestRubScore = 0;
    this.chestApproachScore = 0;
    this.chestZoneDwellSec = 0;
  }

  public getChestAwaySec(): number {
    return this.chestAwaySec;
  }

  public isActivelyPetting(): boolean {
    return this.petMotionAccum > 20;
  }

  public getLastZone(): PetRegion {
    return this.lastZone;
  }

  public notifyCursorActive(): { shouldGreet: boolean } {
    const wasAwayLong = this.timeSinceCursorActivitySec >= PONPON_CONFIG.GREET_AWAY_SEC && !this.greetedAfterAway;
    this.timeSinceCursorActivitySec = 0;
    if (wasAwayLong) {
      this.greetedAfterAway = true;
      return { shouldGreet: true };
    }
    this.greetedAfterAway = false;
    return { shouldGreet: false };
  }

  public registerPetMotion(x: number, y: number): { isPetting: boolean; emitHeart: boolean } {
    const dx = x - this.lastPetX;
    const dy = y - this.lastPetY;
    this.lastPetX = x;
    this.lastPetY = y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1 && dist < 80) {
      this.petMotionAccum = Math.min(240, this.petMotionAccum + dist);
    }
    const isPetting = this.petMotionAccum > 26;
    let emitHeart = false;
    if (isPetting && this.heartCooldown <= 0) {
      this.heartCooldown = PONPON_CONFIG.PET_HEART_COOLDOWN_SEC;
      emitHeart = true;
    }
    return { isPetting, emitHeart };
  }

  /**
   * Projects Ponpon's 3D anatomical regions into view space and evaluates cursor spatial
   * proximity + approach/rubbing trajectory while rejecting rear/behind pass-throughs.
   */
  public evaluatePointer(params: {
    px: number;
    py: number;
    overPet: boolean;
    petX: number;
    petY: number;
    petYaw: number;
    petScale: number;
    pose: HamsterPose;
    totalTime: number;
  }): PointerZoneEvaluation {
    const { px, py, overPet, petX, petY, petYaw, petScale, pose, totalTime } = params;
    const unitPx = Math.max(24, PONPON_CONFIG.BASE_PET_HEIGHT_PX * petScale);
    const curX = (px - petX) / unitPx;
    const curY = (petY - py) / unitPx;

    const u = pose.upright;
    const upperPivot: Vec3 = {
      x: 0,
      y: lerp(0.18, 0.24, u),
      z: lerp(-0.04, 0, u),
    };
    const torsoScale = Math.max(0, 1 - pose.sleepCurl);
    const tYaw = pose.torsoYaw * torsoScale;
    const tPitch = pose.torsoPitch * torsoScale;
    const tRoll = pose.torsoRoll * torsoScale;

    const chestCenterLocal = rotatePointAroundLocal(
      {
        x: pose.chestPos.x,
        y: pose.chestPos.y - 0.015,
        z: pose.chestPos.z + lerp(0.13, 0.145, u),
      },
      upperPivot,
      tYaw,
      tPitch,
      tRoll
    );
    const bellyCenterLocal: Vec3 = {
      x: pose.bellyPos.x,
      y: pose.bellyPos.y + lerp(0.01, 0.035, u),
      z: pose.bellyPos.z + lerp(0.06, 0.14, u),
    };
    const headCenterLocal = rotatePointAroundLocal(
      {
        x: pose.headPos.x,
        y: pose.headPos.y + lerp(0.02, 0.055, pose.sleepCurl),
        z: pose.headPos.z + lerp(0.04, 0.01, pose.sleepCurl),
      },
      upperPivot,
      tYaw,
      tPitch,
      tRoll
    );
    const backCenterLocal = rotatePointAroundLocal(
      {
        x: pose.midPos.x,
        y: pose.midPos.y + lerp(0.14, 0.02, u),
        z: pose.midPos.z + lerp(-0.05, -0.18, u),
      },
      upperPivot,
      tYaw * 0.42,
      tPitch * 0.42,
      tRoll * 0.42
    );
    const sideLeftLocal: Vec3 = {
      x: pose.midPos.x - lerp(0.22, 0.24, u),
      y: pose.midPos.y,
      z: pose.midPos.z - 0.02,
    };
    const sideRightLocal: Vec3 = {
      x: pose.midPos.x + lerp(0.22, 0.24, u),
      y: pose.midPos.y,
      z: pose.midPos.z - 0.02,
    };

    const pChest = projectLocalToView(chestCenterLocal, petYaw);
    const pBelly = projectLocalToView(bellyCenterLocal, petYaw);
    const pHead = projectLocalToView(headCenterLocal, petYaw);
    const pBack = projectLocalToView(backCenterLocal, petYaw);
    const pSideL = projectLocalToView(sideLeftLocal, petYaw);
    const pSideR = projectLocalToView(sideRightLocal, petYaw);

    const facingFront = Math.cos(petYaw);
    const chestAccessible = facingFront > -0.35 && Math.max(pChest.depth, pBelly.depth) > -0.05;
    const backAccessible =
      pBack.depth > -0.02 || (u < 0.45 && curY > pChest.vy + 0.05 && pBack.depth > -0.15);

    const chestDistNorm = Math.hypot((curX - pChest.vx) / 0.175, (curY - pChest.vy) / 0.155);
    const bellyDistNorm = Math.hypot((curX - pBelly.vx) / 0.195, (curY - pBelly.vy) / 0.165);
    const chestNormDist = Math.min(chestDistNorm, bellyDistNorm);

    const chestCenterProjX = chestDistNorm <= bellyDistNorm ? pChest.vx : pBelly.vx;
    const chestCenterProjY = chestDistNorm <= bellyDistNorm ? pChest.vy : pBelly.vy;
    const chestScreenX = petX + chestCenterProjX * unitPx;
    const chestScreenY = petY - chestCenterProjY * unitPx;

    const candidates: Array<{ region: PetRegion; normDist: number; depth: number }> = [
      {
        region: 'head',
        normDist: Math.hypot(
          (curX - pHead.vx) / lerp(0.21, 0.16, pose.sleepCurl),
          (curY - pHead.vy) / lerp(0.19, 0.13, pose.sleepCurl)
        ),
        depth: pHead.depth,
      },
      {
        region: 'side',
        normDist: Math.hypot((curX - pSideL.vx) / 0.115, (curY - pSideL.vy) / 0.18),
        depth: pSideL.depth,
      },
      {
        region: 'side',
        normDist: Math.hypot((curX - pSideR.vx) / 0.115, (curY - pSideR.vy) / 0.18),
        depth: pSideR.depth,
      },
    ];

    if (backAccessible) {
      candidates.push({
        region: 'back',
        normDist: Math.hypot((curX - pBack.vx) / 0.22, (curY - pBack.vy) / 0.21),
        depth: pBack.depth,
      });
    }

    if (chestAccessible) {
      candidates.push(
        { region: 'chestBelly', normDist: chestDistNorm, depth: pChest.depth },
        { region: 'chestBelly', normDist: bellyDistNorm, depth: pBelly.depth }
      );
    }

    let bestZone: PetRegion = 'none';
    let bestScore = Infinity;
    let bestNormDist = Infinity;

    for (const c of candidates) {
      if (c.normDist > 1.32) continue;
      // Bias slightly toward camera-facing unoccluded regions without overriding direct center hits
      const score = c.normDist - Math.min(0.16, c.depth) * 0.24;
      if (score < bestScore) {
        bestScore = score;
        bestZone = c.region;
        bestNormDist = c.normDist;
      }
    }

    // Torso vertical band prevents feet/floor or top-of-head hovers from triggering hug anticipation
    const minTorsoCurY = Math.max(0.095, pBelly.vy - 0.115);
    const maxTorsoCurY = pHead.vy - 0.045;
    const withinTorsoHeight = curY >= minTorsoCurY && curY <= maxTorsoCurY;

    // If overPet is true but slightly outside specific sub-ellipsoids, fall back to closest region (never chestBelly when at feet)
    if (bestZone === 'none' && overPet) {
      let minFallback = Infinity;
      for (const c of candidates) {
        if (c.region === 'chestBelly' && !withinTorsoHeight) continue;
        const s = c.normDist - c.depth * 0.20;
        if (s < minFallback) {
          minFallback = s;
          bestZone = c.region;
        }
      }
    }

    const prevZone = this.lastZone;
    this.lastZone = bestZone;

    // Movement trajectory analysis
    let stepDist = 0;
    let dx = 0;
    let dy = 0;
    if (this.hasLastMove) {
      dx = px - this.lastMoveX;
      dy = py - this.lastMoveY;
      stepDist = Math.hypot(dx, dy);
    }
    const dtMove = Math.min(0.25, Math.max(1 / 60, totalTime - this.lastMoveTimeSec));
    this.lastMoveX = px;
    this.lastMoveY = py;
    this.hasLastMove = true;
    this.lastMoveTimeSec = totalTime;

    const speedPx = stepDist / dtMove;
    this.lastSpeedPx = speedPx;

    // Reject rapid pass-throughs or crossing quickly from behind Ponpon
    const crossedFastFromBehind = prevZone === 'back' && bestZone === 'chestBelly' && speedPx > 480 * petScale;
    const rapidPassThrough = stepDist > 26 * petScale || speedPx > 720 * petScale;
    if (crossedFastFromBehind || rapidPassThrough) {
      this.passThroughBlockSec = Math.max(this.passThroughBlockSec, 0.32);
      this.chestApproachScore *= 0.25;
      this.chestRubScore *= 0.25;
      this.chestZoneDwellSec = 0;
    }

    let isChestBellyRubbing = false;
    if (stepDist >= 1.1 * petScale && this.passThroughBlockSec <= 0) {
      const dirX = dx / stepDist;
      const dirY = dy / stepDist;
      const dirDot = dirX * this.lastMoveDirX + dirY * this.lastMoveDirY;
      this.lastMoveDirX = dirX;
      this.lastMoveDirY = dirY;

      // 1. Gentle rubbing directly on chest/belly zone
      if (bestZone === 'chestBelly' && bestNormDist <= 1.25 && speedPx <= 680 * petScale) {
        const reversalBonus = dirDot < -0.15 ? 1.6 : 1.0;
        this.chestRubScore = Math.min(80 * petScale, this.chestRubScore + stepDist * reversalBonus);
        isChestBellyRubbing = stepDist < 28 * petScale;
      }

      // 2. Gentle directional approach toward front chest/belly (works across outer approach halo before touch)
      if (
        chestAccessible &&
        bestZone !== 'head' &&
        bestZone !== 'back' &&
        (!overPet || bestZone !== 'side') &&
        chestNormDist <= PONPON_CONFIG.HUG_ANTICIPATION_EXIT_RADIUS + 0.45 &&
        speedPx <= 440 * petScale
      ) {
        const toChestX = chestScreenX - px;
        const toChestY = chestScreenY - py;
        const toChestLen = Math.hypot(toChestX, toChestY);
        if (toChestLen > 4 * petScale) {
          const approachDot = (dx * toChestX + dy * toChestY) / (stepDist * toChestLen);
          if (approachDot > 0.22) {
            this.chestApproachScore = Math.min(60 * petScale, this.chestApproachScore + stepDist * approachDot);
          } else if (approachDot < -0.35) {
            this.chestApproachScore = Math.max(0, this.chestApproachScore - stepDist * 0.6);
          }
        }
      }
    }

    const isWithinHugAnticipationZone =
      chestAccessible &&
      withinTorsoHeight &&
      bestZone !== 'head' &&
      bestZone !== 'back' &&
      (!overPet || bestZone !== 'side') &&
      (bestZone === 'chestBelly' || chestNormDist <= PONPON_CONFIG.HUG_ANTICIPATION_ENTER_RADIUS);

    const isWithinHugExitZone =
      chestAccessible &&
      curY >= Math.max(0.08, pBelly.vy - 0.135) &&
      curY <= pHead.vy - 0.025 &&
      bestZone !== 'head' &&
      bestZone !== 'back' &&
      (bestZone === 'chestBelly' || chestNormDist <= PONPON_CONFIG.HUG_ANTICIPATION_EXIT_RADIUS);

    const isNearChestBelly =
      chestAccessible &&
      ((bestZone === 'chestBelly' && curY >= Math.max(0.08, pBelly.vy - 0.135)) || isWithinHugExitZone);

    this.lastNearChestBelly = isNearChestBelly;
    this.lastInAnticipationZone = isWithinHugAnticipationZone;
    if (isNearChestBelly) {
      this.chestAwaySec = 0;
    }

    // Standard petting tracker for head/back/side (and existing rapid-pet fallback)
    let isPetting = false;
    let emitHeart = false;
    if (overPet && stepDist > 0.5) {
      const petRes = this.registerPetMotion(px, py);
      isPetting = petRes.isPetting;
      emitHeart = petRes.emitHeart;
    }

    const approachThresholdReached =
      this.chestApproachScore >= PONPON_CONFIG.HUG_APPROACH_MIN_SCORE_PX * petScale &&
      this.chestZoneDwellSec >= PONPON_CONFIG.HUG_APPROACH_DWELL_SEC;
    const hoverThresholdReached =
      this.chestZoneDwellSec >= PONPON_CONFIG.HUG_HOVER_DWELL_SEC && speedPx <= 420 * petScale;
    const rubThresholdReached =
      bestZone === 'chestBelly' && withinTorsoHeight && this.chestRubScore >= 16 * petScale;

    const shouldTriggerHug =
      chestAccessible &&
      this.hugCooldownSec <= 0 &&
      this.passThroughBlockSec <= 0 &&
      (rubThresholdReached ||
        (!this.hugLockUntilExit &&
          isWithinHugAnticipationZone &&
          (approachThresholdReached || hoverThresholdReached)));

    return {
      zone: bestZone,
      chestScreenX,
      chestScreenY,
      chestNormDist,
      chestAccessible,
      isPetting,
      emitHeart,
      shouldTriggerHug,
      isChestBellyRubbing,
      isNearChestBelly,
      isWithinHugAnticipationZone,
      isWithinHugExitZone,
    };
  }

  public registerClick(nowSec: number): 'single' | 'triple' {
    this.clickTimestamps.push(nowSec);
    const cutoff = nowSec - PONPON_CONFIG.TRIPLE_CLICK_WINDOW_SEC;
    this.clickTimestamps = this.clickTimestamps.filter((t) => t >= cutoff);
    if (this.clickTimestamps.length >= 3) {
      this.clickTimestamps = [];
      return 'triple';
    }
    return 'single';
  }

  public resetClicks(): void {
    this.clickTimestamps = [];
  }
}
