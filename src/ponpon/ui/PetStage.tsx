import React, { useEffect, useRef, useState } from 'react';
import { PonponStateMachine, type DrawerBoxSnapshot } from '../animation/stateMachine';
import { PONPON_CONFIG } from '../config';
import { drawOverlay2D, drawUnderlay2D } from '../renderer/overlay2d';
import { PonponWebGL2Engine, type CameraViewSettings } from '../renderer/webgl2Engine';
import type { SignpostAnchor } from '../breakTogether/signpostAnchor';
import type { PetOverlayAnchor } from '../reminders/types';
import type { CameraPreset, HamsterState, QualityTier, RenderDiagnostics } from '../types';
import { HouseContextMenu } from './HouseContextMenu';

interface PetStageProps {
  machineRef: React.MutableRefObject<PonponStateMachine>;
  cameraPreset: CameraPreset;
  qualityOverride: QualityTier | 'auto';
  externalUiInteractive?: boolean;
  forceClickThrough?: boolean;
  suppressFileDropHover?: boolean;
  fileDrawerVisualState?: {
    open: boolean;
    fileCount: number;
    dragOverActive: boolean;
    boxHovered: boolean;
  };
  onSyncIgnoreMouse?: (ignore: boolean, options?: { force?: boolean; syncOnly?: boolean }) => void;
  onBreakAction?: (action: string, value?: unknown) => void;
  onSignpostAnchorChange?: (anchor: SignpostAnchor) => void;
  onPetOverlayAnchorChange?: (anchor: PetOverlayAnchor) => void;
  onDrawerBoxAnchorChange?: (box: DrawerBoxSnapshot) => void;
  onFileDragHoverChange?: (hovering: boolean) => void;
  onDropFilesOnPet?: (files: FileList) => void;
  onDiagnosticsUpdate: (diag: RenderDiagnostics) => void;
  onStateChange: (state: HamsterState) => void;
  onSyncExternalScale: (scale: number) => void;
  onSyncHouseVisibility: (visible: boolean) => void;
  onSyncPetVisibility: (visible: boolean) => void;
}

