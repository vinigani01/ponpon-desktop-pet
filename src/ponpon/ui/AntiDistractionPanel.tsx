import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Globe,
  Link2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { formatAllowanceLabel, formatDurationClock } from '../antiDistraction/dialogue';
import { parseDomainInput } from '../antiDistraction/domain';
import { validateAllowanceInputs } from '../antiDistraction/tracker';
import type {
  AntiDistractionActionResult,
  AntiDistractionSettings,
  AntiDistractionSnapshot,
  ExtensionPairingStartResult,
  SiteAllowanceRule,
  SubdomainMode,
} from '../antiDistraction/types';

interface AntiDistractionPanelProps {
  open: boolean;
  snapshot: AntiDistractionSnapshot;
  isElectron: boolean;
  onClose: () => void;
  onAddSite: (input: {
    domain: string;
    hours: number;
    minutes: number;
    subdomainMode: SubdomainMode;
  }) => Promise<AntiDistractionActionResult> | AntiDistractionActionResult;
  onUpdateSite: (input: {
    id: string;
    hours?: number;
    minutes?: number;
    subdomainMode?: SubdomainMode;
    enabled?: boolean;
  }) => Promise<AntiDistractionActionResult> | AntiDistractionActionResult;
  onRemoveSite: (id: string) => Promise<AntiDistractionActionResult> | AntiDistractionActionResult;
  onUpdateSettings: (
    partial: Partial<AntiDistractionSettings>
  ) => Promise<AntiDistractionActionResult> | AntiDistractionActionResult;
  onResetUsage: (domain?: string) => Promise<void> | void;
  onDeleteHistory: () => Promise<void> | void;
  onStartPairing: () => Promise<ExtensionPairingStartResult>;
  onUnpairExtension: () => Promise<void> | void;
  onSimulatePreviewWarning?: (domain: string) => void;
  onInteractiveHoverChange?: (hovering: boolean) => void;
}

const CONNECTION_META: Record<
  AntiDistractionSnapshot['extensionStatus']['connectionState'],
  { label: string; badgeClass: string; helpText: string }
> = {
  connected: {
    label: 'Connected',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    helpText: 'Receiving live foreground domain status over localhost.',
  },
  waiting_for_connection: {
    label: 'Waiting for connection',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-300',
    helpText: 'Open Chrome or Edge with the Ponpon Companion extension installed.',
  },
  disconnected: {
    label: 'Disconnected',
    badgeClass: 'bg-stone-200 text-stone-700 border-stone-300',
    helpText: 'Browser extension heartbeat stopped. Reopen your browser or check extension status.',
  },
  not_installed: {
    label: 'Not installed / Not paired',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
    helpText: 'Load browser-extension/ in Chrome or Edge, then pair once using a pairing code.',
  },
  permission_issue: {
    label: 'Permission issue',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
    helpText: 'The browser withheld active tab info. Check extension tab permissions.',
  },
  unsupported_browser: {
    label: 'Unsupported browser',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
    helpText: 'Use Google Chrome or Microsoft Edge with the companion MV3 extension.',
  },
};

