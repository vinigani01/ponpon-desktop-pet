import { PONPON_CONFIG } from '../config';
import { clamp, lerp, normalizeAngle } from '../animation/transitions';

export type ZoomiesPhase =
  | 'idle'
  | 'excited'
  | 'accelerating'
  | 'sprinting'
  | 'turning'
  | 'hopping'
  | 'pausing'
  | 'decelerating'
  | 'recovering';

export type ZoomiesRecoveryStep = 'steady' | 'exhale' | 'sniff' | 'groom';

export interface ZoomiesStepOutput {
  phase: ZoomiesPhase;
  phaseTime: number;
  x: number;
  yOffset: number; // <= 0 (negative lifts Ponpon off floor during hop)
  vx: number;
  yaw: number;
  tilt: number;
  pitch: number;
  squash: number;
  upright: number;
  headYawLead: number;
  headPitchOffset: number;
  earPerk: number;
  sniffBob: number;
  eyeAlertness: number;
  hopAirFactor: number;
  spineFlex: number;
  speedNorm: number;
  recoveryStep: ZoomiesRecoveryStep;
  exhaleProgress: number;
  emitExhale: boolean;
  emitSparkle: boolean;
  finished: boolean;
}

export class ZoomiesController {
  public active = false;
  public phase: ZoomiesPhase = 'idle';
  public phaseTime = 0;
  public phaseDuration = 0.36;
  public totalTime = 0;
  public totalDuration = 9.5;

  private x = 640;
  private vx = 0;
  private yaw = 0;
  private dir: -1 | 1 = 1;
  private desiredDir: -1 | 1 = 1;
  private targetX = 640;
  private targetSpeed = 0;

  private turnMode: 'curve' | 'edge' = 'curve';
  private turnDuration = 0.34;
  private turnStartYaw = 0;
  private turnTargetYaw = 0;
  private turnCooldown = 0;

  private hopCount = 0;
  private burstCount = 0;
  private lastEdgeTouched: 'none' | 'left' | 'right' = 'none';
  private surgeMult = 1.0;
  private exhaleEmitted = false;

  private tilt = 0;
  private pitch = 0;
  private squash = 0;
  private upright = 0;
  private headYawLead = 0;
  private spineFlex = 0;
  private yOffset = 0;
  private hopAirFactor = 0;

  private rng: () => number = Math.random;

  public start(params: {
    x: number;
    yaw: number;
    width: number;
    scale: number;
    rng?: () => number;
  }): void {
    this.rng = params.rng ?? Math.random;
    const rand = this.rng;

    this.active = true;
    this.phase = 'excited';
    this.phaseTime = 0;
    this.phaseDuration = 0.32 + rand() * 0.10;
    this.totalTime = 0;
    // Varied natural zoomies duration: 7.5 - 12.5 seconds
    this.totalDuration = 7.5 + rand() * 5.0;

    this.x = params.x;
    this.vx = 0;
    this.yaw = normalizeAngle(params.yaw);

    const margin = this.getMargin(params.width, params.scale);
    const midX = params.width * 0.5;
    // Always start dashing toward the side with the longer open runway
    if (params.x < midX - 40 * params.scale) {
      this.dir = 1;
    } else if (params.x > midX + 40 * params.scale) {
      this.dir = -1;
    } else {
      const nearLeft = params.x < margin + 70 * params.scale;
      const nearRight = params.x > params.width - margin - 70 * params.scale;
      this.dir = nearLeft ? 1 : nearRight ? -1 : rand() < 0.5 ? 1 : -1;
    }
    this.desiredDir = this.dir;
    this.targetX = this.pickTargetInDirection(this.dir, params.width, params.scale);
    this.targetSpeed = PONPON_CONFIG.ZOOMIES_SPEED_PX * params.scale;

    this.hopCount = 0;
    this.burstCount = 0;
    this.lastEdgeTouched = 'none';
    this.turnCooldown = 1.1;
    this.surgeMult = 1.0;
    this.exhaleEmitted = false;

    this.tilt = 0;
    this.pitch = 0;
    this.squash = 0;
    this.upright = 0.25;
    this.headYawLead = 0;
    this.spineFlex = 0;
    this.yOffset = 0;
    this.hopAirFactor = 0;
  }

  public stop(): void {
    this.active = false;
    this.phase = 'idle';
    this.vx = 0;
    this.yOffset = 0;
    this.hopAirFactor = 0;
  }

