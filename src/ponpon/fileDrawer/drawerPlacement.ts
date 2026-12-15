import type { SignpostAnchor } from '../breakTogether/signpostAnchor';
import { PONPON_CONFIG } from '../config';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function overlapsRect(
  ax1: number,
  ay1: number,
  ax2: number,
  ay2: number,
  bx1: number,
  by1: number,
  bx2: number,
  by2: number
): boolean {
  return ax1 < bx2 && ax2 > bx1 && ay1 < by2 && ay2 > by1;
}

export interface DrawerBoxLayout {
  centerX: number;
  floorY: number;
  side: 'left' | 'right';
  scale: number;
}

/**
 * Places the cute miniature filing box right beside Ponpon on the floor,
 * staying clear of Ponpon's body, any visible Break Together signpost, and screen edges.
 */
export function chooseDrawerBoxLayout(input: {
  petX: number;
  floorY: number;
  scale: number;
  width: number;
  height?: number;
  signpostAnchor?: SignpostAnchor | null;
  houseX?: number;
  houseVisible?: boolean;
}): DrawerBoxLayout {
  const s = clamp(input.scale, 0.65, 1.65);
  const offset = 76 * s;
  const margin = 36 * s;
  const safeFloorY =
    typeof input.height === 'number'
      ? Math.round(clamp(input.floorY, Math.min(input.floorY, Math.max(64 * s, 60)), Math.max(64 * s, input.height - 12)) * 10) / 10
      : input.floorY;

  const leftCand = input.petX - offset;
  const rightCand = input.petX + offset;

  const scoreSide = (candX: number, side: 'left' | 'right'): number => {
    let penalty = 0;
    const clampedX = clamp(candX, margin, Math.max(margin, input.width - margin));
    if (candX < margin || candX > input.width - margin) {
      penalty += 10_000;
    }
    // Avoid overlapping Ponpon's body when clamping near edges
    if (Math.abs(clampedX - input.petX) < 62 * s) {
      penalty += 8_000;
    }
    const edgeClearance = side === 'left' ? candX - margin : input.width - margin - candX;
    if (edgeClearance < 52 * s) {
      penalty += Math.round((52 * s - edgeClearance) * 14);
    }
    if (input.signpostAnchor?.visible) {
      const spX = input.signpostAnchor.x;
      if (Math.abs(clampedX - spX) < 64 * s) {
        penalty += 3_000;
      }
      if (input.signpostAnchor.side === side) {
        penalty += 400;
      }
    }
    if (input.houseVisible && typeof input.houseX === 'number') {
      if (Math.abs(clampedX - input.houseX) < 64 * s) {
        penalty += 600;
      }
    }
    // Slight aesthetic bias for left side of Ponpon when both sides have ample space
    if (side === 'right') penalty += 25;
    return penalty;
  };

  const leftScore = scoreSide(leftCand, 'left');
  const rightScore = scoreSide(rightCand, 'right');
  const chosenSide = leftScore <= rightScore ? 'left' : 'right';
  const rawX = chosenSide === 'left' ? leftCand : rightCand;

  return {
    centerX: Math.round(clamp(rawX, margin, Math.max(margin, input.width - margin)) * 10) / 10,
    floorY: safeFloorY,
    side: chosenSide,
    scale: s,
  };
}

export interface DrawerPanelLayout {
  left: number;
  top: number;
  tailSide: 'left' | 'right' | 'bottom';
  tailOffsetPx: number;
}

/**
 * Places the File Drawer bubble panel (and quick drop confirmation bubble) near the drawer cabinet
 * without overlapping Ponpon, the mini box, the Break Together signpost, or screen/taskbar bounds.
 */
