import type { BreakPhase } from './types';
import type { FeedingPhase, HamsterState } from '../types';

export type TimerAnchorMode = 'PET_ANCHORED' | 'SCREEN_ANCHORED';

export interface SignpostAnchor {
  x: number;
  y: number;
  scale: number;
  visible: boolean;
  mode: TimerAnchorMode;
  side: 'left' | 'right';
}

export interface SignpostPlacementInput {
  petX: number;
  petY: number;
  floorY: number;
  vx: number;
  scale: number;
  width: number;
  visible: boolean;
  state: HamsterState;
  feedingPhase: FeedingPhase;
  houseX: number;
  houseVisible: boolean;
  preferredSide?: 'left' | 'right';
}

export interface SignpostControllerStepInput extends SignpostPlacementInput {
  dt: number;
  breakActive: boolean;
  breakPhase: BreakPhase;
  floatingTimerEnabled: boolean;
  ballActive: boolean;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function isPonponMovingOrAirborne(input: {
  visible: boolean;
  state: HamsterState;
  feedingPhase: FeedingPhase;
  y: number;
  floorY: number;
  vx: number;
}): boolean {
  if (!input.visible) return true;
  if (
    input.state === 'pickup' ||
    input.state === 'drag' ||
    input.state === 'fall' ||
    input.state === 'land' ||
    input.state === 'walk' ||
    input.state === 'run' ||
    input.state === 'zoomies' ||
    input.state === 'hide' ||
    input.state === 'peek' ||
    input.state === 'playBall' ||
    input.state === 'turn'
  ) {
    return true;
  }
  if (input.feedingPhase === 'APPROACHING') return true;
  if (input.y < input.floorY - 3) return true;
  if (Math.abs(input.vx) > 5) return true;
  return false;
}

export function chooseSignpostPlacement(input: SignpostPlacementInput): {
  x: number;
  side: 'left' | 'right';
} {
  const s = clamp(input.scale, 0.75, 1.5);
  const gap = (input.state === 'sleep' ? 114 : 104) * s;
  const margin = 52 * s;
  const minX = margin;
  const maxX = Math.max(minX, input.width - margin);
  const houseClearance = 82 * s;

  const rightCandidate = input.petX + gap;
  const leftCandidate = input.petX - gap;

  const isClear = (cx: number) => {
    const inBounds = cx >= minX && cx <= maxX;
    const clearsHouse = !input.houseVisible || Math.abs(cx - input.houseX) >= houseClearance;
    return inBounds && clearsHouse;
  };

  const rightOk = isClear(rightCandidate);
  const leftOk = isClear(leftCandidate);

  if (input.preferredSide === 'left') {
    if (leftOk) return { x: Math.round(leftCandidate), side: 'left' };
    if (rightOk) return { x: Math.round(rightCandidate), side: 'right' };
  } else {
    if (rightOk) return { x: Math.round(rightCandidate), side: 'right' };
    if (leftOk) return { x: Math.round(leftCandidate), side: 'left' };
  }

  const clampedRight = clamp(rightCandidate, minX, maxX);
  const clampedLeft = clamp(leftCandidate, minX, maxX);
  const rightScore =
    Math.abs(clampedRight - input.petX) +
    (input.houseVisible ? Math.min(100, Math.abs(clampedRight - input.houseX)) : 50);
  const leftScore =
    Math.abs(clampedLeft - input.petX) +
    (input.houseVisible ? Math.min(100, Math.abs(clampedLeft - input.houseX)) : 50);

  if (rightScore >= leftScore) {
    return { x: Math.round(clampedRight), side: 'right' };
  }
  return { x: Math.round(clampedLeft), side: 'left' };
}

export function chooseScreenCornerSpot(input: {
  width: number;
  scale: number;
  houseX: number;
  houseVisible: boolean;
  currentX: number;
  preferredSide?: 'left' | 'right' | null;
}): { x: number; side: 'left' | 'right' } {
  const s = clamp(input.scale, 0.75, 1.35);
  const margin = 76 * s;
  const minX = margin;
  const maxX = Math.max(minX, input.width - margin);
  // Keep right corner slightly inward so bottom-right BreakNotificationToast doesn't crowd the post
  const leftCorner = clamp(82 * s, minX, maxX);
  const rightCorner = clamp(input.width - 96 * s, minX, maxMarginOr(minX, maxX));
  const houseClearance = 92 * s;

  const leftClearsHouse = !input.houseVisible || Math.abs(leftCorner - input.houseX) >= houseClearance;
  const rightClearsHouse = !input.houseVisible || Math.abs(rightCorner - input.houseX) >= houseClearance;

  if (input.preferredSide === 'left' && leftClearsHouse) {
    return { x: Math.round(leftCorner), side: 'left' };
  }
  if (input.preferredSide === 'right' && rightClearsHouse) {
    return { x: Math.round(rightCorner), side: 'right' };
  }

  if (leftClearsHouse && !rightClearsHouse) {
    return { x: Math.round(leftCorner), side: 'left' };
  }
  if (rightClearsHouse && !leftClearsHouse) {
    return { x: Math.round(rightCorner), side: 'right' };
  }

  // Both corners clear: prefer bottom-left so right-side notification toast and default house stay unobstructed,
  // unless signpost is already much closer to rightCorner
  if (Math.abs(input.currentX - rightCorner) + 120 < Math.abs(input.currentX - leftCorner)) {
    return { x: Math.round(rightCorner), side: 'right' };
  }
  return { x: Math.round(leftCorner), side: 'left' };
}

function maxMarginOr(minX: number, maxX: number): number {
  return Math.max(minX, maxX);
}

export class SignpostAnchorController {
  public mode: TimerAnchorMode = 'PET_ANCHORED';
  public side: 'left' | 'right' = 'right';
  public currentX: number;
  public targetX: number;
  public currentY: number;
  public visible = false;