export const PetStage: React.FC<PetStageProps> = ({
  machineRef,
  cameraPreset,
  qualityOverride,
  externalUiInteractive = false,
  forceClickThrough = false,
  suppressFileDropHover = false,
  fileDrawerVisualState,
  onSyncIgnoreMouse,
  onBreakAction,
  onSignpostAnchorChange,
  onPetOverlayAnchorChange,
  onDrawerBoxAnchorChange,
  onFileDragHoverChange,
  onDropFilesOnPet,
  onDiagnosticsUpdate,
  onStateChange,
  onSyncExternalScale,
  onSyncHouseVisibility,
  onSyncPetVisibility,
}) => {
  const underlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<PonponWebGL2Engine | null>(null);

  const [fatalError, setFatalError] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [cursorStyle, setCursorStyle] = useState<'default' | 'grab' | 'grabbing' | 'pointer'>('default');

  const camRef = useRef<CameraViewSettings>({
    preset: cameraPreset,
    orbitYaw: 0.65,
    orbitPitch: 0.2,
    orbitDist: 2.35,
  });
  const orbitDragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const lastIgnoreMouseRef = useRef<boolean | null>(null);
  const lastForwardedCursorRef = useRef<{ x: number; y: number; ts: number }>({ x: -1, y: -1, ts: 0 });
  const onSignpostAnchorRef = useRef(onSignpostAnchorChange);
  onSignpostAnchorRef.current = onSignpostAnchorChange;
  const onPetOverlayAnchorRef = useRef(onPetOverlayAnchorChange);
  onPetOverlayAnchorRef.current = onPetOverlayAnchorChange;
  const onDrawerBoxAnchorRef = useRef(onDrawerBoxAnchorChange);
  onDrawerBoxAnchorRef.current = onDrawerBoxAnchorChange;
  const lastDrawerBoxRef = useRef<DrawerBoxSnapshot | null>(null);

  useEffect(() => {
    camRef.current.preset = cameraPreset;
  }, [cameraPreset]);

  useEffect(() => {
    engineRef.current?.setQualityOverride(qualityOverride);
  }, [qualityOverride]);

  useEffect(() => {
    if (fileDrawerVisualState) {
      machineRef.current.setFileDrawerVisualState(fileDrawerVisualState);
    }
  }, [fileDrawerVisualState, machineRef]);

  const isOverPet = (px: number, py: number): boolean => {
    const m = machineRef.current;
    if (!m.visible) return false;
    const petH = PONPON_CONFIG.BASE_PET_HEIGHT_PX * m.scale;
    const centerY = m.y - petH * (m.pose.upright > 0.5 ? 0.36 : 0.24);
    const rx = petH * (m.pose.upright > 0.5 ? 0.34 : 0.48);
    const ry = petH * (m.pose.upright > 0.5 ? 0.44 : 0.32);
    const nx = (px - m.x) / rx;
    const ny = (py - centerY) / ry;
    return nx * nx + ny * ny <= 1.0;
  };

  const isOverDropPetArea = (px: number, py: number): boolean => {
    const m = machineRef.current;
    if (!m.visible) return false;
    const petH = PONPON_CONFIG.BASE_PET_HEIGHT_PX * m.scale;
    const centerY = m.y - petH * (m.pose.upright > 0.5 ? 0.38 : 0.28);
    const rx = petH * 0.54;
    const ry = petH * 0.56;
    const nx = (px - m.x) / rx;
    const ny = (py - centerY) / ry;
    return nx * nx + ny * ny <= 1.0;
  };

  const isOverHouse = (px: number, py: number): boolean => {
    const m = machineRef.current;
    if (!m.house.visible) return false;
    const h = PONPON_CONFIG.HOUSE_HEIGHT_PX * m.scale;
    const dx = Math.abs(px - m.house.x);
    const dy = m.house.y - py;
    return dx <= h * 0.46 && dy >= -8 && dy <= h * 0.85;
  };

  const isOverBall = (px: number, py: number): boolean => {
    const m = machineRef.current;
    if (!m.ball.active || m.kickBall.isActive()) return false;
    const r = m.ball.radiusPx * m.scale;
    return Math.hypot(px - m.ball.x, py - (m.ball.y - r)) <= r * 1.7;
  };

  const isOverDrawerBox = (px: number, py: number): boolean => {
    const db = lastDrawerBoxRef.current;
    if (!db || !db.visible) return false;
    const s = db.scale;
    const dx = Math.abs(px - db.x);
    const dy = db.y - py;
    return dx <= 30 * s && dy >= -6 && dy <= 56 * s;
  };

  const setIgnoreMouse = (shouldIgnore: boolean, options?: { force?: boolean; syncOnly?: boolean }) => {
    if (onSyncIgnoreMouse) {
      onSyncIgnoreMouse(shouldIgnore, options);
      return;
    }
    const bridge = window.ponponDesktop;
    if (!bridge?.isElectron) return;
    if (options?.syncOnly) {
      lastIgnoreMouseRef.current = shouldIgnore;
      return;
    }
    if (options?.force || lastIgnoreMouseRef.current !== shouldIgnore) {
      lastIgnoreMouseRef.current = shouldIgnore;
      bridge.setIgnoreMouseEvents(shouldIgnore);
    }
  };

  const syncElectronHitThrough = (px: number, py: number) => {
    const bridge = window.ponponDesktop;
    if (!bridge?.isElectron) return;
    if (forceClickThrough) {
      setIgnoreMouse(true, { syncOnly: true });
      return;
    }
    const m = machineRef.current;
    const domInteractive =
      typeof document !== 'undefined' &&
      Boolean(document.elementFromPoint(px, py)?.closest('[data-ponpon-interactive="true"]'));
    const overInteractive =
      externalUiInteractive ||
      domInteractive ||
      Boolean(contextMenu) ||
      m.state === 'pickup' ||
      m.state === 'drag' ||
      m.ball.dragging ||
      Boolean(m.feeding.getDraggedSeed()) ||
      isOverPet(px, py) ||
      isOverHouse(px, py) ||
      isOverDrawerBox(px, py) ||
      Boolean(m.feeding.findSeedAt(px, py, m.scale)) ||
      isOverBall(px, py);

    const shouldIgnore = !overInteractive;
    setIgnoreMouse(shouldIgnore);
  };

  useEffect(() => {
    const bridge = window.ponponDesktop;
    if (!bridge?.isElectron) return;
    if (forceClickThrough) {
      setIgnoreMouse(true, { syncOnly: true });
      return;
    }
    if (externalUiInteractive) {
      setIgnoreMouse(false);
    } else {
      syncElectronHitThrough(machineRef.current.cursorX, machineRef.current.cursorY);
    }
  }, [externalUiInteractive, forceClickThrough]);

  useEffect(() => {
    const bridge = window.ponponDesktop;
    if (!bridge?.isElectron || !bridge.onDrawerDragEnd) return;
    return bridge.onDrawerDragEnd(() => {
      // Main process re-applies setIgnoreMouseEvents(true, { forward: true }) when DoDragDrop ends.
      lastIgnoreMouseRef.current = true;
    });
  }, []);

  const handleAction = (action: string, value?: unknown) => {
    if (
      action.startsWith('break-') ||
      action.startsWith('power-') ||
      action === 'open-anti-distraction' ||
      action === 'open-reminders' ||
      action === 'open-file-drawer'
    ) {
      onBreakAction?.(action, value);
      return;
    }
    const m = machineRef.current;
    switch (action) {
      case 'feed-seed':
        m.commandFeedSeed(true);
        break;
      case 'nap':
        m.commandNap();
        break;
      case 'wake':
        m.commandWake();
        break;
      case 'zoomies':
        m.commandZoomies();
        break;
      case 'hide-edge':
        m.commandHideAtEdge();
        break;
      case 'play-ball':
        m.commandPlayBall();
        break;
      case 'kick-ball':
        m.commandKickBall();
        break;
      case 'dismiss-ball':
        m.commandDismissBall();
        break;
      case 'toggle-house':
        m.house.visible = !m.house.visible;
        onSyncHouseVisibility(m.house.visible);
        window.ponponDesktop?.reportState({ houseVisible: m.house.visible });
        break;
      case 'toggle-visibility':
        m.visible = !m.visible;
        onSyncPetVisibility(m.visible);
        break;
      case 'restore-center':
        m.restoreToCenter();
        onSyncPetVisibility(true);
        break;
      case 'set-scale': {
        const nextScale = Number(value) || 1;
        m.setScale(nextScale);
        onSyncExternalScale(nextScale);
        window.ponponDesktop?.reportState({ scale: nextScale });
        break;
      }
      default:
        break;
    }
  };

  useEffect(() => {
    const bridge = window.ponponDesktop;
    if (!bridge) return;
    return bridge.onCommand(({ action, value }) => {
      handleAction(action, value);
    });
  });

  useEffect(() => {
    const underlayCanvas = underlayCanvasRef.current;
    const glCanvas = glCanvasRef.current;
    const overlayCanvas = overlayCanvasRef.current;
    if (!underlayCanvas || !glCanvas || !overlayCanvas) return;

    const engine = new PonponWebGL2Engine(glCanvas);
    engineRef.current = engine;
    const initialDiag = engine.getDiagnostics();
    onDiagnosticsUpdate(initialDiag);
    if (initialDiag.fatalError) {
      setFatalError(initialDiag.fatalError);
    }
    window.ponponDesktop?.reportDiagnostics({
      webgl2Supported: initialDiag.webgl2Supported,
      rendererName: initialDiag.rendererName,
      vendorName: initialDiag.vendorName,
      shaderCompileMs: initialDiag.shaderCompileMs,
      fatalWebGLError: initialDiag.fatalError,
    });

    const syncSize = () => {
      const container = glCanvas.parentElement;
      const w = Math.max(window.innerWidth, container?.clientWidth ?? 0);
      const h = Math.max(window.innerHeight, container?.clientHeight ?? 0);
      if (w < 2 || h < 2) return;
      const dpr = window.devicePixelRatio || 1;
      engine.resize(w, h);
      underlayCanvas.width = Math.round(w * dpr);
      underlayCanvas.height = Math.round(h * dpr);
      overlayCanvas.width = Math.round(w * dpr);
      overlayCanvas.height = Math.round(h * dpr);
      machineRef.current.resize(w, h);
    };
    syncSize();
    window.addEventListener('resize', syncSize);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && glCanvas.parentElement
        ? new ResizeObserver(() => syncSize())
        : null;
    if (resizeObserver && glCanvas.parentElement) {
      resizeObserver.observe(glCanvas.parentElement);
    }

    let rafId = 0;
    let lastTs = performance.now();
    let diagAcc = 0;
    let lastReportedState: HamsterState = machineRef.current.state;
    let lastAnchor: SignpostAnchor | null = null;
    let lastPetOverlayAnchor: PetOverlayAnchor | null = null;

    const frame = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;

      const snap = machineRef.current.update(dt);
      const diag = engine.render(snap, now / 1000, dt, camRef.current);
      const dpr = window.devicePixelRatio || 1;
      const isOrbit = camRef.current.preset !== 'auto';

      const uCtx = underlayCanvas.getContext('2d');
      if (uCtx) {
        uCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (diag.webgl2Supported) {
          drawUnderlay2D(uCtx, snap, window.innerWidth, window.innerHeight, isOrbit);
        } else {
          uCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        }
      }

      const ctx = overlayCanvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawOverlay2D(
          ctx,
          snap,
          window.innerWidth,
          window.innerHeight,
          isOrbit,
          !diag.webgl2Supported
        );
      }

      if (snap.state !== lastReportedState) {
        lastReportedState = snap.state;
        onStateChange(snap.state);
      }

      const a = snap.signpostAnchor;
      if (
        !lastAnchor ||
        lastAnchor.visible !== a.visible ||
        lastAnchor.mode !== a.mode ||
        Math.abs(lastAnchor.x - a.x) >= 0.4 ||
        Math.abs(lastAnchor.y - a.y) >= 0.5 ||
        Math.abs(lastAnchor.scale - a.scale) >= 0.01 ||
        lastAnchor.side !== a.side
      ) {
        lastAnchor = { ...a };
        onSignpostAnchorRef.current?.(lastAnchor);
      }

      const nextPetOverlay: PetOverlayAnchor = {
        petX: snap.x,
        petY: snap.y,
        floorY: snap.floorY,
        scale: snap.scale,
        upright: snap.pose.upright,
        visible: snap.visible,
        width: snap.width,
        height: snap.height,
        houseX: snap.house.x,
        houseVisible: snap.house.visible,
      };
      if (
        !lastPetOverlayAnchor ||
        lastPetOverlayAnchor.visible !== nextPetOverlay.visible ||
        lastPetOverlayAnchor.houseVisible !== nextPetOverlay.houseVisible ||
        Math.abs(lastPetOverlayAnchor.petX - nextPetOverlay.petX) >= 0.5 ||
        Math.abs(lastPetOverlayAnchor.petY - nextPetOverlay.petY) >= 0.5 ||
        Math.abs(lastPetOverlayAnchor.houseX - nextPetOverlay.houseX) >= 0.5 ||
        Math.abs(lastPetOverlayAnchor.scale - nextPetOverlay.scale) >= 0.01 ||
        Math.abs(lastPetOverlayAnchor.upright - nextPetOverlay.upright) >= 0.05 ||
        lastPetOverlayAnchor.width !== nextPetOverlay.width ||
        lastPetOverlayAnchor.height !== nextPetOverlay.height
      ) {
        lastPetOverlayAnchor = nextPetOverlay;
        onPetOverlayAnchorRef.current?.(nextPetOverlay);
      }

      const db = snap.drawerBox;
      const prevDb = lastDrawerBoxRef.current;
      if (
        !prevDb ||
        prevDb.visible !== db.visible ||
        prevDb.side !== db.side ||
        prevDb.repositionPhase !== db.repositionPhase ||
        prevDb.manualMoved !== db.manualMoved ||
        Math.abs(prevDb.x - db.x) >= 0.4 ||
        Math.abs(prevDb.y - db.y) >= 0.4 ||
        Math.abs(prevDb.scale - db.scale) >= 0.01 ||
        Math.abs(prevDb.visibilityAmt - db.visibilityAmt) >= 0.02 ||
        Math.abs(prevDb.transitionOpacity - db.transitionOpacity) >= 0.03 ||
        prevDb.fileCount !== db.fileCount
      ) {
        lastDrawerBoxRef.current = { ...db };
        onDrawerBoxAnchorRef.current?.(lastDrawerBoxRef.current);
      }

      diagAcc += dt;
      if (diagAcc >= 0.35) {
        diagAcc = 0;
        onDiagnosticsUpdate(diag);
        if (diag.fatalError) {
          setFatalError(diag.fatalError);
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncSize);
      resizeObserver?.disconnect();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  const processStagePointerMove = (px: number, py: number) => {
    const now = performance.now();
    const prev = lastForwardedCursorRef.current;
    if (Math.abs(px - prev.x) < 0.25 && Math.abs(py - prev.y) < 0.25 && now - prev.ts < 20) {
      return;
    }
    lastForwardedCursorRef.current = { x: px, y: py, ts: now };

    if (camRef.current.preset !== 'auto' && orbitDragRef.current.active) {
      const dx = px - orbitDragRef.current.lastX;
      const dy = py - orbitDragRef.current.lastY;
      orbitDragRef.current.lastX = px;
      orbitDragRef.current.lastY = py;
      camRef.current.orbitYaw -= dx * 0.01;
      camRef.current.orbitPitch = Math.max(-0.25, Math.min(1.1, camRef.current.orbitPitch + dy * 0.008));
      return;
    }

    const overPet = isOverPet(px, py);
    machineRef.current.onPointerMove(px, py, overPet);
    syncElectronHitThrough(px, py);

    const m = machineRef.current;
    if (m.state === 'drag' || m.state === 'pickup' || m.ball.dragging || m.feeding.getDraggedSeed()) {
      setCursorStyle('grabbing');
    } else if (overPet || isOverBall(px, py) || m.feeding.findSeedAt(px, py, m.scale)) {
      setCursorStyle('grab');
    } else if ((isOverHouse(px, py) && !m.isFocusPlayRestricted()) || isOverDrawerBox(px, py)) {
      setCursorStyle('pointer');
    } else {
      setCursorStyle('default');
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    processStagePointerMove(e.clientX, e.clientY);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    processStagePointerMove(e.clientX, e.clientY);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) return;
    if (contextMenu) return;
    setContextMenu(null);

    if (camRef.current.preset !== 'auto') {
      orbitDragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
      return;
    }

    const px = e.clientX;
    const py = e.clientY;
    const overPet = isOverPet(px, py);
    const hit = machineRef.current.onPointerDown(px, py, overPet);

    if (hit === 'none' && isOverHouse(px, py)) {
      machineRef.current.commandFeedSeed(true);
    }

    if (hit === 'pet' || hit === 'seed' || hit === 'ball') {
      setCursorStyle('grabbing');
    }
  };

  const handlePointerUp = () => {
    orbitDragRef.current.active = false;
    machineRef.current.onPointerUp();
    setCursorStyle('default');
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const px = e.clientX;
    const py = e.clientY;
    if (isOverHouse(px, py) || isOverPet(px, py) || isOverBall(px, py)) {
      setIgnoreMouse(false, { force: true });
      setContextMenu({ x: px, y: py });
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (camRef.current.preset !== 'auto') {
      camRef.current.orbitDist = Math.max(1.3, Math.min(4.2, camRef.current.orbitDist + e.deltaY * 0.002));
    }
  };

  const handleStageDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (suppressFileDropHover) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    const overPet = isOverDropPetArea(e.clientX, e.clientY);
    machineRef.current.setFileDropHover(overPet);
    onFileDragHoverChange?.(overPet);
    syncElectronHitThrough(e.clientX, e.clientY);
    if (overPet) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleStageDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      machineRef.current.setFileDropHover(false);
      onFileDragHoverChange?.(false);
    }
  };

  const handleStageDrop = (e: React.DragEvent<HTMLDivElement>) => {
    machineRef.current.setFileDropHover(false);
    onFileDragHoverChange?.(false);
    if (suppressFileDropHover) return;
    if (!e.dataTransfer?.files || e.dataTransfer.files.length === 0) return;
    if (!isOverDropPetArea(e.clientX, e.clientY)) return;
    e.preventDefault();
    e.stopPropagation();
    onDropFilesOnPet?.(e.dataTransfer.files);
  };

  return (
    <div
      className="relative w-full h-full overflow-hidden"
      style={{ cursor: cursorStyle }}
      onPointerMove={handlePointerMove}
      onMouseMove={handleMouseMove}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onContextMenu={handleContextMenu}
      onWheel={handleWheel}
      onDragEnter={handleStageDragOver}
      onDragOver={handleStageDragOver}
      onDragLeave={handleStageDragLeave}
      onDrop={handleStageDrop}
    >
      <canvas ref={underlayCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none block" />
      <canvas ref={glCanvasRef} className="absolute inset-0 w-full h-full block" />
      <canvas ref={overlayCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none block" />

      {fatalError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-w-md rounded-2xl bg-[#fffaf4] p-6 shadow-2xl border border-red-300 text-stone-800 space-y-2">
            <h2 className="text-base font-bold text-red-700">WebGL2 Rendering Error</h2>
            <p className="text-xs leading-relaxed text-stone-600 whitespace-pre-wrap">{fatalError}</p>
            <p className="text-xs text-stone-500">
              Ensure hardware graphics acceleration and WebGL2 are enabled in your system GPU drivers.
            </p>
          </div>
        </div>
      )}

      {contextMenu && (
        <HouseContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          scale={machineRef.current.scale}
          houseVisible={machineRef.current.house.visible}
          ballActive={machineRef.current.ball.active}
          focusRestricted={machineRef.current.isFocusPlayRestricted()}
          onAction={handleAction}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
};
