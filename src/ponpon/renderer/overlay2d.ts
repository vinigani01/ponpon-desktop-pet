import type { WorldSnapshot } from '../animation/stateMachine';
import { drawSoftwareFallback2D } from './software2d';

const SHAVING_PALETTE = [
  { fill: '#f8edd4', stroke: '#9b7748' }, // pale creamy aspen
  { fill: '#f2e0ba', stroke: '#926d3f' }, // soft cream-wheat
  { fill: '#e6c88f', stroke: '#896335' }, // warm golden curl
  { fill: '#d6b070', stroke: '#7f592e' }, // honey-ochre chip
  { fill: '#c49557', stroke: '#724d25' }, // toasted tan underside flake
];

function hash01(n: number): number {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return v - Math.floor(v);
}

function drawShavingCurl(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  variant: number,
  fill: string,
  stroke: string,
  lineWidth: number
): void {
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.beginPath();

  const kind = ((variant % 4) + 4) % 4;
  if (kind === 0) {
    // Crinkled crescent ribbon curl
    ctx.moveTo(-w * 0.54, h * 0.28);
    ctx.quadraticCurveTo(-w * 0.24, -h * 0.65, w * 0.14, -h * 0.25);
    ctx.quadraticCurveTo(w * 0.42, -h * 0.56, w * 0.55, h * 0.12);
    ctx.quadraticCurveTo(w * 0.28, h * 0.48, -w * 0.02, h * 0.14);
    ctx.quadraticCurveTo(-w * 0.30, h * 0.58, -w * 0.54, h * 0.28);
  } else if (kind === 1) {
    // Twisted S-flake wood shaving
    ctx.moveTo(-w * 0.52, -h * 0.12);
    ctx.bezierCurveTo(-w * 0.20, -h * 0.72, w * 0.15, h * 0.10, w * 0.52, -h * 0.36);
    ctx.quadraticCurveTo(w * 0.38, h * 0.46, 0, h * 0.30);
    ctx.bezierCurveTo(-w * 0.24, h * 0.58, -w * 0.42, h * 0.18, -w * 0.52, -h * 0.12);
  } else if (kind === 2) {
    // Folded jagged wood curl
    ctx.moveTo(-w * 0.50, h * 0.24);
    ctx.lineTo(-w * 0.30, -h * 0.48);
    ctx.quadraticCurveTo(-w * 0.04, -h * 0.16, w * 0.22, -h * 0.52);
    ctx.lineTo(w * 0.54, h * 0.06);
    ctx.quadraticCurveTo(w * 0.22, h * 0.50, -w * 0.12, h * 0.28);
    ctx.quadraticCurveTo(-w * 0.34, h * 0.54, -w * 0.50, h * 0.24);
  } else {
    // Compact irregular tapered wood chip
    ctx.moveTo(-w * 0.46, 0);
    ctx.quadraticCurveTo(-w * 0.18, -h * 0.54, w * 0.18, -h * 0.42);
    ctx.lineTo(w * 0.50, -h * 0.06);
    ctx.quadraticCurveTo(w * 0.20, h * 0.52, -w * 0.22, h * 0.38);
  }

  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (w > 9) {
    ctx.beginPath();
    ctx.strokeStyle = stroke;
    ctx.globalAlpha *= 0.42;
    ctx.lineWidth = Math.max(0.5, lineWidth * 0.75);
    ctx.moveTo(-w * 0.26, h * 0.02);
    ctx.quadraticCurveTo(0, -h * 0.18, w * 0.24, h * 0.04);
    ctx.stroke();
  }
}

/**
 * Draws the fluffy main bed of wood shavings BEHIND Ponpon so Ponpon's face,
 * cheeks, nose, and chin rest naturally on top of the shavings.
 */
