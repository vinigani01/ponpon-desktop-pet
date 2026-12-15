import { PONPON_CONFIG } from '../config';
import type { BallEntity, BallGlassImpactPulse, KickBallPhase } from '../types';

export type KickPosePhase = 'PREPARE' | 'WINDUP' | 'STRIKE' | 'FOLLOW_THROUGH' | 'RECOVER';

export interface KickBallOutput {
  phase: KickBallPhase;
  desiredPetState: 'idle' | 'sniff' | 'walk' | 'kickBall';
  moveTargetX: number | null;
  moveSpeedPx: number;
  targetYaw: number | null;
  kickSide: -1 | 1;
  kickPosePhase: KickPosePhase;
  kickPoseProgress: number;
  emitSparkle: boolean;
  sparkleX: number;
  sparkleY: number;
  emitHeart: boolean;
  glassImpactPulse: BallGlassImpactPulse;
  finishedToIdle: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

interface PerspectiveParams {
  camX: number;
  camY: number;
  camHeightPx: number;
  focalZ: number;
  zGlass: number;
  rWorld: number;
}

const FIXED_SUBSTEP_SEC = 1 / 120;

export class KickBallController {
  public phase: KickBallPhase = 'IDLE';
  public phaseTime = 0;

  public entrySide: 'left' | 'right' = 'left';
  public exitSide: 'left' | 'right' = 'right';
  public kickSide: -1 | 1 = 1;

  // 3D world-space ball state (wy = 0 on floor, +wy upward; wz = 0 pet plane, +wz toward viewer, -wz into background)
  private wx = 0;
  private wy = 0;
  private wz = 0;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  private spinX = 0;
  private spinY = 0;
  private spinZ = 0;
  private rotX = 0;
  private rotY = 0;
  private rotZ = 0;

  // Volume-preserving impact squash spring
  private squashAxis: 'y' | 'z' = 'z';
  private squashAmt = 0;
  private squashVel = 0;

  // Arrival ground-rolling physics & trajectory parameters
  private arrivalDecel = 360;
  private arrivalViscDamp = 0.16;
  private arrivalCurveSign: -1 | 1 = -1;
  private arrivalCurveRate = 0;
  private arrivalV0 = 800;

  // Choreography parameters
  private settleWx = 0;
  private settleWz = 34;
  private kickSpotX = 0;
  private kickAimYaw = 0;
  private contactLaunched = false;
  private bounceCount = 0;
  private impactHeartIssued = false;
  private exitHeartIssued = false;
  private glassImpactTriggered = false;
  private rollExitElapsed = 0;
  private physicsAccum = 0;
  private sparkleEvent = false;
  private sparkleX = 0;
  private sparkleY = 0;

  public glassImpactPulse: BallGlassImpactPulse = {
    active: false,
    x: 0,
    y: 0,
    radiusPx: 40,
    age: 0,
    maxAge: 0.34,
  };

  private rng: () => number = Math.random;

  public isActive(): boolean {
    return this.phase !== 'IDLE';
  }

  public isBallPreLaunch(): boolean {
    return (
      this.phase === 'CORNER_ENTER' ||
      this.phase === 'NOTICE_AND_APPROACH' ||
      this.phase === 'PREPARE_STANCE' ||
      this.phase === 'KICK_WINDUP' ||
      (this.phase === 'KICK_STRIKE' && !this.contactLaunched)
    );
  }

  public getPerspectiveParams(
    width: number,
    height: number,
    floorY: number,
    scale: number
  ): PerspectiveParams {
    const camX = width * 0.5;
    const camHeightPx = Math.max(190 * scale, height * 0.34);
    const camY = floorY - camHeightPx;
    const focalZ = Math.max(760, width * 0.74);
    const zGlass = focalZ * 0.67;
    const rWorld = PONPON_CONFIG.BALL_RADIUS_PX * scale;
    return { camX, camY, camHeightPx, focalZ, zGlass, rWorld };
  }

