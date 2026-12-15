import type { SignpostAnchor } from '../breakTogether/signpostAnchor';
import { chooseDrawerBoxLayout } from './drawerPlacement';

export type DrawerRepositionPhase = 'idle' | 'fading_out' | 'fading_in';

export interface DrawerAnchorStepInput {
  dt: number;
  desiredVisible: boolean;
  petX: number;
  petY: number;
  floorY: number;
  scale: number;
  width: number;
  height: number;
  signpostAnchor?: SignpostAnchor | null;
  houseX?: number;
  houseVisible?: boolean;
}

export interface DrawerDropCheckInput {
  sessionId: number;
  petX: number;
  petY: number;
  floorY: number;
  scale: number;
  width: number;
  height: number;
  isDrawerVisible: boolean;
  signpostAnchor?: SignpostAnchor | null;
  houseX?: number;
  houseVisible?: boolean;
}

export interface DrawerAnchorResult {
  x: number;
  y: number;
  side: 'left' | 'right';
  scale: number;
  repositionPhase: DrawerRepositionPhase;
  transitionOpacity: number;
  manualMoved: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutSmooth(u: number): number {
  const t = clamp(u, 0, 1);
  return 1 - Math.pow(1 - t, 2.35);
}

const FADE_OUT_SEC = 0.28;
const FADE_IN_SEC = 0.30;

/**
 * Owns the File Drawer cabinet's independent screen-space coordinates.
 *
 * Key invariants:
 * - Normal autonomous pet locomotion (walk, zoomies, ball, hide, idle, cursor tracking)
 *   NEVER pulls or moves the drawer.
 * - Only a genuine completed manual user pickup-and-drop commits a smooth
 *   disappear -> reposition -> appear transition beside Ponpon (if visible and needed).
 * - User-initiated manual cabinet drags preserve their custom position cleanly inside
 *   safe work-area bounds without affecting Ponpon.
 */
export class DrawerAnchorController {
  public initialized = false;
  public x = 480;
  public y = 692;
  public side: 'left' | 'right' = 'left';
  public scale = 1.0;

  public manualMoved = false;
  public repositionPhase: DrawerRepositionPhase = 'idle';
  public transitionOpacity = 1.0;

  private wasDesiredVisible = false;
  private lastDropSessionId = 0;
  private pendingTarget: { x: number; y: number; side: 'left' | 'right' } | null = null;
  private justAppearedBounce = false;
  private phaseElapsed = 0;
  private fadeStartOpacity = 1.0;

  public consumeJustAppearedBounce(): boolean {
    if (!this.justAppearedBounce) return false;
    this.justAppearedBounce = false;
    return true;
  }

  public clampToWorkArea(width: number, height: number, floorY: number, scale: number): void {
    const s = clamp(scale, 0.65, 1.65);
    const marginX = 36 * s;
    const minY = Math.min(floorY, Math.max(64 * s, 60));
    const maxY = Math.max(minY, Math.min(height - 12, floorY));
    this.x = Math.round(clamp(this.x, marginX, Math.max(marginX, width - marginX)) * 10) / 10;
    this.y = Math.round(clamp(this.y, minY, maxY) * 10) / 10;
    this.scale = s;
  }

  public moveManualTo(nextX: number, nextY: number, bounds: { width: number; height: number; floorY: number; scale: number }): void {
    this.repositionPhase = 'idle';
    this.pendingTarget = null;
    this.transitionOpacity = 1.0;
    this.phaseElapsed = 0;
    this.fadeStartOpacity = 1.0;
    this.initialized = true;
    this.manualMoved = true;
    this.x = nextX;
    this.y = nextY;
    this.clampToWorkArea(bounds.width, bounds.height, bounds.floorY, bounds.scale);
  }