function drawSleepNestBack(ctx: CanvasRenderingContext2D, snap: WorldSnapshot): void {
  const amt = snap.sleepNestAmount;
  if (amt <= 0.01) return;

  const s = snap.scale;
  const expand = 0.78 + 0.22 * amt;
  const cx = snap.x - 4 * s;
  const baseY = snap.floorY;

  ctx.save();

  // Soft warm ambient shadow strictly underneath the nest bed (behind Ponpon)
  ctx.globalAlpha = amt * 0.18;
  ctx.fillStyle = '#6c4d26';
  ctx.beginPath();
  ctx.ellipse(cx, baseY + 7 * s, 92 * s * expand, 13 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Dense oval cushion of curled wood shavings beneath & behind Ponpon's body and flanks
  for (let i = 0; i < 64; i++) {
    const id = 100 + i;
    const t = (i / 63) * 2 - 1; // -1 .. +1 across bed width
    const r1 = hash01(id + 1);
    const r2 = hash01(id + 2);
    const r3 = hash01(id + 3);
    const r4 = hash01(id + 4);

    const spreadX = t * 84 * s * expand + (r1 - 0.5) * 14 * s;
    const edgeFactor = Math.min(1, Math.abs(t));
    // Rear/side bank rises gently higher behind Ponpon's left hip & outer flanks
    const leftBias = t < 0 ? 7 * s : 0;
    const lift = (4 + (1 - edgeFactor * 0.45) * 24 + leftBias) * s * r2 * amt;
    const fy = baseY + 8 * s - lift;

    const w = (8.5 + r3 * 8.2) * s;
    const h = (5.0 + r4 * 4.6) * s;
    const rot = (r1 - 0.5) * 2.8;
    const palIdx = Math.min(
      SHAVING_PALETTE.length - 1,
      Math.max(0, Math.floor((1 - r2 * 0.72) * (SHAVING_PALETTE.length - 0.05)))
    );
    const shade = SHAVING_PALETTE[palIdx];

    ctx.save();
    ctx.globalAlpha = amt * (0.86 + r4 * 0.14);
    ctx.translate(cx + spreadX, fy);
    ctx.rotate(rot);
    drawShavingCurl(ctx, w, h, id, shade.fill, shade.stroke, Math.max(0.65, 0.78 * s));
    ctx.restore();
  }

  // Fluffy upper rim curls visible around left rump & right shoulder edges
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < 12; i++) {
      const id = (side < 0 ? 220 : 260) + i;
      const r1 = hash01(id + 1);
      const r2 = hash01(id + 2);
      const r3 = hash01(id + 3);
      const r4 = hash01(id + 4);

      const fx = cx + side * (46 + r1 * 42) * s * expand;
      const fy = baseY + 3 * s - (8 + r2 * (side < 0 ? 24 : 18)) * s * amt;
      const w = (7.5 + r3 * 7.0) * s;
      const h = (4.5 + r4 * 4.2) * s;
      const shade = SHAVING_PALETTE[i % 4];

      ctx.save();
      ctx.globalAlpha = amt * (0.88 + r4 * 0.12);
      ctx.translate(fx, fy);
      ctx.rotate((r2 - 0.5) * 2.5);
      drawShavingCurl(ctx, w, h, id, shade.fill, shade.stroke, Math.max(0.6, 0.74 * s));
      ctx.restore();
    }
  }

  ctx.restore();
}

/**
 * Draws only a very low bottom-edge floor rim strictly BELOW Ponpon's chin & cheeks
 * plus outer scattered wisps so Ponpon's face and cheeks are never covered.
 */