  public projectBall(
    width: number,
    height: number,
    floorY: number,
    scale: number
  ): {
    screenX: number;
    screenY: number;
    pScale: number;
    projRadiusPx: number;
    shadowX: number;
    shadowY: number;
    shadowRx: number;
    shadowRy: number;
    shadowAlpha: number;
    inFront: boolean;
    isOutsideScreen: boolean;
  } {
    const p = this.getPerspectiveParams(width, height, floorY, scale);
    const denom = Math.max(p.focalZ * 0.24, p.focalZ - this.wz);
    const pScale = p.focalZ / denom;
    const screenX = p.camX + (this.wx - p.camX) * pScale;
    const screenY = p.camY + (p.camHeightPx - this.wy) * pScale;
    const projRadiusPx = p.rWorld * pScale;

    // Ground plane shadow directly below (wx, 0, wz)
    const shadowX = screenX;
    const rawShadowY = p.camY + p.camHeightPx * pScale + 1.5 * scale * pScale;
    const heightFade = clamp(1 - this.wy / (280 * scale), 0.16, 1.0);
    const heightSpread = 1 + clamp(this.wy / (190 * scale), 0, 0.95);
    const depthAlphaFade =
      this.wz >= 0
        ? clamp(1 - Math.max(0, rawShadowY - (floorY + 8 * scale)) / (24 * scale), 0, 1)
        : clamp(pScale * 1.18, 0.16, 1.0);
    const shadowRx = projRadiusPx * 0.96 * heightSpread;
    const shadowRy = projRadiusPx * 0.29 * heightSpread;
    const shadowAlpha = 0.25 * heightFade * depthAlphaFade;

    const centerY = screenY - projRadiusPx;
    const margin = projRadiusPx + 22 * scale;
    const isOutsideScreen =
      screenX < -margin ||
      screenX > width + margin ||
      centerY < -margin ||
      centerY > height + margin;

    return {
      screenX,
      screenY,
      pScale,
      projRadiusPx,
      shadowX,
      shadowY: rawShadowY,
      shadowRx,
      shadowRy,
      shadowAlpha,
      inFront: this.wz >= -22 * scale,
      isOutsideScreen,
    };
  }

  private advanceArrivalRoll(
    wx: number,
    wz: number,
    vx: number,
    vz: number,
    subDt: number,
    decel: number,
    viscDamp: number,
    curveSign: -1 | 1,
    curveRate: number,
    v0: number
  ): { wx: number; wz: number; vx: number; vz: number; dTheta: number; stopped: boolean } {
    const speed = Math.hypot(vx, vz);
    if (speed <= 0.05) {
      return { wx, wz, vx: 0, vz: 0, dTheta: 0, stopped: true };
    }

    // Gentle speed-coupled sidespin curvature that fades naturally to zero as ball slows down
    const dTheta = curveSign * curveRate * clamp(speed / Math.max(1, v0), 0, 1) * subDt;
    const c = Math.cos(dTheta);
    const s = Math.sin(dTheta);
    const rotVx = vx * c - vz * s;
    const rotVz = vx * s + vz * c;

    // Physical Coulomb rolling resistance + subtle viscous drag (smoothly reaches exact 0 at finite time)
    const decelRate = decel + viscDamp * speed;
    const nextSpeed = Math.max(0, speed - decelRate * subDt);
    const scaleFactor = nextSpeed / speed;
    const nextVx = rotVx * scaleFactor;
    const nextVz = rotVz * scaleFactor;

    // Trapezoidal velocity integration for smooth frame-rate-independent ground travel
    const nextWx = wx + 0.5 * (vx + nextVx) * subDt;
    const nextWz = wz + 0.5 * (vz + nextVz) * subDt;

    return {
      wx: nextWx,
      wz: nextWz,
      vx: nextVx,
      vz: nextVz,
      dTheta,
      stopped: nextSpeed <= 0.05,
    };
  }

