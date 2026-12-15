import React, { useState } from 'react';
import {
  Bell,
  ChevronUp,
  Clock,
  Cookie,
  Eye,
  EyeOff,
  FolderOpen,
  Home,
  Moon,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Zap,
} from 'lucide-react';
import type { BreakEngineSnapshot } from '../breakTogether/types';
import { PONPON_CONFIG } from '../config';

interface TraySimulatorProps {
  scale: number;
  visible: boolean;
  houseVisible: boolean;
  startWithWindows: boolean;
  diagnosticsOpen: boolean;
  breakSnapshot: BreakEngineSnapshot;
  missedRemindersCount?: number;
  drawerCount?: number;
  antiDistractionExceededCount?: number;
  antiDistractionEnabled?: boolean;
  onAction: (action: string, value?: unknown) => void;
  onToggleStartWithWindows: () => void;
  onToggleDiagnostics: () => void;
}

export const TraySimulator: React.FC<TraySimulatorProps> = ({
  scale,
  visible,
  houseVisible,
  startWithWindows,
  diagnosticsOpen,
  breakSnapshot,
  missedRemindersCount = 0,
  drawerCount = 0,
  antiDistractionExceededCount = 0,
  antiDistractionEnabled = true,
  onAction,
  onToggleStartWithWindows,
  onToggleDiagnostics,
}) => {
  const [trayMenuOpen, setTrayMenuOpen] = useState(false);
  const breakActive = breakSnapshot.active && breakSnapshot.phase !== 'idle';
  const isRunningPhase = breakSnapshot.phase === 'focus' || breakSnapshot.phase === 'break';
  const isFocusRestricted = breakSnapshot.active && breakSnapshot.phase === 'focus';

  return (
    <div className="fixed top-3 right-3 z-40 flex items-center gap-2">
      <button
        type="button"
        onClick={() => onAction('break-open')}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium shadow-sm border backdrop-blur-md cursor-pointer transition ${
          breakActive
            ? 'bg-amber-700 text-white border-amber-800'
            : 'bg-[#fffaf4]/90 hover:bg-white text-stone-800 border-amber-900/15'
        }`}
        title="Open Break Together focus & break companion"
      >
        <Clock className="w-3.5 h-3.5" />
        <span className="tabular-nums">
          {breakActive ? `Break Together · ${breakSnapshot.formattedTime}` : 'Break Together'}
        </span>
      </button>

      <button
        type="button"
        onClick={() => onAction('open-anti-distraction')}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium shadow-sm border backdrop-blur-md cursor-pointer transition ${
          antiDistractionExceededCount > 0 && antiDistractionEnabled
            ? 'bg-rose-50/95 hover:bg-white text-rose-900 border-rose-300'
            : 'bg-[#fffaf4]/90 hover:bg-white text-stone-800 border-amber-900/15'
        }`}
        title="Open Anti-Distraction Mode"
      >
        <ShieldCheck className="w-3.5 h-3.5 text-amber-700" />
        <span>Anti-Distraction</span>
        {antiDistractionExceededCount > 0 && antiDistractionEnabled && (
          <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-semibold tabular-nums">
            {antiDistractionExceededCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => onAction('open-reminders')}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium shadow-sm border bg-[#fffaf4]/90 hover:bg-white text-stone-800 border-amber-900/15 backdrop-blur-md cursor-pointer transition"
        title="Open Ponpon Reminders"
      >
        <Bell className="w-3.5 h-3.5 text-amber-700" />
        <span>Reminders</span>
        {missedRemindersCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-semibold tabular-nums">
            {missedRemindersCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => onAction('open-file-drawer')}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium shadow-sm border bg-[#fffaf4]/90 hover:bg-white text-stone-800 border-amber-900/15 backdrop-blur-md cursor-pointer transition"
        title="Open Ponpon File Drawer"
      >
        <FolderOpen className="w-3.5 h-3.5 text-sky-700" />
        <span>File Drawer</span>
        {drawerCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-amber-700 text-white text-[10px] font-semibold tabular-nums">
            {drawerCount}
          </span>
        )}
      </button>

      <button
        type="button"
        disabled={isFocusRestricted}
        onClick={() => {
          if (!isFocusRestricted) onAction('feed-seed');
        }}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium shadow-sm border border-amber-900/15 backdrop-blur-md transition ${
          isFocusRestricted
            ? 'bg-[#fffaf4]/60 text-stone-400 opacity-60 cursor-not-allowed'
            : 'bg-[#fffaf4]/90 hover:bg-white text-stone-800 cursor-pointer'
        }`}
        title={isFocusRestricted ? 'Disabled during Focus' : 'Spawn a sunflower seed near the house'}
      >
        <Cookie className="w-3.5 h-3.5 text-amber-600" />
        <span>Feed Seed</span>
      </button>

      <button
        type="button"
        onClick={onToggleDiagnostics}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium shadow-sm border backdrop-blur-md cursor-pointer transition ${
          diagnosticsOpen
            ? 'bg-amber-700 text-white border-amber-800'
            : 'bg-[#fffaf4]/90 hover:bg-white text-stone-800 border-amber-900/15'
        }`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
        <span>3D Angles & Lab</span>
      </button>

      <div className="relative">
        <button
          type="button"
          onClick={() => setTrayMenuOpen((v) => !v)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#242830]/90 hover:bg-[#2d323c] text-amber-100 text-xs font-medium shadow-md border border-white/10 backdrop-blur-md cursor-pointer transition"
          title="Simulated Windows System Tray"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
          <span>System Tray</span>
          <ChevronUp className={`w-3.5 h-3.5 transition-transform ${trayMenuOpen ? '' : 'rotate-180'}`} />
        </button>

        {trayMenuOpen && (
          <div className="absolute right-0 mt-2 w-60 rounded-xl bg-[#fffaf4]/95 backdrop-blur-lg shadow-2xl border border-amber-900/15 py-1.5 text-xs text-stone-800">
            <div className="px-3 py-1 text-[11px] font-semibold text-amber-900/60">
              Windows Tray Menu (Preview)
            </div>

            <button
              type="button"
              onClick={() => {
                onAction('break-open');
                setTrayMenuOpen(false);
              }}
              className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-amber-100/75 cursor-pointer font-medium"
            >
              <span className="flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-amber-700" /> Break Together
              </span>
              {breakActive && (
                <span className="text-[11px] font-mono tabular-nums text-amber-800">
                  {breakSnapshot.formattedTime}
                </span>
              )}
            </button>

            {breakActive && (
              <div className="mx-2 my-1 py-1 rounded-lg bg-amber-900/[0.04] border border-amber-900/10">
                <button
                  type="button"
                  onClick={() => {
                    onAction('break-show-timer');
                    setTrayMenuOpen(false);
                  }}
                  className="w-full px-2.5 py-1 flex items-center gap-2 hover:bg-amber-100/75 cursor-pointer text-[11px]"
                >
                  <Eye className="w-3 h-3 text-amber-700" /> Show Timer
                </button>
                {isRunningPhase && (
                  <button
                    type="button"
                    onClick={() => {
                      onAction(breakSnapshot.paused ? 'break-resume' : 'break-pause');
                      setTrayMenuOpen(false);
                    }}
                    className="w-full px-2.5 py-1 flex items-center gap-2 hover:bg-amber-100/75 cursor-pointer text-[11px]"
                  >
                    {breakSnapshot.paused ? (
                      <>
                        <Play className="w-3 h-3 text-emerald-600" /> Resume
                      </>
                    ) : (
                      <>
                        <Pause className="w-3 h-3 text-amber-700" /> Pause
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onAction('break-skip');
                    setTrayMenuOpen(false);
                  }}
                  className="w-full px-2.5 py-1 flex items-center gap-2 hover:bg-amber-100/75 cursor-pointer text-[11px]"
                >
                  <SkipForward className="w-3 h-3 text-stone-600" /> Skip Current Phase
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onAction('break-end');
                    setTrayMenuOpen(false);
                  }}
                  className="w-full px-2.5 py-1 flex items-center gap-2 hover:bg-red-50 text-red-700 cursor-pointer text-[11px]"
                >
                  <Square className="w-3 h-3" /> End Session
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onAction('break-open');
                    setTrayMenuOpen(false);
                  }}
                  className="w-full px-2.5 py-1 flex items-center gap-2 hover:bg-amber-100/75 cursor-pointer text-[11px]"
                >
                  <SlidersHorizontal className="w-3 h-3 text-stone-600" /> Settings
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                onAction('open-anti-distraction');
                setTrayMenuOpen(false);
              }}
              className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-amber-100/75 cursor-pointer font-medium"
            >
              <span className="flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-700" /> Anti-Distraction Mode
              </span>
              {antiDistractionExceededCount > 0 && antiDistractionEnabled && (
                <span className="px-1.5 rounded-full bg-rose-600 text-white text-[10px] font-semibold tabular-nums">
                  {antiDistractionExceededCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onAction('open-reminders');
                setTrayMenuOpen(false);
              }}
              className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-amber-100/75 cursor-pointer font-medium"
            >
              <span className="flex items-center gap-2">
                <Bell className="w-3.5 h-3.5 text-amber-700" /> Reminders
              </span>
              {missedRemindersCount > 0 && (
                <span className="px-1.5 rounded-full bg-rose-600 text-white text-[10px] font-semibold tabular-nums">
                  {missedRemindersCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onAction('open-file-drawer');
                setTrayMenuOpen(false);
              }}
              className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-amber-100/75 cursor-pointer font-medium"
            >
              <span className="flex items-center gap-2">
                <FolderOpen className="w-3.5 h-3.5 text-sky-700" /> File Drawer
              </span>
              {drawerCount > 0 && (
                <span className="px-1.5 rounded-full bg-amber-700 text-white text-[10px] font-semibold tabular-nums">
                  {drawerCount}
                </span>
              )}
            </button>

            <div className="my-1 border-t border-amber-900/10" />

            <button
              type="button"
              disabled={isFocusRestricted}
              title={isFocusRestricted ? 'Disabled during Focus' : undefined}
              onClick={() => {
                if (isFocusRestricted) return;
                onAction('feed-seed');
                setTrayMenuOpen(false);
              }}
              className={`w-full px-3 py-1.5 flex items-center gap-2 ${
                isFocusRestricted ? 'opacity-45 cursor-not-allowed text-stone-400' : 'hover:bg-amber-100/75 cursor-pointer'
              }`}
            >
              <Cookie className="w-3.5 h-3.5 text-amber-600" /> Feed Seed
            </button>
            <button
              type="button"
              onClick={() => {
                onAction('nap');
                setTrayMenuOpen(false);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-amber-100/75 cursor-pointer"
            >
              <Moon className="w-3.5 h-3.5 text-indigo-500" /> Nap
            </button>
            <button
              type="button"
              onClick={() => {
                onAction('wake');
                setTrayMenuOpen(false);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-amber-100/75 cursor-pointer"
            >
              <Sun className="w-3.5 h-3.5 text-amber-500" /> Wake
            </button>
            <button
              type="button"
              disabled={isFocusRestricted}
              title={isFocusRestricted ? 'Disabled during Focus' : undefined}
              onClick={() => {
                if (isFocusRestricted) return;
                onAction('zoomies');
                setTrayMenuOpen(false);
              }}
              className={`w-full px-3 py-1.5 flex items-center gap-2 ${
                isFocusRestricted ? 'opacity-45 cursor-not-allowed text-stone-400' : 'hover:bg-amber-100/75 cursor-pointer'
              }`}
            >
              <Zap className="w-3.5 h-3.5 text-orange-500" /> Zoomies
            </button>
            <button
              type="button"
              onClick={() => {
                onAction('hide-edge');
                setTrayMenuOpen(false);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-amber-100/75 cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5 text-stone-500" /> Hide at Edge
            </button>
            <button
              type="button"
              disabled={isFocusRestricted}
              title={isFocusRestricted ? 'Disabled during Focus' : undefined}
              onClick={() => {
                if (isFocusRestricted) return;
                onAction('play-ball');
                setTrayMenuOpen(false);
              }}
              className={`w-full px-3 py-1.5 flex items-center gap-2 ${
                isFocusRestricted ? 'opacity-45 cursor-not-allowed text-stone-400' : 'hover:bg-amber-100/75 cursor-pointer'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-rose-500" /> Play with Ball
            </button>

            <div className="my-1 border-t border-amber-900/10" />
            <div className="px-3 py-1 text-[11px] font-semibold text-amber-900/60">Resize</div>
            <div className="px-3 pb-1.5 grid grid-cols-4 gap-1">
              {PONPON_CONFIG.SCALE_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onAction('set-scale', opt)}
                  className={`py-1 rounded text-[11px] font-medium cursor-pointer ${
                    Math.abs(scale - opt) < 0.05
                      ? 'bg-amber-600 text-white'
                      : 'bg-amber-900/5 hover:bg-amber-900/15'
                  }`}
                >
                  {Math.round(opt * 100)}%
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                onAction('toggle-house');
                setTrayMenuOpen(false);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-amber-100/75 cursor-pointer"
            >
              <Home className="w-3.5 h-3.5 text-amber-700" /> {houseVisible ? 'Hide House' : 'Show House'}
            </button>
            <button
              type="button"
              onClick={() => {
                onAction('toggle-visibility');
                setTrayMenuOpen(false);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-amber-100/75 cursor-pointer"
            >
              {visible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {visible ? 'Hide Ponpon' : 'Show Ponpon'}
            </button>
            <button
              type="button"
              onClick={() => {
                onAction('restore-center');
                setTrayMenuOpen(false);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-amber-100/75 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-emerald-600" /> Restore to Center
            </button>

            <div className="my-1 border-t border-amber-900/10" />
            <label className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-amber-100/75 cursor-pointer">
              <span>Start with Windows</span>
              <input
                type="checkbox"
                checked={startWithWindows}
                onChange={onToggleStartWithWindows}
                className="accent-amber-600"
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