export const AntiDistractionPanel: React.FC<AntiDistractionPanelProps> = ({
  open,
  snapshot,
  isElectron,
  onClose,
  onAddSite,
  onUpdateSite,
  onRemoveSite,
  onUpdateSettings,
  onResetUsage,
  onDeleteHistory,
  onStartPairing,
  onUnpairExtension,
  onSimulatePreviewWarning,
  onInteractiveHoverChange,
}) => {
  const [domainInput, setDomainInput] = useState('');
  const [hoursInput, setHoursInput] = useState('0');
  const [minutesInput, setMinutesInput] = useState('15');
  const [subdomainMode, setSubdomainMode] = useState<SubdomainMode>('registrable');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editHours, setEditHours] = useState('0');
  const [editMinutes, setEditMinutes] = useState('15');

  const [pairingInfo, setPairingInfo] = useState<ExtensionPairingStartResult | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [setupExpanded, setSetupExpanded] = useState(false);

  useEffect(() => {
    onInteractiveHoverChange?.(open);
    return () => {
      if (open) onInteractiveHoverChange?.(false);
    };
  }, [open, onInteractiveHoverChange]);

  useEffect(() => {
    if (!open) {
      setFormError(null);
      setEditingId(null);
      setCopiedCode(false);
    }
  }, [open]);

  if (!open) return null;

  const connMeta = CONNECTION_META[snapshot.extensionStatus.connectionState];
  const parsedPreview = parseDomainInput(domainInput);
  const normalizedPreview = parsedPreview.valid
    ? subdomainMode === 'exact'
      ? parsedPreview.exactHost
      : parsedPreview.registrableDomain
    : null;

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    if (!parsedPreview.valid) {
      setFormError('Enter a valid website domain like youtube.com or reddit.com.');
      return;
    }
    const hrs = Number(hoursInput === '' ? 0 : hoursInput);
    const mins = Number(minutesInput === '' ? 0 : minutesInput);
    const allowanceCheck = validateAllowanceInputs(hrs, mins);
    if (!allowanceCheck.ok) {
      setFormError(allowanceCheck.error || 'Invalid daily limit.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await onAddSite({
        domain: domainInput.trim(),
        hours: hrs,
        minutes: mins,
        subdomainMode,
      });
      if (!res.ok) {
        setFormError(res.error || 'Could not add website.');
        return;
      }
      setDomainInput('');
      setHoursInput('0');
      setMinutesInput('15');
    } finally {
      setSubmitting(false);
    }
  };

  const beginEditRule = (rule: SiteAllowanceRule) => {
    setEditingId(rule.id);
    setEditHours(String(Math.floor(rule.dailyLimitSeconds / 3600)));
    setEditMinutes(String(Math.floor((rule.dailyLimitSeconds % 3600) / 60)));
  };

  const saveEditRule = async (ruleId: string) => {
    const hrs = Number(editHours === '' ? 0 : editHours);
    const mins = Number(editMinutes === '' ? 0 : editMinutes);
    const check = validateAllowanceInputs(hrs, mins);
    if (!check.ok) {
      setFormError(check.error || 'Invalid time allowance.');
      return;
    }
    setFormError(null);
    const res = await onUpdateSite({ id: ruleId, hours: hrs, minutes: mins });
    if (!res.ok) {
      setFormError(res.error || 'Could not update website.');
      return;
    }
    setEditingId(null);
  };

  const handleGeneratePairing = async () => {
    const res = await onStartPairing();
    setPairingInfo(res);
    setSetupExpanded(true);
    setCopiedCode(false);
  };

  const handleCopyPairingCode = async () => {
    if (!pairingInfo?.pairingCode) return;
    try {
      await navigator.clipboard.writeText(pairingInfo.pairingCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const nextResetLabel = new Date(snapshot.nextResetAtMs).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <div
      data-ponpon-interactive="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/30 p-4"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Anti-Distraction Mode"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#fffaf4] text-stone-800 border border-amber-900/15 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-amber-900/10 bg-[#fbf2e3] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-700 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-stone-900 truncate">Anti-Distraction Mode</h2>
              <p className="text-[11px] text-stone-600 truncate">
                Daily website allowances with gentle Ponpon ball-kick reminders
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onUpdateSettings({ enabled: !snapshot.settings.enabled })}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border cursor-pointer transition ${
                snapshot.settings.enabled
                  ? 'bg-emerald-700 text-white border-emerald-800 hover:bg-emerald-800'
                  : 'bg-stone-200 text-stone-700 border-stone-300 hover:bg-stone-300'
              }`}
            >
              {snapshot.settings.enabled ? (
                <>
                  <Pause className="w-3.5 h-3.5" /> Enabled
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" /> Paused
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Anti-Distraction panel"
              className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-amber-900/10 cursor-pointer transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Web Preview Notice */}
          {!isElectron && (
            <div className="rounded-xl bg-amber-50 border border-amber-300/80 p-3 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Browser Preview Mode</p>
                  <p className="text-[11px] text-amber-900/80 mt-0.5">
                    Live foreground website detection runs in the Windows Electron app with the companion browser extension. Configure sites below or preview Ponpon&apos;s ball-kick nudge directly.
                  </p>
                </div>
              </div>
              {onSimulatePreviewWarning && (
                <button
                  type="button"
                  onClick={() =>
                    onSimulatePreviewWarning(snapshot.rules[0]?.domain || 'youtube.com')
                  }
                  className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold text-[11px] flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Preview Warning
                </button>
              )}
            </div>
          )}

          {/* Extension Connection & Pairing Card */}
          <div className="rounded-xl border border-amber-900/15 bg-white/80 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-amber-700" />
                <span className="text-xs font-bold text-stone-900">Browser Extension Bridge</span>
                <span
                  className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${connMeta.badgeClass}`}
                >
                  {isElectron ? connMeta.label : 'Preview Only (Disconnected)'}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {isElectron && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleGeneratePairing()}
                      className="px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      {snapshot.extensionStatus.paired ? 'New Pairing Code' : 'Pair Extension'}
                    </button>
                    {snapshot.extensionStatus.paired && (
                      <button
                        type="button"
                        onClick={() => {
                          setPairingInfo(null);
                          void onUnpairExtension();
                        }}
                        className="px-2.5 py-1 rounded-lg border border-stone-300 hover:bg-stone-100 text-stone-700 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                        title="Disconnect and revoke current extension token"
                      >
                        <Unlink className="w-3 h-3" /> Unpair
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setSetupExpanded((v) => !v)}
                  className="px-2.5 py-1 rounded-lg border border-amber-900/15 hover:bg-amber-50 text-stone-700 text-[11px] font-medium cursor-pointer"
                >
                  {setupExpanded ? 'Hide Guide' : 'Install Guide'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600">
              <span>
                {snapshot.extensionStatus.connectionState === 'connected' && snapshot.extensionStatus.browserName
                  ? `${snapshot.extensionStatus.browserName} · Localhost 127.0.0.1:${snapshot.extensionStatus.bridgePort ?? '—'}`
                  : connMeta.helpText}
              </span>
              {snapshot.extensionStatus.connectionState === 'connected' && (
                <span className="font-mono text-stone-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-900/10">
                  Active:{' '}
                  {snapshot.activePresence.browserFocused
                    ? snapshot.activePresence.matchedRuleDomain ||
                      snapshot.activePresence.registrableDomain ||
                      'Non-tracked / internal page'
                    : 'Browser unfocused'}
                </span>
              )}
            </div>

            {pairingInfo && pairingInfo.ok && pairingInfo.pairingCode && (
              <div className="rounded-lg bg-amber-50 border border-amber-300 p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold text-amber-950">
                    One-time pairing code (valid 90 seconds):
                  </p>
                  <p className="text-base font-mono font-bold tracking-widest text-amber-800 mt-0.5 select-all">
                    {pairingInfo.pairingCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyPairingCode()}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCode ? 'Copied' : 'Copy Code'}
                </button>
              </div>
            )}

            {setupExpanded && (
              <div className="rounded-lg bg-[#fdf8ef] border border-amber-900/10 p-3 text-[11px] text-stone-700 space-y-1.5">
                <p className="font-semibold text-stone-900">Install Companion Extension (Chrome / Edge)</p>
                <ol className="list-decimal list-inside space-y-1">
                  <li>
                    Open <code className="px-1 py-0.5 rounded bg-amber-900/10">chrome://extensions</code> (or{' '}
                    <code className="px-1 py-0.5 rounded bg-amber-900/10">edge://extensions</code>) and enable{' '}
                    <strong>Developer mode</strong>.
                  </li>
                  <li>
                    Click <strong>Load unpacked</strong> and select the{' '}
                    <code className="px-1 py-0.5 rounded bg-amber-900/10">browser-extension/</code> folder inside Ponpon.
                  </li>
                  <li>
                    Click <strong>Pair Extension</strong> above, open the extension toolbar popup, and enter the one-time pairing code.
                  </li>
                </ol>
              </div>
            )}
          </div>

          {/* Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-white/85 border border-amber-900/12 p-2.5">
              <div className="text-[11px] text-stone-500 font-medium">Monitored Sites</div>
              <div className="text-lg font-bold tabular-nums text-stone-900 mt-0.5">
                {snapshot.summary.monitoredCount}
              </div>
            </div>
            <div className="rounded-xl bg-white/85 border border-amber-900/12 p-2.5">
              <div className="text-[11px] text-stone-500 font-medium">Tracked Today</div>
              <div className="text-lg font-bold tabular-nums text-stone-900 mt-0.5">
                {formatDurationClock(snapshot.summary.totalTrackedTodayMs)}
              </div>
            </div>
            <div className="rounded-xl bg-white/85 border border-amber-900/12 p-2.5">
              <div className="text-[11px] text-stone-500 font-medium">Limits Reached</div>
              <div className="text-lg font-bold tabular-nums text-amber-800 mt-0.5">
                {snapshot.summary.exceededCount}
              </div>
            </div>
            <div className="rounded-xl bg-white/85 border border-amber-900/12 p-2.5">
              <div className="text-[11px] text-stone-500 font-medium">Ball Nudges</div>
              <div className="text-lg font-bold tabular-nums text-stone-900 mt-0.5">
                {snapshot.summary.interventionsToday}
              </div>
            </div>
          </div>

          {/* Add Monitored Website Form */}
          <form
            onSubmit={(e) => void handleAddSubmit(e)}
            className="rounded-xl border border-amber-900/15 bg-white/85 p-3.5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-stone-900">Add Website Allowance</span>
              {normalizedPreview && (
                <span className="text-[11px] text-stone-500">
                  Tracks: <code className="font-mono text-stone-800">{normalizedPreview}</code>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                  Website domain
                </label>
                <input
                  type="text"
                  value={domainInput}
                  onChange={(e) => {
                    setDomainInput(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="youtube.com or reddit.com"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-amber-900/20 bg-white text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">Hours</label>
                <input
                  type="number"
                  min={0}
                  max={24}
                  value={hoursInput}
                  onChange={(e) => setHoursInput(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-amber-900/20 bg-white text-xs tabular-nums text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">Minutes</label>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={minutesInput}
                  onChange={(e) => setMinutesInput(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-amber-900/20 bg-white text-xs tabular-nums text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-600"
                />
              </div>

              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-1.5 px-3 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Site
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600">
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="subdomainMode"
                    checked={subdomainMode === 'registrable'}
                    onChange={() => setSubdomainMode('registrable')}
                    className="accent-amber-700"
                  />
                  <span>Group subdomains (e.g. m.youtube.com → youtube.com)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="subdomainMode"
                    checked={subdomainMode === 'exact'}
                    onChange={() => setSubdomainMode('exact')}
                    className="accent-amber-700"
                  />
                  <span>Exact host only</span>
                </label>
              </div>
              <span className="text-stone-500">0h 0m triggers immediately on visit</span>
            </div>

            {formError && (
              <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1.5 rounded-lg">
                {formError}
              </p>
            )}
          </form>

          {/* Monitored Websites List */}
          <div className="rounded-xl border border-amber-900/15 bg-white/85 overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-amber-900/10 flex items-center justify-between gap-2 bg-[#fdf6ea]">
              <span className="text-xs font-bold text-stone-900">
                Daily Site Limits ({snapshot.dateKey})
              </span>
              {snapshot.rules.length > 0 && (
                <button
                  type="button"
                  onClick={() => void onResetUsage()}
                  className="text-[11px] font-semibold text-amber-800 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Reset today&apos;s usage
                </button>
              )}
            </div>

            {snapshot.rules.length === 0 ? (
              <div className="p-6 text-center text-xs text-stone-500 space-y-1">
                <Globe className="w-6 h-6 text-amber-700/50 mx-auto" />
                <p className="font-medium text-stone-700">No websites monitored yet</p>
                <p>Add sites like youtube.com, reddit.com, or x.com above to start tracking daily goals.</p>
              </div>
            ) : (
              <ul className="divide-y divide-amber-900/10">
                {snapshot.rules.map((rule) => {
                  const usage = snapshot.usageByDomain[rule.domain];
                  const elapsedMs = usage?.elapsedMs ?? 0;
                  const limitMs = rule.dailyLimitSeconds * 1000;
                  const ratio = limitMs > 0 ? Math.min(1, elapsedMs / limitMs) : elapsedMs > 0 ? 1 : 0;
                  const isExceeded = rule.enabled && elapsedMs >= limitMs;
                  const isCurrentlyActive =
                    snapshot.extensionStatus.connectionState === 'connected' &&
                    snapshot.activePresence.browserFocused &&
                    snapshot.activePresence.matchedRuleDomain === rule.domain;

                  return (
                    <li key={rule.id} className="p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-stone-900 font-mono">
                              {rule.domain}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 border border-stone-200">
                              {rule.subdomainMode === 'exact' ? 'exact host' : '+ subdomains'}
                            </span>
                            {isCurrentlyActive && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">
                                Browsing now
                              </span>
                            )}
                            {isExceeded && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold">
                                Limit reached
                              </span>
                            )}
                            {!rule.enabled && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-500">
                                Paused
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {editingId === rule.id ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={24}
                                value={editHours}
                                onChange={(e) => setEditHours(e.target.value)}
                                className="w-12 px-1.5 py-0.5 rounded border border-amber-900/25 text-xs tabular-nums"
                                aria-label="Edit hours"
                              />
                              <span className="text-[11px] text-stone-500">h</span>
                              <input
                                type="number"
                                min={0}
                                max={59}
                                value={editMinutes}
                                onChange={(e) => setEditMinutes(e.target.value)}
                                className="w-12 px-1.5 py-0.5 rounded border border-amber-900/25 text-xs tabular-nums"
                                aria-label="Edit minutes"
                              />
                              <span className="text-[11px] text-stone-500">m</span>
                              <button
                                type="button"
                                onClick={() => void saveEditRule(rule.id)}
                                className="px-2 py-0.5 rounded bg-amber-700 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="px-1.5 py-0.5 rounded text-[11px] text-stone-600 hover:bg-stone-100 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => beginEditRule(rule)}
                              className="px-2 py-0.5 rounded border border-amber-900/15 hover:bg-amber-50 text-[11px] font-medium text-stone-700 cursor-pointer"
                            >
                              Limit: {formatAllowanceLabel(rule.dailyLimitSeconds)}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              void onUpdateSite({ id: rule.id, enabled: !rule.enabled })
                            }
                            className="px-2 py-0.5 rounded border border-amber-900/15 hover:bg-amber-50 text-[11px] text-stone-700 cursor-pointer"
                          >
                            {rule.enabled ? 'Pause' : 'Resume'}
                          </button>

                          <button
                            type="button"
                            onClick={() => void onResetUsage(rule.domain)}
                            title={`Reset today's usage for ${rule.domain}`}
                            className="p-1 rounded text-stone-500 hover:text-amber-800 hover:bg-amber-50 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => void onRemoveSite(rule.id)}
                            title={`Remove ${rule.domain}`}
                            className="p-1 rounded text-stone-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="flex-1 h-2 rounded-full bg-amber-900/10 overflow-hidden">
                          <div
                            className={`h-full transition-all duration-300 ${
                              isExceeded ? 'bg-rose-600' : 'bg-amber-600'
                            }`}
                            style={{ width: `${Math.round(ratio * 100)}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-stone-700 whitespace-nowrap">
                          {formatDurationClock(elapsedMs)} / {formatAllowanceLabel(rule.dailyLimitSeconds)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Behavior & Reset Settings */}
          <div className="rounded-xl border border-amber-900/15 bg-white/85 p-3.5 space-y-3">
            <h3 className="text-xs font-bold text-stone-900">Intervention & Reset Behavior</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                  Warning frequency
                </label>
                <select
                  value={snapshot.settings.interventionFrequency}
                  onChange={(e) =>
                    void onUpdateSettings({
                      interventionFrequency:
                        e.target.value === 'periodic' ? 'periodic' : 'once_per_day',
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-amber-900/20 bg-white text-xs text-stone-900"
                >
                  <option value="once_per_day">Once per day when limit is hit</option>
                  <option value="periodic">Repeat periodically while still browsing</option>
                </select>
              </div>

              {snapshot.settings.interventionFrequency === 'periodic' ? (
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                    Reminder cooldown (minutes)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={snapshot.settings.cooldownMinutes}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 1 && v <= 180) {
                        void onUpdateSettings({ cooldownMinutes: Math.round(v) });
                      }
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-amber-900/20 bg-white text-xs tabular-nums text-stone-900"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                    Daily reset time
                  </label>
                  <select
                    value={snapshot.settings.dailyResetHour}
                    onChange={(e) =>
                      void onUpdateSettings({ dailyResetHour: Number(e.target.value) })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-amber-900/20 bg-white text-xs text-stone-900"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, '0')}:00 local time
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {snapshot.settings.interventionFrequency === 'periodic' && (
              <div className="max-w-xs">
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                  Daily reset time
                </label>
                <select
                  value={snapshot.settings.dailyResetHour}
                  onChange={(e) =>
                    void onUpdateSettings({ dailyResetHour: Number(e.target.value) })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-amber-900/20 bg-white text-xs text-stone-900"
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, '0')}:00 local time
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="pt-2 border-t border-amber-900/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600">
              <span>Next automatic daily reset around {nextResetLabel}.</span>
              <button
                type="button"
                onClick={() => void onDeleteHistory()}
                className="text-rose-700 hover:underline font-semibold cursor-pointer"
              >
                Delete Usage History
              </button>
            </div>
          </div>

          {/* Transparent Privacy Disclosure */}
          <div className="rounded-xl bg-[#f7efe0] border border-amber-900/12 p-3 text-[11px] text-stone-700 leading-relaxed">
            <strong className="text-stone-900">Privacy &amp; Data Scope:</strong> Ponpon only records daily accumulated seconds per website domain (for example <code className="font-mono">youtube.com</code>). Full URLs, search queries, page titles, screenshots, and browsing history are never logged or transmitted outside your device. Ponpon nudges softly and never blocks pages or closes your browser tabs.
          </div>
        </div>
      </div>
    </div>
  );
};