  private prevBreakPhase: BreakPhase = 'idle';
  private prevVisible = false;
  private breakStartPetX = 0;
  private roamingHysteresisSec = 0;
  private settleHysteresisSec = 0.25;
  private screenLockedSide: 'left' | 'right' | null = null;
  private screenLockedX: number | null = null;
  private glidingFromBreakToFocus = false;

  constructor(initialX = 760, initialFloorY = 692) {
    this.currentX = initialX;
    this.targetX = initialX;
    this.currentY = initialFloorY;
  }

  public snapToPet(input: SignpostPlacementInput): void {
    const placement = chooseSignpostPlacement({ ...input, preferredSide: this.side });
    this.mode = 'PET_ANCHORED';
    this.side = placement.side;
    this.currentX = placement.x;
    this.targetX = placement.x;
    this.currentY = input.floorY;
    this.settleHysteresisSec = 0.25;
    this.roamingHysteresisSec = 0;
    this.screenLockedSide = null;
    this.screenLockedX = null;
    this.glidingFromBreakToFocus = false;
  }

  public step(input: SignpostControllerStepInput): SignpostAnchor {
    const dt = Math.min(Math.max(input.dt, 0.0001), 0.05);
    const s = clamp(input.scale, 0.75, 1.5);
    const minMargin = 52 * s;
    const maxMargin = Math.max(minMargin, input.width - minMargin);

    const authoritativeVisible =
      input.breakActive && input.breakPhase !== 'idle' && input.floatingTimerEnabled;

    const movingOrAirborne = isPonponMovingOrAirborne({
      visible: input.visible,
      state: input.state,
      feedingPhase: input.feedingPhase,
      y: input.petY,
      floorY: input.floorY,
      vx: input.vx,
    });

    if (movingOrAirborne) {
      this.settleHysteresisSec = 0;
    } else {
      this.settleHysteresisSec = Math.min(10, this.settleHysteresisSec + dt);
    }

    // Detect explicit phase transitions
    if (input.breakPhase !== this.prevBreakPhase) {
      if (input.breakPhase === 'break') {
        // Entering break: start beside Ponpon, ready to detach when Ponpon begins roaming/playing
        this.mode = 'PET_ANCHORED';
        this.breakStartPetX = input.petX;
        this.roamingHysteresisSec = 0;
        this.screenLockedSide = null;
        this.screenLockedX = null;
        this.glidingFromBreakToFocus = false;
      } else {
        // Returning from break (to break_complete / focus / idle)
        const wasScreenAnchored =
          this.prevBreakPhase === 'break' && this.mode === 'SCREEN_ANCHORED' && this.prevVisible;
        this.mode = 'PET_ANCHORED';
        this.roamingHysteresisSec = 0;
        this.screenLockedSide = null;
        this.screenLockedX = null;
        if (wasScreenAnchored && !movingOrAirborne) {
          this.settleHysteresisSec = 0.25;
        }
        this.glidingFromBreakToFocus =
          wasScreenAnchored &&
          input.breakActive &&
          input.breakPhase !== 'idle' &&
          input.floatingTimerEnabled &&
          !movingOrAirborne;
      }
      this.prevBreakPhase = input.breakPhase;
    }

    if (!input.breakActive || input.breakPhase === 'idle') {
      this.mode = 'PET_ANCHORED';
      this.roamingHysteresisSec = 0;
      this.screenLockedSide = null;
      this.screenLockedX = null;
      this.glidingFromBreakToFocus = false;
      const idleSpot = chooseSignpostPlacement({ ...input, preferredSide: this.side });
      this.side = idleSpot.side;
      this.targetX = idleSpot.x;
      this.currentX = idleSpot.x;
      this.currentY = input.floorY;
      this.visible = false;
      this.prevVisible = false;
      return {
        x: Math.round(this.currentX),
        y: Math.round(this.currentY),
        scale: clamp(s, 0.85, 1.25),
        visible: false,
        mode: this.mode,
        side: this.side,
      };
    }

    let effectiveVisible = authoritativeVisible;

    if (input.breakPhase === 'break') {
      this.glidingFromBreakToFocus = false;
      if (this.mode === 'PET_ANCHORED') {
        const ballOrZoomiesTriggered =
          input.ballActive || input.state === 'playBall' || input.state === 'zoomies';

        if (ballOrZoomiesTriggered) {
          // Freeze timer immediately at its current safe screen position so it stays rock-steady during ball play & zoomies
          this.mode = 'SCREEN_ANCHORED';
          const frozenX = clamp(this.currentX, minMargin, maxMargin);
          this.screenLockedX = frozenX;
          this.screenLockedSide = frozenX < input.width * 0.5 ? 'left' : 'right';
          this.side = this.screenLockedSide;
          this.targetX = frozenX;
        } else {
          const locomotionActive =
            input.state === 'walk' ||
            input.state === 'run' ||
            input.state === 'hide' ||
            input.state === 'peek';
          const driftedFromBreakStart = Math.abs(input.petX - this.breakStartPetX) > 22 * s;
          const speedTriggered = Math.abs(input.vx) > 12;
          const pickedDuringBreak =
            input.state === 'pickup' || input.state === 'drag' || input.state === 'fall';

          if (locomotionActive || driftedFromBreakStart || speedTriggered || pickedDuringBreak) {
            this.roamingHysteresisSec += dt;
          } else {
            this.roamingHysteresisSec = Math.max(0, this.roamingHysteresisSec - dt * 1.5);
          }

          if (this.roamingHysteresisSec >= 0.14 || input.state === 'drag') {
            this.mode = 'SCREEN_ANCHORED';
            const corner = chooseScreenCornerSpot({
              width: input.width,
              scale: s,
              houseX: input.houseX,
              houseVisible: input.houseVisible,
              currentX: this.currentX,
              preferredSide: this.screenLockedSide,
            });
            this.screenLockedSide = corner.side;
            this.screenLockedX = clamp(corner.x, minMargin, maxMargin);
            this.side = corner.side;
            this.targetX = this.screenLockedX;
          } else {
            const petSpot = chooseSignpostPlacement({ ...input, preferredSide: this.side });
            this.side = petSpot.side;
            this.targetX = petSpot.x;
          }
        }
      } else {
        // SCREEN_ANCHORED: remain completely stationary & independent across walks, pauses, hides, ball play, zoomies, and drags
        if (this.screenLockedX !== null) {
          this.targetX = clamp(this.screenLockedX, minMargin, maxMargin);
          this.screenLockedX = this.targetX;
        } else {
          const stableCorner = chooseScreenCornerSpot({
            width: input.width,
            scale: s,
            houseX: input.houseX,
            houseVisible: input.houseVisible,
            currentX: this.targetX,
            preferredSide: this.screenLockedSide,
          });
          this.screenLockedSide = stableCorner.side;
          this.screenLockedX = clamp(stableCorner.x, minMargin, maxMargin);
          this.side = stableCorner.side;
          this.targetX = this.screenLockedX;
        }
      }

      this.targetX = clamp(this.targetX, minMargin, maxMargin);
      this.currentY = input.floorY;

      if (effectiveVisible && !this.prevVisible) {
        this.currentX = this.targetX;
      } else if (this.mode === 'SCREEN_ANCHORED' && Math.abs(this.targetX - this.currentX) < 0.35) {
        this.currentX = this.targetX;
      } else {
        const alpha = 1 - Math.exp(-7.2 * dt);
        const rawStep = (this.targetX - this.currentX) * alpha;
        const maxStep = 920 * s * dt;
        const stepX = clamp(rawStep, -maxStep, maxStep);
        this.currentX = clamp(this.currentX + stepX, minMargin, maxMargin);
        if (Math.abs(this.targetX - this.currentX) < 0.35) {
          this.currentX = this.targetX;
        }
      }
    } else {
      // PET_ANCHORED (focus, focus_complete, break_complete):
      // During Focus, disappear while Ponpon is moved/picked up/airborne and snap directly beside Ponpon when settled (no gliding).
      this.mode = 'PET_ANCHORED';
      const settledForPet = !movingOrAirborne && this.settleHysteresisSec >= 0.25;
      effectiveVisible = authoritativeVisible && settledForPet;
      this.currentY = input.floorY;

      if (!settledForPet) {
        this.glidingFromBreakToFocus = false;
      }

      if (effectiveVisible) {
        const petSpot = chooseSignpostPlacement({
          ...input,
          preferredSide: this.prevVisible ? this.side : 'right',
        });
        this.side = petSpot.side;
        this.targetX = clamp(petSpot.x, minMargin, maxMargin);

        if (this.glidingFromBreakToFocus && this.prevVisible) {
          const alpha = 1 - Math.exp(-7.2 * dt);
          const rawStep = (this.targetX - this.currentX) * alpha;
          const maxStep = 920 * s * dt;
          const stepX = clamp(rawStep, -maxStep, maxStep);
          this.currentX = clamp(this.currentX + stepX, minMargin, maxMargin);
          if (Math.abs(this.targetX - this.currentX) < 0.5) {
            this.currentX = this.targetX;
            this.glidingFromBreakToFocus = false;
          }
        } else {
          this.glidingFromBreakToFocus = false;
          this.currentX = this.targetX;
        }
      } else {
        // Pre-position target near Ponpon while hidden so re-appearance sits cleanly beside settled Ponpon
        const petSpot = chooseSignpostPlacement({ ...input, preferredSide: 'right' });
        this.side = petSpot.side;
        this.targetX = clamp(petSpot.x, minMargin, maxMargin);
        this.currentX = this.targetX;
      }
    }

    this.visible = effectiveVisible;
    this.prevVisible = effectiveVisible;

    return {
      x: Math.round(this.currentX * 10) / 10,
      y: Math.round(this.currentY),
      scale: clamp(s, 0.85, 1.25),
      visible: this.visible,
      mode: this.mode,
      side: this.side,
    };
  }
}
