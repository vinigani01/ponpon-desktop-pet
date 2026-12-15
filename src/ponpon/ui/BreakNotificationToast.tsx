import React, { useEffect } from 'react';
import { Clock, X } from 'lucide-react';
import type { BreakNotificationRecord } from '../breakTogether/types';

interface BreakNotificationToastProps {
  notification: BreakNotificationRecord | null;
  onStartBreak: () => void;
  onStartFocus: () => void;
  onDismiss: () => void;
  onInteractiveHoverChange?: (hovering: boolean) => void;
}

export const BreakNotificationToast: React.FC<BreakNotificationToastProps> = ({
  notification,
  onStartBreak,
  onStartFocus,
  onDismiss,
  onInteractiveHoverChange,
}) => {
  useEffect(() => {
    if (!notification || notification.persistenceSec <= 0) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, notification.persistenceSec * 1000);
    return () => window.clearTimeout(timer);
  }, [notification, onDismiss]);

  useEffect(() => {
    if (!notification) {
      onInteractiveHoverChange?.(false);
    }
  }, [notification, onInteractiveHoverChange]);

  if (!notification) return null;

  return (
    <div
      data-ponpon-interactive="true"
      role="status"
      aria-live="polite"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseEnter={() => onInteractiveHoverChange?.(true)}
      onMouseLeave={() => onInteractiveHoverChange?.(false)}
      className="fixed bottom-5 right-5 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-[#fffaf4]/95 backdrop-blur-lg shadow-xl border border-amber-900/15 p-3.5 text-stone-800 transition-opacity duration-200"
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 w-7 h-7 rounded-xl bg-amber-600/15 border border-amber-700/20 flex items-center justify-center shrink-0">
          <Clock className="w-4 h-4 text-amber-700" />
        </span>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-xs font-semibold text-stone-900 leading-snug">{notification.title}</h3>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss notification"
              className="p-0.5 rounded text-stone-400 hover:text-stone-700 hover:bg-amber-900/10 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-stone-600">{notification.message}</p>

          <div className="pt-1.5 flex items-center gap-2">
            {notification.kind === 'focus_complete' && (
              <button
                type="button"
                onClick={onStartBreak}
                className="px-3 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap"
              >
                Start Break
              </button>
            )}
            {notification.kind === 'break_complete' && (
              <button
                type="button"
                onClick={onStartFocus}
                className="px-3 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap"
              >
                Start Focus
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              className="px-2.5 py-1 rounded-lg bg-amber-900/5 hover:bg-amber-900/10 text-stone-700 text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
