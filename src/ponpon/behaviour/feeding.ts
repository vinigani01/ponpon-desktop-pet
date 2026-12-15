import { PONPON_CONFIG } from '../config';
import type { FeedingPhase, SeedEntity } from '../types';

export class FeedingManager {
  private nextSeedId = 1;
  public seeds: SeedEntity[] = [];

  public hasActiveSeed(): boolean {
    return this.seeds.some((s) => s.state !== 'consumed');
  }

  public spawnSeed(x: number, y: number, nowSec: number, vx = (Math.random() - 0.5) * 45, vy = -135): SeedEntity {
    // Enforce single visible offered seed at a time so rapid repeated clicks do not clutter or stack
    const existing = this.seeds.find((s) => s.state !== 'consumed');
    if (existing) {
      return existing;
    }

    const seed: SeedEntity = {
      id: this.nextSeedId++,
      x,
      y,
      vx,
      vy, // gentle physical drop/settle arc rather than wild fling
      grounded: false,
      dragging: false,
      rotation: (Math.random() - 0.5) * 0.55,
      scale: 1.0,
      eatenProgress: 0,
      state: 'spawning',
      createdAt: nowSec,
    };
    this.seeds.push(seed);
    return seed;
  }

  public getDraggedSeed(): SeedEntity | null {
    return this.seeds.find((s) => s.dragging) ?? null;
  }

  public getActiveTargetSeed(): SeedEntity | null {
    const targeted = this.seeds.find((s) => s.state === 'targeted' || s.state === 'eating');
    if (targeted) return targeted;
    return this.seeds.find((s) => s.state === 'idle' || s.state === 'dragged' || s.state === 'spawning') ?? null;
  }

  public updatePhysics(dt: number, floorY: number, screenWidth: number, scale: number): void {
    const margin = 32 * scale;
    for (const seed of this.seeds) {
      if (seed.dragging || seed.state === 'eating' || seed.state === 'consumed') continue;

      if (!seed.grounded) {
        seed.vy += PONPON_CONFIG.GRAVITY_PX * dt;
        seed.x += seed.vx * dt;
        seed.y += seed.vy * dt;
        seed.rotation += seed.vx * 0.004 * dt;

        if (seed.x < margin) {
          seed.x = margin;
          seed.vx = Math.abs(seed.vx) * 0.45;
        } else if (seed.x > screenWidth - margin) {
          seed.x = screenWidth - margin;
          seed.vx = -Math.abs(seed.vx) * 0.45;
        }

        if (seed.y >= floorY) {
          seed.y = floorY;
          if (Math.abs(seed.vy) > 125) {
            seed.vy = -seed.vy * 0.28;
            seed.vx *= 0.58;
          } else {
            seed.vy = 0;
            seed.vx = 0;
            seed.grounded = true;
            if (seed.state === 'spawning') {
              seed.state = 'idle';
            }
          }
        }
      }
    }

    this.seeds = this.seeds.filter((s) => s.state !== 'consumed');
  }

  public startDraggingSeed(seedId: number): SeedEntity | null {
    const seed = this.seeds.find((s) => s.id === seedId && s.state !== 'eating' && s.state !== 'consumed');
    if (!seed) return null;
    seed.dragging = true;
    seed.grounded = false;
    seed.vx = 0;
    seed.vy = 0;
    seed.state = 'dragged';
    return seed;
  }

  public moveDraggedSeed(x: number, y: number): void {
    const seed = this.getDraggedSeed();
    if (!seed) return;
    seed.x = x;
    seed.y = y;
  }

  public releaseDraggedSeed(floorY: number): void {
    const seed = this.getDraggedSeed();
    if (!seed) return;
    seed.dragging = false;
    seed.grounded = seed.y >= floorY;
    if (seed.grounded) seed.y = floorY;
    seed.state = 'idle';
  }

  public findSeedAt(x: number, y: number, scale: number): SeedEntity | null {
    const hitR = PONPON_CONFIG.SEED_RADIUS_PX * scale * 1.9;
    for (let i = this.seeds.length - 1; i >= 0; i--) {
      const s = this.seeds[i];
      if (s.state === 'eating' || s.state === 'consumed') continue;
      const dx = x - s.x;
      const dy = y - (s.y - 10 * scale);
      if (dx * dx + dy * dy <= hitR * hitR) {
        return s;
      }
    }
    return null;
  }

  public static isSeedHeldPhase(phase: FeedingPhase): boolean {
    return (
      phase === 'PICKING_UP' ||
      phase === 'HOLDING' ||
      phase === 'EATING' ||
      phase === 'FINISHING'
    );
  }
}

export type SeedSideMode = -1 | 0 | 1;
export type SeedRelativeSector = 'front' | 'side' | 'behind';

