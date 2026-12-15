import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bell, Clock, ShieldAlert, X } from 'lucide-react';
import { formatAllowanceLabel } from '../antiDistraction/dialogue';
import type { AntiDistractionWarningBubble } from '../antiDistraction/types';
import type { SignpostAnchor } from '../breakTogether/signpostAnchor';
import type { FirstArrivalBubble } from '../firstArrival/types';
import { chooseMissedNoteLayout, chooseReminderBubbleLayout } from '../reminders/bubblePlacement';
import type { PetOverlayAnchor, ReminderBubbleItem, ReminderItem } from '../reminders/types';
import { formatReminderDisplayDateTime } from '../reminders/validation';

interface ReminderSpeechBubbleProps {
  activeBubbles: ReminderBubbleItem[];
  missedReminders: ReminderItem[];
  antiDistractionWarning?: AntiDistractionWarningBubble | null;
  antiDistractionReadyToShow?: boolean;
  arrivalBubble?: FirstArrivalBubble | null;
  petAnchor: PetOverlayAnchor;
  signpostAnchor: SignpostAnchor;
  toastVisible: boolean;
  onDismissBubble: (bubbleId: string) => void;
  onDismissAntiDistraction?: (options?: { id?: string; muteForToday?: boolean }) => void;
  onDismissArrivalBubble?: () => void;
  onAcknowledgeMissed: (id?: string) => void;
  onInteractiveHoverChange?: (hovering: boolean) => void;
  onArrivalBubbleHoverChange?: (hovering: boolean) => void;
}

