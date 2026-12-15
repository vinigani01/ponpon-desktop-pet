import vertexShaderSource from '../shaders/vertex.glsl?raw';
import fragmentShaderSource from '../shaders/fragment.glsl?raw';
import type { WorldSnapshot } from '../animation/stateMachine';
import type { CameraPreset, QualityTier, RenderDiagnostics } from '../types';
import { PONPON_CONFIG } from '../config';

export interface CameraViewSettings {
  preset: CameraPreset;
  orbitYaw: number;
  orbitPitch: number;
  orbitDist: number;
}

const UNIFORM_NAMES = [
  'uResolution',
  'uTime',
  'uQuality',
  'uOrbitMode',
  'uCamYaw',
  'uCamPitch',
  'uCamDist',
  'uPetScreenPos',
  'uPetScalePx',
  'uPetYaw',
  'uPetTilt',
  'uPetPitch',
  'uVisible',
  'uUpright',
  'uSleepCurl',
  'uDangle',
  'uSquash',
  'uRumpPos',
  'uRumpRad',
  'uMidPos',
  'uMidRad',
  'uChestPos',
  'uChestRad',
  'uBellyPos',
  'uBellyRad',
  'uHeadPos',
  'uHeadRot',
  'uTorsoRot',
  'uNeckRot',
  'uCheekPuff',
  'uEarTwitchL',
  'uEarTwitchR',
  'uEyeClose',
  'uEyeOpen',
  'uEyeGaze',
  'uHappyEyes',
  'uSniffBob',
  'uChewPhase',
  'uBreathPhase',
  'uShoulderL',
  'uShoulderR',
  'uElbowL',
  'uElbowR',
  'uPawFL',
  'uPawFR',
  'uPawInward',
  'uHipL',
  'uHipR',
  'uPawBL',
  'uPawBR',
  'uTailPos',
  'uTailDir',
  'uHeldSeedAmount',
  'uHeldSeedSpin',
  'uHeldSeedPos',
  'uHeldSeedTilt',
  'uSeedBite',
  'uMouthOpen',
  'uHouseScreenPos',
  'uHouseScalePx',
  'uHouseBounce',
  'uHouseVisible',
  'uSeedScreenPos',
  'uSeedScalePx',
  'uSeedRot',
  'uSeedVisible',
  'uSeedInFront',
  'uBallScreenPos',
  'uBallScalePx',
  'uBallRot',
  'uBallRotY',
  'uBallSquash',
  'uBallShadowPos',
  'uBallShadowRad',
  'uBallShadowAlpha',
  'uBallVisible',
  'uBallInFront',
  'uDrawerScreenPos',
  'uDrawerScalePx',
  'uDrawerVisible',
  'uDrawerOpacity',
  'uDrawerOpen',
  'uDrawerHover',
  'uDrawerBounce',
  'uDrawerTilt',
  'uDrawerFacing',
  'uDrawerFiles',
  'uDrawerPaperPop',
] as const;

type UniformName = (typeof UNIFORM_NAMES)[number];