export interface SeedRelativeInput {
  petX: number;
  petY: number;
  petYaw: number;
  petScale: number;
  headPosY: number;
  seedX: number;
  seedY: number;
  committedSideMode?: SeedSideMode;
  committedSpinSide?: -1 | 1;
  turnWasActive?: boolean;
}

export interface SeedRelativeResult {
  dxPx: number;
  dyPx: number;
  distPx: number;
  wx: number;
  wy: number;
  wz: number;
  localX: number;
  localZ: number;
  bodyAzimuth: number;
  absAzimuth: number;
  headElevation: number;
  sector: SeedRelativeSector;
  sideMode: SeedSideMode;
  spinSide: -1 | 1;
  inDeadzone: boolean;
  needsBodyTurn: boolean;
  desiredBodyYaw: number;
}

function clampLocal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Authoritative target-relative orientation calculation for seed tracking.
 * Transforms seed desktop coordinates into Ponpon's body-local horizontal frame
 * using current body yaw, avoiding screen-left/right assumptions or stale spawn yaw,
 * and applies centerline hysteresis to prevent rapid left/right flipping.
 */
export function computeSeedTargetRelative(input: SeedRelativeInput): SeedRelativeResult {
  const unitPx = Math.max(24, PONPON_CONFIG.BASE_PET_HEIGHT_PX * input.petScale);
  const dxPx = input.seedX - input.petX;
  const dyPx = input.petY - input.seedY;
  const distPx = Math.abs(dxPx);

  const wx = dxPx / unitPx;
  const wy = dyPx / unitPx;
  // Seed lies on the foreground desktop plane (~+0.34 when Ponpon faces viewer +Z, ~+0.08 when turned side/rear)
  const facingViewerZ = Math.max(0, Math.cos(input.petYaw));
  const wz = 0.08 + 0.26 * facingViewerZ;

  // Match fragment.glsl rot2(-uPetYaw) world -> pet root local transform
  const c = Math.cos(input.petYaw);
  const s = Math.sin(input.petYaw);
  const localX = wx * c - wz * s;
  const localZ = wx * s + wz * c;

  const bodyAzimuth = Math.atan2(localX, localZ);
  const absAzimuth = Math.abs(bodyAzimuth);
  const headElevation = Math.atan2(wy - input.headPosY, Math.max(0.28, Math.hypot(localX, localZ)));

  const sector: SeedRelativeSector =
    absAzimuth <= 0.85 ? 'front' : absAzimuth <= 1.65 ? 'side' : 'behind';

  const deadzonePx = PONPON_CONFIG.SEED_CENTERLINE_DEADZONE_PX * input.petScale;
  const enterSidePx = PONPON_CONFIG.SEED_SIDE_ENTER_PX * input.petScale;
  const exitSidePx = PONPON_CONFIG.SEED_SIDE_EXIT_PX * input.petScale;
  const inDeadzone = distPx <= deadzonePx;

  const prevMode: SeedSideMode = input.committedSideMode ?? 0;
  let sideMode: SeedSideMode = prevMode;
  if (prevMode === -1) {
    if (dxPx > enterSidePx) sideMode = 1;
    else if (dxPx > -exitSidePx) sideMode = 0;
  } else if (prevMode === 1) {
    if (dxPx < -enterSidePx) sideMode = -1;
    else if (dxPx < exitSidePx) sideMode = 0;
  } else {
    if (dxPx < -enterSidePx) sideMode = -1;
    else if (dxPx > enterSidePx) sideMode = 1;
  }

  const prevSpin: -1 | 1 = input.committedSpinSide ?? (Math.sin(input.petYaw) >= 0 ? 1 : -1);
  const spinSide: -1 | 1 = sideMode !== 0 ? sideMode : distPx > enterSidePx ? (dxPx >= 0 ? 1 : -1) : prevSpin;

  const threshold = input.turnWasActive
    ? PONPON_CONFIG.SEED_BODY_TURN_EXIT_RAD
    : PONPON_CONFIG.SEED_BODY_TURN_ENTER_RAD;
  const needsBodyTurn = absAzimuth > threshold;

  let desiredBodyYaw: number;
  if (sideMode === 0) {
    // When near Ponpon's centerline, face front (+Z toward viewer) with deterministic spin sign if turned near ±PI
    desiredBodyYaw = Math.abs(input.petYaw) > 0.85 * Math.PI ? spinSide * 0.08 : 0;
  } else {
    const sideMag = clampLocal(0.32 + (distPx / (240 * input.petScale)) * 0.14, 0.32, 0.46) * Math.PI;
    desiredBodyYaw = sideMode * sideMag;
  }

  return {
    dxPx,
    dyPx,
    distPx,
    wx,
    wy,
    wz,
    localX,
    localZ,
    bodyAzimuth,
    absAzimuth,
    headElevation,
    sector,
    sideMode,
    spinSide,
    inDeadzone,
    needsBodyTurn,
    desiredBodyYaw,
  };
}