function drawSleepNestFront(ctx: CanvasRenderingContext2D, snap: WorldSnapshot): void {
  const amt = snap.sleepNestAmount;
  if (amt <= 0.01) return;

  const s = snap.scale;
  const expand = 0.78 + 0.22 * amt;
  const cx = snap.x - 4 * s;
  const baseY = snap.floorY;

  ctx.save();

  // Very low foreground lip strictly along floorY + 7..15*s (below chin/cheeks)
  for (let i = 0; i < 18; i++) {
    const id = 350 + i;
    const t = (i / 17) * 2 - 1;
    const r1 = hash01(id + 1);
    const r2 = hash01(id + 2);
    const r3 = hash01(id + 3);
    const r4 = hash01(id + 4);

    const spreadX = t * 72 * s * expand + (r1 - 0.5) * 8 * s;
    // Stay strictly below the cheeks across the center; curve slightly up only far outside |t| > 0.72
    const outerSideLift = Math.max(0, (Math.abs(t) - 0.72) / 0.28) * 10 * s;
    const rimY = baseY + (11.5 + (1 - Math.abs(t)) * 3.0 - r2 * 4.0) * s - outerSideLift * amt;

    const w = (7.0 + r3 * 5.8) * s;
    const h = (3.8 + r4 * 3.4) * s;
    const shade = SHAVING_PALETTE[Math.min(3, Math.floor(r2 * 4))];

    ctx.save();
    ctx.globalAlpha = amt * (0.84 + r4 * 0.14);
    ctx.translate(cx + spreadX, rimY);
    ctx.rotate((r1 - 0.5) * 2.2);
    drawShavingCurl(ctx, w, h, id, shade.fill, shade.stroke, Math.max(0.6, 0.72 * s));
    ctx.restore();
  }

  // Stray outer wood-shaving flakes scattered around the floor perimeter
  for (let i = 0; i < 8; i++) {
    const id = 420 + i;
    const r1 = hash01(id + 1);
    const r2 = hash01(id + 2);
    const r3 = hash01(id + 3);
    const side = i % 2 === 0 ? -1 : 1;
    const ox = side * (78 + r1 * 28) * s * expand;
    const oy = baseY + (4 + r2 * 8) * s;
    const w = (6.2 + r3 * 5.2) * s;
    const h = (3.8 + r1 * 3.0) * s;
    const shade = SHAVING_PALETTE[i % 3];

    ctx.save();
    ctx.globalAlpha = amt * 0.78;
    ctx.translate(cx + ox, oy);
    ctx.rotate((r2 - 0.5) * Math.PI);
    drawShavingCurl(ctx, w, h, id, shade.fill, shade.stroke, Math.max(0.6, 0.7 * s));
    ctx.restore();
  }

  ctx.restore();
}

export function drawUnderlay2D(
  ctx: CanvasRenderingContext2D,
  snap: WorldSnapshot,
  width: number,
  height: number,
  isOrbitMode: boolean
): void {
  ctx.clearRect(0, 0, width, height);
  if (!snap.visible || isOrbitMode) return;
  drawSleepNestBack(ctx, snap);
}

interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

function rot2Vec(x: number, y: number, a: number): [number, number] {
  // Exact match with GLSL column-major `mat2(c, -s, s, c) * vec2(x, y)` = (x*c + y*s, -x*s + y*c)
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c + y * s, -x * s + y * c];
}

function applyRotYXZForward(p: Vec3Like, yaw: number, pitch: number, roll: number): Vec3Like {
  let [x, z] = rot2Vec(p.x, p.z, yaw);
  let y = p.y;
  [y, z] = rot2Vec(y, z, pitch);
  [x, y] = rot2Vec(x, y, roll);
  return { x, y, z };
}

function rotatePointAround(
  pt: Vec3Like,
  pivot: Vec3Like,
  yaw: number,
  pitch: number,
  roll: number
): Vec3Like {
  const d = applyRotYXZForward(
    { x: pt.x - pivot.x, y: pt.y - pivot.y, z: pt.z - pivot.z },
    yaw,
    pitch,
    roll
  );
  return { x: pivot.x + d.x, y: pivot.y + d.y, z: pivot.z + d.z };
}