export const ReminderSpeechBubble: React.FC<ReminderSpeechBubbleProps> = ({
  activeBubbles,
  missedReminders,
  antiDistractionWarning = null,
  antiDistractionReadyToShow = true,
  arrivalBubble = null,
  petAnchor,
  signpostAnchor,
  toastVisible,
  onDismissBubble,
  onDismissAntiDistraction,
  onDismissArrivalBubble,
  onAcknowledgeMissed,
  onInteractiveHoverChange,
  onArrivalBubbleHoverChange,
}) => {
  const showAntiDistraction = Boolean(antiDistractionWarning && antiDistractionReadyToShow);
  const currentBubble = showAntiDistraction ? null : (activeBubbles[0] ?? null);
  const currentArrivalBubble = !showAntiDistraction && !currentBubble ? arrivalBubble : null;
  const activeKey = showAntiDistraction
    ? `ad:${antiDistractionWarning!.id}`
    : currentBubble
    ? `rem:${currentBubble.id}`
    : currentArrivalBubble
    ? `arr:${currentArrivalBubble.id}`
    : null;
  const bubbleVisible = Boolean((showAntiDistraction || currentBubble || currentArrivalBubble) && petAnchor.visible);
  const missedVisible = Boolean(missedReminders.length > 0 && petAnchor.visible);

  const [bubbleShown, setBubbleShown] = useState(false);
  const [bubbleHovered, setBubbleHovered] = useState(false);
  const [missedHovered, setMissedHovered] = useState(false);
  const [missedExpanded, setMissedExpanded] = useState(false);

  const bubbleCardRef = useRef<HTMLDivElement | null>(null);
  const bubbleContainerRef = useRef<HTMLDivElement | null>(null);
  const missedContainerRef = useRef<HTMLDivElement | null>(null);

  const [bubbleSize, setBubbleSize] = useState<{ w: number; h: number }>({ w: 260, h: 112 });
  const [tailSide, setTailSide] = useState<'left' | 'right' | 'bottom'>('left');
  const [tailOffsetPx, setTailOffsetPx] = useState<number>(28);

  const posRef = useRef<{ left: number; top: number; initialized: boolean }>({
    left: 20,
    top: 20,
    initialized: false,
  });
  const missedPosRef = useRef<{ centerX: number; bottomY: number; initialized: boolean }>({
    centerX: petAnchor.petX,
    bottomY: petAnchor.petY - 150,
    initialized: false,
  });

  const latestDepsRef = useRef({
    petAnchor,
    signpostAnchor,
    toastVisible,
    bubbleSize,
    bubbleVisible,
    missedVisible,
  });
  latestDepsRef.current = {
    petAnchor,
    signpostAnchor,
    toastVisible,
    bubbleSize,
    bubbleVisible,
    missedVisible,
  };

  useEffect(() => {
    onInteractiveHoverChange?.(bubbleHovered || missedHovered || (missedExpanded && missedVisible));
  }, [bubbleHovered, missedHovered, missedExpanded, missedVisible, onInteractiveHoverChange]);

  useEffect(() => {
    onArrivalBubbleHoverChange?.(Boolean(currentArrivalBubble && bubbleHovered));
  }, [currentArrivalBubble, bubbleHovered, onArrivalBubbleHoverChange]);

  useEffect(() => {
    return () => {
      onInteractiveHoverChange?.(false);
      onArrivalBubbleHoverChange?.(false);
    };
  }, [onInteractiveHoverChange, onArrivalBubbleHoverChange]);

  useEffect(() => {
    if (!missedVisible) {
      setMissedExpanded(false);
      setMissedHovered(false);
    }
  }, [missedVisible]);

  useEffect(() => {
    if (!bubbleVisible) {
      setBubbleHovered(false);
      setBubbleShown(false);
      posRef.current.initialized = false;
      return;
    }
    setBubbleShown(false);
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setBubbleShown(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [bubbleVisible, activeKey]);

  // Auto-dismiss active bubble after generous reading duration, paused while hovered
  useEffect(() => {
    if (!bubbleVisible || bubbleHovered) return;
    if (showAntiDistraction && antiDistractionWarning) {
      const readMs = 18_000 + Math.min(8_000, antiDistractionWarning.message.length * 40);
      const timer = window.setTimeout(() => {
        onDismissAntiDistraction?.({ id: antiDistractionWarning.id });
      }, readMs);
      return () => window.clearTimeout(timer);
    }
    if (!currentBubble) return;
    const readMs = 22_000 + Math.min(10_000, currentBubble.title.length * 45);
    const timer = window.setTimeout(() => {
      onDismissBubble(currentBubble.id);
    }, readMs);
    return () => window.clearTimeout(timer);
  }, [
    bubbleVisible,
    bubbleHovered,
    showAntiDistraction,
    antiDistractionWarning,
    currentBubble,
    onDismissBubble,
    onDismissAntiDistraction,
  ]);

  // Measure rendered speech bubble size for accurate clamping & overlap avoidance
  useLayoutEffect(() => {
    const el = bubbleCardRef.current;
    if (!el || !bubbleVisible) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 30) {
        setBubbleSize((prev) =>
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
  }, [bubbleVisible, activeKey, currentBubble?.title, antiDistractionWarning?.message, currentArrivalBubble?.text]);

  // Smooth RAF positioning loop decoupled from Ponpon's transform
  useEffect(() => {
    if (!bubbleVisible && !missedVisible) return;

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      const alpha = 1 - Math.exp(-12 * dt);
      const { petAnchor: pa, signpostAnchor: sa, toastVisible: tv, bubbleSize: bs, bubbleVisible: bv, missedVisible: mv } =
        latestDepsRef.current;

      if (bv && bubbleContainerRef.current) {
        const target = chooseReminderBubbleLayout({
          petX: pa.petX,
          petY: pa.petY,
          scale: pa.scale,
          upright: pa.upright,
          width: pa.width,
          height: pa.height,
          bubbleWidth: bs.w,
          bubbleHeight: bs.h,
          signpostAnchor: sa,
          houseX: pa.houseX,
          houseVisible: pa.houseVisible,
          toastVisible: tv,
        });

        if (!posRef.current.initialized) {
          posRef.current.left = target.left;
          posRef.current.top = target.top;
          posRef.current.initialized = true;
        } else {
          posRef.current.left += (target.left - posRef.current.left) * alpha;
          posRef.current.top += (target.top - posRef.current.top) * alpha;
        }

        bubbleContainerRef.current.style.transform = `translate3d(${posRef.current.left.toFixed(1)}px, ${posRef.current.top.toFixed(1)}px, 0)`;
        setTailSide((prev) => (prev === target.tailSide ? prev : target.tailSide));
        setTailOffsetPx((prev) => (Math.abs(prev - target.tailOffsetPx) >= 2 ? target.tailOffsetPx : prev));
      }

      if (mv && missedContainerRef.current) {
        const targetMissed = chooseMissedNoteLayout({
          petX: pa.petX,
          petY: pa.petY,
          scale: pa.scale,
          upright: pa.upright,
          width: pa.width,
          height: pa.height,
        });

        if (!missedPosRef.current.initialized) {
          missedPosRef.current.centerX = targetMissed.centerX;
          missedPosRef.current.bottomY = targetMissed.bottomY;
          missedPosRef.current.initialized = true;
        } else {
          missedPosRef.current.centerX += (targetMissed.centerX - missedPosRef.current.centerX) * alpha;
          missedPosRef.current.bottomY += (targetMissed.bottomY - missedPosRef.current.bottomY) * alpha;
        }

        missedContainerRef.current.style.transform = `translate3d(${missedPosRef.current.centerX.toFixed(1)}px, ${missedPosRef.current.bottomY.toFixed(1)}px, 0) translate(-50%, -100%)`;
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [bubbleVisible, missedVisible]);

  const initialBubbleLayout = bubbleVisible
    ? chooseReminderBubbleLayout({
        petX: petAnchor.petX,
        petY: petAnchor.petY,
        scale: petAnchor.scale,
        upright: petAnchor.upright,
        width: petAnchor.width,
        height: petAnchor.height,
        bubbleWidth: bubbleSize.w,
        bubbleHeight: bubbleSize.h,
        signpostAnchor,
        houseX: petAnchor.houseX,
        houseVisible: petAnchor.houseVisible,
        toastVisible,
      })
    : null;

  const initialMissedLayout = missedVisible
    ? chooseMissedNoteLayout({
        petX: petAnchor.petX,
        petY: petAnchor.petY,
        scale: petAnchor.scale,
        upright: petAnchor.upright,
        width: petAnchor.width,
        height: petAnchor.height,
      })
    : null;

  return (
    <>
      {/* Active Reminder, Anti-Distraction Warning, or First-Arrival Speech Bubble */}
      {bubbleVisible && (showAntiDistraction ? antiDistractionWarning : currentBubble || currentArrivalBubble) && initialBubbleLayout && (
        <div
          ref={bubbleContainerRef}
          data-ponpon-interactive="true"
          role="status"
          aria-live="polite"
          style={{
            left: 0,
            top: 0,
            transform: `translate3d(${(posRef.current.initialized ? posRef.current.left : initialBubbleLayout.left).toFixed(1)}px, ${(posRef.current.initialized ? posRef.current.top : initialBubbleLayout.top).toFixed(1)}px, 0)`,
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseEnter={() => setBubbleHovered(true)}
          onMouseLeave={() => setBubbleHovered(false)}
          className="fixed z-40 select-text"
        >
          <div
            ref={bubbleCardRef}
            className={`relative w-max max-w-[276px] min-w-[196px] rounded-2xl bg-[#fff9ee]/96 backdrop-blur-md border-[1.5px] border-[#5c4635]/75 shadow-[0_8px_24px_rgba(62,42,24,0.14)] px-3.5 py-2.5 text-[#34261c] transition-all duration-300 ease-out ${
              bubbleShown ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-1.5 scale-95'
            }`}
          >
            {/* Speech Tail Pointer */}
            {tailSide === 'left' && (
              <svg
                width="12"
                height="16"
                viewBox="0 0 12 16"
                aria-hidden="true"
                style={{ top: Math.max(16, Math.min(tailOffsetPx - 8, bubbleSize.h - 24)) }}
                className="absolute -left-[11px] pointer-events-none"
              >
                <path d="M12,1 L1,8 L12,15 Z" fill="#fff9ee" />
                <path d="M12,1 L1,8 L12,15" fill="none" stroke="rgba(92,70,53,0.75)" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
            )}
            {tailSide === 'right' && (
              <svg
                width="12"
                height="16"
                viewBox="0 0 12 16"
                aria-hidden="true"
                style={{ top: Math.max(16, Math.min(tailOffsetPx - 8, bubbleSize.h - 24)) }}
                className="absolute -right-[11px] pointer-events-none"
              >
                <path d="M0,1 L11,8 L0,15 Z" fill="#fff9ee" />
                <path d="M0,1 L11,8 L0,15" fill="none" stroke="rgba(92,70,53,0.75)" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
            )}
            {tailSide === 'bottom' && (
              <svg
                width="16"
                height="11"
                viewBox="0 0 16 11"
                aria-hidden="true"
                style={{ left: Math.max(20, Math.min(tailOffsetPx - 8, bubbleSize.w - 36)) }}
                className="absolute -bottom-[10px] pointer-events-none"
              >
                <path d="M1,0 L8,10 L15,0 Z" fill="#fff9ee" />
                <path d="M1,0 L8,10 L15,0" fill="none" stroke="rgba(92,70,53,0.75)" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
            )}

            {showAntiDistraction && antiDistractionWarning ? (
              <>
                <div className="flex items-start justify-between gap-2 mb-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-800 text-[10px] font-semibold">
                      <ShieldAlert className="w-2.5 h-2.5" />
                      {antiDistractionWarning.domain}
                    </span>
                    <span className="text-[10px] text-[#7b6755] font-medium tabular-nums">
                      Limit {formatAllowanceLabel(antiDistractionWarning.limitSeconds)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDismissAntiDistraction?.({ id: antiDistractionWarning.id })}
                    aria-label="Dismiss focus warning"
                    className="p-0.5 rounded-md text-[#7b6755] hover:text-[#2e2117] hover:bg-[#5c4635]/10 cursor-pointer shrink-0 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <p className="text-[13px] font-medium leading-snug text-[#2d2017] break-words whitespace-pre-wrap max-h-40 overflow-y-auto">
                  {antiDistractionWarning.message}
                </p>

                <div className="mt-2 flex items-center justify-between gap-2 pt-1 border-t border-[#5c4635]/10">
                  <button
                    type="button"
                    onClick={() =>
                      onDismissAntiDistraction?.({
                        id: antiDistractionWarning.id,
                        muteForToday: true,
                      })
                    }
                    className="text-[10px] font-semibold text-[#7b6755] hover:text-[#2d2017] hover:underline cursor-pointer"
                  >
                    Mute site today
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismissAntiDistraction?.({ id: antiDistractionWarning.id })}
                    className="px-2 py-0.5 rounded-md bg-[#efe0c5] hover:bg-[#e7d1ac] text-[#473323] text-[11px] font-semibold cursor-pointer transition-colors"
                  >
                    Got it
                  </button>
                </div>
              </>
            ) : currentBubble ? (
              <>
                <div className="flex items-start justify-between gap-2 mb-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {currentBubble.kind === 'early' ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#f5e3c1] text-[#784b24] text-[10px] font-semibold">
                        <Clock className="w-2.5 h-2.5" />
                        Upcoming · {currentBubble.earlyMinutes}m
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#885830]">
                        <Bell className="w-3 h-3" />
                        Reminder
                      </span>
                    )}
                    {activeBubbles.length > 1 && (
                      <span className="text-[10px] text-[#7b6755] font-medium tabular-nums">
                        1/{activeBubbles.length}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onDismissBubble(currentBubble.id)}
                    aria-label="Dismiss reminder"
                    className="p-0.5 rounded-md text-[#7b6755] hover:text-[#2e2117] hover:bg-[#5c4635]/10 cursor-pointer shrink-0 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <p className="text-[13px] font-medium leading-snug text-[#2d2017] break-words whitespace-pre-wrap max-h-40 overflow-y-auto">
                  {currentBubble.title}
                </p>

                <div className="mt-2 flex items-center justify-between gap-3 pt-1 border-t border-[#5c4635]/10">
                  <span className="text-[10px] text-[#7b6755]">
                    {new Date(currentBubble.scheduledAtMs).toLocaleTimeString([], {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDismissBubble(currentBubble.id)}
                    className="px-2 py-0.5 rounded-md bg-[#efe0c5] hover:bg-[#e7d1ac] text-[#473323] text-[11px] font-semibold cursor-pointer transition-colors"
                  >
                    Dismiss
                  </button>
                </div>
              </>
            ) : (
              currentArrivalBubble && (
                <>
                  <div className="flex items-start justify-between gap-3 mb-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#885830]">
                      Ponpon
                    </span>
                    <button
                      type="button"
                      onClick={() => onDismissArrivalBubble?.()}
                      aria-label="Dismiss Ponpon speech bubble"
                      className="p-0.5 -mr-1 -mt-0.5 rounded-md text-[#7b6755] hover:text-[#2e2117] hover:bg-[#5c4635]/10 cursor-pointer shrink-0 transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="text-[13.5px] font-medium leading-snug text-[#2d2017] break-words">
                    {currentArrivalBubble.text}
                  </p>
                </>
              )
            )}
          </div>
        </div>
      )}

      {/* Small Missed Reminder Note Above Ponpon's Head */}
      {missedVisible && initialMissedLayout && (
        <div
          ref={missedContainerRef}
          data-ponpon-interactive="true"
          style={{
            left: 0,
            top: 0,
            transform: `translate3d(${(missedPosRef.current.initialized ? missedPosRef.current.centerX : initialMissedLayout.centerX).toFixed(1)}px, ${(missedPosRef.current.initialized ? missedPosRef.current.bottomY : initialMissedLayout.bottomY).toFixed(1)}px, 0) translate(-50%, -100%)`,
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseEnter={() => setMissedHovered(true)}
          onMouseLeave={() => setMissedHovered(false)}
          className="fixed z-35 select-none flex flex-col items-center"
        >
          {missedExpanded && (
            <div className="mb-1.5 w-64 max-w-[82vw] rounded-xl bg-[#fff9ee]/96 backdrop-blur-md border border-[#5c4635]/50 shadow-lg p-2.5 text-[#34261c] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#7c3d2e]">
                  Missed {missedReminders.length === 1 ? 'reminder' : `reminders (${missedReminders.length})`}
                </span>
                <button
                  type="button"
                  onClick={() => onAcknowledgeMissed()}
                  className="text-[10px] font-semibold text-[#7a502c] hover:underline cursor-pointer"
                >
                  Dismiss all
                </button>
              </div>
              <ul className="space-y-1.5 max-h-40 overflow-y-auto">
                {missedReminders.map((r) => (
                  <li
                    key={r.id}
                    className="p-2 rounded-lg bg-[#f6ebd7]/75 border border-[#5c4635]/15 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-medium text-[#2d2017] break-words leading-snug">{r.title}</p>
                      <p className="text-[10px] text-[#766250] mt-0.5">
                        {formatReminderDisplayDateTime(r.scheduledAtMs)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onAcknowledgeMissed(r.id)}
                      aria-label={`Dismiss missed reminder: ${r.title}`}
                      className="p-0.5 rounded text-[#7b6755] hover:text-[#2e2117] hover:bg-[#5c4635]/10 cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMissedExpanded((v) => !v)}
            aria-expanded={missedExpanded}
            className="relative px-2.5 py-1 rounded-full bg-[#fff7e8]/96 hover:bg-[#fff2dc] border border-[#5c4635]/55 shadow-sm flex items-center gap-1.5 text-[11px] font-semibold text-[#473425] cursor-pointer transition-colors whitespace-nowrap"
            title="You missed a reminder while Ponpon was away — click to view"
          >
            <span className="w-2 h-2 rounded-full bg-[#cf6c54]" aria-hidden="true" />
            <span>
              {missedReminders.length === 1 ? 'Missed reminder' : `${missedReminders.length} missed reminders`}
            </span>
          </button>
          <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true" className="-mt-[1px] pointer-events-none">
            <path d="M1,0 L5,5 L9,0 Z" fill="#fff7e8" />
            <path d="M1,0 L5,5 L9,0" fill="none" stroke="rgba(92,70,53,0.55)" strokeWidth="1.2" strokeLinejoin="round" />
          </svg>
        </div>
      )}
    </>
  );
};
