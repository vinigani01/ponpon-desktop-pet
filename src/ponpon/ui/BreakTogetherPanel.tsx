import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Clock, Coffee, Moon, Pause, Play, SkipForward, Square, X } from 'lucide-react';
import {
  MAX_BREAK_MINUTES,
  MAX_FOCUS_MINUTES,
  MIN_BREAK_MINUTES,
  MIN_FOCUS_MINUTES,
  sanitizeBreakConfig,
} from '../breakTogether/timerEngine';
import type { BreakEngineSnapshot, BreakTogetherConfig, FocusPersonality } from '../breakTogether/types';

interface BreakTogetherPanelProps {
  open: boolean;
  snapshot: BreakEngineSnapshot;
  onClose: () => void;
  onSaveConfig: (nextConfig: BreakTogetherConfig, options?: { startFocusNow?: boolean }) => void;
  onPause: () => void;
  onResume: () => void;
  onSkipPhase: () => void;
  onEndSession: () => void;
  onStartBreakNow: () => void;
  onStartFocusNow: () => void;
  onInteractiveHoverChange?: (hovering: boolean) => void;
}

const PERSONALITY_OPTIONS: Array<{
  id: FocusPersonality;
  label: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'sleepy',
    label: 'Sleepy Companion',
    desc: 'Curls into wood shavings for a quiet nap',
    icon: <Moon className="w-4 h-4 text-indigo-500" />,
  },
  {
    id: 'quiet',
    label: 'Quiet Companion',
    desc: 'Sits calmly beside you with gentle breaths',
    icon: <Coffee className="w-4 h-4 text-amber-600" />,
  },
  {
    id: 'study',
    label: 'Study Buddy',
    desc: 'Reads a tiny open book & checks a desk clock',
    icon: <BookOpen className="w-4 h-4 text-emerald-600" />,
  },
];

const PERSISTENCE_OPTIONS = [
  { value: 0, label: 'Until dismissed' },
  { value: 8, label: '8 seconds' },
  { value: 15, label: '15 seconds' },
  { value: 30, label: '30 seconds' },
];