  private getMargin(width: number, scale: number): number {
    return clamp(Math.max(PONPON_CONFIG.EDGE_PADDING_PX, 78 * scale), 48, Math.max(60, width * 0.22));
  }

  private pickTargetInDirection(dir: -1 | 1, width: number, scale: number): number {
    const rand = this.rng;
    const margin = this.getMargin(width, scale);
    const minX = margin;
    const maxX = Math.max(margin + 60, width - margin);
    const span = maxX - minX;
    // Commit to a genuinely long cross-screen dash (at least 58% of runway or 360px)
    const minDash = Math.min(span * 0.62, 360 * scale);

    if (dir > 0) {
      const lo = clamp(this.x + minDash, minX + span * 0.55, maxX);
      const hi = maxX;
      return lo + rand() * Math.max(10, hi - lo);
    } else {
      const lo = minX;
      const hi = clamp(this.x - minDash, minX, maxX - span * 0.55);
      return lo + rand() * Math.max(10, hi - lo);
    }
  }

  private enterPhase(next: ZoomiesPhase, duration: number): void {
    this.phase = next;
    this.phaseTime = 0;
    this.phaseDuration = duration;
  }

  private beginTurn(nextDir: -1 | 1, mode: 'curve' | 'edge', width: number, scale: number): void {
    this.desiredDir = nextDir;
    this.turnMode = mode;
    this.turnStartYaw = normalizeAngle(this.yaw);
    this.turnTargetYaw = nextDir > 0 ? Math.PI * 0.45 : -Math.PI * 0.45;
    this.turnDuration = mode === 'edge' ? 0.34 + this.rng() * 0.06 : 0.32 + this.rng() * 0.08;
    this.targetX = this.pickTargetInDirection(nextDir, width, scale);
    this.enterPhase('turning', this.turnDuration);
  }

