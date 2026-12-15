import type { WorldSnapshot } from '../animation/stateMachine';
import { PONPON_CONFIG } from '../config';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function drawHouse2D(ctx: CanvasRenderingContext2D, snap: WorldSnapshot): void {
  const h = snap.house;
  if (!h.visible) return;
  const s = snap.scale;
  const scalePx = PONPON_CONFIG.HOUSE_HEIGHT_PX * s * (1 + h.bounce * 0.08);
  const w = scalePx * 0.92;
  const height = scalePx * 0.88;
  const x = h.x;
  const y = h.y - 3 * s;

  ctx.save();
  // Contact shadow
  ctx.fillStyle = 'rgba(72, 48, 30, 0.22)';
  ctx.beginPath();
  ctx.ellipse(x, y + 3 * s, w * 0.56, 10 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Outer warm wooden arch body
  const woodGrad = ctx.createLinearGradient(x - w * 0.5, y - height, x + w * 0.5, y);
  woodGrad.addColorStop(0, '#c88c4e');
  woodGrad.addColorStop(0.6, '#b4773e');
  woodGrad.addColorStop(1, '#935c2c');

  ctx.fillStyle = woodGrad;
  ctx.strokeStyle = '#6c3f1c';
  ctx.lineWidth = Math.max(1.5, 2 * s);
  const archR = w * 0.48;
  const wallTopY = y - height + archR;

  ctx.beginPath();
  ctx.moveTo(x - w * 0.48, y);
  ctx.lineTo(x - w * 0.48, wallTopY);
  ctx.arc(x, wallTopY, archR, Math.PI, 0, false);
  ctx.lineTo(x + w * 0.48, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Dark arched doorway
  const doorW = w * 0.38;
  const doorH = height * 0.58;
  const doorX = x - w * 0.04;
  ctx.fillStyle = '#2d1c10';
  ctx.beginPath();
  ctx.moveTo(doorX - doorW * 0.5, y);
  ctx.lineTo(doorX - doorW * 0.5, y - doorH + doorW * 0.5);
  ctx.arc(doorX, y - doorH + doorW * 0.5, doorW * 0.5, Math.PI, 0, false);
  ctx.lineTo(doorX + doorW * 0.5, y);
  ctx.closePath();
  ctx.fill();

  // Upper-right circular peephole
  ctx.fillStyle = '#382315';
  ctx.beginPath();
  ctx.arc(x + w * 0.25, y - height * 0.64, w * 0.068, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSunflowerSeed2D(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rot: number,
  lenPx: number,
  widPx: number,
  bite = 0
): void {
  const remain = clamp(1 - bite * 0.72, 0.24, 1);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(remain, lerp(1, 0.62, bite));

  const grad = ctx.createLinearGradient(-lenPx * 0.5, -widPx, lenPx * 0.5, widPx);
  grad.addColorStop(0, '#ebe6de');
  grad.addColorStop(0.5, '#f6f2eb');
  grad.addColorStop(1, '#d8d0c4');

  ctx.fillStyle = grad;
  ctx.strokeStyle = '#332e2c';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-lenPx * 0.52, 0);
  ctx.quadraticCurveTo(-lenPx * 0.15, -widPx * 0.82, lenPx * 0.54, 0);
  ctx.quadraticCurveTo(-lenPx * 0.15, widPx * 0.82, -lenPx * 0.52, 0);
  ctx.fill();
  ctx.stroke();

  // Dark stripes
  ctx.strokeStyle = '#2a2626';
  ctx.lineWidth = Math.max(1.4, widPx * 0.22);
  ctx.lineCap = 'round';
  for (const offset of [-0.36, 0, 0.36]) {
    ctx.beginPath();
    ctx.moveTo(-lenPx * 0.34, widPx * offset * 0.65);
    ctx.quadraticCurveTo(0, widPx * offset * 0.95, lenPx * 0.36, widPx * offset * 0.25);
    ctx.stroke();
  }

  ctx.restore();
}

function drawBall2D(ctx: CanvasRenderingContext2D, snap: WorldSnapshot): void {
  const b = snap.ball;
  if (!b.active) return;
  const s = snap.scale;
  const pScale = b.renderScale ?? 1;
  const r = b.radiusPx * s * pScale;
  const cy = b.y - r;
  const sqX = b.squashX ?? 1;
  const sqY = b.squashY ?? 1;

  ctx.save();
  if (
    b.shadowAlpha !== undefined &&
    b.shadowX !== undefined &&
    b.shadowY !== undefined &&
    b.shadowRx !== undefined &&
    b.shadowRy !== undefined
  ) {
    if (b.shadowAlpha > 0.004) {
      ctx.fillStyle = `rgba(72, 48, 30, ${b.shadowAlpha})`;
      ctx.beginPath();
      ctx.ellipse(b.shadowX, b.shadowY, Math.max(1, b.shadowRx), Math.max(1, b.shadowRy), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    const airGap = Math.max(0, snap.floorY - b.y);
    const shadowScale = clamp(1 - airGap / (240 * s), 0.38, 1.0);
    ctx.fillStyle = `rgba(72, 48, 30, ${0.22 * shadowScale})`;
    ctx.beginPath();
    ctx.ellipse(b.x, snap.floorY + 2 * s, r * 0.95 * shadowScale, r * 0.30 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(b.x, cy);
  ctx.scale(sqX, sqY);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.clip();

  const colors = ['#eb4338', '#f5c236', '#3ca2e5', '#f5efe4'];
  const rotSpin = b.rotZ + (b.rotY ?? 0) * 0.35;
  for (let i = 0; i < 4; i++) {
    const a0 = rotSpin + (i * Math.PI) / 2;
    const a1 = a0 + Math.PI / 2;
    ctx.fillStyle = colors[i];
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r * 1.1, a0, a1);
    ctx.closePath();
    ctx.fill();
  }

  // Soft 3D shading + white hub + specular highlight
  const shadeGrad = ctx.createRadialGradient(-r * 0.32, -r * 0.36, r * 0.08, 0, 0, r);
  shadeGrad.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
  shadeGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.0)');
  shadeGrad.addColorStop(1, 'rgba(40, 20, 12, 0.32)');
  ctx.fillStyle = shadeGrad;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f8f4ec';
  ctx.beginPath();
  ctx.arc(Math.sin(b.rotX + (b.rotY ?? 0)) * r * 0.16, Math.cos(b.rotX) * Math.sin(b.rotY ?? 0) * r * 0.10, r * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawHamster2D(ctx: CanvasRenderingContext2D, snap: WorldSnapshot): void {
  if (!snap.visible) return;
  const p = snap.pose;
  const s = snap.scale;
  const unitPx = PONPON_CONFIG.BASE_PET_HEIGHT_PX * s;

  // Ground contact shadow
  const airGap = Math.max(0, snap.floorY - snap.y);
  const shadowScale = clamp(1 - airGap / (280 * s), 0.35, 1.0);
  ctx.save();
  ctx.fillStyle = `rgba(68, 44, 24, ${0.24 * shadowScale})`;
  ctx.beginPath();
  ctx.ellipse(
    snap.x,
    snap.floorY + 3 * s,
    unitPx * lerp(0.38, 0.28, p.upright) * shadowScale,
    unitPx * 0.08 * shadowScale,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.restore();

  const sy = clamp(1 - p.squash, 0.84, 1.18);
  const sx = 1 / Math.sqrt(sy);
  const sideProfile = Math.sin(snap.yaw);
  const absSide = Math.abs(sideProfile);
  const facingFront = Math.cos(snap.yaw);
  const breath = 1 + 0.018 * Math.sin(p.breathPhase);

  ctx.save();
  ctx.translate(snap.x, snap.y);
  ctx.rotate(snap.tilt);
  ctx.scale(sx, sy);

  const toLocalX = (localPt: { x: number; z: number }, extraYaw = 0) => {
    const yaw = snap.yaw + extraYaw;
    return (localPt.x * Math.cos(yaw) + localPt.z * Math.sin(yaw)) * unitPx;
  };
  const toLocalY = (localY: number) => -localY * unitPx;

  // Tail behind body when facing sideways/away
  const tailX = toLocalX({ x: p.tailPos.x + p.tailDir.x, z: p.tailPos.z + p.tailDir.z });
  const tailY = toLocalY(p.tailPos.y + p.tailDir.y);
  if (facingFront < 0.72) {
    ctx.fillStyle = '#f2dfd2';
    ctx.beginPath();
    ctx.arc(tailX, tailY, unitPx * 0.04, 0, Math.PI * 2);
    ctx.fill();
  }

  // Paws with tiny fanned fingers/toes
  const drawPaw = (px: number, py: number, rx: number, ry: number, angle = 0, toeCount = 4) => {
    ctx.save();
    ctx.translate(px, py);
    if (angle !== 0) ctx.rotate(angle);

    // Tiny splayed finger/toe buds
    ctx.fillStyle = '#f6c3bf';
    ctx.strokeStyle = '#c5827e';
    ctx.lineWidth = Math.max(0.8, 0.9 * s);
    for (let i = 0; i < toeCount; i++) {
      const frac = (i - (toeCount - 1) * 0.5) / Math.max(1, (toeCount - 1) * 0.5);
      const tx = frac * rx * 0.72;
      const ty = -ry * 0.62 - (1 - Math.abs(frac)) * ry * 0.28;
      ctx.beginPath();
      ctx.ellipse(tx, ty, rx * 0.24, ry * 0.48, frac * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = '#f3bdb9';
    ctx.strokeStyle = '#c88c88';
    ctx.lineWidth = Math.max(1, 1.1 * s);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.92, ry * 0.92, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Subtle palmar pad highlight
    ctx.fillStyle = 'rgba(232, 138, 138, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, ry * 0.12, rx * 0.44, ry * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const pawBLX = toLocalX(p.hindPawL);
  const pawBLY = toLocalY(p.hindPawL.y);
  const pawBRX = toLocalX(p.hindPawR);
  const pawBRY = toLocalY(p.hindPawR.y);

  // Body torso (rump + mid + chest smoothly merged)
  const rumpX = toLocalX(p.rumpPos);
  const rumpY = toLocalY(p.rumpPos.y);
  const chestX = toLocalX(p.chestPos, p.torsoYaw);
  const chestY = toLocalY(p.chestPos.y);

  const bodyCenterX = lerp(rumpX, chestX, 0.5);
  const bodyCenterY = lerp(rumpY, chestY, 0.5);
  const bodyW = unitPx * lerp(0.26 + 0.12 * absSide, 0.25, p.upright) * breath;
  const bodyH = unitPx * lerp(0.21, 0.26, p.upright);

  // Far-side hind paw
  drawPaw(pawBLX, pawBLY, unitPx * 0.044, unitPx * 0.022, 0, 4);
  drawPaw(pawBRX, pawBRY, unitPx * 0.044, unitPx * 0.022, 0, 4);

  // Fluffy dorsal/cream fur body
  const bodyGrad = ctx.createRadialGradient(
    bodyCenterX - bodyW * 0.2,
    bodyCenterY - bodyH * 0.45,
    bodyW * 0.15,
    bodyCenterX,
    bodyCenterY,
    Math.max(bodyW, bodyH) * 1.15
  );
  bodyGrad.addColorStop(0, '#ec9042');
  bodyGrad.addColorStop(0.55, '#cf6724');
  bodyGrad.addColorStop(1, '#984112');

  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(bodyCenterX, bodyCenterY, bodyW, bodyH, snap.pitch * 0.3, 0, Math.PI * 2);
  ctx.fill();

  // Subtle darker dorsal spine stripe + soft fur-tuft strokes
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(bodyCenterX, bodyCenterY, bodyW, bodyH, snap.pitch * 0.3, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = 'rgba(98, 41, 13, 0.26)';
  ctx.beginPath();
  ctx.ellipse(bodyCenterX, bodyCenterY - bodyH * 0.38, bodyW * 0.24, bodyH * 0.52, snap.pitch * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 212, 165, 0.18)';
  ctx.lineWidth = Math.max(1, 1.2 * s);
  ctx.lineCap = 'round';
  for (let i = -3; i <= 3; i++) {
    const fx = bodyCenterX + i * bodyW * 0.22;
    const fy = bodyCenterY - bodyH * 0.28 + Math.abs(i) * bodyH * 0.08;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + i * 2.5 * s, fy + bodyH * 0.18);
    ctx.stroke();
  }
  ctx.restore();

  // Cream belly patch
  const bellyX = toLocalX(p.bellyPos, p.torsoYaw * 0.35);
  const bellyY = toLocalY(p.bellyPos.y + 0.02);
  ctx.fillStyle = '#f6ece1';
  ctx.beginPath();
  ctx.ellipse(
    bellyX,
    bellyY,
    unitPx * lerp(0.18, 0.19, p.upright),
    unitPx * lerp(0.10, 0.19, p.upright),
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Neck bridge
  const neckYaw = p.torsoYaw + p.neckYaw;
  const headTotalYaw = snap.yaw + p.torsoYaw + p.neckYaw + p.headYaw;
  const headX = toLocalX(p.headPos, neckYaw);
  const headY = toLocalY(p.headPos.y) + p.sniffBob * unitPx * 0.008;

  ctx.fillStyle = '#d36b28';
  ctx.beginPath();
  ctx.ellipse(lerp(chestX, headX, 0.55), lerp(chestY, headY, 0.55), unitPx * 0.16, unitPx * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();

  // Quadruped front paws (grounded in root space, tucked in upright)
  const frontPawTorso = clamp((p.upright - 0.35) / 0.45, 0, 1);
  const pawFLX = toLocalX(p.frontPawL, p.torsoYaw * frontPawTorso);
  const pawFLY = toLocalY(p.frontPawL.y);
  const pawFRX = toLocalX(p.frontPawR, p.torsoYaw * frontPawTorso);
  const pawFRY = toLocalY(p.frontPawR.y);
  if (p.upright < 0.5) {
    drawPaw(pawFLX, pawFLY, unitPx * 0.036, unitPx * 0.02, 0, 4);
    drawPaw(pawFRX, pawFRY, unitPx * 0.036, unitPx * 0.02, 0, 4);
  }

  // Head group (ears, cranium, plump cheeks, muzzle, eyes, nose)
  ctx.save();
  ctx.translate(headX, headY);
  ctx.rotate(p.headRoll);

  const puff = 1 + 0.25 * p.cheekPuff;
  const headW = unitPx * (0.195 + 0.018 * puff);
  const headH = unitPx * 0.172;
  const faceDirX = Math.sin(headTotalYaw);
  const faceFront = Math.cos(headTotalYaw);

  // Ears (distinctly larger rounded outer pinna + warm pink inner hollow)
  const drawEar = (side: -1 | 1, twitch: number) => {
    const ex = side * headW * 0.67 + faceDirX * unitPx * 0.018;
    const ey = -headH * 0.78;
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(side * 0.45 + twitch);
    ctx.fillStyle = '#47281a';
    ctx.strokeStyle = '#6f422b';
    ctx.lineWidth = Math.max(1, 1.3 * s);
    ctx.beginPath();
    ctx.ellipse(0, 0, unitPx * 0.052, unitPx * 0.064, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (faceFront > -0.25) {
      ctx.fillStyle = '#df948c';
      ctx.beginPath();
      ctx.ellipse(0, unitPx * 0.004, unitPx * 0.034, unitPx * 0.044, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(155, 76, 72, 0.45)';
      ctx.beginPath();
      ctx.ellipse(-side * unitPx * 0.004, unitPx * 0.016, unitPx * 0.018, unitPx * 0.020, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };
  drawEar(-1, p.earTwitchL);
  drawEar(1, p.earTwitchR);

  // Cranium + plump cheeks
  const headGrad = ctx.createRadialGradient(-headW * 0.18, -headH * 0.35, headW * 0.1, 0, 0, headW * 1.15);
  headGrad.addColorStop(0, '#ec9548');
  headGrad.addColorStop(0.65, '#cf6a26');
  headGrad.addColorStop(1, '#a24815');
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.ellipse(0, -headH * 0.06, headW * 0.94, headH * 0.92, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle crown blaze + Syrian cheek stripes
  ctx.fillStyle = 'rgba(95, 38, 12, 0.30)';
  ctx.beginPath();
  ctx.ellipse(faceDirX * headW * 0.12, -headH * 0.56, headW * 0.18, headH * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cream cheeks + muzzle when visible
  if (faceFront > -0.35) {
    const muzzleOffsetX = faceDirX * headW * 0.48;
    const muzzleOffsetY = -p.headPitch * unitPx * 0.16 + headH * 0.24;

    // Lower cheek pouches
    ctx.fillStyle = '#f6ece1';
    ctx.beginPath();
    ctx.ellipse(muzzleOffsetX - headW * 0.34, muzzleOffsetY + headH * 0.06, headW * 0.38 * puff, headH * 0.42, 0, 0, Math.PI * 2);
    ctx.ellipse(muzzleOffsetX + headW * 0.34, muzzleOffsetY + headH * 0.06, headW * 0.38 * puff, headH * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // Soft cheek blush & Syrian side cheek mark
    ctx.fillStyle = 'rgba(244, 152, 134, 0.30)';
    ctx.beginPath();
    ctx.ellipse(muzzleOffsetX - headW * 0.48, muzzleOffsetY - headH * 0.02, headW * 0.14, headH * 0.10, 0, 0, Math.PI * 2);
    ctx.ellipse(muzzleOffsetX + headW * 0.48, muzzleOffsetY - headH * 0.02, headW * 0.14, headH * 0.10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eyes
    const drawEye = (side: -1 | 1) => {
      const eyeVis = faceFront + side * faceDirX * 0.45;
      if (eyeVis < 0.05) return;
      const ex = muzzleOffsetX + side * headW * 0.42 * clamp(faceFront * 0.8 + 0.35, 0.4, 1);
      const ey = muzzleOffsetY - headH * 0.32;
      const er = unitPx * 0.034;

      if (p.eyeOpen < 0.35) {
        // Closed / happy ^_^ curved eyelid
        ctx.strokeStyle = '#331d12';
        ctx.lineWidth = Math.max(1.6, 2.2 * s);
        ctx.lineCap = 'round';
        ctx.beginPath();
        if (p.happyEyes > 0.22) {
          ctx.arc(ex, ey + er * 0.35, er * 0.85, Math.PI * 1.15, Math.PI * 1.85, false);
        } else {
          ctx.arc(ex, ey - er * 0.2, er * 0.85, Math.PI * 0.15, Math.PI * 0.85, false);
        }
        ctx.stroke();
      } else {
        // Open dark glossy eye + subtle corneal catchlight tracking gaze
        const openScaleY = clamp(p.eyeOpen, 0.2, 1.05);
        ctx.fillStyle = '#140c0a';
        ctx.beginPath();
        ctx.ellipse(ex, ey, er * 0.96, er * openScaleY, 0, 0, Math.PI * 2);
        ctx.fill();

        const gx = clamp(p.eyeGazeX, -0.24, 0.24) * er * 1.3;
        const gy = -clamp(p.eyeGazeY, -0.18, 0.18) * er * 1.3;
        ctx.fillStyle = 'rgba(255, 250, 245, 0.92)';
        ctx.beginPath();
        ctx.arc(ex - er * 0.24 + gx, ey - er * 0.28 + gy, er * 0.30, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    drawEye(-1);
    drawEye(1);

    // Detailed heart-shaped pink nose with nostrils, philtrum & cute 'w' mouth
    const nx = muzzleOffsetX;
    const ny = muzzleOffsetY - headH * 0.06;
    const nw = unitPx * 0.025;
    const nh = unitPx * 0.018;
    ctx.fillStyle = '#ee8d90';
    ctx.beginPath();
    ctx.moveTo(nx, ny + nh * 0.85);
    ctx.quadraticCurveTo(nx - nw * 1.1, ny - nh * 0.2, nx - nw * 0.55, ny - nh * 0.85);
    ctx.quadraticCurveTo(nx, ny - nh * 0.55, nx + nw * 0.55, ny - nh * 0.85);
    ctx.quadraticCurveTo(nx + nw * 1.1, ny - nh * 0.2, nx, ny + nh * 0.85);
    ctx.fill();
    // Twin dark-rose nostrils + nose highlight
    ctx.fillStyle = '#9b3e47';
    ctx.beginPath();
    ctx.ellipse(nx - nw * 0.38, ny + nh * 0.05, nw * 0.18, nh * 0.22, -0.4, 0, Math.PI * 2);
    ctx.ellipse(nx + nw * 0.38, ny + nh * 0.05, nw * 0.18, nh * 0.22, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 240, 242, 0.72)';
    ctx.beginPath();
    ctx.arc(nx - nw * 0.18, ny - nh * 0.28, nw * 0.20, 0, Math.PI * 2);
    ctx.fill();
    // Vertical philtrum & cute 'w' smile
    ctx.strokeStyle = '#8b5748';
    ctx.lineWidth = Math.max(1.0, 1.25 * s);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(nx, ny + nh * 0.8);
    ctx.lineTo(nx, ny + nh * 1.55);
    ctx.moveTo(nx - nw * 0.85, ny + nh * 1.35);
    ctx.quadraticCurveTo(nx - nw * 0.42, ny + nh * 1.95, nx, ny + nh * 1.55);
    ctx.quadraticCurveTo(nx + nw * 0.42, ny + nh * 1.95, nx + nw * 0.85, ny + nh * 1.35);
    ctx.stroke();
  }

  ctx.restore(); // head

  // Held upright forelimbs (shoulder -> elbow -> paw) & held sunflower seed drawn in front of chest/head
  if (p.upright >= 0.5) {
    const shLX = toLocalX(p.frontShoulderL, p.torsoYaw * frontPawTorso);
    const shLY = toLocalY(p.frontShoulderL.y);
    const elLX = toLocalX(p.frontElbowL, p.torsoYaw * frontPawTorso);
    const elLY = toLocalY(p.frontElbowL.y);

    const shRX = toLocalX(p.frontShoulderR, p.torsoYaw * frontPawTorso);
    const shRY = toLocalY(p.frontShoulderR.y);
    const elRX = toLocalX(p.frontElbowR, p.torsoYaw * frontPawTorso);
    const elRY = toLocalY(p.frontElbowR.y);

    const drawArm2D = (sx0: number, sy0: number, ex0: number, ey0: number, px0: number, py0: number) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#e7b98b';
      ctx.lineWidth = unitPx * 0.088;
      ctx.beginPath();
      ctx.moveTo(sx0, sy0);
      ctx.lineTo(ex0, ey0);
      ctx.lineTo(px0, py0);
      ctx.stroke();
      ctx.restore();
    };
    drawArm2D(shLX, shLY, elLX, elLY, pawFLX, pawFLY);
    drawArm2D(shRX, shRY, elRX, elRY, pawFRX, pawFRY);

    if (p.heldSeedAmount > 0.02) {
      const sxSeed = toLocalX(p.heldSeedPos, p.torsoYaw);
      const sySeed = toLocalY(p.heldSeedPos.y);
      drawSunflowerSeed2D(ctx, sxSeed, sySeed, p.heldSeedTilt, unitPx * 0.16, unitPx * 0.048, p.seedBite);
    }
    const pawTilt = 0.28 * p.frontPawInward;
    drawPaw(pawFLX, pawFLY, unitPx * 0.031, unitPx * 0.024, -pawTilt, 4);
    drawPaw(pawFRX, pawFRY, unitPx * 0.031, unitPx * 0.024, pawTilt, 4);
  }

  ctx.restore();
}

function drawDrawerBox2D(ctx: CanvasRenderingContext2D, snap: WorldSnapshot): void {
  const db = snap.drawerBox;
  const vis = clamp(db.visibilityAmt, 0, 1);
  if (!db.visible || vis <= 0.008) return;

  const popScale = 0.93 + 0.07 * vis;
  const dropOffsetPx = (1 - vis) * 10 * db.scale;
  const s = db.scale * popScale;
  const drawY = db.y + dropOffsetPx;
  const unitPx = 128 * s;
  const sy = clamp(1 - db.bounceAmount * 0.42, 0.86, 1.16);
  const sxz = 1 / Math.sqrt(sy);
  const facing = db.side === 'right' ? -1 : 1;
  const yaw = -0.44 * facing;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);

  const proj = (lx: number, ly: number, lz: number): [number, number] => {
    const x1 = lx * sxz;
    const z1 = lz * sxz;
    const y1 = ly * sy;
    const rx = x1 * cosY + z1 * sinY;
    const rz = -x1 * sinY + z1 * cosY;
    const sx = db.x + rx * unitPx;
    const syScreen = drawY - y1 * unitPx - rz * 0.2 * unitPx;
    return [sx, syScreen];
  };

  const poly = (pts: Array<[number, number]>, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fill();
  };

  ctx.save();
  ctx.globalAlpha = vis;
  // Ground shadow
  ctx.fillStyle = 'rgba(68, 44, 24, 0.22)';
  ctx.beginPath();
  ctx.ellipse(db.x - facing * 4 * s, drawY + 2 * s, (21 + db.openAmount * 4) * s, 5.5 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(db.x, drawY);
  ctx.rotate(db.tilt);
  ctx.translate(-db.x, -drawY);

  const hw = 0.145;
  const hh = 0.37;
  const hd = 0.155;

  // Side face (visible based on facing direction)
  const sxSide = facing > 0 ? hw : -hw;
  poly(
    [proj(sxSide, 0.01, hd), proj(sxSide, 0.01, -hd), proj(sxSide, hh, -hd), proj(sxSide, hh, hd)],
    '#8ea4b8'
  );
  // Top face
  poly(
    [proj(-hw, hh, hd), proj(hw, hh, hd), proj(hw, hh, -hd), proj(-hw, hh, -hd)],
    '#dce6f0'
  );
  // Front body
  poly(
    [proj(-hw, 0.01, hd), proj(hw, 0.01, hd), proj(hw, hh, hd), proj(-hw, hh, hd)],
    '#b5c7d7'
  );
  // Recessed dark bay behind sliding upper drawer
  if (db.openAmount > 0.04) {
    poly(
      [proj(-0.115, 0.21, hd), proj(0.115, 0.21, hd), proj(0.115, 0.34, hd), proj(-0.115, 0.34, hd)],
      '#394754'
    );
  }

  // Lower drawer front + handle
  poly(
    [proj(-0.112, 0.042, hd + 0.012), proj(0.112, 0.042, hd + 0.012), proj(0.112, 0.172, hd + 0.012), proj(-0.112, 0.172, hd + 0.012)],
    '#c7d7e5'
  );
  poly(
    [proj(-0.036, 0.104, hd + 0.022), proj(0.036, 0.104, hd + 0.022), proj(0.036, 0.120, hd + 0.022), proj(-0.036, 0.120, hd + 0.022)],
    '#6d7f90'
  );

  // Upper sliding drawer box & cream paper folders
  const dz = clamp(db.openAmount, 0, 1.2) * 0.172;
  if (dz > 0.012) {
    // Inner paper sheets peeking inside
    const pop = db.paperPop * 0.025;
    poly(
      [
        proj(-0.078, 0.245 + pop, hd + dz - 0.06),
        proj(0.078, 0.245 + pop, hd + dz - 0.06),
        proj(0.078, 0.345 + pop, hd + dz - 0.06),
        proj(-0.078, 0.345 + pop, hd + dz - 0.06),
      ],
      '#f8ecda'
    );
    // Sliding drawer side wall
    poly(
      [
        proj(sxSide * 0.76, 0.215, hd + dz),
        proj(sxSide * 0.76, 0.215, hd),
        proj(sxSide * 0.76, 0.325, hd),
        proj(sxSide * 0.76, 0.325, hd + dz),
      ],
      '#9eb3c5'
    );
  }
  poly(
    [
      proj(-0.112, 0.212, hd + dz + 0.012),
      proj(0.112, 0.212, hd + dz + 0.012),
      proj(0.112, 0.342, hd + dz + 0.012),
      proj(-0.112, 0.342, hd + dz + 0.012),
    ],
    '#d0dfec'
  );
  poly(
    [
      proj(-0.036, 0.274, hd + dz + 0.022),
      proj(0.036, 0.274, hd + dz + 0.022),
      proj(0.036, 0.290, hd + dz + 0.022),
      proj(-0.036, 0.290, hd + dz + 0.022),
    ],
    '#67798a'
  );

  ctx.restore();
}

export function drawSoftwareFallback2D(
  ctx: CanvasRenderingContext2D,
  snap: WorldSnapshot,
  width: number,
  height: number
): void {
  ctx.clearRect(0, 0, width, height);

  drawHouse2D(ctx, snap);
  drawDrawerBox2D(ctx, snap);

  const isSeedHeldByPaws =
    snap.pose.heldSeedAmount > 0.01 ||
    snap.feedingPhase === 'PICKING_UP' ||
    snap.feedingPhase === 'HOLDING' ||
    snap.feedingPhase === 'EATING' ||
    snap.feedingPhase === 'FINISHING';
  const looseSeed = isSeedHeldByPaws
    ? undefined
    : snap.feeding.seeds.find((sd) => sd.state !== 'consumed');
  if (looseSeed && !snap.seedInFront) {
    drawSunflowerSeed2D(
      ctx,
      looseSeed.x,
      looseSeed.y - 10 * snap.scale,
      looseSeed.rotation,
      34 * snap.scale * looseSeed.scale,
      11 * snap.scale * looseSeed.scale
    );
  }

  if (!snap.ballInFront) {
    drawBall2D(ctx, snap);
  }
  drawHamster2D(ctx, snap);

  if (looseSeed && snap.seedInFront) {
    drawSunflowerSeed2D(
      ctx,
      looseSeed.x,
      looseSeed.y - 10 * snap.scale,
      looseSeed.rotation,
      34 * snap.scale * looseSeed.scale,
      11 * snap.scale * looseSeed.scale
    );
  }
  if (snap.ballInFront) {
    drawBall2D(ctx, snap);
  }
}