export const BreakTogetherPanel: React.FC<BreakTogetherPanelProps> = ({
  open,
  snapshot,
  onClose,
  onSaveConfig,
  onPause,
  onResume,
  onSkipPhase,
  onEndSession,
  onStartBreakNow,
  onStartFocusNow,
  onInteractiveHoverChange,
}) => {
  const [draft, setDraft] = useState<BreakTogetherConfig>(() => snapshot.config);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDraft(snapshot.config);
    }
    wasOpenRef.current = open;
  }, [open, snapshot.config]);

  useEffect(() => {
    onInteractiveHoverChange?.(open);
    return () => {
      if (open) onInteractiveHoverChange?.(false);
    };
  }, [open, onInteractiveHoverChange]);

  if (!open) return null;

  const isSessionActive = snapshot.active && snapshot.phase !== 'idle';
  const isRunningPhase = snapshot.phase === 'focus' || snapshot.phase === 'break';

  const phaseLabel =
    snapshot.phase === 'focus'
      ? 'Focus'
      : snapshot.phase === 'focus_complete'
      ? 'Focus Complete'
      : snapshot.phase === 'break'
      ? 'Break'
      : snapshot.phase === 'break_complete'
      ? 'Break Complete'
      : 'Ready';

  const handleSave = () => {
    const clean = sanitizeBreakConfig(draft);
    onSaveConfig(clean, { startFocusNow: false });
    onClose();
  };

  const handleStart = () => {
    const clean = sanitizeBreakConfig(draft);
    onSaveConfig(clean, { startFocusNow: true });
    onClose();
  };

  return (
    <div
      data-ponpon-interactive="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/25 p-4"
      onPointerDown={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onPointerMove={(e) => e.stopPropagation()}
      onMouseEnter={() => onInteractiveHoverChange?.(true)}
      onMouseLeave={() => onInteractiveHoverChange?.(false)}
    >
      <div
        role="dialog"
        aria-label="Break Together Configuration"
        className="w-full max-w-md rounded-2xl bg-[#fffaf4]/95 backdrop-blur-xl shadow-2xl border border-amber-900/15 text-stone-800 overflow-hidden"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-amber-900/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-700" />
            <h2 className="text-sm font-semibold text-stone-900">Break Together</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Break Together panel"
            className="p-1.5 rounded-lg text-stone-500 hover:text-stone-800 hover:bg-amber-900/10 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {/* Active Session Controls */}
          {isSessionActive && (
            <div className="p-3.5 rounded-xl bg-amber-900/[0.05] border border-amber-900/10 space-y-3">
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-stone-600">
                  <span className="font-semibold text-stone-900">{phaseLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{snapshot.paused ? 'Paused' : 'Running'}</span>
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-stone-900">
                  {snapshot.formattedTime}
                </div>
              </div>

              <div className="h-1.5 w-full rounded-full bg-amber-900/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-amber-600 transition-[width] duration-300"
                  style={{ width: `${Math.round(snapshot.progress01 * 100)}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isRunningPhase && (
                  <button
                    type="button"
                    onClick={snapshot.paused ? onResume : onPause}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
                  >
                    {snapshot.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    <span>{snapshot.paused ? 'Resume' : 'Pause'}</span>
                  </button>
                )}

                {snapshot.phase === 'focus_complete' && (
                  <button
                    type="button"
                    onClick={onStartBreakNow}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Start Break</span>
                  </button>
                )}

                {snapshot.phase === 'break_complete' && (
                  <button
                    type="button"
                    onClick={onStartFocusNow}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Start Focus</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onSkipPhase}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-amber-50 border border-amber-900/15 text-stone-700 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>Skip Phase</span>
                </button>

                <button
                  type="button"
                  onClick={onEndSession}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-red-50 border border-red-900/15 text-red-700 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ml-auto"
                >
                  <Square className="w-3 h-3" />
                  <span>End Session</span>
                </button>
              </div>
            </div>
          )}

          {/* Durations */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="bt-focus-mins" className="block text-xs font-medium text-stone-700">
                Focus duration (min)
              </label>
              <input
                id="bt-focus-mins"
                type="number"
                min={MIN_FOCUS_MINUTES}
                max={MAX_FOCUS_MINUTES}
                value={draft.focusMinutes}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    focusMinutes: Math.max(MIN_FOCUS_MINUTES, Math.min(MAX_FOCUS_MINUTES, Number(e.target.value) || 25)),
                  }))
                }
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-amber-900/15 text-sm font-mono tabular-nums text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-600/40"
              />
              <div className="flex gap-1">
                {[15, 25, 45, 60].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, focusMinutes: m }))}
                    className={`flex-1 py-1 rounded text-[11px] font-mono tabular-nums cursor-pointer transition-colors ${
                      draft.focusMinutes === m
                        ? 'bg-amber-700 text-white font-semibold'
                        : 'bg-amber-900/5 hover:bg-amber-900/15 text-stone-700'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="bt-break-mins" className="block text-xs font-medium text-stone-700">
                Break duration (min)
              </label>
              <input
                id="bt-break-mins"
                type="number"
                min={MIN_BREAK_MINUTES}
                max={MAX_BREAK_MINUTES}
                value={draft.breakMinutes}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    breakMinutes: Math.max(MIN_BREAK_MINUTES, Math.min(MAX_BREAK_MINUTES, Number(e.target.value) || 5)),
                  }))
                }
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-amber-900/15 text-sm font-mono tabular-nums text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-600/40"
              />
              <div className="flex gap-1">
                {[3, 5, 10, 15].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, breakMinutes: m }))}
                    className={`flex-1 py-1 rounded text-[11px] font-mono tabular-nums cursor-pointer transition-colors ${
                      draft.breakMinutes === m
                        ? 'bg-amber-700 text-white font-semibold'
                        : 'bg-amber-900/5 hover:bg-amber-900/15 text-stone-700'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Focus Personality */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-stone-700">Ponpon's focus personality</div>
            <div className="space-y-1.5">
              {PERSONALITY_OPTIONS.map((opt) => {
                const selected = draft.personality === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setDraft((prev) => ({ ...prev, personality: opt.id }))}
                    className={`w-full px-3 py-2 rounded-xl border text-left flex items-center gap-2.5 cursor-pointer transition-colors ${
                      selected
                        ? 'bg-amber-600/15 border-amber-700/60 text-stone-900 shadow-xs'
                        : 'bg-white/75 border-amber-900/10 hover:bg-amber-50/70 text-stone-700'
                    }`}
                  >
                    {opt.icon}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[11px] text-stone-500">{opt.desc}</div>
                    </div>
                    <span
                      aria-hidden="true"
                      className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                        selected ? 'border-amber-700 bg-amber-700' : 'border-stone-300 bg-white'
                      }`}
                    >
                      {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Session Toggles */}
          <div className="space-y-2 pt-1 border-t border-amber-900/10 text-xs">
            <label className="flex items-center justify-between gap-3 py-0.5 cursor-pointer">
              <span className="text-stone-700">Automatically start breaks</span>
              <input
                type="checkbox"
                checked={draft.autoStartBreak}
                onChange={(e) => setDraft((prev) => ({ ...prev, autoStartBreak: e.target.checked }))}
                className="accent-amber-700 w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between gap-3 py-0.5 cursor-pointer">
              <span className="text-stone-700">Enable Ponpon's break activities</span>
              <input
                type="checkbox"
                checked={draft.enableBreakActivities}
                onChange={(e) => setDraft((prev) => ({ ...prev, enableBreakActivities: e.target.checked }))}
                className="accent-amber-700 w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between gap-3 py-0.5 cursor-pointer">
              <span className="text-stone-700">Show timer beside Ponpon</span>
              <input
                type="checkbox"
                checked={draft.floatingTimerEnabled}
                onChange={(e) => setDraft((prev) => ({ ...prev, floatingTimerEnabled: e.target.checked }))}
                className="accent-amber-700 w-4 h-4 cursor-pointer"
              />
            </label>

            <div className="flex items-center justify-between gap-3 pt-1">
              <label htmlFor="bt-notify-persist" className="text-stone-700">
                Notification persistence
              </label>
              <select
                id="bt-notify-persist"
                value={draft.notificationPersistenceSec}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    notificationPersistenceSec: Number(e.target.value) || 0,
                  }))
                }
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-900/15 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-600/40"
              >
                {PERSISTENCE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 border-t border-amber-900/10 flex items-center justify-end gap-2 bg-amber-900/[0.03]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-medium text-stone-700 hover:bg-amber-900/10 cursor-pointer transition-colors whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-1.5 rounded-lg text-xs font-medium bg-white border border-amber-900/15 hover:bg-amber-50 text-stone-800 cursor-pointer transition-colors whitespace-nowrap"
          >
            Save
          </button>
          {!isSessionActive && (
            <button
              type="button"
              onClick={handleStart}
              className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-amber-700 hover:bg-amber-800 text-white cursor-pointer transition-colors whitespace-nowrap"
            >
              Start
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