function headLocalToWorld(qh: Vec3Like, snap: WorldSnapshot): Vec3Like {
  const p = snap.pose;
  const torsoScale = Math.max(0, Math.min(1, 1 - p.sleepCurl));
  const tPitch = p.torsoPitch * torsoScale;
  const tYaw = p.torsoYaw * torsoScale;
  const tRoll = p.torsoRoll * torsoScale;
  const nPitch = p.neckPitch * torsoScale;
  const nYaw = p.neckYaw * torsoScale;

  const u = p.upright;
  const upperPivot = {
    x: 0,
    y: 0.18 + (0.24 - 0.18) * u,
    z: -0.04 * (1 - u),
  };

  const chestAnchor = rotatePointAround(p.chestPos, upperPivot, tYaw, tPitch, tRoll);
  const neckOff = applyRotYXZForward({ x: 0, y: 0.03, z: 0.014 }, tYaw, tPitch, tRoll);
  const neckBase = {
    x: chestAnchor.x + neckOff.x,
    y: chestAnchor.y + neckOff.y,
    z: chestAnchor.z + neckOff.z,
  };
  const headTorsoPos = rotatePointAround(p.headPos, upperPivot, tYaw, tPitch, tRoll);
  const headEffPos = rotatePointAround(headTorsoPos, neckBase, nYaw, nPitch, 0);

  const headTotalYaw = tYaw + nYaw + p.headYaw;
  const headTotalPitch = tPitch + nPitch + p.headPitch;
  const headTotalRoll = tRoll + p.headRoll;

  const hOff = applyRotYXZForward(qh, headTotalYaw, headTotalPitch, headTotalRoll);
  let wp: Vec3Like = {
    x: headEffPos.x + hOff.x,
    y: headEffPos.y + hOff.y,
    z: headEffPos.z + hOff.z,
  };

  // Exact inverse of fragment.glsl toHamsterLocal
  const sySquash = Math.max(0.84, Math.min(1.18, 1 - p.squash));
  const sxzSquash = 1 / Math.sqrt(sySquash);
  wp = { x: wp.x * sxzSquash, y: wp.y * sySquash, z: wp.z * sxzSquash };

  const pivotY = 0.28 + (0.62 - 0.28) * p.dangle;
  let py = wp.y - pivotY;
  let pz = wp.z;
  let px = wp.x;
  [py, pz] = rot2Vec(py, pz, snap.pitch);
  [px, py] = rot2Vec(px, py, snap.tilt);
  py += pivotY;
  [px, pz] = rot2Vec(px, pz, snap.yaw);

  return { x: px, y: py, z: pz };
}

function projectWorldToScreen(
  wp: Vec3Like,
  snap: WorldSnapshot
): { sx: number; sy: number; wz: number } {
  // Exact inverse of fragment.glsl buildEntityRay camera projection
  const camPitch = -0.20;
  const camDist = 6.5;
  const camFwdY = Math.sin(camPitch);
  const camFwdZ = -Math.cos(camPitch);
  const camUpY = -camFwdZ;
  const camUpZ = camFwdY;

  const vx = wp.x;
  const vy = (wp.y - 0.34) * camUpY + wp.z * camUpZ;
  const wz = (wp.y - 0.34) * -camFwdY + wp.z * -camFwdZ;
  const persp = 1 / Math.max(0.4, 1 - 0.28 * (wz / camDist));
  const localX = vx * persp;
  const localY = vy * persp + 0.34;
  const scalePx = 165 * snap.scale;

  return {
    sx: snap.x + localX * scalePx,
    sy: snap.y - localY * scalePx,
    wz,
  };
}

function projectHeadPointToScreen(
  qh: Vec3Like,
  snap: WorldSnapshot
): { sx: number; sy: number; wz: number } {
  return projectWorldToScreen(headLocalToWorld(qh, snap), snap);
}