export function chooseDrawerPanelLayout(input: {
  petX: number;
  petY: number;
  scale: number;
  upright: number;
  width: number;
  height: number;
  panelWidth: number;
  panelHeight: number;
  boxCenterX: number;
  boxFloorY?: number;
  signpostAnchor?: SignpostAnchor | null;
  houseX?: number;
  houseVisible?: boolean;
  toastVisible?: boolean;
  reminderBubbleActive?: boolean;
}): DrawerPanelLayout {
  const s = clamp(input.scale, 0.65, 1.65);
  const pad = 14;
  const pw = Math.min(input.panelWidth, Math.max(200, input.width - pad * 2));
  const ph = Math.min(input.panelHeight, Math.max(110, input.height - pad * 2));
  const petH = PONPON_CONFIG.BASE_PET_HEIGHT_PX * s;
  const anchorFloorY = typeof input.boxFloorY === 'number' ? input.boxFloorY : input.petY;
  const headY = anchorFloorY - petH * (input.upright > 0.5 ? 0.56 : 0.42);
  const headTopY = Math.min(input.petY, anchorFloorY) - petH * (input.upright > 0.5 ? 0.85 : 0.66);

  const maxLeft = Math.max(pad, input.width - pw - pad);
  const maxTop = Math.max(pad, input.height - ph - pad);

  const petNearBox = Math.abs(input.petX - input.boxCenterX) < 120 * s;
  const leftOfBox = input.boxCenterX - 38 * s - pw;
  const rightOfBox = input.boxCenterX + 38 * s;
  const leftOfPet = petNearBox ? Math.min(leftOfBox, input.petX - 78 * s - pw) : leftOfBox;
  const rightOfPet = petNearBox ? Math.max(rightOfBox, input.petX + 78 * s) : rightOfBox;
  const aboveBox = clamp(input.boxCenterX - pw * 0.5, pad, maxLeft);

  const sideTop = clamp(anchorFloorY - ph - 12 * s, pad, maxTop);
  const aboveTop = clamp(anchorFloorY - 68 * s - ph, pad, maxTop);

  const scoreCandidate = (candLeft: number, candTop: number): number => {
    let penalty = 0;
    const x1 = candLeft;
    const y1 = candTop;
    const x2 = candLeft + pw;
    const y2 = candTop + ph;

    if (x1 < pad || x2 > input.width - pad) penalty += 12_000;
    if (y1 < pad || y2 > input.height - pad) penalty += 12_000;

    // Avoid obscuring Ponpon
    const petHalfW = 54 * s;
    const petTop = input.petY - petH * 0.84;
    if (overlapsRect(x1, y1, x2, y2, input.petX - petHalfW, petTop, input.petX + petHalfW, input.petY)) {
      penalty += 4_500;
    }

    // Avoid obscuring the mini drawer box
    if (
      overlapsRect(
        x1,
        y1,
        x2,
        y2,
        input.boxCenterX - 28 * s,
        anchorFloorY - 56 * s,
        input.boxCenterX + 28 * s,
        anchorFloorY + 4
      )
    ) {
      penalty += 2_200;
    }

    // Avoid colliding with Break Together signpost
    if (input.signpostAnchor?.visible) {
      const spX = input.signpostAnchor.x;
      const spY = input.signpostAnchor.y;
      const spS = input.signpostAnchor.scale;
      if (overlapsRect(x1, y1, x2, y2, spX - 44 * spS, spY - 168 * spS, spX + 44 * spS, spY)) {
        penalty += 2_800;
      }
    }

    // Avoid Wooden House
    if (input.houseVisible && typeof input.houseX === 'number') {
      if (overlapsRect(x1, y1, x2, y2, input.houseX - 66 * s, input.petY - 125 * s, input.houseX + 66 * s, input.petY)) {
        penalty += 900;
      }
    }

    // Avoid BreakNotificationToast
    if (input.toastVisible) {
      if (overlapsRect(x1, y1, x2, y2, input.width - 344, input.height - 170, input.width - 12, input.height - 12)) {
        penalty += 2_000;
      }
    }

    // Leave top room if a reminder bubble is currently displayed near head
    if (input.reminderBubbleActive && y1 < headTopY - 24) {
      penalty += 350;
    }

    return penalty;
  };

  const candidates: Array<{ left: number; top: number; tailSide: 'left' | 'right' | 'bottom' }> = [
    { left: leftOfPet, top: sideTop, tailSide: 'right' },
    { left: rightOfPet, top: sideTop, tailSide: 'left' },
    { left: aboveBox, top: aboveTop, tailSide: 'bottom' },
    { left: clamp(leftOfPet, pad, maxLeft), top: aboveTop, tailSide: 'bottom' },
    { left: clamp(rightOfPet, pad, maxLeft), top: aboveTop, tailSide: 'bottom' },
  ];

  let best = candidates[0];
  let bestScore = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const score = scoreCandidate(c.left, c.top) + i * 12;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }

  const finalLeft = clamp(best.left, pad, maxLeft);
  const finalTop = clamp(best.top, pad, maxTop);

  let tailOffsetPx = 28;
  if (best.tailSide === 'bottom') {
    tailOffsetPx = clamp(input.boxCenterX - finalLeft, 24, Math.max(24, pw - 24));
  } else {
    tailOffsetPx = clamp(Math.min(anchorFloorY - 24 * s, headY) - finalTop, 22, Math.max(22, ph - 22));
  }

  return {
    left: Math.round(finalLeft * 10) / 10,
    top: Math.round(finalTop * 10) / 10,
    tailSide: best.tailSide,
    tailOffsetPx: Math.round(tailOffsetPx),
  };
}