  public step(dt: number, params: { width: number; scale: number }): ZoomiesStepOutput {
    const rand = this.rng;
    const { width, scale } = params;
    const margin = this.getMargin(width, scale);
    const minBoundX = Math.max(36, margin * 0.58);
    const maxBoundX = Math.max(minBoundX + 40, width - margin * 0.58);

    this.totalTime += dt;
    this.phaseTime += dt;
    if (this.phase === 'sprinting') {
      this.turnCooldown = Math.max(0, this.turnCooldown - dt);
    }

    let emitSparkle = false;
    let emitExhale = false;
    let exhaleProgress = -1;
    let sniffBob = 0;
    let earPerk = 0.08;
    let headPitchOffset = 0;
    let eyeAlertness = 1.0;
    let recoveryStep: ZoomiesRecoveryStep = 'steady';

    const smooth = (speed: number) => 1 - Math.exp(-speed * dt);

    switch (this.phase) {
      case 'excited': {
        const u = clamp(this.phaseTime / Math.max(0.1, this.phaseDuration), 0, 1);
        this.vx = lerp(this.vx, 0, smooth(14));
        const desiredYaw = this.dir > 0 ? Math.PI * 0.44 : -Math.PI * 0.44;
        this.yaw = normalizeAngle(this.yaw + normalizeAngle(desiredYaw - this.yaw) * smooth(10));
        this.upright = lerp(this.upright, u < 0.45 ? 0.35 : 0.02, smooth(12));
        this.squash = lerp(this.squash, u < 0.45 ? 0.04 : 0.09, smooth(14));
        this.pitch = lerp(this.pitch, u < 0.45 ? -0.04 : 0.07, smooth(12));
        this.tilt = lerp(this.tilt, 0, smooth(12));
        this.headYawLead = lerp(this.headYawLead, this.dir * 0.12, smooth(12));
        this.spineFlex = lerp(this.spineFlex, 0, smooth(12));
        this.yOffset = 0;
        this.hopAirFactor = 0;
        earPerk = 0.14;
        headPitchOffset = u < 0.5 ? 0.11 : -0.02;
        eyeAlertness = 1.0;

        if (this.phaseTime >= this.phaseDuration) {
          emitSparkle = true;
          this.burstCount = 1;
          this.surgeMult = 1.02 + rand() * 0.14;
          this.turnCooldown = 1.15;
          this.enterPhase('accelerating', 0.32 + rand() * 0.10);
        }
        break;
      }

      case 'accelerating': {
        const u = clamp(this.phaseTime / Math.max(0.1, this.phaseDuration), 0, 1);
        const ease = u * u * (3 - 2 * u);
        const sprintBase = PONPON_CONFIG.ZOOMIES_SPEED_PX * scale * this.surgeMult;
        this.targetSpeed = this.dir * sprintBase;
        this.vx = lerp(this.vx, this.targetSpeed * (0.42 + 0.58 * ease), smooth(9.5));

        const targetYaw = this.dir > 0 ? Math.PI * 0.45 : -Math.PI * 0.45;
        this.yaw = normalizeAngle(this.yaw + normalizeAngle(targetYaw - this.yaw) * smooth(14));
        this.upright = lerp(this.upright, 0, smooth(16));
        this.squash = lerp(this.squash, -0.02 * ease, smooth(12));
        this.pitch = lerp(this.pitch, 0.11 * ease, smooth(10));
        this.tilt = lerp(this.tilt, 0, smooth(10));
        this.headYawLead = lerp(this.headYawLead, 0, smooth(10));
        this.spineFlex = lerp(this.spineFlex, 0, smooth(10));
        this.yOffset = 0;
        this.hopAirFactor = 0;
        earPerk = 0.08;
        headPitchOffset = 0.04;

        if (this.phaseTime >= this.phaseDuration) {
          this.turnCooldown = 1.10;
          this.enterPhase('sprinting', 1.25 + rand() * 0.90);
        }
        break;
      }

      case 'sprinting': {
        if (this.totalTime >= this.totalDuration) {
          this.enterPhase('decelerating', 0.72 + rand() * 0.22);
          break;
        }

        const burstWave = 1.0 + 0.08 * Math.sin(this.phaseTime * 4.8);
        const sprintSpd = PONPON_CONFIG.ZOOMIES_SPEED_PX * scale * this.surgeMult * burstWave;
        this.vx = lerp(this.vx, this.dir * sprintSpd, smooth(10.0));

        const targetYaw = this.dir > 0 ? Math.PI * 0.45 : -Math.PI * 0.45;
        this.yaw = normalizeAngle(this.yaw + normalizeAngle(targetYaw - this.yaw) * smooth(15));
        this.upright = lerp(this.upright, 0, smooth(16));
        this.squash = lerp(this.squash, 0, smooth(12));
        this.pitch = lerp(this.pitch, 0.095, smooth(10));
        this.tilt = lerp(this.tilt, 0, smooth(10));
        this.headYawLead = lerp(this.headYawLead, 0, smooth(12));
        this.spineFlex = lerp(this.spineFlex, 0, smooth(12));
        this.yOffset = 0;
        this.hopAirFactor = 0;
        earPerk = 0.06;

        // Edge awareness: turn smoothly away only when genuinely approaching the boundary in current direction
        const distToEdge = this.dir > 0 ? maxBoundX - this.x : this.x - minBoundX;
        if (distToEdge < 42 * scale) {
          const hitSide = this.dir > 0 ? 'right' : 'left';
          if (hitSide !== this.lastEdgeTouched && this.burstCount >= 2 && rand() < 0.30) {
            this.lastEdgeTouched = hitSide;
            this.enterPhase('pausing', 0.42 + rand() * 0.25);
          } else {
            this.lastEdgeTouched = hitSide;
            this.beginTurn(this.dir > 0 ? -1 : 1, 'edge', width, scale);
          }
          break;
        }

        // Occasional rare energetic hop in wide open desktop space (does NOT change direction)
        if (
          this.hopCount < 2 &&
          this.phaseTime > 0.45 &&
          distToEdge > 180 * scale &&
          this.totalTime < this.totalDuration - 1.5 &&
          rand() < dt * 0.48
        ) {
          this.hopCount += 1;
          emitSparkle = true;
          this.enterPhase('hopping', 0.40);
          break;
        }

        // Only turn once the committed cross-screen dash is complete (never short micro-turns!)
        const distTarget = (this.targetX - this.x) * this.dir;
        if (this.turnCooldown <= 0 && (distTarget < 24 * scale || this.phaseTime >= this.phaseDuration)) {
          const nextDir: -1 | 1 = this.dir > 0 ? -1 : 1;
          if (this.burstCount >= 2 && rand() < 0.28) {
            this.enterPhase('pausing', 0.40 + rand() * 0.30);
          } else {
            this.beginTurn(nextDir, 'curve', width, scale);
          }
        }
        break;
      }

      case 'turning': {
        const u = clamp(this.phaseTime / Math.max(0.14, this.phaseDuration), 0, 1);
        const smoothU = u * u * (3 - 2 * u);

        // Smooth banked U-turn: dip briefly at turn apex then launch straight into opposite dash
        const apexDip = Math.sin(u * Math.PI);
        const baseSprint = PONPON_CONFIG.ZOOMIES_SPEED_PX * scale * this.surgeMult;
        const turnSpeedMag =
          this.turnMode === 'edge'
            ? baseSprint * lerp(0.58, 0.22, apexDip)
            : baseSprint * lerp(0.72, 0.34, apexDip);

        const velBlend = smoothU * 2 - 1;
        const forwardSign = this.dir * (1 - smoothU) + this.desiredDir * smoothU;
        this.vx = lerp(this.vx, forwardSign * turnSpeedMag, smooth(14));

        // Smooth curved sweep via front (+Z, yaw=0) so no sudden 180 flip and no 360 in-place spin
        this.yaw = normalizeAngle(lerp(this.turnStartYaw, this.turnTargetYaw, smoothU));

        const leadWindow = Math.sin(u * Math.PI);
        const turnSign = this.desiredDir > this.dir ? 1 : -1;
        this.headYawLead = lerp(this.headYawLead, turnSign * 0.32 * leadWindow, smooth(16));
        this.spineFlex = lerp(this.spineFlex, turnSign * 0.72 * leadWindow, smooth(14));
        this.tilt = lerp(this.tilt, -turnSign * 0.16 * leadWindow, smooth(12));
        this.pitch = lerp(this.pitch, 0.055 * (1 - 0.5 * apexDip), smooth(10));
        this.upright = lerp(this.upright, 0, smooth(14));
        this.squash = lerp(this.squash, 0.03 * apexDip, smooth(12));
        this.yOffset = 0;
        this.hopAirFactor = 0;

        if (velBlend > 0.12) {
          this.dir = this.desiredDir;
        }

        if (this.phaseTime >= this.phaseDuration) {
          this.dir = this.desiredDir;
          this.burstCount += 1;
          this.surgeMult = 0.98 + rand() * 0.18;
          this.turnCooldown = 1.15;
          if (this.totalTime >= this.totalDuration) {
            this.enterPhase('decelerating', 0.7 + rand() * 0.2);
          } else {
            this.enterPhase('sprinting', 1.20 + rand() * 0.90);
          }
        }
        break;
      }

      case 'hopping': {
        const dur = Math.max(0.32, this.phaseDuration);
        const t = this.phaseTime;
        const crouchEnd = 0.085;
        const airEnd = dur - 0.095;
        const sprintSpd = PONPON_CONFIG.ZOOMIES_SPEED_PX * scale * 0.96;
        this.vx = lerp(this.vx, this.dir * sprintSpd, smooth(6));
        this.yaw = normalizeAngle(
          this.yaw + normalizeAngle((this.dir > 0 ? Math.PI * 0.45 : -Math.PI * 0.45) - this.yaw) * smooth(12)
        );
        this.upright = lerp(this.upright, 0, smooth(14));
        this.tilt = lerp(this.tilt, 0, smooth(12));
        this.headYawLead = lerp(this.headYawLead, 0, smooth(12));
        this.spineFlex = lerp(this.spineFlex, 0, smooth(12));

        if (t < crouchEnd) {
          const c = t / crouchEnd;
          this.yOffset = 0;
          this.hopAirFactor = 0;
          this.squash = lerp(this.squash, 0.11 * Math.sin(c * Math.PI * 0.5), smooth(24));
          this.pitch = lerp(this.pitch, 0.04, smooth(16));
        } else if (t < airEnd) {
          const a = (t - crouchEnd) / Math.max(0.05, airEnd - crouchEnd);
          const arc = Math.sin(a * Math.PI);
          const maxHopPx = 26 * scale;
          this.yOffset = -maxHopPx * arc;
          this.hopAirFactor = arc;
          this.squash = lerp(this.squash, -0.04 * arc, smooth(18));
          this.pitch = lerp(-0.10, 0.12, a);
        } else {
          const l = clamp((t - airEnd) / Math.max(0.04, dur - airEnd), 0, 1);
          this.yOffset = 0;
          this.hopAirFactor = 0;
          this.squash = lerp(this.squash, 0.11 * Math.sin((1 - l) * Math.PI * 0.7), smooth(22));
          this.pitch = lerp(this.pitch, 0.06, smooth(14));
        }

        if (this.phaseTime >= dur) {
          this.yOffset = 0;
          this.hopAirFactor = 0;
          this.enterPhase('sprinting', 0.85 + rand() * 0.75);
        }
        break;
      }

      case 'pausing': {
        const u = clamp(this.phaseTime / Math.max(0.1, this.phaseDuration), 0, 1);
        this.vx = lerp(this.vx, 0, smooth(13));
        const pauseYaw = this.dir * 0.42;
        this.yaw = normalizeAngle(this.yaw + normalizeAngle(pauseYaw - this.yaw) * smooth(10));
        this.upright = lerp(this.upright, 0.62, smooth(11));
        this.squash = lerp(this.squash, u < 0.25 ? 0.04 : 0, smooth(12));
        this.pitch = lerp(this.pitch, 0, smooth(12));
        this.tilt = lerp(this.tilt, 0, smooth(12));
        this.headYawLead = lerp(this.headYawLead, 0.18 * Math.sin(this.phaseTime * 11), smooth(14));
        this.spineFlex = lerp(this.spineFlex, 0, smooth(12));
        this.yOffset = 0;
        this.hopAirFactor = 0;
        sniffBob = Math.sin(this.phaseTime * 19);
        earPerk = 0.12 + 0.04 * Math.sin(this.phaseTime * 14);
        headPitchOffset = 0.06 + 0.04 * Math.sin(this.phaseTime * 16);

        if (this.phaseTime >= this.phaseDuration) {
          if (this.totalTime >= this.totalDuration) {
            this.enterPhase('decelerating', 0.55);
            break;
          }
          const nextDir: -1 | 1 = this.x < width * 0.5 ? 1 : -1;
          this.dir = nextDir;
          this.desiredDir = nextDir;
          this.targetX = this.pickTargetInDirection(nextDir, width, scale);
          this.surgeMult = 1.0 + rand() * 0.16;
          this.burstCount += 1;
          this.turnCooldown = 1.15;
          emitSparkle = true;
          this.enterPhase('accelerating', 0.30 + rand() * 0.10);
        }
        break;
      }

      case 'decelerating': {
        const u = clamp(this.phaseTime / Math.max(0.1, this.phaseDuration), 0, 1);
        const decelCurve = Math.pow(1 - u, 1.6);
        const decelTargetVx = this.dir * PONPON_CONFIG.WALK_SPEED_PX * scale * 1.45 * decelCurve;
        this.vx = lerp(this.vx, decelTargetVx, smooth(7.5));
        const endYaw = u > 0.55 ? 0 : this.dir * Math.PI * 0.44;
        this.yaw = normalizeAngle(this.yaw + normalizeAngle(endYaw - this.yaw) * smooth(7.5));
        this.upright = lerp(this.upright, u > 0.65 ? 0.55 : 0.0, smooth(6.5));
        this.pitch = lerp(this.pitch, 0.06 * decelCurve, smooth(9));
        this.tilt = lerp(this.tilt, 0, smooth(10));
        this.squash = lerp(this.squash, 0, smooth(10));
        this.headYawLead = lerp(this.headYawLead, 0, smooth(10));
        this.spineFlex = lerp(this.spineFlex, 0, smooth(10));
        this.yOffset = 0;
        this.hopAirFactor = 0;
        eyeAlertness = 0.6;

        if (this.phaseTime >= this.phaseDuration) {
          this.vx = 0;
          this.exhaleEmitted = false;
          this.enterPhase('recovering', 2.15 + rand() * 0.35);
        }
        break;
      }

      case 'recovering': {
        const dur = Math.max(1.8, this.phaseDuration);
        const u = clamp(this.phaseTime / dur, 0, 1);
        this.vx = lerp(this.vx, 0, smooth(14));
        this.yaw = normalizeAngle(this.yaw + normalizeAngle(0 - this.yaw) * smooth(8.0));
        this.upright = lerp(this.upright, 1.0, smooth(9.5));
        this.pitch = lerp(this.pitch, 0, smooth(10));
        this.tilt = lerp(this.tilt, 0, smooth(10));
        this.spineFlex = lerp(this.spineFlex, 0, smooth(10));
        this.yOffset = 0;
        this.hopAirFactor = 0;

        if (u < 0.20) {
          recoveryStep = 'steady';
          this.squash = lerp(this.squash, -0.016, smooth(9));
          eyeAlertness = 0.45;
          headPitchOffset = 0.03;
        } else if (u < 0.62) {
          recoveryStep = 'exhale';
          const eu = clamp((u - 0.20) / 0.42, 0, 1);
          exhaleProgress = eu;
          if (eu < 0.24) {
            const inhale = Math.sin((eu / 0.24) * Math.PI * 0.5);
            this.squash = lerp(this.squash, -0.028 * inhale, smooth(10));
            headPitchOffset = 0.045 * inhale;
            earPerk = 0.06 * inhale;
            eyeAlertness = 0.25;
          } else {
            const ex = (eu - 0.24) / 0.76;
            const easeOut = 1 - Math.pow(1 - ex, 2.0);
            this.squash = lerp(this.squash, 0.046 * Math.sin(ex * Math.PI * 0.88), smooth(8.0));
            headPitchOffset = lerp(0.045, -0.105, easeOut);
            earPerk = -0.14 * easeOut;
            this.headYawLead = lerp(this.headYawLead, 0.04 * Math.sin(ex * Math.PI), smooth(7.0));
            eyeAlertness = 0.05;
            if (!this.exhaleEmitted) {
              this.exhaleEmitted = true;
              emitExhale = true;
            }
          }
        } else if (u < 0.82) {
          recoveryStep = 'sniff';
          this.squash = lerp(this.squash, 0, smooth(9));
          sniffBob = Math.sin(this.phaseTime * 13) * 0.55;
          this.headYawLead = 0.16 * Math.sin((this.phaseTime - dur * 0.62) * 3.8);
          eyeAlertness = 0.22;
        } else {
          recoveryStep = 'groom';
          this.squash = lerp(this.squash, 0, smooth(9));
          this.headYawLead = 0;
          eyeAlertness = 0.0;
        }

        if (this.phaseTime >= dur) {
          this.active = false;
          this.phase = 'idle';
          return {
            phase: 'idle',
            phaseTime: 0,
            x: this.x,
            yOffset: 0,
            vx: 0,
            yaw: this.yaw,
            tilt: 0,
            pitch: 0,
            squash: 0,
            upright: 1,
            headYawLead: 0,
            headPitchOffset: 0,
            earPerk: 0,
            sniffBob: 0,
            eyeAlertness: 0,
            hopAirFactor: 0,
            spineFlex: 0,
            speedNorm: 0,
            recoveryStep: 'groom',
            exhaleProgress: -1,
            emitExhale: false,
            emitSparkle: false,
            finished: true,
          };
        }
        break;
      }

      case 'idle':
      default:
        break;
    }

    // Advance x and gently guard boundaries only when still moving toward that boundary
    this.x += this.vx * dt;
    if (this.x < minBoundX) {
      this.x = minBoundX;
      if (
        (this.phase === 'sprinting' || this.phase === 'accelerating' || this.phase === 'hopping') &&
        this.dir < 0
      ) {
        this.vx = Math.max(0, this.vx * 0.2);
        this.lastEdgeTouched = 'left';
        this.beginTurn(1, 'edge', width, scale);
      }
    } else if (this.x > maxBoundX) {
      this.x = maxBoundX;
      if (
        (this.phase === 'sprinting' || this.phase === 'accelerating' || this.phase === 'hopping') &&
        this.dir > 0
      ) {
        this.vx = Math.min(0, this.vx * 0.2);
        this.lastEdgeTouched = 'right';
        this.beginTurn(-1, 'edge', width, scale);
      }
    }

    const speedNorm = clamp(Math.abs(this.vx) / Math.max(1, PONPON_CONFIG.ZOOMIES_SPEED_PX * scale), 0, 1.35);

    return {
      phase: this.phase,
      phaseTime: this.phaseTime,
      x: this.x,
      yOffset: this.yOffset,
      vx: this.vx,
      yaw: this.yaw,
      tilt: this.tilt,
      pitch: this.pitch,
      squash: this.squash,
      upright: this.upright,
      headYawLead: this.headYawLead,
      headPitchOffset,
      earPerk,
      sniffBob,
      eyeAlertness,
      hopAirFactor: this.hopAirFactor,
      spineFlex: this.spineFlex,
      speedNorm,
      recoveryStep,
      exhaleProgress,
      emitExhale,
      emitSparkle,
      finished: false,
    };
  }
}