export class PonponWebGL2Engine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private uniforms: Partial<Record<UniformName, WebGLUniformLocation | null>> = {};

  private qualityTier: QualityTier = 'high';
  private qualityOverride: QualityTier | 'auto' = 'auto';
  private fpsSamples: number[] = [];
  private contextLostCount = 0;
  private shaderCompileMs = 0;
  private rendererName = 'Unknown';
  private vendorName = 'Unknown';
  private fatalError: string | null = null;
  private currentDpr = 1;
  private lastCssWidth = 0;
  private lastCssHeight = 0;
  private isSoftwareRenderer = false;
  private softwareFallbackActive = false;
  private pendingFence: WebGLSync | null = null;
  private lastDrawStartMs = 0;
  private lastCompletedFrameMs = 16.6;

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLostCount += 1;
    this.clearPendingFence();
    console.warn('[Ponpon WebGL2] Context lost, awaiting restoration.');
  };

  private handleContextRestored = () => {
    console.info('[Ponpon WebGL2] Context restored, re-initializing pipeline.');
    this.softwareFallbackActive = false;
    this.initPipeline();
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
    this.initPipeline();
  }

  public setQualityOverride(tier: QualityTier | 'auto'): void {
    this.qualityOverride = tier;
    this.softwareFallbackActive = false;
    if (tier !== 'auto') {
      this.qualityTier = tier;
    } else if (this.isSoftwareRenderer) {
      this.qualityTier = 'eco';
    }
    if (this.lastCssWidth > 0 && this.lastCssHeight > 0) {
      this.resize(this.lastCssWidth, this.lastCssHeight);
    }
  }

  private clearPendingFence(): void {
    if (this.pendingFence && this.gl) {
      try {
        this.gl.deleteSync(this.pendingFence);
      } catch {
        // Ignore if context already lost
      }
    }
    this.pendingFence = null;
  }

  private initPipeline(): void {
    this.clearPendingFence();
    const startMs = performance.now();
    let gl: WebGL2RenderingContext | null = null;
    try {
      gl =
        this.canvas.getContext('webgl2', {
          alpha: true,
          premultipliedAlpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: true,
        }) ||
        this.canvas.getContext('webgl2', {
          alpha: true,
          premultipliedAlpha: false,
        }) ||
        this.canvas.getContext('webgl2');
    } catch {
      gl = null;
    }

    if (!gl) {
      this.gl = null;
      this.program = null;
      this.vao = null;
      this.rendererName = 'Canvas2D Software Fallback';
      this.vendorName = 'Software';
      this.fatalError = null;
      return;
    }

    this.gl = gl;

    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) {
      this.rendererName = String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL));
      this.vendorName = String(gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL));
    } else {
      this.rendererName = String(gl.getParameter(gl.RENDERER));
      this.vendorName = String(gl.getParameter(gl.VENDOR));
    }

    this.isSoftwareRenderer = /swiftshader|llvmpipe|software|warp|basic render|mesa offscreen/i.test(
      this.rendererName
    );
    if (this.isSoftwareRenderer && this.qualityOverride === 'auto') {
      this.qualityTier = 'eco';
    }

    const vs = this.compileShader(gl, gl.VERTEX_SHADER, vertexShaderSource, 'vertex.glsl');
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, fragmentShaderSource, 'fragment.glsl');
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      this.fatalError = 'Failed to create WebGL2 shader program.';
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);

    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) || 'Unknown link error';
      this.fatalError = `Shader program link failed: ${log}`;
      console.error('[Ponpon WebGL2]', this.fatalError);
      gl.deleteProgram(program);
      return;
    }

    this.program = program;
    this.vao = gl.createVertexArray();
    for (const name of UNIFORM_NAMES) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }

    this.shaderCompileMs = Math.round((performance.now() - startMs) * 10) / 10;
    this.fatalError = null;
    if (this.lastCssWidth > 0 && this.lastCssHeight > 0) {
      this.resize(this.lastCssWidth, this.lastCssHeight);
    }
    console.info(`[Ponpon WebGL2] Initialized (${this.rendererName}) in ${this.shaderCompileMs}ms`);
  }

  private compileShader(
    gl: WebGL2RenderingContext,
    type: number,
    source: string,
    label: string
  ): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) {
      this.fatalError = `Unable to allocate shader ${label}`;
      return null;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(shader) || 'Unknown compile error';
      this.fatalError = `${label} compile error:\n${info}`;
      console.error('[Ponpon WebGL2]', this.fatalError);
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  public resize(cssWidth: number, cssHeight: number): void {
    if (cssWidth < 2 || cssHeight < 2) return;
    this.lastCssWidth = cssWidth;
    this.lastCssHeight = cssHeight;

    const maxDpr = this.isSoftwareRenderer ? 1 : 2;
    const baseDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const tierScale =
      this.qualityTier === 'high' ? 1.0 : this.qualityTier === 'balanced' ? 0.85 : 0.7;
    this.currentDpr = Math.max(0.65, baseDpr * tierScale);

    const targetW = Math.max(1, Math.round(cssWidth * this.currentDpr));
    const targetH = Math.max(1, Math.round(cssHeight * this.currentDpr));

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  private computeScissorRects(
    snap: WorldSnapshot,
    dpr: number,
    fbW: number,
    fbH: number,
    looseSeed: WorldSnapshot['feeding']['seeds'][number] | undefined
  ): Array<[number, number, number, number]> {
    type Box = { x0: number; y0: number; x1: number; y1: number };
    const boxes: Box[] = [];
    const pad = Math.ceil(14 * dpr);

    const pushEntity = (anchorX: number, anchorY: number, scalePx: number, boundRadius: number) => {
      const cx = anchorX * dpr;
      const cyTop = (anchorY - 0.34 * scalePx) * dpr;
      const r = scalePx * boundRadius * 1.25 * dpr + pad;
      const x0 = Math.max(0, Math.floor(cx - r));
      const x1 = Math.min(fbW, Math.ceil(cx + r));
      const yTop = Math.max(0, Math.floor(cyTop - r));
      const yBot = Math.min(fbH, Math.ceil(cyTop + r));
      if (x1 > x0 && yBot > yTop) {
        boxes.push({ x0, y0: fbH - yBot, x1, y1: fbH - yTop });
      }
    };

    if (snap.visible) {
      pushEntity(snap.x, snap.y, PONPON_CONFIG.BASE_PET_HEIGHT_PX * snap.scale, 0.9);
    }
    if (snap.house.visible) {
      pushEntity(
        snap.house.x,
        snap.house.y - snap.house.bounce * 10,
        PONPON_CONFIG.HOUSE_HEIGHT_PX * snap.scale,
        1.18
      );
    }
    const db = snap.drawerBox;
    if (db.visible && db.visibilityAmt > 0.005) {
      const popScale = 0.93 + 0.07 * Math.max(0, Math.min(1, db.visibilityAmt));
      const dropOffsetPx = (1 - Math.max(0, Math.min(1, db.visibilityAmt))) * 10 * db.scale;
      pushEntity(db.x, db.y + dropOffsetPx, 128 * db.scale * popScale, 0.72);
    }
    if (looseSeed) {
      pushEntity(looseSeed.x, looseSeed.y, 128 * snap.scale * looseSeed.scale, 0.48);
    }
    if (snap.ball.active) {
      const ballScale = 124 * snap.scale * (snap.ball.renderScale ?? 1);
      pushEntity(snap.ball.x, snap.ball.y, ballScale, 0.58);
      if (
        snap.ball.shadowAlpha !== undefined &&
        snap.ball.shadowX !== undefined &&
        snap.ball.shadowY !== undefined &&
        snap.ball.shadowRx !== undefined &&
        snap.ball.shadowRy !== undefined
      ) {
        const sx = snap.ball.shadowX * dpr;
        const syTop = snap.ball.shadowY * dpr;
        const rx = snap.ball.shadowRx * 2.0 * dpr + pad;
        const ry = snap.ball.shadowRy * 2.0 * dpr + pad;
        const x0 = Math.max(0, Math.floor(sx - rx));
        const x1 = Math.min(fbW, Math.ceil(sx + rx));
        const yTop = Math.max(0, Math.floor(syTop - ry));
        const yBot = Math.min(fbH, Math.ceil(syTop + ry));
        if (x1 > x0 && yBot > yTop) {
          boxes.push({ x0, y0: fbH - yBot, x1, y1: fbH - yTop });
        }
      }
    }

    // Merge any overlapping boxes into strictly disjoint scissor rects so no fragment is shaded twice
    let merged = true;
    while (merged) {
      merged = false;
      outer: for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          if (a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0) {
            boxes[i] = {
              x0: Math.min(a.x0, b.x0),
              y0: Math.min(a.y0, b.y0),
              x1: Math.max(a.x1, b.x1),
              y1: Math.max(a.y1, b.y1),
            };
            boxes.splice(j, 1);
            merged = true;
            break outer;
          }
        }
      }
    }

    return boxes.map((b) => [b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0]);
  }

  public render(
    snap: WorldSnapshot,
    timeSec: number,
    dtSec: number,
    cam: CameraViewSettings
  ): RenderDiagnostics {
    const gl = this.gl;
    if (!gl || !this.program || gl.isContextLost() || this.softwareFallbackActive) {
      const avg =
        this.fpsSamples.length > 0
          ? this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length
          : 60;
      return this.getDiagnostics(avg, dtSec * 1000);
    }

    const nowMs = performance.now();
    if (this.pendingFence) {
      const status = gl.getSyncParameter(this.pendingFence, gl.SYNC_STATUS);
      if (status === gl.UNSIGNALED) {
        const pendingMs = nowMs - this.lastDrawStartMs;
        if (this.isSoftwareRenderer && pendingMs > 550 && this.qualityOverride === 'auto') {
          this.softwareFallbackActive = true;
          this.clearPendingFence();
          gl.disable(gl.SCISSOR_TEST);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
        const avg =
          this.fpsSamples.length > 0
            ? this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length
            : 1000 / Math.max(1, pendingMs);
        return this.getDiagnostics(avg, Math.max(this.lastCompletedFrameMs, pendingMs));
      }
      this.clearPendingFence();
      const completedMs = Math.max(1, nowMs - this.lastDrawStartMs);
      this.lastCompletedFrameMs = completedMs;
      if (this.isSoftwareRenderer && completedMs > 450 && this.qualityOverride === 'auto') {
        this.softwareFallbackActive = true;
        gl.disable(gl.SCISSOR_TEST);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return this.getDiagnostics(1000 / completedMs, completedMs);
      }
      this.fpsSamples.push(1000 / completedMs);
      if (this.fpsSamples.length > 30) this.fpsSamples.shift();
    } else if (dtSec > 0 && dtSec < 0.5) {
      this.fpsSamples.push(1 / dtSec);
      if (this.fpsSamples.length > 30) this.fpsSamples.shift();
    }

    const avgFps =
      this.fpsSamples.length > 0
        ? this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length
        : 60;

    if (this.qualityOverride === 'auto' && this.fpsSamples.length >= 12) {
      if (avgFps < PONPON_CONFIG.LOW_FPS_THRESHOLD && this.qualityTier !== 'eco') {
        this.qualityTier = this.qualityTier === 'high' ? 'balanced' : 'eco';
        this.fpsSamples = [];
        if (this.lastCssWidth > 0 && this.lastCssHeight > 0) {
          this.resize(this.lastCssWidth, this.lastCssHeight);
        }
      } else if (
        !this.isSoftwareRenderer &&
        avgFps > PONPON_CONFIG.HIGH_FPS_THRESHOLD &&
        this.qualityTier === 'eco'
      ) {
        this.qualityTier = 'balanced';
        this.fpsSamples = [];
        if (this.lastCssWidth > 0 && this.lastCssHeight > 0) {
          this.resize(this.lastCssWidth, this.lastCssHeight);
        }
      }
    }

    const dpr = this.currentDpr;
    const w = this.canvas.width;
    const h = this.canvas.height;

    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    const u = this.uniforms;
    gl.uniform2f(u.uResolution ?? null, w, h);
    gl.uniform1f(u.uTime ?? null, timeSec);
    gl.uniform1i(u.uQuality ?? null, this.qualityTier === 'high' ? 2 : this.qualityTier === 'balanced' ? 1 : 0);

    // Camera mode (desktop vs diagnostic angle inspector)
    const isOrbit = cam.preset !== 'auto';
    let camYaw = cam.orbitYaw;
    let camPitch = cam.orbitPitch;
    if (cam.preset === 'front') {
      camYaw = 0;
      camPitch = 0.14;
    } else if (cam.preset === 'side') {
      camYaw = Math.PI * 0.5;
      camPitch = 0.10;
    } else if (cam.preset === 'threeQuarter') {
      camYaw = 0.65;
      camPitch = 0.22;
    } else if (cam.preset === 'rear') {
      camYaw = Math.PI;
      camPitch = 0.18;
    }

    gl.uniform1f(u.uOrbitMode ?? null, isOrbit ? 1 : 0);
    gl.uniform1f(u.uCamYaw ?? null, camYaw);
    gl.uniform1f(u.uCamPitch ?? null, camPitch);
    gl.uniform1f(u.uCamDist ?? null, cam.orbitDist);

    const petScalePx = PONPON_CONFIG.BASE_PET_HEIGHT_PX * snap.scale * dpr;
    gl.uniform2f(u.uPetScreenPos ?? null, snap.x * dpr, snap.y * dpr);
    gl.uniform1f(u.uPetScalePx ?? null, petScalePx);
    gl.uniform1f(u.uPetYaw ?? null, isOrbit ? 0 : snap.yaw);
    gl.uniform1f(u.uPetTilt ?? null, snap.tilt);
    gl.uniform1f(u.uPetPitch ?? null, snap.pitch);
    gl.uniform1f(u.uVisible ?? null, snap.visible ? 1 : 0);

    const p = snap.pose;
    gl.uniform1f(u.uUpright ?? null, p.upright);
    gl.uniform1f(u.uSleepCurl ?? null, p.sleepCurl);
    gl.uniform1f(u.uDangle ?? null, p.dangle);
    gl.uniform1f(u.uSquash ?? null, p.squash);

    gl.uniform3f(u.uRumpPos ?? null, p.rumpPos.x, p.rumpPos.y, p.rumpPos.z);
    gl.uniform3f(u.uRumpRad ?? null, p.rumpRadius.x, p.rumpRadius.y, p.rumpRadius.z);
    gl.uniform3f(u.uMidPos ?? null, p.midPos.x, p.midPos.y, p.midPos.z);
    gl.uniform3f(u.uMidRad ?? null, p.midRadius.x, p.midRadius.y, p.midRadius.z);
    gl.uniform3f(u.uChestPos ?? null, p.chestPos.x, p.chestPos.y, p.chestPos.z);
    gl.uniform3f(u.uChestRad ?? null, p.chestRadius.x, p.chestRadius.y, p.chestRadius.z);
    gl.uniform3f(u.uBellyPos ?? null, p.bellyPos.x, p.bellyPos.y, p.bellyPos.z);
    gl.uniform3f(u.uBellyRad ?? null, p.bellyRadius.x, p.bellyRadius.y, p.bellyRadius.z);

    gl.uniform3f(u.uHeadPos ?? null, p.headPos.x, p.headPos.y, p.headPos.z);
    gl.uniform3f(u.uHeadRot ?? null, p.headPitch, p.headYaw, p.headRoll);
    gl.uniform3f(u.uTorsoRot ?? null, p.torsoPitch, p.torsoYaw, p.torsoRoll);
    gl.uniform2f(u.uNeckRot ?? null, p.neckPitch, p.neckYaw);
    gl.uniform1f(u.uCheekPuff ?? null, p.cheekPuff);
    gl.uniform1f(u.uEarTwitchL ?? null, p.earTwitchL);
    gl.uniform1f(u.uEarTwitchR ?? null, p.earTwitchR);
    gl.uniform1f(u.uEyeClose ?? null, p.eyeClose);
    gl.uniform1f(u.uEyeOpen ?? null, p.eyeOpen);
    gl.uniform2f(u.uEyeGaze ?? null, p.eyeGazeX, p.eyeGazeY);
    gl.uniform1f(u.uHappyEyes ?? null, p.happyEyes);
    gl.uniform1f(u.uSniffBob ?? null, p.sniffBob);
    gl.uniform1f(u.uChewPhase ?? null, p.chewPhase);
    gl.uniform1f(u.uBreathPhase ?? null, p.breathPhase);

    gl.uniform3f(u.uShoulderL ?? null, p.frontShoulderL.x, p.frontShoulderL.y, p.frontShoulderL.z);
    gl.uniform3f(u.uShoulderR ?? null, p.frontShoulderR.x, p.frontShoulderR.y, p.frontShoulderR.z);
    gl.uniform3f(u.uElbowL ?? null, p.frontElbowL.x, p.frontElbowL.y, p.frontElbowL.z);
    gl.uniform3f(u.uElbowR ?? null, p.frontElbowR.x, p.frontElbowR.y, p.frontElbowR.z);
    gl.uniform3f(u.uPawFL ?? null, p.frontPawL.x, p.frontPawL.y, p.frontPawL.z);
    gl.uniform3f(u.uPawFR ?? null, p.frontPawR.x, p.frontPawR.y, p.frontPawR.z);
    gl.uniform1f(u.uPawInward ?? null, p.frontPawInward);

    gl.uniform3f(u.uHipL ?? null, p.hindHipL.x, p.hindHipL.y, p.hindHipL.z);
    gl.uniform3f(u.uHipR ?? null, p.hindHipR.x, p.hindHipR.y, p.hindHipR.z);
    gl.uniform3f(u.uPawBL ?? null, p.hindPawL.x, p.hindPawL.y, p.hindPawL.z);
    gl.uniform3f(u.uPawBR ?? null, p.hindPawR.x, p.hindPawR.y, p.hindPawR.z);

    gl.uniform3f(u.uTailPos ?? null, p.tailPos.x, p.tailPos.y, p.tailPos.z);
    gl.uniform3f(u.uTailDir ?? null, p.tailDir.x, p.tailDir.y, p.tailDir.z);

    gl.uniform1f(u.uHeldSeedAmount ?? null, p.heldSeedAmount);
    gl.uniform1f(u.uHeldSeedSpin ?? null, p.heldSeedSpin);
    gl.uniform3f(u.uHeldSeedPos ?? null, p.heldSeedPos.x, p.heldSeedPos.y, p.heldSeedPos.z);
    gl.uniform1f(u.uHeldSeedTilt ?? null, p.heldSeedTilt);
    gl.uniform1f(u.uSeedBite ?? null, p.seedBite);
    gl.uniform1f(u.uMouthOpen ?? null, p.mouthOpen);

    // Props
    gl.uniform2f(u.uHouseScreenPos ?? null, snap.house.x * dpr, snap.house.y * dpr);
    gl.uniform1f(u.uHouseScalePx ?? null, PONPON_CONFIG.HOUSE_HEIGHT_PX * snap.scale * dpr);
    gl.uniform1f(u.uHouseBounce ?? null, snap.house.bounce);
    gl.uniform1f(u.uHouseVisible ?? null, snap.house.visible ? 1 : 0);

    const isSeedHeldByPaws =
      p.heldSeedAmount > 0.01 ||
      snap.feedingPhase === 'PICKING_UP' ||
      snap.feedingPhase === 'HOLDING' ||
      snap.feedingPhase === 'EATING' ||
      snap.feedingPhase === 'FINISHING';
    const looseSeed = isSeedHeldByPaws
      ? undefined
      : snap.feeding.seeds.find((s) => s.state !== 'consumed');

    if (isOrbit && looseSeed && !isSeedHeldByPaws) {
      const unitPx = PONPON_CONFIG.BASE_PET_HEIGHT_PX * snap.scale;
      const wx = (looseSeed.x - snap.x) / unitPx;
      const lx = wx * Math.cos(snap.yaw);
      const lz = wx * Math.sin(snap.yaw);
      const ly = (snap.floorY - looseSeed.y) / unitPx + 0.066;
      if (Math.hypot(lx, lz) < 0.92) {
        gl.uniform1f(u.uHeldSeedAmount ?? null, 1.0);
        gl.uniform3f(u.uHeldSeedPos ?? null, lx, ly, lz);
        gl.uniform1f(u.uHeldSeedSpin ?? null, looseSeed.rotation - snap.yaw);
        gl.uniform1f(u.uHeldSeedTilt ?? null, 0.14);
        gl.uniform1f(u.uSeedBite ?? null, 0);
      }
    }

    if (looseSeed) {
      gl.uniform2f(u.uSeedScreenPos ?? null, looseSeed.x * dpr, looseSeed.y * dpr);
      // Noticeably larger sunflower seed scale (+25% desktop clarity)
      gl.uniform1f(u.uSeedScalePx ?? null, 128 * snap.scale * looseSeed.scale * dpr);
      gl.uniform1f(u.uSeedRot ?? null, looseSeed.rotation);
      gl.uniform1f(u.uSeedVisible ?? null, 1);
      gl.uniform1f(u.uSeedInFront ?? null, snap.seedInFront ? 1 : 0);
    } else {
      gl.uniform1f(u.uSeedVisible ?? null, 0);
      gl.uniform1f(u.uSeedInFront ?? null, 0);
    }

    const ballRenderScale = snap.ball.renderScale ?? 1;
    gl.uniform2f(u.uBallScreenPos ?? null, snap.ball.x * dpr, snap.ball.y * dpr);
    gl.uniform1f(u.uBallScalePx ?? null, 124 * snap.scale * ballRenderScale * dpr);
    gl.uniform2f(u.uBallRot ?? null, snap.ball.rotX, snap.ball.rotZ);
    gl.uniform1f(u.uBallRotY ?? null, snap.ball.rotY ?? 0);
    gl.uniform3f(
      u.uBallSquash ?? null,
      snap.ball.squashX ?? 1,
      snap.ball.squashY ?? 1,
      snap.ball.squashZ ?? 1
    );
    if (
      snap.ball.active &&
      snap.ball.shadowAlpha !== undefined &&
      snap.ball.shadowX !== undefined &&
      snap.ball.shadowY !== undefined &&
      snap.ball.shadowRx !== undefined &&
      snap.ball.shadowRy !== undefined
    ) {
      gl.uniform2f(u.uBallShadowPos ?? null, snap.ball.shadowX * dpr, snap.ball.shadowY * dpr);
      gl.uniform2f(
        u.uBallShadowRad ?? null,
        Math.max(1, snap.ball.shadowRx * dpr),
        Math.max(1, snap.ball.shadowRy * dpr)
      );
      gl.uniform1f(u.uBallShadowAlpha ?? null, snap.ball.shadowAlpha);
    } else {
      const airGap = Math.max(0, snap.floorY - snap.ball.y);
      const shadowScale = Math.max(0.35, Math.min(1, 1 - airGap / (240 * snap.scale)));
      const rPx = PONPON_CONFIG.BALL_RADIUS_PX * snap.scale * dpr;
      gl.uniform2f(
        u.uBallShadowPos ?? null,
        snap.ball.x * dpr,
        (snap.floorY + 1.5 * snap.scale) * dpr
      );
      gl.uniform2f(
        u.uBallShadowRad ?? null,
        Math.max(1, rPx * 0.96 * shadowScale),
        Math.max(1, rPx * 0.28 * shadowScale)
      );
      gl.uniform1f(u.uBallShadowAlpha ?? null, snap.ball.active ? 0.24 * shadowScale : 0);
    }
    gl.uniform1f(u.uBallVisible ?? null, snap.ball.active ? 1 : 0);
    gl.uniform1f(u.uBallInFront ?? null, snap.ballInFront ? 1 : 0);

    const db = snap.drawerBox;
    const vis = db.visible ? Math.max(0, Math.min(1, db.visibilityAmt)) : 0;
    const popScale = 0.93 + 0.07 * vis;
    const dropOffsetPx = (1 - vis) * 10 * db.scale;
    gl.uniform2f(u.uDrawerScreenPos ?? null, db.x * dpr, (db.y + dropOffsetPx) * dpr);
    gl.uniform1f(u.uDrawerScalePx ?? null, 128 * db.scale * popScale * dpr);
    gl.uniform1f(u.uDrawerVisible ?? null, db.visible && vis > 0.005 ? 1 : 0);
    gl.uniform1f(u.uDrawerOpacity ?? null, vis);
    gl.uniform1f(u.uDrawerOpen ?? null, db.openAmount);
    gl.uniform1f(u.uDrawerHover ?? null, db.hoverAmount);
    gl.uniform1f(u.uDrawerBounce ?? null, db.bounceAmount);
    gl.uniform1f(u.uDrawerTilt ?? null, db.tilt);
    gl.uniform1f(u.uDrawerFacing ?? null, db.side === 'right' ? -1 : 1);
    gl.uniform1f(u.uDrawerFiles ?? null, db.fileCount);
    gl.uniform1f(u.uDrawerPaperPop ?? null, db.paperPop);

    if (!isOrbit) {
      const rects = this.computeScissorRects(snap, dpr, w, h, looseSeed);
      if (rects.length > 0) {
        gl.enable(gl.SCISSOR_TEST);
        for (const [sx, sy, sw, sh] of rects) {
          gl.scissor(sx, sy, sw, sh);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        gl.disable(gl.SCISSOR_TEST);
      }
    } else {
      gl.disable(gl.SCISSOR_TEST);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    if (typeof gl.fenceSync === 'function') {
      this.pendingFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
    }
    this.lastDrawStartMs = performance.now();

    return this.getDiagnostics(avgFps, this.lastCompletedFrameMs);
  }

  public getDiagnostics(fps = 60, frameTimeMs = 16.6): RenderDiagnostics {
    const glReady = Boolean(
      this.gl && this.program && !this.gl.isContextLost() && !this.softwareFallbackActive
    );
    return {
      webgl2Supported: glReady,
      rendererName: this.softwareFallbackActive
        ? `${this.rendererName} -> Canvas2D Fallback`
        : this.rendererName,
      vendorName: this.vendorName,
      fps: Math.round(fps),
      frameTimeMs: Math.round(frameTimeMs * 10) / 10,
      qualityTier: this.qualityTier,
      dpr: Math.round(this.currentDpr * 100) / 100,
      shaderCompileMs: this.shaderCompileMs,
      contextLostCount: this.contextLostCount,
      fatalError: this.fatalError,
    };
  }

  public destroy(): void {
    this.clearPendingFence();
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    if (this.gl) {
      if (this.program) this.gl.deleteProgram(this.program);
      if (this.vao) this.gl.deleteVertexArray(this.vao);
    }
    this.program = null;
    this.vao = null;
    this.gl = null;
  }
}