export function drawOverlay2D(
  ctx: CanvasRenderingContext2D,
  snap: WorldSnapshot,
  width: number,
  height: number,
  isOrbitMode: boolean,
  useSoftwareFallback = false
): void {
  ctx.clearRect(0, 0, width, height);
  if (useSoftwareFallback) {
    if (snap.visible && !isOrbitMode) {
      drawSleepNestBack(ctx, snap);
    }
    drawSoftwareFallback2D(ctx, snap, width, height);
  }
  if (!snap.visible || isOrbitMode) return;

  // Draw delicate tapered facial whiskers anchored strictly in 3D onto Ponpon's muzzle whisker pads
  const awakeW = Math.max(0, Math.min(1, (0.72 - snap.pose.sleepCurl) / 0.55));
  if (awakeW > 0.02) {
    const s = snap.scale;
    const sniffY = 0.006 * snap.pose.sniffBob;
    const chewJaw = 0.015 * Math.max(0, Math.min(1, snap.pose.mouthOpen));
    const padYCenter = -0.048 + sniffY + chewJaw * 0.20;
    const muzzleCenterProj = projectHeadPointToScreen({ x: 0, y: -0.036 + sniffY, z: 0.135 }, snap);
    const activeTwitch = Math.min(1, Math.abs(snap.pose.sniffBob) * 0.7 + snap.pose.mouthOpen * 0.8);

    ctx.save();
    ctx.lineCap = 'round';
    for (const side of [-1, 1] as const) {
      const padCenterLocal = { x: side * 0.044, y: padYCenter, z: 0.186 };
      const padNormalTipLocal = {
        x: padCenterLocal.x + side * 0.056,
        y: padCenterLocal.y - 0.008,
        z: padCenterLocal.z + 0.082,
      };
      const padCenterProj = projectHeadPointToScreen(padCenterLocal, snap);
      const padNormalProj = projectHeadPointToScreen(padNormalTipLocal, snap);
      // View-depth normal component (> 0 when pad points toward camera, >= ~0.045 in pure side profile for near pad)
      const camFacing = (padNormalProj.wz - padCenterProj.wz) / 0.10;
      const depthFront = padCenterProj.wz - muzzleCenterProj.wz;
      const sideVisibility =
        Math.max(0, Math.min(1, (camFacing + 0.05) / 0.55)) *
        Math.max(0, Math.min(1, (depthFront + 0.035) / 0.055));

      const baseAlpha = 0.22 * sideVisibility * awakeW;
      if (baseAlpha < 0.02) continue;

      for (let i = -1; i <= 1; i++) {
        const rootLocal = {
          x: side * (0.042 + (1 - Math.abs(i)) * 0.004),
          y: padYCenter + i * 0.0055,
          z: 0.188 - Math.abs(i) * 0.004,
        };
        const ctrlLocal = {
          x: side * (0.122 + (i === 0 ? 0.010 : 0)),
          y: padYCenter - i * 0.006 + 0.004,
          z: 0.182 - i * 0.004,
        };
        const tipLocal = {
          x: side * (0.196 + (i === 0 ? 0.018 : 0)),
          y: padYCenter - i * 0.024 + 0.002,
          z: 0.166 - i * 0.008,
        };

        const rootProj = projectHeadPointToScreen(rootLocal, snap);
        const ctrlProj = projectHeadPointToScreen(ctrlLocal, snap);
        const tipProj = projectHeadPointToScreen(tipLocal, snap);
        const tipQuiver =
          activeTwitch > 0.04 ? Math.sin(snap.stateTime * 34 + i * 1.6 + side * 0.9) * 1.3 * activeTwitch * s : 0;

        const rX = rootProj.sx;
        const rY = rootProj.sy;
        const cX = ctrlProj.sx;
        const cY = ctrlProj.sy + tipQuiver * 0.35;
        const tX = tipProj.sx;
        const tY = tipProj.sy + tipQuiver;

        const grad = ctx.createLinearGradient(rX, rY, tX, tY);
        grad.addColorStop(0, `rgba(164, 126, 98, ${baseAlpha})`);
        grad.addColorStop(0.55, `rgba(218, 194, 170, ${baseAlpha * 0.45})`);
        grad.addColorStop(1, 'rgba(242, 228, 212, 0)');

        ctx.strokeStyle = grad;
        ctx.lineWidth = Math.max(0.6, 0.72 * s);
        ctx.beginPath();
        ctx.moveTo(rX, rY);
        ctx.quadraticCurveTo(cX, cY, tX, tY);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Draw low bottom-edge foreground rim strictly below Ponpon's cheeks & chin
  drawSleepNestFront(ctx, snap);

  // Study Buddy props: miniature open book + ticking desk clock
  if (snap.studyPropAmount > 0.02) {
    const a = snap.studyPropAmount;
    const s = snap.scale;
    const floorY = snap.floorY;

    ctx.save();
    ctx.globalAlpha = a;

    // 1. Miniature ticking desk clock on Ponpon's left side
    const clockX = snap.x - 56 * s;
    const clockY = floorY - 12 * s;
    const clockR = 14.5 * s;

    // Contact shadow
    ctx.fillStyle = 'rgba(68, 44, 24, 0.22)';
    ctx.beginPath();
    ctx.ellipse(clockX, floorY + 2 * s, 15 * s, 4.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    // Little brass feet
    ctx.strokeStyle = '#6c421d';
    ctx.lineWidth = Math.max(1.6, 2.2 * s);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(clockX - 7 * s, clockY + clockR * 0.72);
    ctx.lineTo(clockX - 10 * s, floorY + 1 * s);
    ctx.moveTo(clockX + 7 * s, clockY + clockR * 0.72);
    ctx.lineTo(clockX + 10 * s, floorY + 1 * s);
    ctx.stroke();

    // Twin top bells
    ctx.fillStyle = '#d98c45';
    ctx.strokeStyle = '#6c421d';
    ctx.lineWidth = Math.max(1.2, 1.4 * s);
    for (const side of [-1, 1] as const) {
      ctx.save();
      ctx.translate(clockX + side * 9.5 * s, clockY - clockR * 0.88);
      ctx.rotate(side * 0.48);
      ctx.beginPath();
      ctx.ellipse(0, 0, 4.8 * s, 3.2 * s, 0, Math.PI, 0, false);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Clock body + warm glow when Ponpon glances over
    if (snap.studyClockGlance > 0.1) {
      ctx.fillStyle = `rgba(245, 194, 96, ${0.28 * snap.studyClockGlance})`;
      ctx.beginPath();
      ctx.arc(clockX, clockY, clockR + 5 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#c97b38';
    ctx.strokeStyle = '#5e3818';
    ctx.lineWidth = Math.max(1.5, 1.8 * s);
    ctx.beginPath();
    ctx.arc(clockX, clockY, clockR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cream dial
    ctx.fillStyle = '#fff9ef';
    ctx.beginPath();
    ctx.arc(clockX, clockY, clockR * 0.77, 0, Math.PI * 2);
    ctx.fill();

    // Minute/hour ticks
    ctx.strokeStyle = '#8b6343';
    ctx.lineWidth = Math.max(1, 1.1 * s);
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(clockX + Math.cos(ang) * clockR * 0.56, clockY + Math.sin(ang) * clockR * 0.56);
      ctx.lineTo(clockX + Math.cos(ang) * clockR * 0.72, clockY + Math.sin(ang) * clockR * 0.72);
      ctx.stroke();
    }

    // Hour & sweeping second hand
    const secAngle = (snap.totalTime * Math.PI * 2) / 12 - Math.PI / 2;
    const minAngle = (snap.totalTime * Math.PI * 2) / 120 - Math.PI / 2;
    ctx.strokeStyle = '#3b2416';
    ctx.lineWidth = Math.max(1.3, 1.6 * s);
    ctx.beginPath();
    ctx.moveTo(clockX, clockY);
    ctx.lineTo(clockX + Math.cos(minAngle) * clockR * 0.44, clockY + Math.sin(minAngle) * clockR * 0.44);
    ctx.stroke();

    ctx.strokeStyle = '#d45a28';
    ctx.lineWidth = Math.max(1, 1.15 * s);
    ctx.beginPath();
    ctx.moveTo(clockX, clockY);
    ctx.lineTo(clockX + Math.cos(secAngle) * clockR * 0.62, clockY + Math.sin(secAngle) * clockR * 0.62);
    ctx.stroke();

    ctx.fillStyle = '#3b2416';
    ctx.beginPath();
    ctx.arc(clockX, clockY, 1.7 * s, 0, Math.PI * 2);
    ctx.fill();

    // 2. Miniature open book right in front of Ponpon's resting paws
    const bookX = snap.x + 8 * s;
    const bookY = floorY + 2 * s;
    const pageW = 24 * s;
    const pageH = 14 * s;

    ctx.fillStyle = 'rgba(68, 44, 24, 0.20)';
    ctx.beginPath();
    ctx.ellipse(bookX, bookY + 4 * s, 30 * s, 6.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    // Warm leather cover base
    ctx.fillStyle = '#8b4d2a';
    ctx.strokeStyle = '#4f2914';
    ctx.lineWidth = Math.max(1.2, 1.4 * s);
    ctx.beginPath();
    ctx.moveTo(bookX - pageW - 2 * s, bookY - pageH + 2 * s);
    ctx.lineTo(bookX, bookY - pageH + 4.5 * s);
    ctx.lineTo(bookX + pageW + 2 * s, bookY - pageH + 2 * s);
    ctx.lineTo(bookX + pageW + 4 * s, bookY + 3 * s);
    ctx.lineTo(bookX, bookY + 5 * s);
    ctx.lineTo(bookX - pageW - 4 * s, bookY + 3 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Left & right open pages
    ctx.fillStyle = '#fcf6ea';
    ctx.strokeStyle = '#b4946e';
    ctx.lineWidth = Math.max(0.9, 1.0 * s);
    ctx.beginPath();
    ctx.moveTo(bookX, bookY - pageH + 4 * s);
    ctx.quadraticCurveTo(bookX - pageW * 0.5, bookY - pageH - 1 * s, bookX - pageW, bookY - pageH + 2 * s);
    ctx.lineTo(bookX - pageW - 1.5 * s, bookY + 1.5 * s);
    ctx.quadraticCurveTo(bookX - pageW * 0.5, bookY - 1 * s, bookX, bookY + 3.5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(bookX, bookY - pageH + 4 * s);
    ctx.quadraticCurveTo(bookX + pageW * 0.5, bookY - pageH - 1 * s, bookX + pageW, bookY - pageH + 2 * s);
    ctx.lineTo(bookX + pageW + 1.5 * s, bookY + 1.5 * s);
    ctx.quadraticCurveTo(bookX + pageW * 0.5, bookY - 1 * s, bookX, bookY + 3.5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Tiny soft ink lines
    ctx.strokeStyle = 'rgba(116, 86, 62, 0.45)';
    ctx.lineWidth = Math.max(0.8, 0.9 * s);
    for (let row = 0; row < 3; row++) {
      const ly = bookY - pageH * (0.68 - row * 0.22);
      ctx.beginPath();
      ctx.moveTo(bookX - pageW * 0.78, ly);
      ctx.lineTo(bookX - pageW * 0.22, ly + 0.8 * s);
      ctx.moveTo(bookX + pageW * 0.22, ly + 0.8 * s);
      ctx.lineTo(bookX + pageW * 0.78, ly);
      ctx.stroke();
    }

    // Animated turning page arc when studyPageFlip is active
    if (snap.studyPageFlip > 0.01 && snap.studyPageFlip < 0.99) {
      const fp = snap.studyPageFlip;
      const tipX = bookX + Math.cos(fp * Math.PI) * pageW * 0.88;
      const tipY = bookY - pageH * 0.45 - Math.sin(fp * Math.PI) * 11 * s;
      ctx.fillStyle = '#fffaf1';
      ctx.strokeStyle = '#aa8860';
      ctx.beginPath();
      ctx.moveTo(bookX, bookY - pageH + 4 * s);
      ctx.quadraticCurveTo(bookX, tipY - 3 * s, tipX, tipY);
      ctx.lineTo(bookX, bookY + 3.5 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  // Render floating 2D particles (hearts, Zzz, shavings, husks, sparkles)
  for (const p of snap.particles) {
    ctx.save();
    ctx.globalAlpha = p.alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rotation);

    if (p.kind === 'heart') {
      const sz = p.size * snap.scale;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#5a363c';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, sz * 0.35);
      ctx.bezierCurveTo(-sz * 0.75, -sz * 0.25, -sz * 0.45, -sz * 0.85, 0, -sz * 0.35);
      ctx.bezierCurveTo(sz * 0.45, -sz * 0.85, sz * 0.75, -sz * 0.25, 0, sz * 0.35);
      ctx.fill();
      ctx.stroke();
    } else if (p.kind === 'zzz') {
      const sz = (p.size + p.age * 4) * snap.scale;
      ctx.font = `800 ${Math.round(sz)}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#33485c';
      ctx.strokeText('Z', 0, 0);
      ctx.fillStyle = p.color;
      ctx.fillText('Z', 0, 0);
    } else if (p.kind === 'shaving') {
      const sz = p.size * snap.scale;
      drawShavingCurl(ctx, sz * 1.15, sz * 0.62, p.id, p.color, '#896335', Math.max(0.65, 0.75 * snap.scale));
    } else if (p.kind === 'husk') {
      ctx.fillStyle = '#4c4643';
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size * 0.6, p.size * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'sparkle') {
      const r = p.size * 0.45;
      ctx.fillStyle = '#ffd670';
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.28, -r * 0.28);
      ctx.lineTo(r, 0);
      ctx.lineTo(r * 0.28, r * 0.28);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.28, r * 0.28);
      ctx.lineTo(-r, 0);
      ctx.lineTo(-r * 0.28, -r * 0.28);
      ctx.closePath();
      ctx.fill();
    } else if (p.kind === 'exhale') {
      const r = p.size * snap.scale;
      const isBlueSleepPuff = p.color.toLowerCase().startsWith('#c');
      const grad = ctx.createRadialGradient(0, 0, r * 0.12, 0, 0, r);
      if (isBlueSleepPuff) {
        grad.addColorStop(0, 'rgba(220, 238, 255, 0.78)');
        grad.addColorStop(0.55, 'rgba(195, 224, 250, 0.42)');
        grad.addColorStop(1, 'rgba(195, 224, 250, 0)');
      } else {
        grad.addColorStop(0, 'rgba(255, 250, 244, 0.72)');
        grad.addColorStop(0.55, 'rgba(255, 248, 238, 0.32)');
        grad.addColorStop(1, 'rgba(255, 248, 238, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.18, r * 0.88, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // Subtle screen-glass impact ripple & specular sheen when kicked ball hits the viewer screen plane
  if (snap.ballGlassImpact?.active) {
    const imp = snap.ballGlassImpact;
    const u = Math.max(0, Math.min(1, imp.age / Math.max(0.05, imp.maxAge)));
    const fade = Math.pow(1 - u, 1.45);
    const baseR = Math.max(24, imp.radiusPx);

    ctx.save();
    ctx.translate(imp.x, imp.y);

    // Soft glass sheen flash
    const sheenR = baseR * (0.95 + u * 1.15);
    const grad = ctx.createRadialGradient(0, 0, sheenR * 0.08, 0, 0, sheenR);
    grad.addColorStop(0, `rgba(255, 255, 255, ${0.30 * fade})`);
    grad.addColorStop(0.48, `rgba(220, 240, 255, ${0.14 * fade})`);
    grad.addColorStop(1, 'rgba(220, 240, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, sheenR, 0, Math.PI * 2);
    ctx.fill();

    // Expanding concentric translucent glass shockwave rings
    const outerR = baseR * (0.62 + u * 1.48);
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.56 * fade})`;
    ctx.lineWidth = Math.max(1.2, (1 - u) * 3.0 * snap.scale);
    ctx.beginPath();
    ctx.arc(0, 0, outerR, 0, Math.PI * 2);
    ctx.stroke();

    const innerR = baseR * (0.38 + u * 0.96);
    ctx.strokeStyle = `rgba(206, 234, 255, ${0.42 * fade})`;
    ctx.lineWidth = Math.max(1.0, (1 - u) * 2.0 * snap.scale);
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.stroke();

    // Brief subtle glass contact glint star
    if (u < 0.48) {
      const glintFade = 1 - u / 0.48;
      const gr = baseR * (0.28 + u * 0.25);
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.65 * glintFade})`;
      ctx.lineWidth = Math.max(1.0, 1.6 * snap.scale);
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 4 + 0.22;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * gr * 0.35, Math.sin(ang) * gr * 0.35);
        ctx.lineTo(Math.cos(ang) * gr, Math.sin(ang) * gr);
        ctx.stroke();
      }
    }

    ctx.restore();
  }
}