  private solveArrivalInitialVelocity(
    startWx: number,
    startWz: number,
    targetWx: number,
    targetWz: number,
    decel: number,
    viscDamp: number,
    curveSign: -1 | 1,
    curveRate: number
  ): { v0: number; angle: number } {
    const dx = targetWx - startWx;
    const dz = targetWz - startWz;
    const targetDist = Math.max(40, Math.hypot(dx, dz));
    const targetAng = Math.atan2(dz, dx);

    // Initial analytical guess from v^2 = 2 * a * S
    let v0 = Math.sqrt(2 * decel * targetDist) * 1.08;
    let angle = targetAng - curveSign * 0.14;

    for (let iter = 0; iter < 7; iter++) {
      let sx = startWx;
      let sz = startWz;
      let svx = v0 * Math.cos(angle);
      let svz = v0 * Math.sin(angle);
      const vRef = v0;

      for (let step = 0; step < 420; step++) {
        const res = this.advanceArrivalRoll(
          sx,
          sz,
          svx,
          svz,
          FIXED_SUBSTEP_SEC,
          decel,
          viscDamp,
          curveSign,
          curveRate,
          vRef
        );
        sx = res.wx;
        sz = res.wz;
        svx = res.vx;
        svz = res.vz;
        if (res.stopped) break;
      }

      const actDx = sx - startWx;
      const actDz = sz - startWz;
      const actDist = Math.max(10, Math.hypot(actDx, actDz));
      const actAng = Math.atan2(actDz, actDx);

      v0 *= Math.pow(targetDist / actDist, 0.54);
      const angErr = Math.atan2(Math.sin(targetAng - actAng), Math.cos(targetAng - actAng));
      angle += angErr * 0.9;
    }

    return { v0, angle };
  }

  public startSession(params: {
    petX: number;
    width: number;
    height: number;
    floorY: number;
    scale: number;
    ball: BallEntity;
    rng?: () => number;
  }): boolean {
    if (this.phase !== 'IDLE') return false;

    this.rng = params.rng ?? Math.random;
    const { petX, width, height, floorY, scale, ball } = params;
    const p = this.getPerspectiveParams(width, height, floorY, scale);

    this.entrySide = petX >= width * 0.48 ? 'left' : 'right';
    this.exitSide = this.entrySide === 'left' ? 'right' : 'left';
    const enterDir = this.entrySide === 'left' ? 1 : -1;
    const exitDir = -enterDir;

    // Grounded corner origin in upper-back floor plane (-wz)
    const startWz = -p.focalZ * 0.30;
    const startPScale = p.focalZ / (p.focalZ - startWz);
    const startScreenX = this.entrySide === 'left' ? -p.rWorld * 2.1 : width + p.rWorld * 2.1;
    const startWx = p.camX + (startScreenX - p.camX) / startPScale;

    // Target kicking zone cleanly beside Ponpon on the entry side
    this.settleWz = 34 * scale;
    this.settleWx = clamp(
      petX - enterDir * (92 + this.rng() * 18) * scale,
      145 * scale,
      width - 145 * scale
    );

    // Compute exact kick alignment spot & facing yaw so kicking foot visibly contacts the ball
    this.kickAimYaw = exitDir * 0.28;
    this.kickSide = exitDir > 0 ? -1 : 1;
    const unitPx = PONPON_CONFIG.BASE_PET_HEIGHT_PX * scale;
    const contactLocalX = this.kickSide * 0.085;
    const contactLocalZ = 0.295;
    const cosY = Math.cos(this.kickAimYaw);
    const sinY = Math.sin(this.kickAimYaw);
    const footWorldOffsetX = (contactLocalX * cosY + contactLocalZ * sinY) * unitPx;
    this.kickSpotX = clamp(this.settleWx - footWorldOffsetX, 72 * scale, width - 72 * scale);

    // Calibrate smooth Coulomb + viscous rolling resistance & gentle floor curvature
    const straightDist = Math.hypot(this.settleWx - startWx, this.settleWz - startWz);
    const targetRollDur = clamp(1.58 + straightDist / (2100 * scale), 1.58, 2.02);
    this.arrivalViscDamp = 0.16;
    this.arrivalDecel = clamp(
      (2 * straightDist) / (targetRollDur * targetRollDur) * 0.88,
      230 * scale,
      540 * scale
    );
    this.arrivalCurveSign = (-enterDir) as -1 | 1;
    const totalCurveRad = 0.26 + this.rng() * 0.08;
    this.arrivalCurveRate = (2.0 * totalCurveRad) / targetRollDur;

    const solved = this.solveArrivalInitialVelocity(
      startWx,
      startWz,
      this.settleWx,
      this.settleWz,
      this.arrivalDecel,
      this.arrivalViscDamp,
      this.arrivalCurveSign,
      this.arrivalCurveRate
    );
    this.arrivalV0 = solved.v0;

    this.wx = startWx;
    this.wy = 0; // Keep ball physically grounded on the surface throughout entrance
    this.wz = startWz;
    this.vx = solved.v0 * Math.cos(solved.angle);
    this.vy = 0;
    this.vz = solved.v0 * Math.sin(solved.angle);

    this.rotX = 0;
    this.rotY = 0;
    this.rotZ = 0;
    this.spinX = this.vz / p.rWorld;
    this.spinY = 0;
    this.spinZ = this.vx / p.rWorld;

    this.squashAxis = 'z';
    this.squashAmt = 0;
    this.squashVel = 0;
    this.physicsAccum = 0;
    this.contactLaunched = false;
    this.bounceCount = 0;
    this.impactHeartIssued = false;
    this.exitHeartIssued = false;
    this.glassImpactTriggered = false;
    this.rollExitElapsed = 0;
    this.sparkleEvent = false;
    this.glassImpactPulse.active = false;
    this.glassImpactPulse.age = 0;

    this.phase = 'CORNER_ENTER';
    this.phaseTime = 0;

    ball.active = true;
    ball.dragging = false;
    this.syncBallEntity(ball, width, height, floorY, scale);
    return true;
  }