  public onManualPetDropCommitted(input: DrawerDropCheckInput): boolean {
    if (input.sessionId <= this.lastDropSessionId) {
      return false;
    }
    this.lastDropSessionId = input.sessionId;

    if (!input.isDrawerVisible) {
      // Drawer is closed/hidden: do not reveal or animate unnecessarily.
      return false;
    }

    const s = clamp(input.scale, 0.65, 1.65);
    const marginX = 36 * s;
    const minSafeGap = 58 * s;
    const maxComfortDist = 114 * s;
    const maxFloorDiff = 26 * s;

    const dxFromPet = Math.abs(this.x - input.petX);
    const dyFromFloor = Math.abs(this.y - input.floorY);
    const inWorkArea =
      this.x >= marginX &&
      this.x <= input.width - marginX &&
      this.y >= 64 * s &&
      this.y <= Math.min(input.height - 12, input.floorY + 2);

    // Avoid unnecessary movement if drawer is already comfortably beside Ponpon and clear of overlap
    if (dxFromPet >= minSafeGap && dxFromPet <= maxComfortDist && dyFromFloor <= maxFloorDiff && inWorkArea) {
      return false;
    }

    const layout = chooseDrawerBoxLayout({
      petX: input.petX,
      floorY: input.floorY,
      scale: s,
      width: input.width,
      height: input.height,
      signpostAnchor: input.signpostAnchor,
      houseX: input.houseX,
      houseVisible: input.houseVisible,
    });

    const moveDist = Math.hypot(layout.centerX - this.x, layout.floorY - this.y);
    if (moveDist < 18 * s && dxFromPet >= minSafeGap && inWorkArea) {
      return false;
    }

    this.manualMoved = false;
    this.pendingTarget = {
      x: layout.centerX,
      y: layout.floorY,
      side: layout.side,
    };

    if (this.transitionOpacity > 0.04) {
      this.repositionPhase = 'fading_out';
      this.fadeStartOpacity = this.transitionOpacity;
      this.phaseElapsed = 0;
    } else {
      this.applyPendingTarget();
    }
    return true;
  }

  private applyPendingTarget(): void {
    if (this.pendingTarget) {
      this.x = this.pendingTarget.x;
      this.y = this.pendingTarget.y;
      this.side = this.pendingTarget.side;
      this.pendingTarget = null;
    }
    this.repositionPhase = 'fading_in';
    this.transitionOpacity = 0.0;
    this.phaseElapsed = 0;
    this.justAppearedBounce = true;
  }

  public step(input: DrawerAnchorStepInput): DrawerAnchorResult {
    const dt = Math.min(Math.max(input.dt, 0.0001), 0.05);
    const s = clamp(input.scale, 0.65, 1.65);
    this.scale = s;

    // On initial reveal or fresh opening while closed, position via saved/opening rule
    if (input.desiredVisible && (!this.initialized || !this.wasDesiredVisible)) {
      if (!this.initialized || !this.manualMoved) {
        const openingLayout = chooseDrawerBoxLayout({
          petX: input.petX,
          floorY: input.floorY,
          scale: s,
          width: input.width,
          height: input.height,
          signpostAnchor: input.signpostAnchor,
          houseX: input.houseX,
          houseVisible: input.houseVisible,
        });
        this.x = openingLayout.centerX;
        this.y = openingLayout.floorY;
        this.side = openingLayout.side;
        this.initialized = true;
      } else {
        this.clampToWorkArea(input.width, input.height, input.floorY, s);
      }
      this.repositionPhase = 'idle';
      this.transitionOpacity = 1.0;
      this.phaseElapsed = 0;
      this.pendingTarget = null;
    } else if (this.initialized) {
      // Keep stationary; only enforce work-area boundary clamping if viewport shrinks
      this.clampToWorkArea(input.width, input.height, input.floorY, s);
    }

    this.wasDesiredVisible = input.desiredVisible;

    if (!input.desiredVisible && this.repositionPhase !== 'idle') {
      this.repositionPhase = 'idle';
      this.pendingTarget = null;
      this.transitionOpacity = 1.0;
      this.phaseElapsed = 0;
    }

    if (this.repositionPhase === 'fading_out') {
      this.phaseElapsed += dt;
      const u = clamp(this.phaseElapsed / FADE_OUT_SEC, 0, 1);
      this.transitionOpacity = this.fadeStartOpacity * (1 - easeOutSmooth(u));
      if (u >= 1 || this.transitionOpacity <= 0.005) {
        this.applyPendingTarget();
      }
    } else if (this.repositionPhase === 'fading_in') {
      this.phaseElapsed += dt;
      const u = clamp(this.phaseElapsed / FADE_IN_SEC, 0, 1);
      this.transitionOpacity = easeOutSmooth(u);
      if (u >= 1) {
        this.transitionOpacity = 1.0;
        this.repositionPhase = 'idle';
        this.phaseElapsed = 0;
      }
    } else {
      this.transitionOpacity = 1.0;
    }

    return {
      x: this.x,
      y: this.y,
      side: this.side,
      scale: this.scale,
      repositionPhase: this.repositionPhase,
      transitionOpacity: this.transitionOpacity,
      manualMoved: this.manualMoved,
    };
  }
}
