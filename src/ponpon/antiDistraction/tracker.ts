import { formatAllowanceLabel, WarningDialoguePicker } from './dialogue';
import { matchSiteRule, normalizeRuleDomain, parseDomainInput } from './domain';
import type {
  ActiveTabPresence,
  AntiDistractionActionResult,
  AntiDistractionSettings,
  AntiDistractionSnapshot,
  AntiDistractionWarningBubble,
  ExtensionConnectionState,
  ExtensionStatusInfo,
  InterventionFrequency,
  PendingAntiDistractionIntervention,
  SiteAllowanceRule,
  SiteDailyUsage,
  SubdomainMode,
} from './types';

export const HEARTBEAT_STALE_MS = 12_000;
export const MAX_TICK_STEP_MS = 5_000;
export const PENDING_EXPIRY_MS = 90_000;
export const MAX_PENDING_INTERVENTIONS = 3;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function isValidTimezone(tz: string): boolean {
  if (tz === 'local') return true;
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export function computeLogicalDateKey(
  wallNowMs: number,
  dailyResetHour = 0,
  timezone = 'local'
): string {
  const safeResetHour = clamp(Math.floor(Number(dailyResetHour) || 0), 0, 23);
  const shiftedMs = wallNowMs - safeResetHour * 3600_000;
  const shiftedDate = new Date(shiftedMs);

  if (timezone && timezone !== 'local' && isValidTimezone(timezone)) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(shiftedDate);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  }

  const y = shiftedDate.getFullYear();
  const m = String(shiftedDate.getMonth() + 1).padStart(2, '0');
  const d = String(shiftedDate.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeNextResetAtMs(wallNowMs: number, dailyResetHour = 0): number {
  const safeResetHour = clamp(Math.floor(Number(dailyResetHour) || 0), 0, 23);
  const candidate = new Date(wallNowMs);
  candidate.setHours(safeResetHour, 0, 0, 0);
  if (candidate.getTime() <= wallNowMs) {
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate.getTime();
}

export function validateAllowanceInputs(hoursRaw: unknown, minutesRaw: unknown): {
  ok: boolean;
  seconds: number;
  error?: string;
} {
  const hours = Number(hoursRaw);
  const minutes = Number(minutesRaw);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || hours < 0 || minutes < 0) {
    return { ok: false, seconds: 0, error: 'Hours and minutes must be zero or positive numbers.' };
  }
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) {
    return { ok: false, seconds: 0, error: 'Hours and minutes must be whole numbers.' };
  }
  if (hours > 24 || minutes > 59) {
    return { ok: false, seconds: 0, error: 'Enter 0–24 hours and 0–59 minutes.' };
  }
  const seconds = hours * 3600 + minutes * 60;
  if (seconds > 86_400) {
    return { ok: false, seconds: 0, error: 'Daily allowance cannot exceed 24 hours.' };
  }
  return { ok: true, seconds };
}

export interface ExtensionReportPayload {
  browserName?: string | null;
  extensionVersion?: string | null;
  browserFocused: boolean;
  windowMinimized?: boolean;
  tabActive?: boolean;
  urlOrHost?: string | null;
  permissionIssue?: boolean;
  unsupportedBrowser?: boolean;
  unsupportedReason?: string | null;
}

export interface PersistedAntiDistractionState {
  version: 1;
  settings: AntiDistractionSettings;
  dateKey: string;
  rules: SiteAllowanceRule[];
  usageByDomain: Record<string, SiteDailyUsage>;
  paired: boolean;
  savedAtMs: number;
}

export class AntiDistractionTracker {
  private settings: AntiDistractionSettings = {
    enabled: true,
    interventionFrequency: 'once_per_day',
    cooldownMinutes: 10,
    dailyResetHour: 0,
    timezone: 'local',
  };

  private dateKey: string;
  private rules: SiteAllowanceRule[] = [];
  private usageByDomain: Record<string, SiteDailyUsage> = {};
  private paired = false;
  private bridgePort: number | null = null;
  private connectionState: ExtensionConnectionState = 'not_installed';
  private browserName: string | null = null;
  private extensionVersion: string | null = null;
  private lastHeartbeatWallMs: number | null = null;
  private lastHeartbeatMonoMs: number | null = null;
  private lastTickMonoMs: number | null = null;
  private systemSuspended = false;

  private activePresence: ActiveTabPresence = {
    browserName: null,
    extensionVersion: null,
    browserFocused: false,
    windowMinimized: false,
    tabActive: false,
    rawHost: null,
    registrableDomain: null,
    matchedRuleDomain: null,
    unsupportedReason: null,
    permissionIssue: false,
    updatedAtMs: 0,
  };

  private activeWarning: AntiDistractionWarningBubble | null = null;
  private pendingInterventions: PendingAntiDistractionIntervention[] = [];
  private lastInterventionMonoByDomain: Map<string, number> = new Map();
  private dialoguePicker = new WarningDialoguePicker();

  constructor(wallNowMs = Date.now(), monoNowMs = 0) {
    this.dateKey = computeLogicalDateKey(wallNowMs, this.settings.dailyResetHour, this.settings.timezone);
    this.lastTickMonoMs = monoNowMs;
  }

  public setBridgeMetadata(meta: { paired?: boolean; bridgePort?: number | null }): void {
    if (typeof meta.paired === 'boolean') {
      this.paired = meta.paired;
      if (this.paired && this.connectionState === 'not_installed') {
        this.connectionState = 'waiting_for_connection';
      } else if (!this.paired) {
        this.connectionState = 'not_installed';
      }
    }
    if (meta.bridgePort !== undefined) {
      this.bridgePort = meta.bridgePort;
    }
  }

  public markWaitingForConnection(): void {
    if (this.connectionState === 'not_installed' || this.connectionState === 'disconnected') {
      this.connectionState = 'waiting_for_connection';
    }
  }

  public setUnsupportedBrowser(reason: string | null): void {
    this.activePresence.unsupportedReason = reason;
    if (reason) {
      this.connectionState = 'unsupported_browser';
    }
  }

  public setSystemSuspended(suspended: boolean, wallNowMs = Date.now(), monoNowMs = 0): void {
    if (suspended === this.systemSuspended) return;
    if (suspended) {
      this.step(wallNowMs, monoNowMs);
      this.systemSuspended = true;
    } else {
      this.systemSuspended = false;
      this.lastTickMonoMs = monoNowMs;
      // Do not falsely accumulate sleep gap; also require fresh heartbeat after wake
      if (this.lastHeartbeatMonoMs !== null && monoNowMs - this.lastHeartbeatMonoMs > HEARTBEAT_STALE_MS) {
        this.handleDisconnect();
      }
    }
  }

  public hydrate(raw: unknown, wallNowMs = Date.now(), monoNowMs = 0): void {
    this.rules = [];
    this.usageByDomain = {};
    this.activeWarning = null;
    this.pendingInterventions = [];
    this.lastInterventionMonoByDomain.clear();

    if (raw && typeof raw === 'object') {
      const obj = raw as Partial<PersistedAntiDistractionState>;
      if (obj.settings && typeof obj.settings === 'object') {
        this.settings = {
          enabled: typeof obj.settings.enabled === 'boolean' ? obj.settings.enabled : true,
          interventionFrequency:
            obj.settings.interventionFrequency === 'periodic' ? 'periodic' : 'once_per_day',
          cooldownMinutes: clamp(Math.round(Number(obj.settings.cooldownMinutes) || 10), 1, 180),
          dailyResetHour: clamp(Math.floor(Number(obj.settings.dailyResetHour) || 0), 0, 23),
          timezone:
            typeof obj.settings.timezone === 'string' && isValidTimezone(obj.settings.timezone)
              ? obj.settings.timezone
              : 'local',
        };
      }

      if (typeof obj.paired === 'boolean') {
        this.paired = obj.paired;
        this.connectionState = this.paired ? 'waiting_for_connection' : 'not_installed';
      }

      if (Array.isArray(obj.rules)) {
        const seenDomains = new Set<string>();
        for (const r of obj.rules) {
          if (!r || typeof r !== 'object') continue;
          const mode: SubdomainMode = r.subdomainMode === 'exact' ? 'exact' : 'registrable';
          const domain = normalizeRuleDomain(String(r.domain || ''), mode);
          if (!domain || seenDomains.has(domain)) continue;
          seenDomains.add(domain);
          const limitSec = clamp(Math.round(Number(r.dailyLimitSeconds) || 0), 0, 86_400);
          this.rules.push({
            id: typeof r.id === 'string' && r.id.trim() ? r.id : makeId('site'),
            domain,
            subdomainMode: mode,
            dailyLimitSeconds: limitSec,
            enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
            createdAtMs: Number.isFinite(r.createdAtMs) ? Number(r.createdAtMs) : wallNowMs,
            updatedAtMs: Number.isFinite(r.updatedAtMs) ? Number(r.updatedAtMs) : wallNowMs,
          });
        }
      }

      const currentDayKey = computeLogicalDateKey(
        wallNowMs,
        this.settings.dailyResetHour,
        this.settings.timezone
      );
      this.dateKey = currentDayKey;

      if (obj.dateKey === currentDayKey && obj.usageByDomain && typeof obj.usageByDomain === 'object') {
        for (const rule of this.rules) {
          const u = obj.usageByDomain[rule.domain];
          if (!u || typeof u !== 'object') continue;
          const elapsedMs = Math.max(0, Number(u.elapsedMs) || 0);
          const interventionsToday = Math.max(0, Math.floor(Number(u.interventionsToday) || 0));
          const dismissedForDay = Boolean(u.dismissedForDay);
          this.usageByDomain[rule.domain] = {
            domain: rule.domain,
            dateKey: currentDayKey,
            elapsedMs,
            limitReachedAtMs:
              typeof u.limitReachedAtMs === 'number' && Number.isFinite(u.limitReachedAtMs)
                ? u.limitReachedAtMs
                : null,
            lastInterventionAtMs:
              typeof u.lastInterventionAtMs === 'number' && Number.isFinite(u.lastInterventionAtMs)
                ? u.lastInterventionAtMs
                : null,
            interventionsToday,
            dismissedForDay,
            status: this.computeDomainStatus(rule, elapsedMs, interventionsToday, dismissedForDay, monoNowMs),
          };
        }
      }
    } else {
      this.dateKey = computeLogicalDateKey(
        wallNowMs,
        this.settings.dailyResetHour,
        this.settings.timezone
      );
    }

    this.ensureUsageRecords(wallNowMs, monoNowMs);
    this.lastTickMonoMs = monoNowMs;
  }

  public toPersistedPayload(wallNowMs = Date.now()): PersistedAntiDistractionState {
    return {
      version: 1,
      settings: { ...this.settings },
      dateKey: this.dateKey,
      rules: this.rules.map((r) => ({ ...r })),
      usageByDomain: Object.fromEntries(
        Object.entries(this.usageByDomain).map(([k, v]) => [k, { ...v }])
      ),
      paired: this.paired,
      savedAtMs: wallNowMs,
    };
  }

  private handleDisconnect(): void {
    this.connectionState = this.paired ? 'disconnected' : 'not_installed';
    this.activePresence = {
      ...this.activePresence,
      browserFocused: false,
      tabActive: false,
      matchedRuleDomain: null,
    };
  }

  private ensureDayRollover(wallNowMs: number): boolean {
    const targetDayKey = computeLogicalDateKey(
      wallNowMs,
      this.settings.dailyResetHour,
      this.settings.timezone
    );
    if (targetDayKey === this.dateKey) return false;

    this.dateKey = targetDayKey;
    this.usageByDomain = {};
    this.pendingInterventions = [];
    this.activeWarning = null;
    this.lastInterventionMonoByDomain.clear();
    for (const rule of this.rules) {
      this.usageByDomain[rule.domain] = {
        domain: rule.domain,
        dateKey: this.dateKey,
        elapsedMs: 0,
        limitReachedAtMs: null,
        lastInterventionAtMs: null,
        interventionsToday: 0,
        dismissedForDay: false,
        status: rule.enabled ? 'below_limit' : 'paused',
      };
    }
    return true;
  }

  private computeDomainStatus(
    rule: SiteAllowanceRule,
    elapsedMs: number,
    interventionsToday: number,
    dismissedForDay: boolean,
    monoNowMs: number
  ): SiteDailyUsage['status'] {
    if (!rule.enabled) return 'paused';
    const limitMs = rule.dailyLimitSeconds * 1000;
    if (elapsedMs < limitMs) {
      return 'below_limit';
    }
    if (dismissedForDay) return 'dismissed';
    if (this.activeWarning?.domain === rule.domain) return 'warning_delivered';
    if (interventionsToday === 0) return 'limit_reached';
    if (this.settings.interventionFrequency === 'periodic') {
      const lastMono = this.lastInterventionMonoByDomain.get(rule.domain);
      const cooldownMs = this.settings.cooldownMinutes * 60_000;
      if (lastMono !== undefined && monoNowMs - lastMono >= cooldownMs) {
        return 'cooldown_ready';
      }
    }
    return 'exceeded_active';
  }

  private ensureUsageRecords(wallNowMs: number, monoNowMs: number): void {
    this.ensureDayRollover(wallNowMs);
    for (const rule of this.rules) {
      const existing = this.usageByDomain[rule.domain];
      if (!existing) {
        this.usageByDomain[rule.domain] = {
          domain: rule.domain,
          dateKey: this.dateKey,
          elapsedMs: 0,
          limitReachedAtMs: null,
          lastInterventionAtMs: null,
          interventionsToday: 0,
          dismissedForDay: false,
          status: rule.enabled ? 'below_limit' : 'paused',
        };
      } else {
        existing.status = this.computeDomainStatus(
          rule,
          existing.elapsedMs,
          existing.interventionsToday,
          existing.dismissedForDay,
          monoNowMs
        );
      }
    }
  }

  public reportExtensionPresence(
    payload: ExtensionReportPayload,
    wallNowMs = Date.now(),
    monoNowMs = 0
  ): { changed: boolean; queuedIntervention: boolean } {
    // 1. Advance previous active presence cleanly before replacing it
    const tickRes = this.step(wallNowMs, monoNowMs);

    this.paired = true;
    this.lastHeartbeatWallMs = wallNowMs;
    this.lastHeartbeatMonoMs = monoNowMs;
    if (typeof payload.browserName === 'string' && payload.browserName.trim()) {
      this.browserName = payload.browserName.trim().slice(0, 48);
    }
    if (typeof payload.extensionVersion === 'string' && payload.extensionVersion.trim()) {
      this.extensionVersion = payload.extensionVersion.trim().slice(0, 24);
    }

    const permissionIssue = Boolean(payload.permissionIssue);
    const unsupportedBrowser = Boolean(payload.unsupportedBrowser);

    if (unsupportedBrowser) {
      this.connectionState = 'unsupported_browser';
    } else if (permissionIssue) {
      this.connectionState = 'permission_issue';
    } else {
      this.connectionState = 'connected';
    }

    const parsed = parseDomainInput(payload.urlOrHost ?? null);
    const matched = parsed.valid ? matchSiteRule(parsed.exactHost, this.rules) : { rule: null, exactHost: null, registrableDomain: null };

    const nextUnsupportedReason =
      payload.unsupportedReason ?? (parsed.valid ? null : parsed.unsupportedReason);

    this.activePresence = {
      browserName: this.browserName,
      extensionVersion: this.extensionVersion,
      browserFocused: Boolean(payload.browserFocused) && !Boolean(payload.windowMinimized),
      windowMinimized: Boolean(payload.windowMinimized),
      tabActive: payload.tabActive !== false,
      rawHost: matched.exactHost,
      registrableDomain: matched.registrableDomain,
      matchedRuleDomain: matched.rule?.domain ?? null,
      unsupportedReason: nextUnsupportedReason,
      permissionIssue,
      updatedAtMs: wallNowMs,
    };

    // Immediate evaluation handles 0-minute limits or already-exceeded sites right on tab switch
    const evalRes = this.evaluateMatchedRuleThreshold(matched.rule, wallNowMs, monoNowMs);
    this.ensureUsageRecords(wallNowMs, monoNowMs);

    return {
      changed: true,
      queuedIntervention: tickRes.queuedIntervention || evalRes,
    };
  }

  public reportExtensionDisconnected(wallNowMs = Date.now(), monoNowMs = 0): void {
    this.step(wallNowMs, monoNowMs);
    this.handleDisconnect();
  }

  public step(
    wallNowMs = Date.now(),
    monoNowMs = 0
  ): { rolledOver: boolean; accruedMs: number; queuedIntervention: boolean } {
    const rolledOver = this.ensureDayRollover(wallNowMs);

    const prevMono = this.lastTickMonoMs ?? monoNowMs;
    const rawDelta = monoNowMs - prevMono;
    this.lastTickMonoMs = monoNowMs;
    const deltaMs = !rolledOver && rawDelta > 0 ? Math.min(rawDelta, MAX_TICK_STEP_MS) : 0;

    // Stale heartbeat guard
    if (
      this.connectionState === 'connected' &&
      this.lastHeartbeatMonoMs !== null &&
      monoNowMs - this.lastHeartbeatMonoMs > HEARTBEAT_STALE_MS
    ) {
      this.handleDisconnect();
    }

    // Expire stale pending notifications
    this.pendingInterventions = this.pendingInterventions.filter(
      (item) => item.expiresAtMs > wallNowMs
    );

    let accruedMs = 0;
    let queuedIntervention = false;

    const canAccumulate =
      this.settings.enabled &&
      !this.systemSuspended &&
      this.connectionState === 'connected' &&
      this.activePresence.browserFocused &&
      this.activePresence.tabActive &&
      !this.activePresence.windowMinimized &&
      !this.activePresence.permissionIssue &&
      Boolean(this.activePresence.matchedRuleDomain);

    if (canAccumulate && this.activePresence.matchedRuleDomain) {
      const rule = this.rules.find(
        (r) => r.enabled && r.domain === this.activePresence.matchedRuleDomain
      );
      if (rule) {
        this.ensureUsageRecords(wallNowMs, monoNowMs);
        const usage = this.usageByDomain[rule.domain];
        if (usage && deltaMs > 0) {
          usage.elapsedMs += deltaMs;
          accruedMs = deltaMs;
        }
        queuedIntervention = this.evaluateMatchedRuleThreshold(rule, wallNowMs, monoNowMs);
      }
    }

    this.ensureUsageRecords(wallNowMs, monoNowMs);
    return { rolledOver, accruedMs, queuedIntervention };
  }

  private evaluateMatchedRuleThreshold(
    rule: SiteAllowanceRule | null,
    wallNowMs: number,
    monoNowMs: number
  ): boolean {
    if (!rule || !rule.enabled || !this.settings.enabled) return false;
    if (
      this.connectionState !== 'connected' ||
      !this.activePresence.browserFocused ||
      !this.activePresence.tabActive ||
      this.activePresence.windowMinimized
    ) {
      return false;
    }

    const usage = this.usageByDomain[rule.domain];
    if (!usage) return false;

    const limitMs = rule.dailyLimitSeconds * 1000;
    if (usage.elapsedMs < limitMs) {
      return false;
    }

    if (usage.limitReachedAtMs === null) {
      usage.limitReachedAtMs = wallNowMs;
    }

    if (usage.dismissedForDay) {
      return false;
    }

    // Do not duplicate if already shown or queued for this domain
    if (this.activeWarning?.domain === rule.domain) {
      return false;
    }
    if (this.pendingInterventions.some((item) => item.domain === rule.domain)) {
      return false;
    }

    let due = false;
    if (usage.interventionsToday === 0) {
      due = true;
    } else if (this.settings.interventionFrequency === 'periodic') {
      const cooldownMs = this.settings.cooldownMinutes * 60_000;
      const lastMono = this.lastInterventionMonoByDomain.get(rule.domain);
      if (lastMono !== undefined) {
        due = monoNowMs - lastMono >= cooldownMs;
      } else if (usage.lastInterventionAtMs !== null) {
        due = wallNowMs - usage.lastInterventionAtMs >= cooldownMs;
      } else {
        due = true;
      }
    }

    if (!due) return false;

    const message = this.dialoguePicker.pick(rule.domain, rule.dailyLimitSeconds);
    const pending: PendingAntiDistractionIntervention = {
      id: makeId('ad_int'),
      domain: rule.domain,
      ruleId: rule.id,
      message,
      elapsedSeconds: Math.floor(usage.elapsedMs / 1000),
      limitSeconds: rule.dailyLimitSeconds,
      interventionsToday: usage.interventionsToday,
      queuedAtMs: wallNowMs,
      expiresAtMs: wallNowMs + PENDING_EXPIRY_MS,
    };

    if (this.pendingInterventions.length >= MAX_PENDING_INTERVENTIONS) {
      this.pendingInterventions.shift();
    }
    this.pendingInterventions.push(pending);
    return true;
  }

  /**
   * Consumes the next ready intervention ONLY when Ponpon can perform it safely.
   * Rejects stale/irrelevant queued interventions if the rule was disabled, reset, or expired.
   */
  public consumeReadyIntervention(
    options: { canStartNow: boolean; triggerKickBall?: boolean },
    wallNowMs = Date.now(),
    monoNowMs = 0
  ): AntiDistractionWarningBubble | null {
    if (!this.settings.enabled || !options.canStartNow) return null;
    if (this.activeWarning) return null;

    this.pendingInterventions = this.pendingInterventions.filter((item) => {
      if (item.expiresAtMs <= wallNowMs) return false;
      const rule = this.rules.find((r) => r.enabled && r.domain === item.domain);
      const usage = this.usageByDomain[item.domain];
      if (!rule || !usage || usage.dismissedForDay) return false;
      if (usage.elapsedMs < rule.dailyLimitSeconds * 1000) return false;
      // Drop delayed queue item if user left that site > 20s ago
      const stillOnSite = this.activePresence.matchedRuleDomain === item.domain && this.activePresence.browserFocused;
      if (!stillOnSite && wallNowMs - item.queuedAtMs > 20_000) {
        return false;
      }
      return true;
    });

    const next = this.pendingInterventions.shift();
    if (!next) return null;

    const usage = this.usageByDomain[next.domain];
    const rule = this.rules.find((r) => r.domain === next.domain);
    if (!usage || !rule) return null;

    usage.interventionsToday += 1;
    usage.lastInterventionAtMs = wallNowMs;
    this.lastInterventionMonoByDomain.set(next.domain, monoNowMs);

    const bubble: AntiDistractionWarningBubble = {
      id: next.id,
      domain: next.domain,
      message: next.message,
      elapsedSeconds: Math.floor(usage.elapsedMs / 1000),
      limitSeconds: rule.dailyLimitSeconds,
      interventionsToday: usage.interventionsToday,
      createdAtMs: wallNowMs,
      triggeredKickBall: options.triggerKickBall !== false,
    };

    this.activeWarning = bubble;
    usage.status = 'warning_delivered';
    return bubble;
  }

  public dismissActiveWarning(
    options?: { id?: string; muteForToday?: boolean },
    wallNowMs = Date.now(),
    monoNowMs = 0
  ): boolean {
    if (!this.activeWarning) return false;
    if (options?.id && this.activeWarning.id !== options.id) return false;
    const domain = this.activeWarning.domain;
    this.activeWarning = null;
    const usage = this.usageByDomain[domain];
    if (usage && options?.muteForToday) {
      usage.dismissedForDay = true;
    }
    this.ensureUsageRecords(wallNowMs, monoNowMs);
    return true;
  }

  public addSiteRule(
    input: {
      domain: string;
      hours?: number;
      minutes?: number;
      subdomainMode?: SubdomainMode;
      enabled?: boolean;
    },
    wallNowMs = Date.now(),
    monoNowMs = 0
  ): AntiDistractionActionResult {
    const mode: SubdomainMode = input.subdomainMode === 'exact' ? 'exact' : 'registrable';
    const parsed = parseDomainInput(input.domain);
    if (!parsed.valid) {
      return {
        ok: false,
        error: 'Please enter a valid website domain (for example, youtube.com or reddit.com).',
      };
    }

    const allowance = validateAllowanceInputs(input.hours ?? 0, input.minutes ?? 0);
    if (!allowance.ok) {
      return { ok: false, error: allowance.error };
    }

    const normalizedDomain = mode === 'exact' ? parsed.exactHost! : parsed.registrableDomain!;
    if (this.rules.some((r) => r.domain === normalizedDomain)) {
      return {
        ok: false,
        error: `${normalizedDomain} is already in your Anti-Distraction list.`,
      };
    }

    const rule: SiteAllowanceRule = {
      id: makeId('site'),
      domain: normalizedDomain,
      subdomainMode: mode,
      dailyLimitSeconds: allowance.seconds,
      enabled: input.enabled !== false,
      createdAtMs: wallNowMs,
      updatedAtMs: wallNowMs,
    };
    this.rules.push(rule);
    this.ensureUsageRecords(wallNowMs, monoNowMs);
    this.recheckCurrentPresence(wallNowMs, monoNowMs);

    return { ok: true, snapshot: this.getSnapshot(wallNowMs, monoNowMs) };
  }

  public updateSiteRule(
    input: {
      id: string;
      hours?: number;
      minutes?: number;
      subdomainMode?: SubdomainMode;
      enabled?: boolean;
    },
    wallNowMs = Date.now(),
    monoNowMs = 0
  ): AntiDistractionActionResult {
    const rule = this.rules.find((r) => r.id === input.id);
    if (!rule) {
      return { ok: false, error: 'Website entry not found.' };
    }

    let nextSeconds = rule.dailyLimitSeconds;
    if (input.hours !== undefined || input.minutes !== undefined) {
      const allowance = validateAllowanceInputs(input.hours ?? 0, input.minutes ?? 0);
      if (!allowance.ok) {
        return { ok: false, error: allowance.error };
      }
      nextSeconds = allowance.seconds;
    }

    let nextDomain = rule.domain;
    const nextMode: SubdomainMode =
      input.subdomainMode === 'exact'
        ? 'exact'
        : input.subdomainMode === 'registrable'
        ? 'registrable'
        : rule.subdomainMode;

    if (nextMode !== rule.subdomainMode && nextMode === 'registrable') {
      const normalized = normalizeRuleDomain(rule.domain, 'registrable');
      if (normalized && normalized !== rule.domain) {
        if (this.rules.some((other) => other.id !== rule.id && other.domain === normalized)) {
          return { ok: false, error: `${normalized} is already tracked separately.` };
        }
        nextDomain = normalized;
      }
    }

    const oldDomain = rule.domain;
    rule.domain = nextDomain;
    rule.subdomainMode = nextMode;
    rule.dailyLimitSeconds = nextSeconds;
    if (typeof input.enabled === 'boolean') {
      rule.enabled = input.enabled;
    }
    rule.updatedAtMs = wallNowMs;

    if (oldDomain !== nextDomain && this.usageByDomain[oldDomain]) {
      this.usageByDomain[nextDomain] = {
        ...this.usageByDomain[oldDomain],
        domain: nextDomain,
      };
      delete this.usageByDomain[oldDomain];
    }

    const usage = this.usageByDomain[rule.domain];
    if (usage) {
      if (usage.elapsedMs < rule.dailyLimitSeconds * 1000) {
        usage.limitReachedAtMs = null;
        usage.dismissedForDay = false;
        this.pendingInterventions = this.pendingInterventions.filter((p) => p.domain !== rule.domain);
        if (this.activeWarning?.domain === rule.domain) {
          this.activeWarning = null;
        }
      }
    }

    this.ensureUsageRecords(wallNowMs, monoNowMs);
    this.recheckCurrentPresence(wallNowMs, monoNowMs);
    return { ok: true, snapshot: this.getSnapshot(wallNowMs, monoNowMs) };
  }

  public removeSiteRule(id: string, wallNowMs = Date.now(), monoNowMs = 0): AntiDistractionActionResult {
    const idx = this.rules.findIndex((r) => r.id === id);
    if (idx === -1) {
      return { ok: false, error: 'Website entry not found.' };
    }
    const [removed] = this.rules.splice(idx, 1);
    delete this.usageByDomain[removed.domain];
    this.lastInterventionMonoByDomain.delete(removed.domain);
    this.pendingInterventions = this.pendingInterventions.filter((p) => p.domain !== removed.domain);
    if (this.activeWarning?.domain === removed.domain) {
      this.activeWarning = null;
    }
    this.recheckCurrentPresence(wallNowMs, monoNowMs);
    return { ok: true, snapshot: this.getSnapshot(wallNowMs, monoNowMs) };
  }

  private recheckCurrentPresence(wallNowMs: number, monoNowMs: number): void {
    if (this.activePresence.rawHost) {
      const matched = matchSiteRule(this.activePresence.rawHost, this.rules);
      this.activePresence.matchedRuleDomain = matched.rule?.domain ?? null;
      this.evaluateMatchedRuleThreshold(matched.rule, wallNowMs, monoNowMs);
    }
  }

  public updateSettings(
    partial: Partial<{
      enabled: boolean;
      interventionFrequency: InterventionFrequency;
      cooldownMinutes: number;
      dailyResetHour: number;
      timezone: string;
    }>,
    wallNowMs = Date.now(),
    monoNowMs = 0
  ): AntiDistractionActionResult {
    if (typeof partial.enabled === 'boolean') {
      this.settings.enabled = partial.enabled;
      if (!partial.enabled) {
        this.pendingInterventions = [];
        this.activeWarning = null;
      }
    }
    if (partial.interventionFrequency === 'once_per_day' || partial.interventionFrequency === 'periodic') {
      this.settings.interventionFrequency = partial.interventionFrequency;
    }
    if (partial.cooldownMinutes !== undefined) {
      const mins = Number(partial.cooldownMinutes);
      if (!Number.isFinite(mins) || mins < 1 || mins > 180) {
        return { ok: false, error: 'Cooldown must be between 1 and 180 minutes.' };
      }
      this.settings.cooldownMinutes = Math.round(mins);
    }
    if (partial.dailyResetHour !== undefined) {
      const hr = Number(partial.dailyResetHour);
      if (!Number.isInteger(hr) || hr < 0 || hr > 23) {
        return { ok: false, error: 'Reset hour must be between 00:00 and 23:00.' };
      }
      this.settings.dailyResetHour = hr;
    }
    if (partial.timezone !== undefined) {
      if (!isValidTimezone(partial.timezone)) {
        return { ok: false, error: 'Unsupported timezone identifier.' };
      }
      this.settings.timezone = partial.timezone;
    }

    this.ensureUsageRecords(wallNowMs, monoNowMs);
    this.recheckCurrentPresence(wallNowMs, monoNowMs);
    return { ok: true, snapshot: this.getSnapshot(wallNowMs, monoNowMs) };
  }

  public resetDailyUsage(domain?: string, wallNowMs = Date.now(), monoNowMs = 0): AntiDistractionSnapshot {
    this.ensureDayRollover(wallNowMs);
    const targets = domain ? [domain] : this.rules.map((r) => r.domain);
    for (const d of targets) {
      const rule = this.rules.find((r) => r.domain === d);
      if (!rule) continue;
      this.usageByDomain[d] = {
        domain: d,
        dateKey: this.dateKey,
        elapsedMs: 0,
        limitReachedAtMs: null,
        lastInterventionAtMs: null,
        interventionsToday: 0,
        dismissedForDay: false,
        status: rule.enabled ? 'below_limit' : 'paused',
      };
      this.lastInterventionMonoByDomain.delete(d);
      this.pendingInterventions = this.pendingInterventions.filter((p) => p.domain !== d);
      if (this.activeWarning?.domain === d) {
        this.activeWarning = null;
      }
    }
    this.ensureUsageRecords(wallNowMs, monoNowMs);
    this.recheckCurrentPresence(wallNowMs, monoNowMs);
    return this.getSnapshot(wallNowMs, monoNowMs);
  }

  public deleteUsageHistory(wallNowMs = Date.now(), monoNowMs = 0): AntiDistractionSnapshot {
    return this.resetDailyUsage(undefined, wallNowMs, monoNowMs);
  }

  public getSnapshot(wallNowMs = Date.now(), monoNowMs = 0): AntiDistractionSnapshot {
    this.ensureUsageRecords(wallNowMs, monoNowMs);

    let totalTrackedTodayMs = 0;
    let exceededCount = 0;
    let interventionsToday = 0;
    const usageOut: Record<string, SiteDailyUsage> = {};

    for (const rule of this.rules) {
      const usage = this.usageByDomain[rule.domain];
      if (!usage) continue;
      totalTrackedTodayMs += usage.elapsedMs;
      interventionsToday += usage.interventionsToday;
      if (rule.enabled && usage.elapsedMs >= rule.dailyLimitSeconds * 1000) {
        exceededCount += 1;
      }
      usageOut[rule.domain] = { ...usage };
    }

    const extensionStatus: ExtensionStatusInfo = {
      connectionState: this.connectionState,
      paired: this.paired,
      browserName: this.browserName,
      extensionVersion: this.extensionVersion,
      lastHeartbeatAtMs: this.lastHeartbeatWallMs,
      bridgePort: this.bridgePort,
      permissionIssue: this.activePresence.permissionIssue,
      unsupportedReason: this.activePresence.unsupportedReason,
    };

    return {
      settings: { ...this.settings },
      dateKey: this.dateKey,
      nextResetAtMs: computeNextResetAtMs(wallNowMs, this.settings.dailyResetHour),
      rules: this.rules.map((r) => ({ ...r })),
      usageByDomain: usageOut,
      activePresence: { ...this.activePresence },
      extensionStatus,
      activeWarning: this.activeWarning ? { ...this.activeWarning } : null,
      pendingCount: this.pendingInterventions.length,
      summary: {
        monitoredCount: this.rules.filter((r) => r.enabled).length,
        totalTrackedTodayMs,
        exceededCount,
        interventionsToday,
      },
    };
  }
}

export { formatAllowanceLabel };