  public cancelCleanly(ball?: BallEntity): void {
    this.phase = 'IDLE';
    this.phaseTime = 0;
    this.physicsAccum = 0;
    this.contactLaunched = false;
    this.squashAmt = 0;
    this.squashVel = 0;
    this.glassImpactPulse.active = false;
    if (ball) {
      ball.active = false;
      ball.dragging = false;
      ball.vx = 0;
      ball.vy = 0;
      ball.vz = 0;
      ball.renderScale = 1;
      ball.squashX = 1;
      ball.squashY = 1;
      ball.squashZ = 1;
      ball.shadowAlpha = undefined;
      ball.inFront = undefined;
    }
  }

  private enterPhase(next: KickBallPhase): void {
    this.phase = next;
    this.phaseTime = 0;
  }

  private getSquashComponents(): { sx: number; sy: number; sz: number } {
    const amt = clamp(this.squashAmt, -0.22, 0.28);
    if (Math.abs(amt) < 0.001) {
      return { sx: 1, sy: 1, sz: 1 };
    }
    const comp = clamp(1 - amt, 0.72, 1.24);
    const bulge = 1 / Math.sqrt(comp);
    if (this.squashAxis === 'z') {
      return { sx: bulge, sy: bulge, sz: comp };
    }
    return { sx: bulge, sy: comp, sz: bulge };
  }

  private syncBallEntity(
    ball: BallEntity,
    width: number,
    height: number,
    floorY: number,
    scale: number
  ): void {
    const proj = this.projectBall(width, height, floorY, scale);
    const sq = this.getSquashComponents();
    ball.x = proj.screenX;
    ball.y = proj.screenY;
    ball.vx = this.vx;
    ball.vy = -this.vy;
    ball.vz = this.vz;
    ball.wx = this.wx;
    ball.wy = this.wy;
    ball.wz = this.wz;
    ball.rotX = this.rotX;
    ball.rotY = this.rotY;
    ball.rotZ = this.rotZ;
    ball.renderScale = proj.pScale;
    ball.squashX = sq.sx;
    ball.squashY = sq.sy;
    ball.squashZ = sq.sz;
    ball.shadowX = proj.shadowX;
    ball.shadowY = proj.shadowY;
    ball.shadowRx = proj.shadowRx;
    ball.shadowRy = proj.shadowRy;
    ball.shadowAlpha = proj.shadowAlpha;
    ball.inFront = proj.inFront;
  }

