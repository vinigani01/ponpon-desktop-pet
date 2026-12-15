import React, { useEffect, useState } from 'react';
import { Bell, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  EARLY_REMINDER_OPTIONS,
  type CreateReminderInput,
  type EarlyReminderMinutes,
  type ReminderActionResult,
  type ReminderItem,
  type RemindersStateSnapshot,
  type UpdateReminderInput,
} from '../reminders/types';
import {
  formatReminderDisplayDateTime,
  getDefaultReminderDateTime,
  MAX_REMINDER_TITLE_LEN,
  validateReminderInput,
} from '../reminders/validation';

interface RemindersPanelProps {
  open: boolean;
  snapshot: RemindersStateSnapshot;
  isElectron: boolean;
  onClose: () => void;
  onCreateReminder: (input: CreateReminderInput) => Promise<ReminderActionResult> | ReminderActionResult;
  onUpdateReminder: (input: UpdateReminderInput) => Promise<ReminderActionResult> | ReminderActionResult;
  onDeleteReminder: (id: string) => Promise<ReminderActionResult> | ReminderActionResult;
  onToggleDesktopNotifications: (enabled: boolean) => Promise<void> | void;
  onInteractiveHoverChange?: (hovering: boolean) => void;
}

export const RemindersPanel: React.FC<RemindersPanelProps> = ({
  open,
  snapshot,
  isElectron,
  onClose,
  onCreateReminder,
  onUpdateReminder,
  onDeleteReminder,
  onToggleDesktopNotifications,
  onInteractiveHoverChange,
}) => {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [dateStr, setDateStr] = useState('');
  const [timeStr, setTimeStr] = useState('');
  const [earlyMinutes, setEarlyMinutes] = useState<EarlyReminderMinutes>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    onInteractiveHoverChange?.(open);
    return () => {
      if (open) onInteractiveHoverChange?.(false);
    };
  }, [open, onInteractiveHoverChange]);

  useEffect(() => {
    if (!open) {
      setFormOpen(false);
      setEditingId(null);
      setErrorMsg(null);
    }
  }, [open]);

  if (!open) return null;

  const openNewForm = () => {
    const defaults = getDefaultReminderDateTime(Date.now(), 10);
    setEditingId(null);
    setTitle('');
    setDateStr(defaults.dateStr);
    setTimeStr(defaults.timeStr);
    setEarlyMinutes(0);
    setErrorMsg(null);
    setFormOpen(true);
  };

  const openEditForm = (item: ReminderItem) => {
    setEditingId(item.id);
    setTitle(item.title);
    setDateStr(item.dateStr);
    setTimeStr(item.timeStr);
    setEarlyMinutes(item.earlyReminderMinutes);
    setErrorMsg(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const payload: CreateReminderInput = {
      title,
      dateStr,
      timeStr,
      earlyReminderMinutes: earlyMinutes,
    };

    const clientCheck = validateReminderInput(payload, Date.now());
    if (!clientCheck.ok) {
      setErrorMsg(clientCheck.error);
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const result = editingId
        ? await onUpdateReminder({ ...payload, id: editingId })
        : await onCreateReminder(payload);

      if (!result.ok) {
        setErrorMsg(result.error || 'Could not save reminder.');
        return;
      }
      closeForm();
    } catch {
      setErrorMsg('Could not save reminder.');
    } finally {
      setSubmitting(false);
    }
  };

  const sortedReminders = [...snapshot.reminders].sort(
    (a, b) => a.scheduledAtMs - b.scheduledAtMs || a.createdAtMs - b.createdAtMs
  );

  const notificationsSupported = snapshot.desktopNotificationsSupported;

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
        aria-label="Ponpon Reminders"
        className="w-full max-w-md rounded-2xl bg-[#fbf4e7]/96 backdrop-blur-xl shadow-2xl border border-[#5a4534]/30 text-[#34261c] overflow-hidden"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#5a4534]/15 flex items-center justify-between bg-[#f6ebd7]/70">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-[#e9d3b0]/75 border border-[#5a4534]/20 flex items-center justify-center">
              <Bell className="w-3.5 h-3.5 text-[#7a4b25]" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-[#2d2118] leading-tight">Reminders</h2>
              <p className="text-[11px] text-[#6e5948] leading-tight">Silent gentle notes from Ponpon</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Reminders"
            className="p-1.5 rounded-lg text-[#6e5948] hover:text-[#2d2118] hover:bg-[#5a4534]/10 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {/* Top Action Bar & Desktop Notification Toggle */}
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => (formOpen && !editingId ? closeForm() : openNewForm())}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#efd3a7] hover:bg-[#e8c690] border border-[#5a4534]/30 text-[#332419] text-xs font-semibold shadow-xs cursor-pointer transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ New reminder</span>
            </button>

            <label
              className="flex items-center gap-2 text-xs text-[#4b3a2c] cursor-pointer select-none"
              title={
                notificationsSupported
                  ? 'Show silent Windows desktop notifications alongside Ponpon speech bubbles'
                  : isElectron
                  ? 'Native desktop notifications are not supported on this OS session'
                  : 'Native Windows notifications are available when running the Electron desktop app'
              }
            >
              <span>Desktop notifications</span>
              <input
                type="checkbox"
                checked={snapshot.settings.desktopNotificationsEnabled}
                onChange={(e) => void onToggleDesktopNotifications(e.target.checked)}
                className="accent-[#b26a34] w-4 h-4 cursor-pointer"
              />
            </label>
          </div>

          {snapshot.settings.desktopNotificationsEnabled && !notificationsSupported && (
            <div className="px-3 py-2 rounded-xl bg-[#f4e5cd]/70 border border-[#5a4534]/15 text-[11px] text-[#6b523e] leading-relaxed">
              {isElectron
                ? 'Windows notifications are currently unavailable in this session; Ponpon will still show speech bubbles.'
                : 'Preference saved. Silent Windows notifications trigger in the desktop app; preview shows Ponpon speech bubbles.'}
            </div>
          )}

          {/* Create / Edit Form */}
          {formOpen && (
            <form
              onSubmit={handleSubmit}
              noValidate
              className="p-3.5 rounded-xl bg-[#fffaf1] border border-[#5a4534]/25 shadow-xs space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#3a2a1e]">
                  {editingId ? 'Edit reminder' : 'New reminder'}
                </span>
                <span className="text-[11px] text-[#7c6756] tabular-nums">
                  {title.trim().length}/{MAX_REMINDER_TITLE_LEN}
                </span>
              </div>

              <div className="space-y-1">
                <label htmlFor="rem-title" className="block text-[11px] font-medium text-[#5c4838]">
                  Message
                </label>
                <textarea
                  id="rem-title"
                  rows={2}
                  maxLength={MAX_REMINDER_TITLE_LEN}
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="Drink water, stretch shoulders, call Mom..."
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#5a4534]/20 text-xs text-[#2d2118] placeholder:text-[#a29080] resize-none focus:outline-none focus:ring-2 focus:ring-[#c07a42]/40"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label htmlFor="rem-date" className="block text-[11px] font-medium text-[#5c4838]">
                    Date
                  </label>
                  <input
                    id="rem-date"
                    type="date"
                    value={dateStr}
                    onChange={(e) => {
                      setDateStr(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#5a4534]/20 text-xs text-[#2d2118] focus:outline-none focus:ring-2 focus:ring-[#c07a42]/40"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="rem-time" className="block text-[11px] font-medium text-[#5c4838]">
                    Time
                  </label>
                  <input
                    id="rem-time"
                    type="time"
                    value={timeStr}
                    onChange={(e) => {
                      setTimeStr(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#5a4534]/20 text-xs text-[#2d2118] focus:outline-none focus:ring-2 focus:ring-[#c07a42]/40"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label htmlFor="rem-early" className="text-[11px] font-medium text-[#5c4838]">
                  Early heads-up
                </label>
                <select
                  id="rem-early"
                  value={earlyMinutes}
                  onChange={(e) => setEarlyMinutes(Number(e.target.value) as EarlyReminderMinutes)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-[#5a4534]/20 text-xs text-[#2d2118] focus:outline-none focus:ring-2 focus:ring-[#c07a42]/40"
                >
                  {EARLY_REMINDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="px-2.5 py-1.5 rounded-lg bg-[#fbe7e3] border border-[#b94a3c]/30 text-[11px] text-[#8d3328]"
                >
                  {errorMsg}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeForm}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#5e4b3c] hover:bg-[#5a4534]/10 cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-3.5 py-1.5 rounded-lg bg-[#b96d38] hover:bg-[#a65f2e] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  {submitting ? 'Saving...' : editingId ? 'Update reminder' : 'Save reminder'}
                </button>
              </div>
            </form>
          )}

          {/* Existing Reminders List */}
          {sortedReminders.length === 0 ? (
            <div className="py-7 px-4 rounded-xl bg-[#fffaf1]/80 border border-dashed border-[#5a4534]/20 text-center space-y-1">
              <p className="text-xs font-medium text-[#4a392c]">No reminders scheduled</p>
              <p className="text-[11px] text-[#7a6655]">
                Tap <span className="font-semibold">+ New reminder</span> and Ponpon will pop up a quiet note on time.
              </p>
            </div>
          ) : (
            <ul className="space-y-2" aria-label="Scheduled reminders">
              {sortedReminders.map((r) => {
                const isMissed = r.missed && !r.missedAcknowledged;
                const isDone = r.delivered && !isMissed;
                return (
                  <li
                    key={r.id}
                    className={`px-3.5 py-2.5 rounded-xl border transition-colors flex items-start gap-2.5 ${
                      isDone
                        ? 'bg-[#f6ede0]/70 border-[#5a4534]/12 opacity-75'
                        : 'bg-[#fffaf2] border-[#5a4534]/20'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs font-medium text-[#2f2219] break-words leading-snug">{r.title}</p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6d5948]">
                        <span>{formatReminderDisplayDateTime(r.scheduledAtMs)}</span>
                        {r.earlyReminderMinutes > 0 && !r.delivered && (
                          <span className="px-1.5 py-0.5 rounded-md bg-[#eee2ce] text-[#684b31] text-[10px] font-medium">
                            {r.earlyReminderMinutes}m early
                          </span>
                        )}
                        {isMissed && (
                          <span className="px-1.5 py-0.5 rounded-md bg-[#f5dad4] text-[#8a3a2d] text-[10px] font-semibold">
                            Missed
                          </span>
                        )}
                        {isDone && (
                          <span className="px-1.5 py-0.5 rounded-md bg-[#dfe8d6] text-[#425c35] text-[10px] font-medium">
                            Shown
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 pt-0.5">
                      {!r.delivered && (
                        <button
                          type="button"
                          onClick={() => openEditForm(r)}
                          aria-label={`Edit reminder: ${r.title}`}
                          title="Edit reminder"
                          className="p-1.5 rounded-lg text-[#6e5948] hover:text-[#2d2118] hover:bg-[#5a4534]/10 cursor-pointer transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void onDeleteReminder(r.id)}
                        aria-label={`Delete reminder: ${r.title}`}
                        title="Delete reminder"
                        className="p-1.5 rounded-lg text-[#7d5a4c] hover:text-[#9c3224] hover:bg-[#b94a3c]/10 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
