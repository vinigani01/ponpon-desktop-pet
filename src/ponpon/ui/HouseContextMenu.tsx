import React from 'react';
import { Bell, Clock, Cookie, Eye, FolderOpen, Moon, RotateCcw, ShieldCheck, Sparkles } from 'lucide-react';
import { PONPON_CONFIG } from '../config';

interface HouseContextMenuProps {
  x: number;
  y: number;
  scale: number;
  houseVisible: boolean;
  ballActive: boolean;
  focusRestricted?: boolean;
  onAction: (action: string, value?: unknown) => void;
  onClose: () => void;
}

export const HouseContextMenu: React.FC<HouseContextMenuProps> = ({
  x,
  y,
  scale,
  houseVisible,
  ballActive,
  focusRestricted = false,
  onAction,
  onClose,
}) => {
  const safeX = Math.min(x, window.innerWidth - 220);
  const safeY = Math.min(y, window.innerHeight - 430);

  const items: Array<{ label: string; icon: React.ReactNode; action: string; value?: unknown; disabled?: boolean }> = [
    { label: 'Break Together', icon: <Clock className="w-4 h-4 text-amber-700" />, action: 'break-open' },
    { label: 'Anti-Distraction', icon: <ShieldCheck className="w-4 h-4 text-amber-700" />, action: 'open-anti-distraction' },
    { label: 'Reminders', icon: <Bell className="w-4 h-4 text-amber-700" />, action: 'open-reminders' },
    { label: 'File Drawer', icon: <FolderOpen className="w-4 h-4 text-sky-700" />, action: 'open-file-drawer' },
    { label: 'Feed Seed', icon: <Cookie className="w-4 h-4 text-amber-600" />, action: 'feed-seed', disabled: focusRestricted },
    { label: 'Nap', icon: <Moon className="w-4 h-4 text-indigo-500" />, action: 'nap' },
    ...(ballActive
      ? [{ label: 'Put Ball Away', icon: <Sparkles className="w-4 h-4 text-rose-500" />, action: 'dismiss-ball' }]
      : [{ label: 'Play with Ball', icon: <Sparkles className="w-4 h-4 text-rose-500" />, action: 'play-ball', disabled: focusRestricted }]),
    {
      label: houseVisible ? 'Hide Wooden House' : 'Show Wooden House',
      icon: <Eye className="w-4 h-4 text-amber-700" />,
      action: 'toggle-house',
    },
    { label: 'Restore to Center', icon: <RotateCcw className="w-4 h-4 text-emerald-600" />, action: 'restore-center' },
  ];

  return (
    <div
      className="fixed inset-0 z-50"
      onPointerDown={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="absolute w-52 rounded-xl bg-[#fffaf4]/95 backdrop-blur-md shadow-xl border border-amber-900/15 py-1.5 text-sm text-stone-800"
        style={{ left: Math.max(8, safeX), top: Math.max(8, safeY) }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-amber-900/60">
          Ponpon Menu
        </div>
        {items.map((item) => (
          <button
            key={item.action}
            type="button"
            disabled={item.disabled}
            title={item.disabled ? 'Unavailable during Focus' : undefined}
            onClick={() => {
              if (item.disabled) return;
              onAction(item.action, item.value);
              onClose();
            }}
            className={`w-full px-3 py-1.5 flex items-center gap-2.5 text-left transition-colors ${
              item.disabled
                ? 'opacity-45 cursor-not-allowed text-stone-500'
                : 'hover:bg-amber-100/75 cursor-pointer'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}

        <div className="my-1 border-t border-amber-900/10" />
        <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-amber-900/60">
          Scale
        </div>
        <div className="px-2 pb-1 grid grid-cols-4 gap-1">
          {PONPON_CONFIG.SCALE_OPTIONS.map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => {
                onAction('set-scale', opt);
                onClose();
              }}
              className={`py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                Math.abs(scale - opt) < 0.05
                  ? 'bg-amber-600 text-white'
                  : 'bg-amber-900/5 hover:bg-amber-900/15 text-stone-700'
              }`}
            >
              {Math.round(opt * 100)}%
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