  private launchBallFromKick(width: number, height: number, floorY: number, scale: number): void {
    const p = this.getPerspectiveParams(width, height, floorY, scale);
    const exitDir = this.exitSide === 'left' ? -1 : 1;

    const flyDur = 0.46;
    const gravity = 1680 * scale;
    // Target near upper-middle center slightly biased toward opposite side for rich oblique screen rebound
    const targetGlassWx = p.camX + exitDir * Math.min(width * 0.09, 115 * scale);
    const targetGlassWy = p.camHeightPx * 1.12;

    this.vx = (targetGlassWx - this.wx) / flyDur;
    this.vy = (targetGlassWy - this.wy + 0.5 * gravity * flyDur * flyDur) / flyDur;
    this.vz = (p.zGlass - this.wz) / flyDur;

    this.spinX = (this.vz / p.rWorld) * 0.9;
    this.spinY = exitDir * 6.5;
    this.spinZ = (this.vx / p.rWorld) * 0.8 + exitDir * 3.2;

    this.squashAxis = 'z';
    this.squashAmt = 0.14;
    this.squashVel = -1.6;

    const proj = this.projectBall(width, height, floorY, scale);
    this.sparkleEvent = true;
    this.sparkleX = proj.screenX;
    this.sparkleY = proj.screenY - proj.projRadiusPx;
  }

  private triggerScreenGlassRebound(width: number, height: number, floorY: number, scale: number): void {
    const p = this.getPerspectiveParams(width, height, floorY, scale);
    const exitDir = this.exitSide === 'left' ? -1 : 1;

    this.wz = p.zGlass;
    this.glassImpactTriggered = true;

    const projAtImpact = this.projectBall(width, height, floorY, scale);
    this.glassImpactPulse = {
      active: true,
      x: projAtImpact.screenX,
      y: projAtImpact.screenY - projAtImpact.projRadiusPx,
      radiusPx: projAtImpact.projRadiusPx,
      age: 0,
      maxAge: 0.34,
    };

    // Volume-preserving flattening against the glass plane
    this.squashAxis = 'z';
    this.squashAmt = 0.24;
    this.squashVel = -1.9;

    // Reverse depth velocity with physical restitution toward opposite corner in -Z
    const zRestitution = 0.84;
    this.vz = -Math.max(920 * scale, Math.abs(this.vz) * zRestitution);

    // Downward rebound arc so it bounces 2-3 times on floor before rolling off corner
    this.vy = Math.min(this.vy * 0.16, 45 * scale) - 85 * scale;

    // Aim horizontal rebound smoothly beyond the opposite background corner
    const exitDepth = -p.focalZ * 0.68;
    const exitPScale = p.focalZ / (p.focalZ - exitDepth);
    const targetExitScreenX =
      this.exitSide === 'left' ? -p.rWorld * 2.6 : width + p.rWorld * 2.6;
    const targetExitWx = p.camX + (targetExitScreenX - p.camX) / exitPScale;
    const estReboundTime = 1.48;
    this.vx = (targetExitWx - this.wx) / estReboundTime;

    this.spinX = (this.vz / p.rWorld) * 0.72;
    this.spinY = -this.spinY * 0.65 + exitDir * 4.5;
    this.spinZ = (this.vx / p.rWorld) * 0.9;

    this.bounceCount = 0;
  }

