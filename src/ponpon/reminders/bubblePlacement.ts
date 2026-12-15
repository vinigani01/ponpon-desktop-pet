import type { SignpostAnchor } from '../breakTogether/signpostAnchor';
import { PONPON_CONFIG } from '../config';

export interface BubblePlacementInput {
  petX: number;
  petY: number;
  scale: number;
  upright: number;
  width: number;
  height: number;
  bubbleWidth: number;
  bubbleHeight: number;
  signpostAnchor?: SignpostAnchor | null;
  houseX?: number;
  houseVisible?: boolean;
  toastVisible?: boolean;
}

export interface BubblePlacementResult {
  left: number;
  top: number;
  tailSide: 'left' | 'right' | 'bottom';
  tailOffsetPx: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Places the reminder speech bubble near Ponpon without obscuring him,
 * avoiding the Break Together signpost, Wooden House, notification toast, and screen bounds.
 */
export function chooseReminderBubbleLayout(input: BubblePlacementInput): BubblePlacementResult {
  const s = clamp(input.scale, 0.6, 1.8);
  const pad = 14;
  const bw = Math.min(input.bubbleWidth, Math.max(160, input.width - pad * 2));
  const bh = Math.min(input.bubbleHeight, Math.max(88, input.height - pad * 2));
  const petH = PONPON_CONFIG.BASE_PET_HEIGHT_PX * s;
  const headCenterY = input.petY - petH * (input.upright > 0.5 ? 0.58 : 0.42);
  const headTopY = input.petY - petH * (input.upright > 0.5 ? 0.84 : 0.64);
  const horizontalGap = 70 * s;

  // Candidate X positions on left & right of Ponpon, and centered above Ponpon
  const rightLeft = input.petX + horizontalGap;
  const leftLeft = input.petX - horizontalGap - bw;
  const aboveLeft = clamp(input.petX - bw * 0.5, pad, Math.max(pad, input.width - bw - pad));

  const maxLeft = Math.max(pad, input.width - bw - pad);
  const maxTop = Math.max(pad, input.height - bh - pad);

  const overlapsRect = (
    ax1: number,
    ay1: number,
    ax2: number,
    ay2: number,
    bx1: number,
    by1: number,
    bx2: number,
    by2: number
  ) => ax1 < bx2 && ax2 > bx1 && ay1 < by2 && ay2 > by1;

  const scoreCandidate = (candLeft: number, candTop: number): number => {
    let penalty = 0;
    const x1 = candLeft;
    const y1 = candTop;
    const x2 = candLeft + bw;
    const y2 = candTop + bh;

    // Out-of-bounds penalty
    if (x1 < pad || x2 > input.width - pad) penalty += 10_000;
    if (y1 < pad || y2 > input.height - pad) penalty += 10_000;

    // Avoid obscuring Ponpon body/head
    const petHalfW = 54 * s;
    const petTop = input.petY - petH * 0.82;
    if (overlapsRect(x1, y1, x2, y2, input.petX - petHalfW, petTop, input.petX + petHalfW, input.petY)) {
      penalty += 4_000;
    }

    // Avoid colliding with Break Together signpost
    if (input.signpostAnchor?.visible) {
      const spX = input.signpostAnchor.x;
      const spY = input.signpostAnchor.y;
      const spS = input.signpostAnchor.scale;
      if (overlapsRect(x1, y1, x2, y2, spX - 42 * spS, spY - 165 * spS, spX + 42 * spS, spY)) {
        penalty += 2_400;
      }
    }

    // Avoid overlapping Wooden House
    if (input.houseVisible && typeof input.houseX === 'number') {
      const hS = 68 * s;
      if (overlapsRect(x1, y1, x2, y2, input.houseX - hS, input.petY - 125 * s, input.houseX + hS, input.petY)) {
        penalty += 1_100;
      }
    }

    // Avoid overlapping BreakNotificationToast at bottom-right
    if (input.toastVisible) {
      if (overlapsRect(x1, y1, x2, y2, input.width - 344, input.height - 170, input.width - 12, input.height - 12)) {
        penalty += 2_000;
      }
    }

    return penalty;
  };

  // Prefer side opposite to visible signpost first, or beside Ponpon slightly above shoulder level
  const sideTop = clamp(headCenterY - bh * 0.65, pad, maxTop);
  const aboveTop = clamp(headTopY - bh - 18, pad, maxTop);

  const candidates: Array<{ left: number; top: number; tailSide: 'left' | 'right' | 'bottom' }> = [
    { left: rightLeft, top: sideTop, tailSide: 'left' },
    { left: leftLeft, top: sideTop, tailSide: 'right' },
    { left: aboveLeft, top: aboveTop, tailSide: 'bottom' },
    { left: clamp(rightLeft, pad, maxLeft), top: aboveTop, tailSide: 'bottom' },
    { left: clamp(leftLeft, pad, maxLeft), top: aboveTop, tailSide: 'bottom' },
  ];

  // Slightly bias side opposite visible signpost
  let best = candidates[0];
  let bestScore = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    let score = scoreCandidate(c.left, c.top) + i * 10;
    if (input.signpostAnchor?.visible) {
      if (input.signpostAnchor.side === 'right' && c.tailSide === 'right') score -= 45;
      if (input.signpostAnchor.side === 'left' && c.tailSide === 'left') score -= 45;
    }
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }

  const finalLeft = clamp(best.left, pad, maxLeft);
  const finalTop = clamp(best.top, pad, maxTop);

  let tailOffsetPx = 22;
  if (best.tailSide === 'bottom') {
    tailOffsetPx = clamp(input.petX - finalLeft, 24, Math.max(24, bw - 24));
  } else {
    tailOffsetPx = clamp(headCenterY - finalTop, 22, Math.max(22, bh - 22));
  }

  return {
    left: Math.round(finalLeft * 10) / 10,
    top: Math.round(finalTop * 10) / 10,
    tailSide: best.tailSide,
    tailOffsetPx: Math.round(tailOffsetPx),
  };
}

export interface MissedNotePlacement {
  centerX: number;
  bottomY: number;
}

export function chooseMissedNoteLayout(input: {
  petX: number;
  petY: number;
  scale: number;
  upright: number;
  width: number;
  height: number;
}): MissedNotePlacement {
  const s = clamp(input.scale, 0.6, 1.8);
  const petH = PONPON_CONFIG.BASE_PET_HEIGHT_PX * s;
  const headTopOffset = input.upright > 0.5 ? petH * 0.88 : petH * 0.68;
  const centerX = clamp(input.petX, 88, Math.max(88, input.width - 88));
  const bottomY = clamp(input.petY - headTopOffset - 12, 52, Math.max(52, input.height - 32));
  return {
    centerX: Math.round(centerX * 10) / 10,
    bottomY: Math.round(bottomY * 10) / 10,
  };
}
