export type SubdomainMode = 'registrable' | 'exact';

export type InterventionFrequency = 'once_per_day' | 'periodic';

export type ExtensionConnectionState =
  | 'not_installed'
  | 'waiting_for_connection'
  | 'connected'
  | 'disconnected'
  | 'unsupported_browser'
  | 'permission_issue';

export type SiteThresholdStatus =
  | 'below_limit'
  | 'limit_reached'
  | 'warning_delivered'
  | 'exceeded_active'
  | 'cooldown_ready'
  | 'dismissed'
  | 'paused';

export interface SiteAllowanceRule {
  id: string;
  domain: string;
  subdomainMode: SubdomainMode;
  dailyLimitSeconds: number;
  enabled: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SiteDailyUsage {
  domain: string;
  dateKey: string;
  elapsedMs: number;
  limitReachedAtMs: number | null;
  lastInterventionAtMs: number | null;
  interventionsToday: number;
  status: SiteThresholdStatus;
  dismissedForDay: boolean;
}

export interface AntiDistractionSettings {
  enabled: boolean;
  interventionFrequency: InterventionFrequency;
  cooldownMinutes: number;
  dailyResetHour: number;
  timezone: string;
}

export interface ActiveTabPresence {
  browserName: string | null;
  extensionVersion: string | null;
  browserFocused: boolean;
  windowMinimized: boolean;
  tabActive: boolean;
  rawHost: string | null;
  registrableDomain: string | null;
  matchedRuleDomain: string | null;
  unsupportedReason: string | null;
  permissionIssue: boolean;
  updatedAtMs: number;
}

export interface ExtensionStatusInfo {
  connectionState: ExtensionConnectionState;
  paired: boolean;
  browserName: string | null;
  extensionVersion: string | null;
  lastHeartbeatAtMs: number | null;
  bridgePort: number | null;
  permissionIssue: boolean;
  unsupportedReason: string | null;
}

export interface AntiDistractionWarningBubble {
  id: string;
  domain: string;
  message: string;
  elapsedSeconds: number;
  limitSeconds: number;
  interventionsToday: number;
  createdAtMs: number;
  triggeredKickBall: boolean;
}

export interface PendingAntiDistractionIntervention {
  id: string;
  domain: string;
  ruleId: string;
  message: string;
  elapsedSeconds: number;
  limitSeconds: number;
  interventionsToday: number;
  queuedAtMs: number;
  expiresAtMs: number;
}

export interface AntiDistractionSnapshot {
  settings: AntiDistractionSettings;
  dateKey: string;
  nextResetAtMs: number;
  rules: SiteAllowanceRule[];
  usageByDomain: Record<string, SiteDailyUsage>;
  activePresence: ActiveTabPresence;
  extensionStatus: ExtensionStatusInfo;
  activeWarning: AntiDistractionWarningBubble | null;
  pendingCount: number;
  summary: {
    monitoredCount: number;
    totalTrackedTodayMs: number;
    exceededCount: number;
    interventionsToday: number;
  };
}

export interface AntiDistractionActionResult {
  ok: boolean;
  error?: string;
  snapshot?: AntiDistractionSnapshot;
}

export interface ExtensionPairingStartResult {
  ok: boolean;
  port: number | null;
  pairingCode: string | null;
  expiresAtMs: number | null;
  error?: string;
}
