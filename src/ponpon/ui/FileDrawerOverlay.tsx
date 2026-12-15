import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  File,
  FileArchive,
  FileCode,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Music,
  Plus,
  X,
} from 'lucide-react';
import type { DrawerBoxSnapshot } from '../animation/stateMachine';
import type { SignpostAnchor } from '../breakTogether/signpostAnchor';
import { chooseDrawerBoxLayout, chooseDrawerPanelLayout } from '../fileDrawer/drawerPlacement';
import { formatFileSize } from '../fileDrawer/fileIcons';
import type { FileDrawerCategory, FileDrawerEntry, FileDrawerSnapshot } from '../fileDrawer/types';
import type { PetOverlayAnchor } from '../reminders/types';

interface FileDrawerOverlayProps {
  open: boolean;
  snapshot: FileDrawerSnapshot;
  isElectron: boolean;
  dragOverActive: boolean;
  dragOutActive?: boolean;
  petAnchor: PetOverlayAnchor;
  drawerBoxAnchor?: DrawerBoxSnapshot;
  signpostAnchor: SignpostAnchor;
  toastVisible: boolean;
  reminderBubbleActive: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  onDropFiles: (files: FileList) => void;
  onRemoveEntry: (id: string) => void;
  onStartDragOut: (entry: FileDrawerEntry, e: React.DragEvent<HTMLDivElement>) => void;
  onDirectInteractiveHint?: () => void;
  onMoveDrawerBox?: (nextX: number, nextY: number) => void;
  onBoxHoverChange?: (hovering: boolean) => void;
  onInteractiveHoverChange?: (hovering: boolean) => void;
}

function renderCategoryIcon(category: FileDrawerCategory, available: boolean) {
  const dim = available ? '' : 'opacity-50';
  switch (category) {
    case 'image':
      return <ImageIcon className={`w-4 h-4 text-[#b35c47] ${dim}`} />;
    case 'code':
      return <FileCode className={`w-4 h-4 text-[#4a7496] ${dim}`} />;
    case 'archive':
      return <FileArchive className={`w-4 h-4 text-[#8c643b] ${dim}`} />;
    case 'spreadsheet':
      return <FileSpreadsheet className={`w-4 h-4 text-[#4c7c57] ${dim}`} />;
    case 'video':
      return <Film className={`w-4 h-4 text-[#7b5d99] ${dim}`} />;
    case 'audio':
      return <Music className={`w-4 h-4 text-[#a36382] ${dim}`} />;
    case 'pdf':
    case 'document':
      return <FileText className={`w-4 h-4 text-[#5b7186] ${dim}`} />;
    default:
      return <File className={`w-4 h-4 text-[#6d5948] ${dim}`} />;
  }
}