  private stepPhysicsSubstep(
    subDt: number,
    width: number,
    height: number,
    floorY: number,
    scale: number,
    ball: BallEntity
  ): void {
    const p = this.getPerspectiveParams(width, height, floorY, scale);
    const gravity = 1680 * scale;

    // Squash spring recovery
    const springF = -260 * this.squashAmt - 18 * this.squashVel;
    this.squashVel += springF * subDt;
    this.squashAmt = clamp(this.squashAmt + this.squashVel * subDt, -0.18, 0.28);

    // Pre-kick arrival: single continuous grounded rolling physics with progressive friction (no abrupt freeze or lerp)
    if (this.isBallPreLaunch()) {
      this.wy = 0;
      this.vy = 0;
      const step = this.advanceArrivalRoll(
        this.wx,
        this.wz,
        this.vx,
        this.vz,
        subDt,
        this.arrivalDecel,
        this.arrivalViscDamp,
        this.arrivalCurveSign,
        this.arrivalCurveRate,
        this.arrivalV0
      );
      const dxStep = step.wx - this.wx;
      const dzStep = step.wz - this.wz;
      this.wx = step.wx;
      this.wz = step.wz;
      this.vx = step.vx;
      this.vz = step.vz;
      // Strict no-slip rolling kinematics: rotation directly matches distance traveled along ground
      this.rotZ += dxStep / p.rWorld;
      this.rotX += dzStep / p.rWorld;
      this.rotY += step.dTheta * 0.65;
      return;
    }

    // Active 3D flight / screen impact / rebound / exit roll
    if (!ball.active) return;

    const airborne = this.wy > 0.01 || this.vy > 0.01;
    if (airborne) {
      this.vy -= gravity * subDt;
      const airDrag = Math.exp(-0.16 * subDt);
      this.vx *= airDrag;
      this.vz *= airDrag;
      this.wy += this.vy * subDt;
      this.wx += this.vx * subDt;
      this.wz += this.vz * subDt;

      this.rotX += this.spinX * subDt;
      this.rotY += this.spinY * subDt;
      this.rotZ += this.spinZ * subDt;
    } else {
      // Rolling cleanly on floor (wy === 0, vy === 0)
      this.wy = 0;
      this.vy = 0;
      this.wx += this.vx * subDt;
      this.wz += this.vz * subDt;

      // Rolling resistance & subtle natural continuation so ball rolls smoothly past corner off-screen
      const rollResist = Math.exp(-0.24 * subDt);
      this.vx *= rollResist;
      this.vz *= rollResist;

      // Keep minimum smooth exit roll velocity so it never stalls mid-screen on narrow windows
      if (this.phase === 'REBOUND_BOUNCE_AND_ROLL') {
        const exitDir = this.exitSide === 'left' ? -1 : 1;
        const minVx = 240 * scale;
        if (Math.abs(this.vx) < minVx) {
          this.vx = exitDir * minVx;
        }
        if (this.vz > -180 * scale) {
          this.vz = lerp(this.vz, -240 * scale, 1 - Math.exp(-2.2 * subDt));
        }
      }

      this.rotZ += (this.vx / p.rWorld) * subDt;
      this.rotX += (this.vz / p.rWorld) * subDt;
      this.rotY += this.spinY * 0.25 * subDt;
    }

    // Floor contact & restitution bounce
    if (this.wy <= 0) {
      this.wy = 0;
      if (this.vy < -95 * scale) {
        const impactSpeed = Math.abs(this.vy);
        this.vy = impactSpeed * 0.54;
        this.vx *= 0.93;
        this.vz *= 0.93;
        this.bounceCount += 1;

        this.squashAxis = 'y';
        this.squashAmt = clamp(impactSpeed / (820 * scale), 0.06, 0.18);
        this.squashVel = -1.2;

        // Couple spin cleanly with floor contact velocity
        this.spinZ = this.vx / p.rWorld;
        this.spinX = this.vz / p.rWorld;
        this.spinY *= 0.65;
      } else {
        this.vy = 0;
      }
    }

    // Screen glass plane collision check
    if (this.phase === 'FLY_TO_SCREEN' && this.wz >= p.zGlass) {
      this.triggerScreenGlassRebound(width, height, floorY, scale);
      this.enterPhase('SCREEN_IMPACT');
    }
  }

