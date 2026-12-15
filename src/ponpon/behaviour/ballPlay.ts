import { PONPON_CONFIG } from '../config';
import type { BallEntity, BallSessionPhase } from '../types';

export type BallPlayBeat =
  | 'chase'
  | 'nudge'
  | 'pawPush'
  | 'circle'
  | 'hop'
  | 'observe'
  | 'sniff';

export interface BallPlayOutput {
  phase: BallSessionPhase;
  desiredPetState: 'idle' | 'sniff' | 'walk' | 'run' | 'playBall' | 'hide' | 'peek' | 'groom';
  moveTargetX: number | null;
  moveSpeedPx: number;
  isRunning: boolean;
  targetYaw: number | null;
  ballHopOffsetY: number;
  quadrupedPlayBias: number;
  nudgeLean: number;
  crouchSquash: number;
  pawSwipeSide: -1 | 1;
  pawSwipeAmount: number;
  sniffBoost: number;
  emitSparkle: boolean;
  emitHeart: boolean;
  finishedToIdle: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class BallPlayController {
  public phase: BallSessionPhase = 'IDLE';
  public phaseTime = 0;
  public sessionElapsedSec = 0;
  public sessionTargetSec = 20.0;
  public ballIdleSec = 0;
  public userIdleSec = 0;

  public entrySide: 'left' | 'right' = 'left';
  public exitSide: 'left' | 'right' = 'right';
  public playBeat: BallPlayBeat = 'observe';
  public playBeatTime = 0;
  public playBeatDuration = 0.8;

  private lastBeat: BallPlayBeat | null = null;
  private rng: () => number = Math.random;
  private activePushLock = false;
  private pushTriggeredInBeat = false;
  private hopLaunchedInBeat = false;
  private pawSwipeSide: -1 | 1 = 1;
  private circleDir: -1 | 1 = 1;
  private hopYOffset = 0;
  private hopVy = 0;
  private finalPushSniffTime = 0;
  private finalPushLungeTime = 0;
  private ballExitedElapsed = -1;
  private returnStep: 'walk' | 'turn' | 'relax' = 'walk';
  private returnTargetX = 480;
  private returnRelaxDoneHeart = false;

  public isActive(): boolean {
    return this.phase !== 'IDLE';
  }

  public isCommittedToEdgeExit(): boolean {
    return this.phase === 'CHASE_EDGE' || this.phase === 'HIDE' || this.phase === 'RETURN';
  }

  public startSession(params: {
    petX: number;
    width: number;
    floorY: number;
    scale: number;
    ball: BallEntity;
    rng?: () => number;
  }): boolean {
    if (this.phase !== 'IDLE') {
      return false;
    }

    this.rng = params.rng ?? Math.random;
    const { petX, width, floorY, scale, ball } = params;
    const r = ball.radiusPx * scale;

    this.entrySide = petX >= width * 0.48 ? 'left' : 'right';
    const enterDir = this.entrySide === 'left' ? 1 : -1;
    const startX = this.entrySide === 'left' ? -r - 24 * scale : width + r + 24 * scale;
    const stopX = clamp(
      petX - enterDir * (98 + this.rng() * 44) * scale,
      115 * scale,
      width - 115 * scale
    );
    const travelDist = Math.abs(stopX - startX);

    ball.active = true;
    ball.dragging = false;
    ball.x = startX;
    ball.y = floorY - 14 * scale;
    ball.vx = enterDir * travelDist * 1.65;
    ball.vy = -95;
    ball.rotX = 0;
    ball.rotZ = 0;

    this.phase = 'BALL_ENTERING';
    this.phaseTime = 0;
    this.sessionElapsedSec = 0;
    this.sessionTargetSec = 17.5 + this.rng() * 2.0;
    this.ballIdleSec = 0;
    this.userIdleSec = 10.0;
    this.activePushLock = false;
    this.pushTriggeredInBeat = false;
    this.hopLaunchedInBeat = false;
    this.hopYOffset = 0;
    this.hopVy = 0;
    this.lastBeat = null;
    this.finalPushSniffTime = 0;
    this.finalPushLungeTime = 0;
    this.ballExitedElapsed = -1;
    this.returnStep = 'walk';
    this.returnRelaxDoneHeart = false;

    return true;
  }

  public notifyUserInteraction(params: { isDragging?: boolean; ball?: BallEntity }): void {
    this.userIdleSec = 0;
    this.ballIdleSec = 0;

    if (this.phase === 'FINAL_PUSH' || (this.phase === 'BALL_EXITING' && params.ball?.active)) {
      this.enterPhase('PLAYING');
      this.startBeat('observe', 0.45);
    }
  }

  public cancelCleanly(): void {
    this.phase = 'IDLE';
    this.phaseTime = 0;
    this.activePushLock = false;
    this.pushTriggeredInBeat = false;
    this.hopLaunchedInBeat = false;
    this.hopYOffset = 0;
    this.hopVy = 0;
    this.finalPushSniffTime = 0;
    this.finalPushLungeTime = 0;
    this.ballExitedElapsed = -1;
  }

  private enterPhase(next: BallSessionPhase): void {
    this.phase = next;
    this.phaseTime = 0;
    this.activePushLock = false;
    this.pushTriggeredInBeat = false;
    this.hopLaunchedInBeat = false;
    this.hopYOffset = 0;
    this.hopVy = 0;
    this.finalPushSniffTime = 0;
    this.finalPushLungeTime = 0;
    this.ballExitedElapsed = -1;
  }

  private startBeat(beat: BallPlayBeat, durationSec: number): void {
    this.playBeat = beat;
    this.playBeatTime = 0;
    this.playBeatDuration = durationSec;
    this.pushTriggeredInBeat = false;
    this.hopLaunchedInBeat = false;
    this.activePushLock = beat === 'nudge' || beat === 'pawPush' || beat === 'hop';
    this.lastBeat = beat;
    if (beat === 'circle') {
      this.circleDir = this.rng() < 0.5 ? -1 : 1;
    }
  }

  private chooseNextBeat(
    distToBall: number,
    scale: number,
    waitingForEnd: boolean,
    wallBlocked: boolean
  ): void {
    if (waitingForEnd) {
      this.startBeat('observe', 1.3);
      return;
    }

    if (distToBall > 96 * scale) {
      this.startBeat('chase', 2.6);
      return;
    }

    if (wallBlocked && this.lastBeat !== 'circle') {
      // Naturally walk around to the wall side before pushing back toward center
      this.startBeat('circle', 1.05);
      return;
    }

    const pool: Array<{ beat: BallPlayBeat; weight: number; minD: number; maxD: number }> = [
      { beat: 'nudge', weight: 28, minD: 0.64, maxD: 0.78 },
      { beat: 'pawPush', weight: 26, minD: 0.66, maxD: 0.80 },
      { beat: 'circle', weight: 16, minD: 1.05, maxD: 1.45 },
      { beat: 'hop', weight: 10, minD: 0.62, maxD: 0.74 },
      { beat: 'sniff', weight: 12, minD: 0.75, maxD: 1.05 },
      { beat: 'observe', weight: 12, minD: 0.65, maxD: 1.05 },
    ];

    const filtered = pool.filter((item) => item.beat !== this.lastBeat);
    const total = filtered.reduce((acc, item) => acc + item.weight, 0);
    let r = this.rng() * total;
    let chosen = filtered[0];
    for (const item of filtered) {
      r -= item.weight;
      if (r <= 0) {
        chosen = item;
        break;
      }
    }
    const dur = chosen.minD + this.rng() * (chosen.maxD - chosen.minD);
    this.startBeat(chosen.beat, dur);
  }

  public step(
    dt: number,
    params: {
      petX: number;
      petY: number;
      petYaw: number;
      floorY: number;
      width: number;
      scale: number;
      ball: BallEntity;
      suspendedByUser: boolean;
    }
  ): BallPlayOutput {
    const out: BallPlayOutput = {
      phase: this.phase,
      desiredPetState: 'idle',
      moveTargetX: null,
      moveSpeedPx: 0,
      isRunning: false,
      targetYaw: null,
      ballHopOffsetY: 0,
      quadrupedPlayBias: 0,
      nudgeLean: 0,
      crouchSquash: 0,
      pawSwipeSide: this.pawSwipeSide,
      pawSwipeAmount: 0,
      sniffBoost: 0,
      emitSparkle: false,
      emitHeart: false,
      finishedToIdle: false,
    };

    if (this.phase === 'IDLE') {
      return out;
    }

    const { petX, width, scale, ball, suspendedByUser } = params;
    const r = ball.radiusPx * scale;

    this.phaseTime += dt;
    this.sessionElapsedSec += dt;

    if (ball.dragging) {
      this.userIdleSec = 0;
      this.ballIdleSec = 0;
    } else {
      this.userIdleSec += dt;
      this.ballIdleSec += dt;
    }

    if (suspendedByUser && !this.isCommittedToEdgeExit()) {
      this.activePushLock = false;
      this.hopYOffset = 0;
      this.hopVy = 0;
      out.phase = this.phase;
      return out;
    }

    if (this.hopYOffset < 0 || this.hopVy < 0) {
      this.hopVy += 1080 * dt;
      this.hopYOffset += this.hopVy * dt;
      if (this.hopYOffset >= 0) {
        this.hopYOffset = 0;
        this.hopVy = 0;
      }
    }
    out.ballHopOffsetY = this.hopYOffset;

    const dxBall = ball.x - petX;
    const distBall = Math.abs(dxBall);
    const dirToBall: -1 | 1 = dxBall >= 0 ? 1 : -1;
    const nearLeftWall = ball.x < 125 * scale && dirToBall < 0;
    const nearRightWall = ball.x > width - 125 * scale && dirToBall > 0;
    const wallBlocked = nearLeftWall || nearRightWall;

    switch (this.phase) {
      case 'BALL_ENTERING': {
        out.desiredPetState = 'idle';
        const insideBounds = ball.x > r + 24 * scale && ball.x < width - r - 24 * scale;
        if (insideBounds || this.phaseTime > 1.4) {
          this.enterPhase('NOTICE_BALL');
        }
        break;
      }

      case 'NOTICE_BALL': {
        out.desiredPetState = 'idle';
        const ballSettled = Math.abs(ball.vx) < 28 && Math.abs(ball.vy) < 25;
        if ((ballSettled && this.phaseTime >= 0.65) || this.phaseTime >= 1.65) {
          this.enterPhase('INSPECT_BALL');
        }
        break;
      }

      case 'INSPECT_BALL': {
        if (distBall > 90 * scale) {
          const stopX = clamp(ball.x - dirToBall * 82 * scale, 32, width - 32);
          out.desiredPetState = 'walk';
          out.moveTargetX = stopX;
          out.moveSpeedPx = PONPON_CONFIG.WALK_SPEED_PX * 1.12 * scale;
          out.targetYaw = dirToBall * Math.PI * 0.5;
          out.quadrupedPlayBias = 1.0;
        } else {
          out.desiredPetState = 'sniff';
          out.quadrupedPlayBias = 1.0;
          out.sniffBoost = 0.85;
          out.targetYaw = dirToBall * Math.PI * 0.40;
          if (this.phaseTime >= 0.85) {
            this.enterPhase('PLAYING');
            this.ballIdleSec = 0;
            this.chooseNextBeat(distBall, scale, false, wallBlocked);
          }
        }
        break;
      }

      case 'PLAYING': {
        if (!ball.active) {
          this.cancelCleanly();
          out.finishedToIdle = true;
          break;
        }

        if (ball.dragging) {
          out.desiredPetState = 'idle';
          out.quadrupedPlayBias = 0.0;
          this.activePushLock = false;
          this.startBeat('observe', 0.45);
          break;
        }

        const userActivelyEngaged = this.userIdleSec < 9.5;
        const pastMinSession = this.sessionElapsedSec >= this.sessionTargetSec;
        const pauseAutonomousNudge =
          !userActivelyEngaged && this.sessionElapsedSec >= this.sessionTargetSec - 2.6;

        const inactivityTimedOut = this.ballIdleSec >= 10.0;
        const normalSessionReadyToEnd = pastMinSession && !userActivelyEngaged;

        if (!this.activePushLock && (inactivityTimedOut || normalSessionReadyToEnd)) {
          this.exitSide = ball.x < width * 0.5 ? 'left' : 'right';
          this.enterPhase('FINAL_PUSH');
          break;
        }

        this.playBeatTime += dt;
        out.quadrupedPlayBias = 1.0;

        if (
          (this.playBeat === 'observe' || this.playBeat === 'sniff') &&
          distBall > 106 * scale &&
          Math.abs(ball.vy) < 40
        ) {
          this.startBeat('chase', 2.6);
        }

        switch (this.playBeat) {
          case 'chase': {
            if (distBall <= 86 * scale) {
              this.chooseNextBeat(distBall, scale, pauseAutonomousNudge, wallBlocked);
            } else {
              const targetX = clamp(ball.x - dirToBall * 82 * scale, 28, width - 28);
              out.desiredPetState = 'playBall';
              out.moveTargetX = targetX;
              out.moveSpeedPx =
                PONPON_CONFIG.WALK_SPEED_PX * (distBall > 185 * scale ? 1.48 : 1.18) * scale;
              out.isRunning = distBall > 185 * scale;
              out.targetYaw = dirToBall * Math.PI * 0.5;
              if (this.playBeatTime >= this.playBeatDuration) {
                this.chooseNextBeat(distBall, scale, pauseAutonomousNudge, wallBlocked);
              }
            }
            break;
          }

          case 'nudge': {
            if (distBall > 104 * scale && !this.pushTriggeredInBeat) {
              this.startBeat('chase', 2.4);
              break;
            }
            const p = clamp(this.playBeatTime / Math.max(0.1, this.playBeatDuration), 0, 1);
            out.targetYaw = dirToBall * Math.PI * 0.40;

            if (p < 0.34) {
              // Gentle anticipation crouch & nose aim before stepping into ball
              const w = p / 0.34;
              out.desiredPetState = 'idle';
              out.nudgeLean = -0.32 * Math.sin(w * Math.PI * 0.5);
              out.crouchSquash = 0.045 * Math.sin(w * Math.PI);
            } else if (p < 0.66) {
              // Smooth forward step + nose push-through into the ball outer surface
              const s = (p - 0.34) / 0.32;
              out.desiredPetState = 'playBall';
              out.nudgeLean = Math.sin(s * Math.PI * 0.65);
              if (!this.pushTriggeredInBeat) {
                out.moveTargetX = clamp(ball.x - dirToBall * 74 * scale, 26, width - 26);
                out.moveSpeedPx = PONPON_CONFIG.WALK_SPEED_PX * 0.72 * scale;
              }
              if (!this.pushTriggeredInBeat && p >= 0.44) {
                this.pushTriggeredInBeat = true;
                const pushDir: -1 | 1 = nearLeftWall ? 1 : nearRightWall ? -1 : dirToBall;
                ball.vx = pushDir * (145 + this.rng() * 65) * scale;
                ball.vy = -28;
                this.ballIdleSec = 0;
                out.emitSparkle = true;
              }
            } else {
              // Calm follow-through & settle back onto all fours
              const f = (p - 0.66) / 0.34;
              out.desiredPetState = 'idle';
              out.nudgeLean = 0.78 * (1 - f);
            }

            if (p >= 1) {
              this.activePushLock = false;
              this.chooseNextBeat(distBall, scale, pauseAutonomousNudge, wallBlocked);
            }
            break;
          }

          case 'pawPush': {
            if (distBall > 104 * scale && !this.pushTriggeredInBeat) {
              this.startBeat('chase', 2.4);
              break;
            }
            const p = clamp(this.playBeatTime / Math.max(0.1, this.playBeatDuration), 0, 1);
            out.desiredPetState = 'idle';
            out.targetYaw = dirToBall * Math.PI * 0.36;
            // Use foreground paw so swipe reaches clearly beside/in front of the ball
            this.pawSwipeSide = dirToBall > 0 ? -1 : 1;
            out.pawSwipeSide = this.pawSwipeSide;
            const swipeEnv = p < 0.14 ? 0 : Math.sin(clamp((p - 0.14) / 0.80, 0, 1) * Math.PI);
            out.pawSwipeAmount = Math.pow(clamp(swipeEnv, 0, 1), 0.85);
            out.nudgeLean = 0.25 * out.pawSwipeAmount;

            if (!this.pushTriggeredInBeat && p >= 0.48) {
              this.pushTriggeredInBeat = true;
              const pushDir: -1 | 1 = nearLeftWall ? 1 : nearRightWall ? -1 : dirToBall;
              ball.vx = pushDir * (195 + this.rng() * 85) * scale;
              ball.vy = -52;
              this.ballIdleSec = 0;
              out.emitSparkle = true;
            }
            if (p >= 1) {
              this.activePushLock = false;
              this.chooseNextBeat(distBall, scale, pauseAutonomousNudge, wallBlocked);
            }
            break;
          }

          case 'circle': {
            const sideOffset = (88 + 14 * Math.sin(this.playBeatTime * 2.6)) * scale * this.circleDir;
            const orbitX = clamp(ball.x + sideOffset, 32, width - 32);
            const dxOrb = orbitX - petX;
            if (Math.abs(dxOrb) > 12) {
              out.desiredPetState = 'walk';
              out.moveTargetX = orbitX;
              out.moveSpeedPx = PONPON_CONFIG.WALK_SPEED_PX * 0.96 * scale;
              out.targetYaw = (dxOrb >= 0 ? 1 : -1) * Math.PI * 0.44;
            } else {
              out.desiredPetState = 'sniff';
              out.sniffBoost = 0.7;
              out.targetYaw = dirToBall * Math.PI * 0.38;
            }
            if (this.playBeatTime >= this.playBeatDuration) {
              this.chooseNextBeat(distBall, scale, pauseAutonomousNudge, wallBlocked);
            }
            break;
          }

          case 'hop': {
            const p = clamp(this.playBeatTime / Math.max(0.1, this.playBeatDuration), 0, 1);
            out.desiredPetState = 'idle';
            out.targetYaw = dirToBall * Math.PI * 0.30;
            if (p < 0.24) {
              out.crouchSquash = 0.065 * Math.sin((p / 0.24) * Math.PI * 0.5);
            } else if (!this.hopLaunchedInBeat) {
              this.hopLaunchedInBeat = true;
              this.hopVy = -142;
              this.hopYOffset = -1;
            }
            if (p >= 1 && this.hopYOffset === 0) {
              this.activePushLock = false;
              this.chooseNextBeat(distBall, scale, pauseAutonomousNudge, wallBlocked);
            }
            break;
          }

          case 'sniff': {
            out.desiredPetState = 'sniff';
            out.sniffBoost = 0.85;
            out.targetYaw = dirToBall * Math.PI * 0.38;
            if (this.playBeatTime >= this.playBeatDuration) {
              this.chooseNextBeat(distBall, scale, pauseAutonomousNudge, wallBlocked);
            }
            break;
          }

          case 'observe':
          default: {
            out.desiredPetState = 'idle';
            out.targetYaw = dirToBall * Math.PI * 0.34;
            if (this.playBeatTime >= this.playBeatDuration && !pauseAutonomousNudge) {
              this.chooseNextBeat(distBall, scale, false, wallBlocked);
            }
            break;
          }
        }
        break;
      }

      case 'FINAL_PUSH': {
        if (!ball.active) {
          this.cancelCleanly();
          out.finishedToIdle = true;
          break;
        }
        if (ball.dragging) {
          this.enterPhase('PLAYING');
          this.startBeat('observe', 0.45);
          break;
        }

        const exitDir = this.exitSide === 'left' ? -1 : 1;
        const approachX = clamp(ball.x - exitDir * 86 * scale, 28, width - 28);
        const rem = approachX - petX;
        out.quadrupedPlayBias = 1.0;

        if (Math.abs(rem) > 12 * scale && this.finalPushSniffTime === 0) {
          const walkDir = rem >= 0 ? 1 : -1;
          out.desiredPetState = 'walk';
          out.moveTargetX = approachX;
          out.moveSpeedPx = PONPON_CONFIG.WALK_SPEED_PX * 1.12 * scale;
          out.targetYaw = walkDir * Math.PI * 0.5;
        } else if (this.finalPushSniffTime < 0.38) {
          this.finalPushSniffTime += dt;
          const w = clamp(this.finalPushSniffTime / 0.38, 0, 1);
          out.desiredPetState = 'sniff';
          out.sniffBoost = 0.9;
          out.nudgeLean = -0.30 * w;
          out.crouchSquash = 0.045 * w;
          out.targetYaw = exitDir * Math.PI * 0.42;
        } else {
          this.finalPushLungeTime += dt;
          const lp = clamp(this.finalPushLungeTime / 0.22, 0, 1);
          out.desiredPetState = 'playBall';
          out.targetYaw = exitDir * Math.PI * 0.42;
          out.nudgeLean = Math.sin(lp * Math.PI * 0.5);
          out.moveTargetX = clamp(ball.x - exitDir * 72 * scale, 26, width - 26);
          out.moveSpeedPx = PONPON_CONFIG.WALK_SPEED_PX * 0.95 * scale;

          if (lp >= 1) {
            const distToEdge =
              this.exitSide === 'left' ? ball.x + r + 26 * scale : width - ball.x + r + 26 * scale;
            ball.vx = exitDir * clamp(distToEdge * 1.55 + 220, 440, 680);
            ball.vy = -56;
            out.emitSparkle = true;
            this.enterPhase('BALL_EXITING');
          }
        }
        break;
      }

      case 'BALL_EXITING': {
        const exitDir = this.exitSide === 'left' ? -1 : 1;
        out.desiredPetState = 'idle';
        out.quadrupedPlayBias = clamp(1.0 - this.phaseTime * 0.85, 0.25, 1.0);
        out.nudgeLean = Math.max(0, 1.0 - this.phaseTime / 0.25) * 0.85;
        out.targetYaw = exitDir * Math.PI * 0.45;

        const offLeft = ball.x < -r - 22 * scale;
        const offRight = ball.x > width + r + 22 * scale;
        if (ball.active && (offLeft || offRight)) {
          ball.active = false;
          ball.vx = 0;
          ball.vy = 0;
          this.ballExitedElapsed = 0;
        } else if (!ball.active) {
          this.ballExitedElapsed = Math.max(0, this.ballExitedElapsed) + dt;
        }

        if ((!ball.active && this.ballExitedElapsed >= 0.25 && this.phaseTime >= 0.55) || this.phaseTime >= 2.8) {
          ball.active = false;
          this.enterPhase('CHASE_EDGE');
        }
        break;
      }

      case 'CHASE_EDGE': {
        const exitDir = this.exitSide === 'left' ? -1 : 1;
        const edgeX =
          this.exitSide === 'left'
            ? PONPON_CONFIG.HIDE_PEEK_OFFSET_PX * scale
            : width - PONPON_CONFIG.HIDE_PEEK_OFFSET_PX * scale;
        const rem = edgeX - petX;
        if (Math.abs(rem) > 10 * scale) {
          out.desiredPetState = 'run';
          out.moveTargetX = edgeX;
          out.moveSpeedPx = PONPON_CONFIG.RUN_SPEED_PX * 0.85 * scale;
          out.isRunning = true;
          out.targetYaw = exitDir * Math.PI * 0.5;
        } else {
          this.enterPhase('HIDE');
        }
        break;
      }

      case 'HIDE': {
        out.desiredPetState = 'peek';
        const basePeekYaw = this.exitSide === 'left' ? -Math.PI * 0.70 : Math.PI * 0.70;
        out.targetYaw = basePeekYaw + Math.sin(this.phaseTime * 1.4) * 0.05;

        const tuckOutX = this.exitSide === 'left' ? -36 * scale : width + 36 * scale;
        const peekX =
          this.exitSide === 'left'
            ? PONPON_CONFIG.HIDE_PEEK_OFFSET_PX * scale
            : width - PONPON_CONFIG.HIDE_PEEK_OFFSET_PX * scale;

        if (this.phaseTime < 0.65) {
          out.moveTargetX = peekX;
        } else if (this.phaseTime < 1.55) {
          out.moveTargetX = tuckOutX;
        } else {
          this.returnStep = 'walk';
          this.returnRelaxDoneHeart = false;
          this.returnTargetX = clamp(
            width * (this.exitSide === 'left' ? 0.22 : 0.78),
            120 * scale,
            width - 120 * scale
          );
          this.enterPhase('RETURN');
        }
        break;
      }

      case 'RETURN': {
        if (this.returnStep === 'walk') {
          const rem = this.returnTargetX - petX;
          if (Math.abs(rem) > 12 * scale) {
            const walkDir = rem >= 0 ? 1 : -1;
            out.desiredPetState = 'walk';
            out.moveTargetX = this.returnTargetX;
            out.moveSpeedPx = PONPON_CONFIG.WALK_SPEED_PX * 1.15 * scale;
            out.targetYaw = walkDir * Math.PI * 0.5;
          } else {
            this.returnStep = 'turn';
            this.phaseTime = 0;
          }
        } else if (this.returnStep === 'turn') {
          out.desiredPetState = 'idle';
          out.targetYaw = 0;
          if (this.phaseTime >= 0.38) {
            this.returnStep = 'relax';
            this.phaseTime = 0;
          }
        } else {
          out.desiredPetState = 'sniff';
          out.targetYaw = 0;
          out.sniffBoost = 0.5;
          if (!this.returnRelaxDoneHeart && this.phaseTime >= 0.22) {
            this.returnRelaxDoneHeart = true;
            out.emitHeart = true;
          }
          if (this.phaseTime >= 0.85) {
            this.enterPhase('IDLE');
            out.finishedToIdle = true;
          }
        }
        break;
      }
    }

    out.phase = this.phase;
    return out;
  }
}