export const FileDrawerOverlay: React.FC<FileDrawerOverlayProps> = ({
  open,
  snapshot,
  isElectron,
  dragOverActive,
  dragOutActive = false,
  petAnchor,
  drawerBoxAnchor,
  signpostAnchor,
  toastVisible,
  reminderBubbleActive,
  onToggleOpen,
  onClose,
  onDropFiles,
  onRemoveEntry,
  onStartDragOut,
  onDirectInteractiveHint,
  onMoveDrawerBox,
  onBoxHoverChange,
  onInteractiveHoverChange,
}) => {
  const [boxHovered, setBoxHovered] = useState(false);
  const [boxDragging, setBoxDragging] = useState(false);
  const [panelHovered, setPanelHovered] = useState(false);
  const [toastHovered, setToastHovered] = useState(false);
  const [panelDragOver, setPanelDragOver] = useState(false);
  const [dropToastMessage, setDropToastMessage] = useState<string | null>(null);
  const [bubbleRendered, setBubbleRendered] = useState(false);
  const [bubbleShown, setBubbleShown] = useState(false);
  const [panelSize, setPanelSize] = useState<{ w: number; h: number }>({ w: 300, h: 190 });
  const [tailSide, setTailSide] = useState<'left' | 'right' | 'bottom'>('right');
  const [tailOffsetPx, setTailOffsetPx] = useState(32);

  const boxRef = useRef<HTMLDivElement | null>(null);
  const panelWrapperRef = useRef<HTMLDivElement | null>(null);
  const panelCardRef = useRef<HTMLDivElement | null>(null);
  const lastFeedbackAtRef = useRef<number>(0);
  const lastToastTextRef = useRef<string>('');
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const prevDragOutActiveRef = useRef<boolean>(dragOutActive);
  const onMoveDrawerBoxRef = useRef(onMoveDrawerBox);
  onMoveDrawerBoxRef.current = onMoveDrawerBox;
  const onDirectInteractiveHintRef = useRef(onDirectInteractiveHint);
  onDirectInteractiveHintRef.current = onDirectInteractiveHint;
  const boxDragRef = useRef<{
    active: boolean;
    startClientX: number;
    startClientY: number;
    startBoxX: number;
    startBoxY: number;
    moved: boolean;
    suppressClickUntil: number;
  }>({
    active: false,
    startClientX: 0,
    startClientY: 0,
    startBoxX: 0,
    startBoxY: 0,
    moved: false,
    suppressClickUntil: 0,
  });
  if (dropToastMessage) {
    lastToastTextRef.current = dropToastMessage;
  }

  const boxVisible =
    petAnchor.visible &&
    (drawerBoxAnchor ? drawerBoxAnchor.visible : open || snapshot.entries.length > 0 || dragOverActive);

  // Show brief confirmation speech bubble when a drop completes while panel is closed
  useEffect(() => {
    const fb = snapshot.lastDropFeedback;
    if (!fb || fb.atMs === lastFeedbackAtRef.current) return;
    lastFeedbackAtRef.current = fb.atMs;

    let msg: string | null = null;
    if (fb.addedCount === 1) {
      msg = `Kept it in my drawer! (${snapshot.entries.length})`;
    } else if (fb.addedCount > 1) {
      msg = `Kept ${fb.addedCount} files in my drawer! (${snapshot.entries.length})`;
    } else if (fb.duplicateCount > 0 && fb.rejectedCount === 0) {
      msg = 'Already kept in my drawer!';
    } else if (fb.rejectedCount > 0) {
      msg = 'Only files can be kept in my drawer.';
    }

    if (!msg || open) return;
    setDropToastMessage(msg);
    const timer = window.setTimeout(() => {
      setDropToastMessage(null);
    }, 3400);
    return () => window.clearTimeout(timer);
  }, [snapshot.lastDropFeedback, snapshot.entries.length, open]);

  useEffect(() => {
    if (open) {
      setDropToastMessage(null);
    } else {
      setPanelHovered(false);
      setPanelDragOver(false);
    }
  }, [open]);

  useEffect(() => {
    if (!boxVisible) {
      setBoxHovered(false);
    }
  }, [boxVisible]);

  useEffect(() => {
    const recordPos = (ev: MouseEvent) => {
      lastPointerPosRef.current = { x: ev.clientX, y: ev.clientY };
    };
    window.addEventListener('mousemove', recordPos, { capture: true, passive: true });
    window.addEventListener('pointermove', recordPos, { capture: true, passive: true });
    return () => {
      window.removeEventListener('mousemove', recordPos, true);
      window.removeEventListener('pointermove', recordPos, true);
    };
  }, []);

  useEffect(() => {
    const wasDraggingOut = prevDragOutActiveRef.current;
    prevDragOutActiveRef.current = dragOutActive;

    if (dragOutActive) {
      setBoxHovered(false);
      setPanelHovered(false);
      setToastHovered(false);
      return undefined;
    }

    if (!wasDraggingOut) return undefined;

    // Probe immediately after OS drag-out completes or is cancelled with Escape so
    // the drawer stays responsive even before a fresh mousemove arrives.
    const probeHoverAfterDrag = () => {
      const pos = lastPointerPosRef.current;
      const pointEl =
        pos && typeof document !== 'undefined' ? document.elementFromPoint(pos.x, pos.y) : null;
      const overPanel =
        Boolean(panelWrapperRef.current?.matches(':hover')) ||
        Boolean(pointEl && panelWrapperRef.current?.contains(pointEl));
      const overBox =
        Boolean(boxRef.current?.matches(':hover')) ||
        Boolean(pointEl && boxRef.current?.contains(pointEl));

      if (overPanel) {
        if (open) setPanelHovered(true);
        else setToastHovered(true);
      }
      if (overBox) {
        setBoxHovered(true);
      }
      if (overPanel || overBox) {
        onDirectInteractiveHintRef.current?.();
      }
    };

    probeHoverAfterDrag();
    const raf = requestAnimationFrame(probeHoverAfterDrag);
    return () => cancelAnimationFrame(raf);
  }, [dragOutActive, open]);

  useEffect(() => {
    onBoxHoverChange?.(!dragOutActive && boxHovered);
  }, [dragOutActive, boxHovered, onBoxHoverChange]);

  useEffect(() => {
    if (!dropToastMessage) {
      setToastHovered(false);
    }
  }, [dropToastMessage]);

  useEffect(() => {
    onInteractiveHoverChange?.(
      !dragOutActive && (boxHovered || boxDragging || panelHovered || toastHovered || dragOverActive)
    );
  }, [dragOutActive, boxHovered, boxDragging, panelHovered, toastHovered, dragOverActive, onInteractiveHoverChange]);

  useEffect(() => {
    return () => {
      onBoxHoverChange?.(false);
      onInteractiveHoverChange?.(false);
    };
  }, [onBoxHoverChange, onInteractiveHoverChange]);

  const bubbleWanted = open || Boolean(dropToastMessage && petAnchor.visible);
  useEffect(() => {
    if (bubbleWanted) {
      setBubbleRendered(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setBubbleShown(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    setBubbleShown(false);
    const timer = window.setTimeout(() => setBubbleRendered(false), 300);
    return () => window.clearTimeout(timer);
  }, [bubbleWanted]);

  useLayoutEffect(() => {
    const el = panelCardRef.current;
    if (!el || !open) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 60 && rect.height > 40) {
        setPanelSize((prev) =>
          Math.abs(prev.w - rect.width) > 2 || Math.abs(prev.h - rect.height) > 2
            ? { w: Math.round(rect.width), h: Math.round(rect.height) }
            : prev
        );
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, [open, snapshot.entries.length]);

  const boxPosRef = useRef<{ x: number; y: number; scale: number; initialized: boolean }>({
    x: petAnchor.petX - 74,
    y: petAnchor.floorY,
    scale: petAnchor.scale,
    initialized: false,
  });
  const panelPosRef = useRef<{ left: number; top: number; initialized: boolean }>({
    left: 24,
    top: 24,
    initialized: false,
  });
  const panelTargetRef = useRef<{
    left: number;
    top: number;
    tailSide: 'left' | 'right' | 'bottom';
    tailOffsetPx: number;
    boxX: number;
    boxY: number;
    width: number;
    height: number;
    panelW: number;
    panelH: number;
    modeKey: string;
  } | null>(null);

  useEffect(() => {
    if (!bubbleWanted) {
      panelTargetRef.current = null;
      panelPosRef.current.initialized = false;
    }
  }, [bubbleWanted]);

  useEffect(() => {
    const handlePointerMove = (ev: PointerEvent) => {
      const drag = boxDragRef.current;
      if (!drag.active) return;
      const dx = ev.clientX - drag.startClientX;
      const dy = ev.clientY - drag.startClientY;
      if (!drag.moved && Math.hypot(dx, dy) >= 6) {
        drag.moved = true;
        setBoxDragging(true);
      }
      if (drag.moved) {
        onMoveDrawerBoxRef.current?.(drag.startBoxX + dx, drag.startBoxY + dy);
      }
    };

    const handlePointerUp = () => {
      const drag = boxDragRef.current;
      if (!drag.active) return;
      if (drag.moved) {
        drag.suppressClickUntil = performance.now() + 200;
      }
      drag.active = false;
      drag.moved = false;
      setBoxDragging(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);

  const latestRef = useRef({
    petAnchor,
    drawerBoxAnchor,
    signpostAnchor,
    toastVisible,
    reminderBubbleActive,
    panelSize,
    boxVisible,
    open,
    showToast: Boolean(dropToastMessage && petAnchor.visible && !open),
  });
  latestRef.current = {
    petAnchor,
    drawerBoxAnchor,
    signpostAnchor,
    toastVisible,
    reminderBubbleActive,
    panelSize,
    boxVisible,
    open,
    showToast: Boolean(dropToastMessage && petAnchor.visible && !open),
  };

  useEffect(() => {
    if (!boxVisible && !bubbleRendered && !bubbleWanted) return;

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      const alpha = 1 - Math.exp(-13 * dt);
      const {
        petAnchor: pa,
        drawerBoxAnchor: dba,
        signpostAnchor: sa,
        toastVisible: tv,
        reminderBubbleActive: rba,
        panelSize: ps,
        boxVisible: bv,
        open: isOpen,
        showToast,
      } = latestRef.current;

      const boxLayout = dba
        ? { centerX: dba.x, floorY: dba.y, scale: dba.scale }
        : boxPosRef.current.initialized
        ? {
            centerX: boxPosRef.current.x,
            floorY: boxPosRef.current.y,
            scale: pa.scale,
          }
        : chooseDrawerBoxLayout({
            petX: pa.petX,
            floorY: pa.floorY,
            scale: pa.scale,
            width: pa.width,
            height: pa.height,
            signpostAnchor: sa,
            houseX: pa.houseX,
            houseVisible: pa.houseVisible,
          });

      if (!boxPosRef.current.initialized || dba) {
        boxPosRef.current.x = boxLayout.centerX;
        boxPosRef.current.y = boxLayout.floorY;
        boxPosRef.current.scale = boxLayout.scale;
        boxPosRef.current.initialized = true;
      } else {
        boxPosRef.current.scale += (boxLayout.scale - boxPosRef.current.scale) * alpha;
      }

      if (bv && boxRef.current) {
        const vis = dba ? Math.max(0, Math.min(1, dba.visibilityAmt)) : 1;
        const popScale = 0.93 + 0.07 * vis;
        const dropOffsetPx = (1 - vis) * 10 * boxPosRef.current.scale;
        boxRef.current.style.transform = `translate3d(${boxPosRef.current.x.toFixed(1)}px, ${(boxPosRef.current.y + dropOffsetPx).toFixed(1)}px, 0) translate(-50%, -100%) scale(${(boxPosRef.current.scale * popScale).toFixed(3)})`;
      }

      if ((isOpen || showToast) && panelWrapperRef.current) {
        const w = isOpen ? ps.w : 235;
        const h = isOpen ? ps.h : 54;
        const modeKey = isOpen ? 'open' : 'toast';
        const prevTarget = panelTargetRef.current;
        const boxMoved =
          !prevTarget ||
          Math.hypot(boxPosRef.current.x - prevTarget.boxX, boxPosRef.current.y - prevTarget.boxY) >= 1.5;
        const shouldRecompute =
          !prevTarget ||
          prevTarget.modeKey !== modeKey ||
          prevTarget.width !== pa.width ||
          prevTarget.height !== pa.height ||
          Math.abs(prevTarget.panelW - w) >= 2 ||
          Math.abs(prevTarget.panelH - h) >= 2 ||
          (boxMoved && dba?.repositionPhase !== 'fading_out');

        if (shouldRecompute) {
          const computed = pa.visible
            ? chooseDrawerPanelLayout({
                petX: pa.petX,
                petY: pa.petY,
                scale: pa.scale,
                upright: pa.upright,
                width: pa.width,
                height: pa.height,
                panelWidth: w,
                panelHeight: h,
                boxCenterX: boxPosRef.current.x,
                boxFloorY: boxPosRef.current.y,
                signpostAnchor: sa,
                houseX: pa.houseX,
                houseVisible: pa.houseVisible,
                toastVisible: tv,
                reminderBubbleActive: rba,
              })
            : {
                left: Math.max(16, (pa.width - w) * 0.5),
                top: Math.max(16, (pa.height - h) * 0.45),
                tailSide: 'bottom' as const,
                tailOffsetPx: Math.round(w * 0.5),
              };

          panelTargetRef.current = {
            ...computed,
            boxX: boxPosRef.current.x,
            boxY: boxPosRef.current.y,
            width: pa.width,
            height: pa.height,
            panelW: w,
            panelH: h,
            modeKey,
          };

          // Snap instantaneously if freshly revealed or swapping coordinates while faded out during pet-drop reposition
          if (!panelPosRef.current.initialized || (boxMoved && dba?.repositionPhase === 'fading_in')) {
            panelPosRef.current.left = computed.left;
            panelPosRef.current.top = computed.top;
            panelPosRef.current.initialized = true;
          }
        }

        const target = panelTargetRef.current!;
        if (!panelPosRef.current.initialized) {
          panelPosRef.current.left = target.left;
          panelPosRef.current.top = target.top;
          panelPosRef.current.initialized = true;
        } else if (boxDragRef.current.active) {
          panelPosRef.current.left = target.left;
          panelPosRef.current.top = target.top;
        } else {
          panelPosRef.current.left += (target.left - panelPosRef.current.left) * alpha;
          panelPosRef.current.top += (target.top - panelPosRef.current.top) * alpha;
        }

        panelWrapperRef.current.style.transform = `translate3d(${panelPosRef.current.left.toFixed(1)}px, ${panelPosRef.current.top.toFixed(1)}px, 0)`;
        setTailSide((prev) => (prev === target.tailSide ? prev : target.tailSide));
        setTailOffsetPx((prev) => (Math.abs(prev - target.tailOffsetPx) >= 2 ? target.tailOffsetPx : prev));
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [boxVisible, bubbleRendered, bubbleWanted]);

  const initialBox = drawerBoxAnchor
    ? {
        centerX: drawerBoxAnchor.x,
        floorY: drawerBoxAnchor.y,
        side: drawerBoxAnchor.side,
        scale: drawerBoxAnchor.scale,
      }
    : chooseDrawerBoxLayout({
        petX: petAnchor.petX,
        floorY: petAnchor.floorY,
        scale: petAnchor.scale,
        width: petAnchor.width,
        height: petAnchor.height,
        signpostAnchor,
        houseX: petAnchor.houseX,
        houseVisible: petAnchor.houseVisible,
      });

  const showToast = Boolean(dropToastMessage && petAnchor.visible && !open);
  const initialPanel = panelTargetRef.current
    ? {
        left: panelTargetRef.current.left,
        top: panelTargetRef.current.top,
        tailSide: panelTargetRef.current.tailSide,
        tailOffsetPx: panelTargetRef.current.tailOffsetPx,
      }
    : petAnchor.visible
    ? chooseDrawerPanelLayout({
        petX: petAnchor.petX,
        petY: petAnchor.petY,
        scale: petAnchor.scale,
        upright: petAnchor.upright,
        width: petAnchor.width,
        height: petAnchor.height,
        panelWidth: open ? panelSize.w : 235,
        panelHeight: open ? panelSize.h : 54,
        boxCenterX: initialBox.centerX,
        boxFloorY: initialBox.floorY,
        signpostAnchor,
        houseX: petAnchor.houseX,
        houseVisible: petAnchor.houseVisible,
        toastVisible,
        reminderBubbleActive,
      })
    : {
        left: Math.max(16, (petAnchor.width - panelSize.w) * 0.5),
        top: Math.max(16, (petAnchor.height - panelSize.h) * 0.45),
        tailSide: 'bottom' as const,
        tailOffsetPx: Math.round(panelSize.w * 0.5),
      };

  const isRepositioning = Boolean(drawerBoxAnchor && drawerBoxAnchor.repositionPhase !== 'idle');
  const transitionOpacity = drawerBoxAnchor ? drawerBoxAnchor.transitionOpacity : 1;
  const bubbleEffectiveOpacity = bubbleShown && bubbleWanted ? transitionOpacity : 0;

  const handleZoneDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleZoneDrop = (e: React.DragEvent) => {
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      setPanelDragOver(false);
      onDropFiles(e.dataTransfer.files);
    }
  };

  return (
    <>
      {/* Transparent Interactive Hit-Target Aligned Over the 3D Raymarched Filing Cabinet */}
      {boxVisible && (
        <div
          ref={boxRef}
          data-ponpon-interactive="true"
          role="button"
          tabIndex={0}
          aria-label={open ? 'Close Ponpon File Drawer' : 'Open Ponpon File Drawer'}
          title={
            dragOverActive
              ? 'Drop files to keep in Ponpon’s drawer'
              : `File Drawer (${snapshot.entries.length}) · Click to ${open ? 'close' : 'open'} · Drag to move`
          }
          style={{
            left: 0,
            top: 0,
            width: 56,
            height: 54,
            transformOrigin: '50% 100%',
            pointerEvents: isRepositioning && transitionOpacity < 0.25 ? 'none' : undefined,
            transform: (() => {
              const vis = drawerBoxAnchor ? Math.max(0, Math.min(1, drawerBoxAnchor.visibilityAmt)) : 1;
              const s = drawerBoxAnchor
                ? drawerBoxAnchor.scale
                : boxPosRef.current.initialized
                ? boxPosRef.current.scale
                : initialBox.scale;
              const x = drawerBoxAnchor
                ? drawerBoxAnchor.x
                : boxPosRef.current.initialized
                ? boxPosRef.current.x
                : initialBox.centerX;
              const y = drawerBoxAnchor
                ? drawerBoxAnchor.y
                : boxPosRef.current.initialized
                ? boxPosRef.current.y
                : initialBox.floorY;
              const popScale = 0.93 + 0.07 * vis;
              const dropOffsetPx = (1 - vis) * 10 * s;
              return `translate3d(${x.toFixed(1)}px, ${(y + dropOffsetPx).toFixed(1)}px, 0) translate(-50%, -100%) scale(${(s * popScale).toFixed(3)})`;
            })(),
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (!dragOutActive) onDirectInteractiveHint?.();
            if (e.button !== 0 || isRepositioning) return;
            boxDragRef.current = {
              active: true,
              startClientX: e.clientX,
              startClientY: e.clientY,
              startBoxX: drawerBoxAnchor ? drawerBoxAnchor.x : boxPosRef.current.x,
              startBoxY: drawerBoxAnchor ? drawerBoxAnchor.y : boxPosRef.current.y,
              moved: false,
              suppressClickUntil: boxDragRef.current.suppressClickUntil,
            };
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (performance.now() < boxDragRef.current.suppressClickUntil) {
              return;
            }
            onToggleOpen();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onToggleOpen();
            }
          }}
          onMouseEnter={() => {
            if (!dragOutActive) {
              onDirectInteractiveHint?.();
              setBoxHovered(true);
            }
          }}
          onMouseMove={() => {
            if (dragOutActive) return;
            onDirectInteractiveHint?.();
            if (!boxHovered) setBoxHovered(true);
          }}
          onMouseLeave={() => setBoxHovered(false)}
          onDragEnter={handleZoneDragOver}
          onDragOver={handleZoneDragOver}
          onDrop={handleZoneDrop}
          className={`fixed z-30 select-none ${boxDragging ? 'cursor-grabbing' : 'cursor-pointer'}`}
        >
          <div className="relative w-full h-full flex items-end justify-center">
            {dragOverActive && (
              <div className="absolute -top-7 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-[#e3f3e6]/95 border border-[#4e855c]/55 shadow-sm flex items-center gap-1 text-[10px] font-semibold text-[#2d5837] whitespace-nowrap animate-pulse pointer-events-none">
                <Plus className="w-3 h-3" />
                <span>Drop to keep</span>
              </div>
            )}

            {snapshot.entries.length > 0 && (
              <span
                style={{
                  opacity: drawerBoxAnchor ? Math.max(0, Math.min(1, drawerBoxAnchor.visibilityAmt)) : 1,
                }}
                className="absolute -top-1 right-0 min-w-[18px] h-[18px] px-1 rounded-full bg-[#c96e39] border border-[#fffaf2] text-white text-[10px] font-bold flex items-center justify-center shadow-xs tabular-nums pointer-events-none"
              >
                {snapshot.entries.length}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Quick Drop Confirmation Bubble OR Open File Drawer Speech Bubble */}
      {(bubbleRendered || bubbleWanted) && (
        <div
          ref={panelWrapperRef}
          data-ponpon-interactive="true"
          style={{
            left: 0,
            top: 0,
            opacity: bubbleEffectiveOpacity,
            transform: `translate3d(${(panelPosRef.current.initialized ? panelPosRef.current.left : initialPanel.left).toFixed(1)}px, ${(panelPosRef.current.initialized ? panelPosRef.current.top : initialPanel.top).toFixed(1)}px, 0)`,
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (!dragOutActive) onDirectInteractiveHint?.();
          }}
          onMouseEnter={() => {
            if (!dragOutActive) {
              onDirectInteractiveHint?.();
              if (open) setPanelHovered(true);
              else setToastHovered(true);
            }
          }}
          onMouseMove={() => {
            if (dragOutActive) return;
            onDirectInteractiveHint?.();
            if (open && !panelHovered) setPanelHovered(true);
            else if (!open && !toastHovered) setToastHovered(true);
          }}
          onMouseLeave={() => (open ? setPanelHovered(false) : setToastHovered(false))}
          className={`fixed z-40 ${isRepositioning ? '' : 'transition-opacity duration-300 ease-out'} ${
            bubbleShown && bubbleWanted && (!isRepositioning || transitionOpacity >= 0.25)
              ? ''
              : 'pointer-events-none'
          }`}
        >
          <div
            style={
              isRepositioning
                ? {
                    transformOrigin: '50% 100%',
                    transform: `translate3d(0, ${((1 - transitionOpacity) * 10).toFixed(1)}px, 0) scale(${(0.95 + 0.05 * transitionOpacity).toFixed(3)})`,
                  }
                : { transformOrigin: '50% 100%' }
            }
            className={
              isRepositioning
                ? ''
                : `transition-transform duration-300 ease-out ${
                    bubbleShown && bubbleWanted ? 'scale-100 translate-y-0' : 'scale-95 translate-y-2.5'
                  }`
            }
          >
          {open ? (
            <div
              ref={panelCardRef}
              role="dialog"
              aria-label="Ponpon File Drawer"
              onDragEnter={(e) => {
                if (e.dataTransfer?.types?.includes('Files')) {
                  e.preventDefault();
                  setPanelDragOver(true);
                }
              }}
              onDragOver={handleZoneDragOver}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setPanelDragOver(false);
                }
              }}
              onDrop={handleZoneDrop}
              className={`relative w-[308px] max-w-[calc(100vw-28px)] rounded-2xl bg-[#fff9ee]/96 backdrop-blur-md border-[1.5px] shadow-[0_10px_28px_rgba(62,42,24,0.16)] p-3.5 text-[#34261c] transition-colors ${
                panelDragOver ? 'border-[#5a9668] ring-2 ring-[#82ba8f]/40' : 'border-[#523f30]/80'
              }`}
            >
              {/* Speech Tail */}
              {petAnchor.visible && tailSide === 'right' && (
                <svg
                  width="12"
                  height="16"
                  viewBox="0 0 12 16"
                  aria-hidden="true"
                  style={{ top: Math.max(18, Math.min(tailOffsetPx - 8, panelSize.h - 28)) }}
                  className="absolute -right-[11px] pointer-events-none"
                >
                  <path d="M0,1 L11,8 L0,15 Z" fill="#fff9ee" />
                  <path d="M0,1 L11,8 L0,15" fill="none" stroke="rgba(82,63,48,0.8)" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              )}
              {petAnchor.visible && tailSide === 'left' && (
                <svg
                  width="12"
                  height="16"
                  viewBox="0 0 12 16"
                  aria-hidden="true"
                  style={{ top: Math.max(18, Math.min(tailOffsetPx - 8, panelSize.h - 28)) }}
                  className="absolute -left-[11px] pointer-events-none"
                >
                  <path d="M12,1 L1,8 L12,15 Z" fill="#fff9ee" />
                  <path d="M12,1 L1,8 L12,15" fill="none" stroke="rgba(82,63,48,0.8)" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              )}
              {petAnchor.visible && tailSide === 'bottom' && (
                <svg
                  width="16"
                  height="11"
                  viewBox="0 0 16 11"
                  aria-hidden="true"
                  style={{ left: Math.max(20, Math.min(tailOffsetPx - 8, panelSize.w - 36)) }}
                  className="absolute -bottom-[10px] pointer-events-none"
                >
                  <path d="M1,0 L8,10 L15,0 Z" fill="#fff9ee" />
                  <path d="M1,0 L8,10 L15,0" fill="none" stroke="rgba(82,63,48,0.8)" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              )}

              {/* Header */}
              <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[#523f30]/12">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-[#dde7f0] border border-[#536370]/35 flex items-center justify-center">
                    <FolderOpen className="w-3.5 h-3.5 text-[#495b6b]" />
                  </span>
                  <h2 className="text-[13px] font-semibold text-[#2d2017]">
                    Drawer{' '}
                    <span className="font-normal text-[#756252] tabular-nums">
                      ({snapshot.entries.length})
                    </span>
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close File Drawer"
                  className="p-1 rounded-lg text-[#756252] hover:text-[#2d2017] hover:bg-[#523f30]/10 cursor-pointer transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Empty State or Stored File Rows */}
              {snapshot.entries.length === 0 ? (
                <div className="py-5 px-3 rounded-xl bg-[#f7eedc]/70 border border-dashed border-[#523f30]/25 text-center space-y-1">
                  <p className="text-xs font-semibold text-[#3f3024]">Your drawer is empty</p>
                  <p className="text-[11px] leading-relaxed text-[#705d4d]">
                    Drop files onto Ponpon or right here to keep them handy, then drag them out to other apps.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5 select-none">
                  {snapshot.entries.map((entry) => (
                    <div
                      key={entry.id}
                      draggable={entry.available}
                      onPointerDown={(e) => {
                        const targetEl =
                          e.target instanceof Element
                            ? e.target
                            : (e.target as Node | null)?.parentElement ?? null;
                        if (targetEl?.closest('[data-no-drag="true"]')) return;
                        if (!dragOutActive) onDirectInteractiveHint?.();
                        // Clear any leftover browser text selection so row drag always initiates cleanly
                        try {
                          window.getSelection()?.removeAllRanges();
                        } catch {
                          // Ignore selection clear errors
                        }
                      }}
                      onDragStart={(e) => {
                        const targetEl =
                          e.target instanceof Element
                            ? e.target
                            : (e.target as Node | null)?.parentElement ?? null;
                        if (targetEl?.closest('[data-no-drag="true"]')) {
                          e.preventDefault();
                          return;
                        }
                        if (!entry.available || dragOutActive) {
                          e.preventDefault();
                          return;
                        }
                        try {
                          window.getSelection()?.removeAllRanges();
                        } catch {
                          // Ignore selection clear errors
                        }
                        onStartDragOut(entry, e);
                      }}
                      title={
                        entry.available
                          ? `${entry.originalPath} · Drag row onto another app`
                          : `Unavailable: ${entry.originalPath}`
                      }
                      className={`group rounded-xl px-2.5 py-2 border flex items-center gap-2.5 transition-colors select-none ${
                        entry.available
                          ? 'bg-[#f8efe0]/85 hover:bg-[#f5e3ca] border-[#523f30]/15 cursor-grab active:cursor-grabbing'
                          : 'bg-[#f8eae6]/80 border-[#a95042]/25 cursor-default'
                      }`}
                    >
                      <span
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border pointer-events-none select-none ${
                          entry.available
                            ? 'bg-white/90 border-[#523f30]/15'
                            : 'bg-[#fdf3f1] border-[#a95042]/25'
                        }`}
                      >
                        {entry.available ? (
                          renderCategoryIcon(entry.category, true)
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-[#a95042]" />
                        )}
                      </span>

                      <div className="min-w-0 flex-1 pointer-events-none select-none">
                        <div className="text-xs font-semibold text-[#2e2118] truncate">{entry.name}</div>
                        {entry.available ? (
                          <div className="text-[10px] text-[#756252] flex items-center gap-1.5">
                            <span>Drag to take out</span>
                            {entry.sizeBytes > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{formatFileSize(entry.sizeBytes)}</span>
                              </>
                            )}
                          </div>
                        ) : (
                          <div className="text-[10px] text-[#9b3f31] font-medium">
                            Unavailable · moved or deleted
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        data-no-drag="true"
                        draggable={false}
                        onMouseDown={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                        onDragStart={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveEntry(entry.id);
                        }}
                        aria-label={`Remove ${entry.name} from drawer`}
                        className="pointer-events-auto px-2.5 py-1 rounded-lg bg-white/90 hover:bg-[#fbe8e4] border border-[#523f30]/20 text-[11px] font-medium text-[#4a372a] hover:text-[#983528] cursor-pointer shrink-0 transition-colors"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Footer hint */}
              <div className="mt-2.5 pt-2 border-t border-[#523f30]/10 text-[10px] text-[#756252] leading-snug">
                {isElectron
                  ? 'Drag a row onto another app — original files stay in place.'
                  : 'Preview mode: drop files to test list; native Explorer drag-out runs in the Electron desktop app.'}
              </div>
            </div>
          ) : (
            /* Brief Speech Bubble Reaction After Dropping Files */
            <button
              type="button"
              onClick={onToggleOpen}
              className="relative rounded-2xl bg-[#fff9ee]/96 backdrop-blur-md border-[1.5px] border-[#523f30]/80 shadow-[0_8px_22px_rgba(62,42,24,0.14)] px-3.5 py-2 text-xs font-medium text-[#34261c] cursor-pointer hover:bg-[#fff3dd] transition-colors whitespace-nowrap"
            >
              {dropToastMessage ?? lastToastTextRef.current}
              {tailSide === 'right' && (
                <svg
                  width="11"
                  height="14"
                  viewBox="0 0 11 14"
                  aria-hidden="true"
                  className="absolute -right-[10px] top-1/2 -translate-y-1/2 pointer-events-none"
                >
                  <path d="M0,1 L10,7 L0,13 Z" fill="#fff9ee" />
                  <path d="M0,1 L10,7 L0,13" fill="none" stroke="rgba(82,63,48,0.8)" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              )}
              {tailSide === 'left' && (
                <svg
                  width="11"
                  height="14"
                  viewBox="0 0 11 14"
                  aria-hidden="true"
                  className="absolute -left-[10px] top-1/2 -translate-y-1/2 pointer-events-none"
                >
                  <path d="M11,1 L1,7 L11,13 Z" fill="#fff9ee" />
                  <path d="M11,1 L1,7 L11,13" fill="none" stroke="rgba(82,63,48,0.8)" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              )}
              {tailSide === 'bottom' && (
                <svg
                  width="14"
                  height="10"
                  viewBox="0 0 14 10"
                  aria-hidden="true"
                  className="absolute -bottom-[9px] left-1/2 -translate-x-1/2 pointer-events-none"
                >
                  <path d="M1,0 L7,9 L13,0 Z" fill="#fff9ee" />
                  <path d="M1,0 L7,9 L13,0" fill="none" stroke="rgba(82,63,48,0.8)" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              )}
            </button>
          )}
          </div>
        </div>
      )}
    </>
  );
};
