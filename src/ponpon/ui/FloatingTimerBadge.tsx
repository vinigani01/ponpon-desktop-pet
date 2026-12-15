import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, SlidersHorizontal } from 'lucide-react';
import type { SignpostAnchor } from '../breakTogether/signpostAnchor';
import type { BreakEngineSnapshot } from '../breakTogether/types';

interface FloatingTimerBadgeProps {
  snapshot: BreakEngineSnapshot;
  anchor: SignpostAnchor;
  onStartFocus: () => void;
  onStartBreak: () => void;
  onPause: () => void;
  onResume: () => void;
  onOpenPanel: () => void;
  onInteractiveHoverChange?: (hovering: boolean) => void;
}

interface VisualSnapshot {
  anchor: SignpostAnchor;
  signLabel: string;
  isRunning: boolean;
  isPaused: boolean;
  progress: number;
  phase: BreakEngineSnapshot['phase'];
  config: BreakEngineSnapshot['config'];
}

export const FloatingTimerBadge: React.FC<FloatingTimerBadgeProps> = ({
  snapshot,
  anchor,
  onStartFocus,
  onStartBreak,
  onPause,
  onResume,
  onOpenPanel,
  onInteractiveHoverChange,
}) => {
  const [hovered, setHovered] = useState(false);

  const isVisible =
    anchor.visible && snapshot.active && snapshot.phase !== 'idle' && snapshot.config.floatingTimerEnabled;
  const shouldBeInteractive = isVisible;

  const [rendered, setRendered] = useState(isVisible);
  const [shown, setShown] = useState(false);
  const lastVisualRef = useRef<VisualSnapshot | null>(null);

  useEffect(() => {
    if (!shouldBeInteractive) {
      setHovered(false);
      onInteractiveHoverChange?.(false);
    }
  }, [shouldBeInteractive, onInteractiveHoverChange]);

  useEffect(() => {
    if (isVisible) {
      setRendered(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setShown(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }

    setShown(false);
    const hideTimer = window.setTimeout(() => {
      setRendered(false);
    }, 300);
    return () => {
      window.clearTimeout(hideTimer);
    };
  }, [isVisible]);

  const liveIsRunning = snapshot.phase === 'focus' || snapshot.phase === 'break';
  const liveIsPaused = snapshot.paused && liveIsRunning;
  let liveSignLabel = 'Start';
  if (snapshot.phase === 'focus' || snapshot.phase === 'break') {
    liveSignLabel = snapshot.formattedTime;
  } else if (snapshot.phase === 'focus_complete') {
    liveSignLabel = 'Break';
  } else if (snapshot.phase === 'break_complete') {
    liveSignLabel = 'Focus';
  }
  const liveProgress = snapshot.active && liveIsRunning ? Math.max(0, Math.min(1, snapshot.progress01)) : 0;

  if (isVisible || !lastVisualRef.current) {
    lastVisualRef.current = {
      anchor,
      signLabel: liveSignLabel,
      isRunning: liveIsRunning,
      isPaused: liveIsPaused,
      progress: liveProgress,
      phase: snapshot.phase,
      config: snapshot.config,
    };
  }

  if (!rendered && !isVisible) {
    return null;
  }

  const vis = isVisible ? lastVisualRef.current : lastVisualRef.current;
  const renderAnchor = vis.anchor;
  const signLabel = vis.signLabel;
  const isRunning = vis.isRunning;
  const isPaused = vis.isPaused;
  const progress = vis.progress;
  const renderPhase = vis.phase;
  const renderConfig = vis.config;

  const showPauseIcon = isRunning && !isPaused;

  const handlePrimaryClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!isVisible) return;
    if (snapshot.phase === 'idle' || snapshot.phase === 'break_complete') {
      onStartFocus();
    } else if (snapshot.phase === 'focus_complete') {
      onStartBreak();
    } else if (snapshot.paused) {
      onResume();
    } else {
      onPause();
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isVisible) return;
    onOpenPanel();
  };

  // Progress arc geometry around the 44px concentric circular wooden dial
  const dialSize = 44;
  const ringR = 17.5;
  const ringCircumference = 2 * Math.PI * ringR;
  const strokeDashoffset = ringCircumference * (1 - progress);

  const tooltipText =
    renderPhase === 'idle'
      ? `Click to focus ${renderConfig.focusMinutes} min · Right-click for settings`
      : renderPhase === 'focus_complete'
      ? `Click to start ${renderConfig.breakMinutes} min break · Right-click for settings`
      : renderPhase === 'break_complete'
      ? `Click to start ${renderConfig.focusMinutes} min focus · Right-click for settings`
      : isPaused
      ? 'Click to resume · Right-click for options'
      : 'Click to pause · Right-click for options';

  return (
    <div
      data-ponpon-interactive={shouldBeInteractive ? 'true' : undefined}
      data-anchor-mode={renderAnchor.mode}
      role="button"
      tabIndex={shouldBeInteractive ? 0 : -1}
      aria-label={`Break Together Signpost: ${signLabel}`}
      aria-hidden={!isVisible}
      title={tooltipText}
      style={{
        left: 0,
        top: 0,
        transform: `translate3d(${renderAnchor.x}px, ${renderAnchor.y}px, 0) translate(-50%, -100%) scale(${renderAnchor.scale})`,
        transformOrigin: '50% 100%',
      }}
      onPointerDown={(e) => {
        if (isVisible) e.stopPropagation();
      }}
      onClick={handlePrimaryClick}
      onContextMenu={handleContextMenu}
      onKeyDown={(e) => {
        if (!isVisible) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlePrimaryClick(e as unknown as React.MouseEvent<HTMLDivElement>);
        }
      }}
      onMouseEnter={() => {
        if (!isVisible) return;
        setHovered(true);
        onInteractiveHoverChange?.(true);
      }}
      onMouseLeave={() => {
        setHovered(false);
        onInteractiveHoverChange?.(false);
      }}
      className={`fixed z-30 select-none transition-opacity duration-300 ease-out ${
        shown && isVisible
          ? 'opacity-100 pointer-events-auto cursor-pointer'
          : 'opacity-0 pointer-events-none'
      }`}
    >
      <div
        style={{ transformOrigin: '50% 100%' }}
        className={`relative flex flex-col items-center transition-transform duration-300 ease-out ${
          shown && isVisible ? 'translate-y-0 scale-100' : 'translate-y-2.5 scale-95'
        }`}
      >
        {/* Optional subtle phase/pause whisper pill on hover or pause */}
        {(hovered || isPaused || renderPhase === 'break') && (
          <div className="mb-1 px-2 py-0.5 rounded-md bg-[#fffaf4]/90 border border-amber-900/15 shadow-xs text-[10px] font-semibold text-stone-700 whitespace-nowrap">
            {isPaused
              ? 'Paused'
              : renderPhase === 'break'
              ? 'Break'
              : renderPhase === 'focus'
              ? 'Focus'
              : renderPhase === 'focus_complete'
              ? 'Break ready'
              : renderPhase === 'break_complete'
              ? 'Focus ready'
              : `${renderConfig.focusMinutes}m · ${renderConfig.breakMinutes}m`}
          </div>
        )}

        {/* Top circular wooden dial */}
        <div className="relative flex items-center justify-center">
          <div
            style={{ width: dialSize, height: dialSize }}
            className={`relative rounded-full shadow-md flex items-center justify-center transition-transform duration-150 ${
              hovered ? 'scale-105' : 'scale-100'
            }`}
          >
            {/* Concentric SVG wooden bezel, cream track, progress ring, and 12 o'clock notch */}
            <svg
              width={dialSize}
              height={dialSize}
              viewBox={`0 0 ${dialSize} ${dialSize}`}
              className="absolute inset-0 pointer-events-none"
            >
              <circle
                cx={dialSize / 2}
                cy={dialSize / 2}
                r={21}
                fill="#f5e9d4"
                stroke="#b48350"
                strokeWidth="2"
              />
              {isRunning && progress > 0 && (
                <circle
                  cx={dialSize / 2}
                  cy={dialSize / 2}
                  r={ringR}
                  fill="none"
                  stroke={renderPhase === 'break' ? '#7aa46b' : '#c96a35'}
                  strokeWidth="4.2"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={strokeDashoffset}
                  transform={`rotate(-90 ${dialSize / 2} ${dialSize / 2})`}
                />
              )}
              <polygon points="19.5,2 24.5,2 22,5.6" fill="#3d291b" />
            </svg>

            {/* Inner burnt-orange terracotta circle with Play / Pause glyph */}
            <div
              className={`relative z-10 w-[30px] h-[30px] rounded-full flex items-center justify-center shadow-inner transition-colors ${
                renderPhase === 'break'
                  ? 'bg-[#b76935]'
                  : 'bg-[#bf5d2c]'
              } border border-[#96431c]/60`}
            >
              {showPauseIcon ? (
                <Pause className="w-3.5 h-3.5 text-[#221914] fill-[#221914]" />
              ) : (
                <Play className="w-3.5 h-3.5 text-[#221914] fill-[#221914] translate-x-[0.5px]" />
              )}
            </div>
          </div>

          {/* Hover settings gear tucked beside the dial */}
          {hovered && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onOpenPanel();
              }}
              aria-label="Open Break Together settings"
              title="Break Together Settings"
              className="absolute -right-7 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-[#fffaf4]/95 hover:bg-white border border-amber-900/20 shadow-sm flex items-center justify-center text-stone-600 hover:text-stone-900 cursor-pointer transition-colors"
            >
              <SlidersHorizontal className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Tiny wooden neck connector between dial and plaque */}
        <div className="w-[5px] h-[3px] bg-gradient-to-r from-[#c18f5c] via-[#a27141] to-[#b88653] border-x border-[#8c5e33]/40" />

        {/* Wooden rectangular sign plaque ("Start" or "25:00") */}
        <div
          className="relative z-10 min-w-[64px] px-2.5 py-[2px] rounded-[3px] border border-[#9d7145] shadow-sm text-center"
          style={{
            background: 'linear-gradient(180deg, #eed8b5 0%, #dec08e 100%)',
          }}
        >
          <span className="block text-[13px] leading-[17px] font-bold tracking-tight text-[#231d19] font-sans tabular-nums">
            {signLabel}
          </span>
        </div>

        {/* Vertical wooden post extending down onto the floor */}
        <div
          className="w-[5px] h-[78px] border-x border-[#8c5e33]/35"
          style={{
            background: 'linear-gradient(90deg, #c79563 0%, #a57444 58%, #bc8b59 100%)',
          }}
        />

        {/* Soft subtle ground shadow at the base of the wooden post */}
        <div className="w-4 h-[3px] -mt-[1px] rounded-full bg-amber-950/20 blur-[0.5px]" />
      </div>
    </div>
  );
};