  public step(
    dt: number,
    params: {
      petX: number;
      petY: number;
      petYaw: number;
      floorY: number;
      width: number;
      height: number;
      scale: number;
      ball: BallEntity;
      suspendedByUser: boolean;
    }
  ): KickBallOutput {
    const out: KickBallOutput = {
      phase: this.phase,
      desiredPetState: 'idle',
      moveTargetX: null,
      moveSpeedPx: 0,
      targetYaw: null,
      kickSide: this.kickSide,
      kickPosePhase: 'PREPARE',
      kickPoseProgress: 0,
      emitSparkle: false,
      sparkleX: 0,
      sparkleY: 0,
      emitHeart: false,
      glassImpactPulse: { ...this.glassImpactPulse },
      finishedToIdle: false,
    };

    if (this.phase === 'IDLE') {
      return out;
    }

    const { petX, floorY, width, height, scale, ball, suspendedByUser } = params;
    this.phaseTime += dt;

    // Advance glass impact ripple timer
    if (this.glassImpactPulse.active) {
      this.glassImpactPulse.age += dt;
      if (this.glassImpactPulse.age >= this.glassImpactPulse.maxAge) {
        this.glassImpactPulse.active = false;
      }
    }

    // Step fixed-timestep 3D ball physics accumulator
    this.physicsAccum += dt;
    let steps = 0;
    while (this.physicsAccum >= FIXED_SUBSTEP_SEC && steps < 24) {
      this.physicsAccum -= FIXED_SUBSTEP_SEC;
      steps += 1;
      this.stepPhysicsSubstep(FIXED_SUBSTEP_SEC, width, height, floorY, scale, ball);
    }

    if (this.sparkleEvent) {
      this.sparkleEvent = false;
      out.emitSparkle = true;
      out.sparkleX = this.sparkleX;
      out.sparkleY = this.sparkleY;
    }

    this.syncBallEntity(ball, width, height, floorY, scale);

    // If user picks up Ponpon before the kick is struck, pause Ponpon's kick choreography safely while letting the ball roll naturally to rest
    if (suspendedByUser && this.isBallPreLaunch()) {
      out.phase = this.phase;
      out.glassImpactPulse = { ...this.glassImpactPulse };
      return out;
    }

    const p = this.getPerspectiveParams(width, height, floorY, scale);
    const distToSettle = Math.hypot(this.wx - this.settleWx, this.wz - this.settleWz);
    const rollSpeed = Math.hypot(this.vx, this.vz);
    const estStopSec = this.arrivalDecel > 1 ? rollSpeed / this.arrivalDecel : 0;

    switch (this.phase) {
      case 'CORNER_ENTER': {
        out.desiredPetState = 'idle';
        const proj = this.projectBall(width, height, floorY, scale);
        const insideEdge =
          proj.screenX > -p.rWorld * 0.3 && proj.screenX < width + p.rWorld * 0.3;
        if ((insideEdge && this.phaseTime >= 0.14) || this.phaseTime >= 0.45) {
          this.enterPhase('NOTICE_AND_APPROACH');
        }
        break;
      }

      case 'NOTICE_AND_APPROACH': {
        const remX = this.kickSpotX - petX;
        const absRem = Math.abs(remX);
        if (this.phaseTime < 0.22) {
          // Ponpon spots the rolling ball early while it is still approaching
          out.desiredPetState = 'sniff';
          const dirToBall = this.wx >= petX ? 1 : -1;
          out.targetYaw = dirToBall * 0.48;
        } else if (absRem > 10 * scale && this.phaseTime < 2.6) {
          const walkDir = remX >= 0 ? 1 : -1;
          out.desiredPetState = 'walk';
          out.moveTargetX = this.kickSpotX;
          out.moveSpeedPx = PONPON_CONFIG.WALK_SPEED_PX * 1.38 * scale;
          out.targetYaw = walkDir * Math.PI * 0.44;
        } else {
          // Positioned at kick spot: orient cleanly toward incoming ball & begin anticipation as ball enters kicking timing window
          out.desiredPetState = 'idle';
          out.targetYaw = this.kickAimYaw;
          const ballInWindow =
            (estStopSec <= 0.56 && distToSettle <= 155 * scale) ||
            (rollSpeed <= 1.0 && distToSettle <= 30 * scale);
          if (ballInWindow || this.phaseTime >= 3.0) {
            this.enterPhase('PREPARE_STANCE');
          }
        }
        break;
      }

      case 'PREPARE_STANCE': {
        const dur = 0.22;
        out.desiredPetState = 'kickBall';
        out.kickPosePhase = 'PREPARE';
        out.kickPoseProgress = clamp(this.phaseTime / dur, 0, 1);
        out.targetYaw = this.kickAimYaw;
        if (this.phaseTime >= dur) {
          this.enterPhase('KICK_WINDUP');
        }
        break;
      }

      case 'KICK_WINDUP': {
        const dur = 0.28;
        out.desiredPetState = 'kickBall';
        out.kickPosePhase = 'WINDUP';
        out.kickPoseProgress = clamp(this.phaseTime / dur, 0, 1);
        out.targetYaw = this.kickAimYaw;
        const ballReadyToStrike =
          (distToSettle <= 32 * scale && rollSpeed <= 65 * scale) ||
          rollSpeed <= 1.0 ||
          this.phaseTime >= 1.25;
        if (this.phaseTime >= dur && ballReadyToStrike) {
          this.enterPhase('KICK_STRIKE');
        }
        break;
      }

      case 'KICK_STRIKE': {
        const dur = 0.14;
        const prog = clamp(this.phaseTime / dur, 0, 1);
        out.desiredPetState = 'kickBall';
        out.kickPosePhase = 'STRIKE';
        out.kickPoseProgress = prog;
        out.targetYaw = this.kickAimYaw;

        if (!this.contactLaunched && prog >= 0.92) {
          this.contactLaunched = true;
          this.launchBallFromKick(width, height, floorY, scale);
          this.syncBallEntity(ball, width, height, floorY, scale);
          if (this.sparkleEvent) {
            this.sparkleEvent = false;
            out.emitSparkle = true;
            out.sparkleX = this.sparkleX;
            out.sparkleY = this.sparkleY;
          }
          this.enterPhase('KICK_FOLLOW_THROUGH');
        }
        break;
      }

      case 'KICK_FOLLOW_THROUGH': {
        const dur = 0.34;
        out.desiredPetState = 'kickBall';
        out.kickPosePhase = 'FOLLOW_THROUGH';
        out.kickPoseProgress = clamp(this.phaseTime / dur, 0, 1);
        out.targetYaw = this.kickAimYaw;
        if (this.phaseTime >= dur) {
          this.enterPhase('FLY_TO_SCREEN');
        }
        break;
      }

      case 'FLY_TO_SCREEN': {
        out.desiredPetState = 'kickBall';
        out.kickPosePhase = 'RECOVER';
        out.kickPoseProgress = clamp(this.phaseTime / 0.32, 0, 1);
        out.targetYaw = this.kickAimYaw * 0.65;
        // Screen impact transition occurs cleanly inside stepPhysicsSubstep when wz >= zGlass
        if (this.phaseTime >= 1.2 && !this.glassImpactTriggered) {
          this.triggerScreenGlassRebound(width, height, floorY, scale);
          this.enterPhase('SCREEN_IMPACT');
        }
        break;
      }

      case 'SCREEN_IMPACT': {
        out.desiredPetState = 'idle';
        out.targetYaw = clamp(this.kickAimYaw * 0.45, -0.35, 0.35);
        if (!this.impactHeartIssued) {
          this.impactHeartIssued = true;
          out.emitSparkle = true;
          out.sparkleX = this.glassImpactPulse.x;
          out.sparkleY = this.glassImpactPulse.y;
        }
        if (this.phaseTime >= 0.14) {
          this.enterPhase('REBOUND_BOUNCE_AND_ROLL');
        }
        break;
      }

      case 'REBOUND_BOUNCE_AND_ROLL': {
        out.desiredPetState = 'idle';
        const exitDir = this.exitSide === 'left' ? -1 : 1;
        out.targetYaw = exitDir * 0.38;

        if (!this.exitHeartIssued && this.bounceCount >= 1) {
          this.exitHeartIssued = true;
          out.emitHeart = true;
        }

        const proj = this.projectBall(width, height, floorY, scale);
        this.rollExitElapsed += dt;
        if (ball.active && (proj.isOutsideScreen || this.rollExitElapsed >= 4.2)) {
          ball.active = false;
          ball.vx = 0;
          ball.vy = 0;
          ball.vz = 0;
          this.enterPhase('PET_RECOVER');
        }
        break;
      }

      case 'PET_RECOVER': {
        out.desiredPetState = 'idle';
        out.targetYaw = 0;
        if (this.phaseTime >= 0.55) {
          this.cancelCleanly(ball);
          out.finishedToIdle = true;
        }
        break;
      }
    }

    out.phase = this.phase;
    out.kickSide = this.kickSide;
    out.glassImpactPulse = { ...this.glassImpactPulse };
    return out;
  }
}
