'use strict';

const crypto = require('crypto');

const HEARTBEAT_STALE_MS = 12_000;
const MAX_TICK_STEP_MS = 5_000;
const PENDING_EXPIRY_MS = 90_000;
const MAX_PENDING_INTERVENTIONS = 3;

const MULTI_LABEL_PUBLIC_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'gov.uk', 'ac.uk', 'me.uk', 'net.uk', 'sch.uk', 'ltd.uk', 'plc.uk',
  'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au', 'id.au',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'ad.jp', 'ed.jp', 'go.jp', 'gr.jp',
  'com.br', 'net.br', 'org.br', 'gov.br',
  'com.mx', 'org.mx', 'gob.mx',
  'co.kr', 'ne.kr', 'or.kr', 're.kr', 'pe.kr', 'go.kr',
  'com.sg', 'org.sg', 'edu.sg', 'gov.sg', 'net.sg',
  'co.in', 'net.in', 'org.in', 'firm.in', 'gen.in', 'ind.in',
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn',
  'com.tw', 'org.tw', 'net.tw', 'edu.tw',
  'com.hk', 'org.hk', 'net.hk', 'edu.hk',
  'co.nz', 'org.nz', 'net.nz', 'govt.nz',
  'co.za', 'org.za', 'net.za',
  'com.tr', 'org.tr', 'net.tr',
  'com.ar', 'com.co', 'com.pe', 'com.pl', 'com.ua',
  'co.id', 'web.id', 'my.id', 'com.my', 'com.ph', 'com.vn',
  'co.th', 'or.th', 'in.th', 'co.il', 'org.il', 'ac.il',
  'com.es', 'org.es', 'nom.es', 'com.pt', 'co.ke', 'com.ng',
  'com.eg', 'com.sa', 'co.ae',
  'github.io', 'gitlab.io', 'pages.dev', 'vercel.app', 'netlify.app',
  'blogspot.com', 'herokuapp.com', 'onrender.com', 'azurewebsites.net', 'fly.dev',
]);

const STRIPPABLE_PREFIX_LABELS = new Set(['www', 'm', 'mobile']);

const UNSUPPORTED_SCHEMES = new Set([
  'chrome:', 'edge:', 'about:', 'chrome-extension:', 'extension:', 'moz-extension:',
  'safari-extension:', 'file:', 'view-source:', 'devtools:', 'data:', 'javascript:',
  'blob:', 'brave:', 'opera:', 'vivaldi:',
]);

const VIDEO_DOMAINS = new Set([
  'youtube.com', 'twitch.tv', 'tiktok.com', 'netflix.com', 'vimeo.com',
  'bilibili.com', 'crunchyroll.com', 'dailymotion.com', 'kick.com',
]);

const SOCIAL_DOMAINS = new Set([
  'reddit.com', 'x.com', 'twitter.com', 'instagram.com', 'facebook.com',
  'threads.net', 'discord.com', 'bsky.app', 'tumblr.com', 'pinterest.com',
]);

const GAMING_OR_FORUM_DOMAINS = new Set([
  'news.ycombinator.com', 'ycombinator.com', 'steampowered.com', 'roblox.com',
  'chess.com', 'lichess.org', '9gag.com', 'imgur.com',
]);

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function makeId(prefix) {
  if (typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function isIpv4OrIpv6(host) {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  if (host.includes(':')) return true;
  return false;
}

function isValidHostnameFormat(host) {
  if (!host || host.length > 253) return false;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return false;
  if (isIpv4OrIpv6(host)) return false;
  const labels = host.split('.');
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!label || label.length > 63) return false;
    if (!/^[a-z0-9-]+$/.test(label)) return false;
    if (label.startsWith('-') || label.endsWith('-')) return false;
  }
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,24}$|^xn--[a-z0-9]{2,59}$/.test(tld)) return false;
  return true;
}

function stripLeadingMobileOrWww(host) {
  const labels = host.split('.').filter(Boolean);
  while (labels.length > 2 && STRIPPABLE_PREFIX_LABELS.has(labels[0])) {
    const candidateRest = labels.slice(1).join('.');
    if (MULTI_LABEL_PUBLIC_SUFFIXES.has(candidateRest)) break;
    labels.shift();
  }
  return labels.join('.');
}

function extractRegistrableDomain(host) {
  const cleaned = stripLeadingMobileOrWww(host.toLowerCase());
  const labels = cleaned.split('.').filter(Boolean);
  if (labels.length <= 2) return cleaned;
  const lastTwo = labels.slice(-2).join('.');
  if (MULTI_LABEL_PUBLIC_SUFFIXES.has(lastTwo) && labels.length >= 3) {
    return labels.slice(-3).join('.');
  }
  return lastTwo;
}

function parseDomainInput(rawInput) {
  if (typeof rawInput !== 'string') {
    return { valid: false, ignored: true, unsupportedReason: 'empty', exactHost: null, registrableDomain: null };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, ignored: true, unsupportedReason: 'empty', exactHost: null, registrableDomain: null };
  }
  const schemeMatch = /^([a-z][a-z0-9+.-]*:)/i.exec(trimmed);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (UNSUPPORTED_SCHEMES.has(scheme)) {
      return {
        valid: false,
        ignored: true,
        unsupportedReason: `internal_${scheme.replace(':', '')}`,
        exactHost: null,
        registrableDomain: null,
      };
    }
    if (scheme !== 'http:' && scheme !== 'https:') {
      return { valid: false, ignored: true, unsupportedReason: 'unsupported_scheme', exactHost: null, registrableDomain: null };
    }
  }

  let candidateUrl = trimmed;
  if (!/^https?:\/\//i.test(candidateUrl)) {
    candidateUrl = `https://${candidateUrl}`;
  }

  let hostname = '';
  try {
    const parsed = new URL(candidateUrl);
    hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  } catch {
    return { valid: false, ignored: false, unsupportedReason: 'invalid_url', exactHost: null, registrableDomain: null };
  }

  if (!isValidHostnameFormat(hostname)) {
    const localReason = hostname === 'localhost' || isIpv4OrIpv6(hostname) ? 'local_or_ip_ignored' : 'invalid_domain';
    return {
      valid: false,
      ignored: localReason === 'local_or_ip_ignored',
      unsupportedReason: localReason,
      exactHost: null,
      registrableDomain: null,
    };
  }

  const exactHost = stripLeadingMobileOrWww(hostname);
  const registrableDomain = extractRegistrableDomain(exactHost);
  return { valid: true, ignored: false, unsupportedReason: null, exactHost, registrableDomain };
}

function normalizeRuleDomain(rawInput, mode = 'registrable') {
  const parsed = parseDomainInput(rawInput);
  if (!parsed.valid || !parsed.exactHost || !parsed.registrableDomain) return null;
  return mode === 'exact' ? parsed.exactHost : parsed.registrableDomain;
}

function matchSiteRule(rawHostOrUrl, rules) {
  const parsed = parseDomainInput(rawHostOrUrl);
  if (!parsed.valid || !parsed.exactHost || !parsed.registrableDomain) {
    return { rule: null, exactHost: null, registrableDomain: null };
  }
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.domain === parsed.exactHost) {
      return { rule, exactHost: parsed.exactHost, registrableDomain: parsed.registrableDomain };
    }
  }
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.subdomainMode === 'registrable' && rule.domain === parsed.registrableDomain) {
      return { rule, exactHost: parsed.exactHost, registrableDomain: parsed.registrableDomain };
    }
  }
  return { rule: null, exactHost: parsed.exactHost, registrableDomain: parsed.registrableDomain };
}

function formatAllowanceLabel(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  if (mins > 0) return `${mins}m`;
  return '0m';
}

class WarningDialoguePicker {
  constructor() {
    this.recentIndices = [];
  }

  pick(domain, limitSeconds, rng = Math.random) {
    const limitLabel = formatAllowanceLabel(limitSeconds);
    let pool;
    if (limitSeconds <= 0) {
      pool = [
        `Heads up! You asked me to nudge you right away on ${domain}.`,
        `Boop! ${domain} is on your quick-nudge list today—let's stay on track!`,
        `Tiny ball pass! You just opened ${domain}. Ready to hop back to focus?`,
        `Squeak! ${domain} is set to 0m today—I'm keeping watch for you!`,
      ];
    } else {
      const base = [
        `Hey! You've hit your ${limitLabel} goal on ${domain} today—time for a quick refocus?`,
        `Boop! Your ${limitLabel} on ${domain} is up! Let's stretch and head back.`,
        `Special delivery! That was a ball pass because ${domain} passed ${limitLabel} today.`,
        `Squeak! ${domain} reached its ${limitLabel} limit. Your desktop buddy's rooting for you!`,
      ];
      if (VIDEO_DOMAINS.has(domain) || domain.endsWith('.youtube.com') || domain.endsWith('.twitch.tv')) {
        pool = [
          ...base,
          `Whoa, easy to get cozy watching ${domain}! You passed ${limitLabel} today—one last pause?`,
          `I kicked the ball so you wouldn't auto-play past ${limitLabel} on ${domain}!`,
        ];
      } else if (SOCIAL_DOMAINS.has(domain)) {
        pool = [
          ...base,
          `Scroll check! You've spent ${limitLabel} on ${domain} today—shall we step back?`,
          `Paws up from scrolling ${domain}! You hit today's ${limitLabel} allowance.`,
        ];
      } else if (GAMING_OR_FORUM_DOMAINS.has(domain)) {
        pool = [
          ...base,
          `Quick breather from ${domain}? That's ${limitLabel} logged for today!`,
          `Time fly check! You passed your ${limitLabel} cap on ${domain}.`,
        ];
      } else {
        pool = base;
      }
    }

    if (pool.length === 1) return pool[0];
    const available = [];
    for (let i = 0; i < pool.length; i++) {
      if (!this.recentIndices.includes(i)) available.push(i);
    }
    const candidates = available.length > 0 ? available : pool.map((_, i) => i);
    const idx = candidates[Math.floor(Math.max(0, Math.min(0.99999, rng())) * candidates.length)];
    this.recentIndices.push(idx);
    if (this.recentIndices.length > 3) this.recentIndices.shift();
    return pool[idx];
  }
}

function isValidTimezone(tz) {
  if (tz === 'local') return true;
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

function computeLogicalDateKey(wallNowMs, dailyResetHour = 0, timezone = 'local') {
  const safeResetHour = clamp(Math.floor(Number(dailyResetHour) || 0), 0, 23);
  const shiftedDate = new Date(wallNowMs - safeResetHour * 3600_000);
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

function computeNextResetAtMs(wallNowMs, dailyResetHour = 0) {
  const safeResetHour = clamp(Math.floor(Number(dailyResetHour) || 0), 0, 23);
  const candidate = new Date(wallNowMs);
  candidate.setHours(safeResetHour, 0, 0, 0);
  if (candidate.getTime() <= wallNowMs) {
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate.getTime();
}

function validateAllowanceInputs(hoursRaw, minutesRaw) {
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

class AntiDistractionTracker {
  constructor(wallNowMs = Date.now(), monoNowMs = 0) {
    this.settings = {
      enabled: true,
      interventionFrequency: 'once_per_day',
      cooldownMinutes: 10,
      dailyResetHour: 0,
      timezone: 'local',
    };
    this.dateKey = computeLogicalDateKey(wallNowMs, this.settings.dailyResetHour, this.settings.timezone);
    this.rules = [];
    this.usageByDomain = {};
    this.paired = false;
    this.bridgePort = null;
    this.connectionState = 'not_installed';
    this.browserName = null;
    this.extensionVersion = null;
    this.lastHeartbeatWallMs = null;
    this.lastHeartbeatMonoMs = null;
    this.lastTickMonoMs = monoNowMs;
    this.systemSuspended = false;
    this.activePresence = {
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
    this.activeWarning = null;
    this.pendingInterventions = [];
    this.lastInterventionMonoByDomain = new Map();
    this.dialoguePicker = new WarningDialoguePicker();
  }

  setBridgeMetadata(meta) {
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

  markWaitingForConnection() {
    if (this.connectionState === 'not_installed' || this.connectionState === 'disconnected') {
      this.connectionState = 'waiting_for_connection';
    }
  }

  setSystemSuspended(suspended, wallNowMs = Date.now(), monoNowMs = 0) {
    if (suspended === this.systemSuspended) return;
    if (suspended) {
      this.step(wallNowMs, monoNowMs);
      this.systemSuspended = true;
    } else {
      this.systemSuspended = false;
      this.lastTickMonoMs = monoNowMs;
      if (this.lastHeartbeatMonoMs !== null && monoNowMs - this.lastHeartbeatMonoMs > HEARTBEAT_STALE_MS) {
        this.handleDisconnect();
      }
    }
  }

  hydrate(raw, wallNowMs = Date.now(), monoNowMs = 0) {
    this.rules = [];
    this.usageByDomain = {};
    this.activeWarning = null;
    this.pendingInterventions = [];
    this.lastInterventionMonoByDomain.clear();

    if (raw && typeof raw === 'object') {
      if (raw.settings && typeof raw.settings === 'object') {
        this.settings = {
          enabled: typeof raw.settings.enabled === 'boolean' ? raw.settings.enabled : true,
          interventionFrequency: raw.settings.interventionFrequency === 'periodic' ? 'periodic' : 'once_per_day',
          cooldownMinutes: clamp(Math.round(Number(raw.settings.cooldownMinutes) || 10), 1, 180),
          dailyResetHour: clamp(Math.floor(Number(raw.settings.dailyResetHour) || 0), 0, 23),
          timezone: typeof raw.settings.timezone === 'string' && isValidTimezone(raw.settings.timezone) ? raw.settings.timezone : 'local',
        };
      }
      if (typeof raw.paired === 'boolean') {
        this.paired = raw.paired;
        this.connectionState = this.paired ? 'waiting_for_connection' : 'not_installed';
      }
      if (Array.isArray(raw.rules)) {
        const seenDomains = new Set();
        for (const r of raw.rules) {
          if (!r || typeof r !== 'object') continue;
          const mode = r.subdomainMode === 'exact' ? 'exact' : 'registrable';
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

      const currentDayKey = computeLogicalDateKey(wallNowMs, this.settings.dailyResetHour, this.settings.timezone);
      this.dateKey = currentDayKey;

      if (raw.dateKey === currentDayKey && raw.usageByDomain && typeof raw.usageByDomain === 'object') {
        for (const rule of this.rules) {
          const u = raw.usageByDomain[rule.domain];
          if (!u || typeof u !== 'object') continue;
          const elapsedMs = Math.max(0, Number(u.elapsedMs) || 0);
          const interventionsToday = Math.max(0, Math.floor(Number(u.interventionsToday) || 0));
          const dismissedForDay = Boolean(u.dismissedForDay);
          this.usageByDomain[rule.domain] = {
            domain: rule.domain,
            dateKey: currentDayKey,
            elapsedMs,
            limitReachedAtMs: typeof u.limitReachedAtMs === 'number' && Number.isFinite(u.limitReachedAtMs) ? u.limitReachedAtMs : null,
            lastInterventionAtMs: typeof u.lastInterventionAtMs === 'number' && Number.isFinite(u.lastInterventionAtMs) ? u.lastInterventionAtMs : null,
            interventionsToday,
            dismissedForDay,
            status: this.computeDomainStatus(rule, elapsedMs, interventionsToday, dismissedForDay, monoNowMs),
          };
        }
      }
    } else {
      this.dateKey = computeLogicalDateKey(wallNowMs, this.settings.dailyResetHour, this.settings.timezone);
    }

    this.ensureUsageRecords(wallNowMs, monoNowMs);
    this.lastTickMonoMs = monoNowMs;
  }

  toPersistedPayload(wallNowMs = Date.now()) {
    return {
      version: 1,
      settings: { ...this.settings },
      dateKey: this.dateKey,
      rules: this.rules.map((r) => ({ ...r })),
      usageByDomain: Object.fromEntries(Object.entries(this.usageByDomain).map(([k, v]) => [k, { ...v }])),
      paired: this.paired,
      savedAtMs: wallNowMs,
    };
  }

  handleDisconnect() {
    this.connectionState = this.paired ? 'disconnected' : 'not_installed';
    this.activePresence = {
      ...this.activePresence,
      browserFocused: false,
      tabActive: false,
      matchedRuleDomain: null,
    };
  }

  ensureDayRollover(wallNowMs) {
    const targetDayKey = computeLogicalDateKey(wallNowMs, this.settings.dailyResetHour, this.settings.timezone);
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

  computeDomainStatus(rule, elapsedMs, interventionsToday, dismissedForDay, monoNowMs) {
    if (!rule.enabled) return 'paused';
    const limitMs = rule.dailyLimitSeconds * 1000;
    if (elapsedMs < limitMs) return 'below_limit';
    if (dismissedForDay) return 'dismissed';
    if (this.activeWarning && this.activeWarning.domain === rule.domain) return 'warning_delivered';
    if (interventionsToday === 0) return 'limit_reached';
    if (this.settings.interventionFrequency === 'periodic') {
      const lastMono = this.lastInterventionMonoByDomain.get(rule.domain);
      const cooldownMs = this.settings.cooldownMinutes * 60_000;
      if (lastMono !== undefined && monoNowMs - lastMono >= cooldownMs) return 'cooldown_ready';
    }
    return 'exceeded_active';
  }

  ensureUsageRecords(wallNowMs, monoNowMs) {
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

  reportExtensionPresence(payload, wallNowMs = Date.now(), monoNowMs = 0) {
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
    const nextUnsupportedReason = payload.unsupportedReason ?? (parsed.valid ? null : parsed.unsupportedReason);

    this.activePresence = {
      browserName: this.browserName,
      extensionVersion: this.extensionVersion,
      browserFocused: Boolean(payload.browserFocused) && !Boolean(payload.windowMinimized),
      windowMinimized: Boolean(payload.windowMinimized),
      tabActive: payload.tabActive !== false,
      rawHost: matched.exactHost,
      registrableDomain: matched.registrableDomain,
      matchedRuleDomain: matched.rule ? matched.rule.domain : null,
      unsupportedReason: nextUnsupportedReason,
      permissionIssue,
      updatedAtMs: wallNowMs,
    };

    const evalRes = this.evaluateMatchedRuleThreshold(matched.rule, wallNowMs, monoNowMs);
    this.ensureUsageRecords(wallNowMs, monoNowMs);
    return { changed: true, queuedIntervention: tickRes.queuedIntervention || evalRes };
  }

  reportExtensionDisconnected(wallNowMs = Date.now(), monoNowMs = 0) {
    this.step(wallNowMs, monoNowMs);
    this.handleDisconnect();
  }

  step(wallNowMs = Date.now(), monoNowMs = 0) {
    const rolledOver = this.ensureDayRollover(wallNowMs);
    const prevMono = this.lastTickMonoMs ?? monoNowMs;
    const rawDelta = monoNowMs - prevMono;
    this.lastTickMonoMs = monoNowMs;
    const deltaMs = !rolledOver && rawDelta > 0 ? Math.min(rawDelta, MAX_TICK_STEP_MS) : 0;

    if (this.connectionState === 'connected' && this.lastHeartbeatMonoMs !== null && monoNowMs - this.lastHeartbeatMonoMs > HEARTBEAT_STALE_MS) {
      this.handleDisconnect();
    }

    this.pendingInterventions = this.pendingInterventions.filter((item) => item.expiresAtMs > wallNowMs);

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
      const rule = this.rules.find((r) => r.enabled && r.domain === this.activePresence.matchedRuleDomain);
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

  evaluateMatchedRuleThreshold(rule, wallNowMs, monoNowMs) {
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
    if (usage.elapsedMs < limitMs) return false;
    if (usage.limitReachedAtMs === null) usage.limitReachedAtMs = wallNowMs;
    if (usage.dismissedForDay) return false;
    if (this.activeWarning && this.activeWarning.domain === rule.domain) return false;
    if (this.pendingInterventions.some((item) => item.domain === rule.domain)) return false;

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
    const pending = {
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

  consumeReadyIntervention(options, wallNowMs = Date.now(), monoNowMs = 0) {
    if (!this.settings.enabled || !options || !options.canStartNow) return null;
    if (this.activeWarning) return null;

    this.pendingInterventions = this.pendingInterventions.filter((item) => {
      if (item.expiresAtMs <= wallNowMs) return false;
      const rule = this.rules.find((r) => r.enabled && r.domain === item.domain);
      const usage = this.usageByDomain[item.domain];
      if (!rule || !usage || usage.dismissedForDay) return false;
      if (usage.elapsedMs < rule.dailyLimitSeconds * 1000) return false;
      const stillOnSite = this.activePresence.matchedRuleDomain === item.domain && this.activePresence.browserFocused;
      if (!stillOnSite && wallNowMs - item.queuedAtMs > 20_000) return false;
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

    const bubble = {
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

  dismissActiveWarning(options = {}, wallNowMs = Date.now(), monoNowMs = 0) {
    if (!this.activeWarning) return false;
    if (options.id && this.activeWarning.id !== options.id) return false;
    const domain = this.activeWarning.domain;
    this.activeWarning = null;
    const usage = this.usageByDomain[domain];
    if (usage && options.muteForToday) {
      usage.dismissedForDay = true;
    }
    this.ensureUsageRecords(wallNowMs, monoNowMs);
    return true;
  }

  addSiteRule(input, wallNowMs = Date.now(), monoNowMs = 0) {
    const mode = input.subdomainMode === 'exact' ? 'exact' : 'registrable';
    const parsed = parseDomainInput(input.domain);
    if (!parsed.valid) {
      return { ok: false, error: 'Please enter a valid website domain (for example, youtube.com or reddit.com).' };
    }
    const allowance = validateAllowanceInputs(input.hours ?? 0, input.minutes ?? 0);
    if (!allowance.ok) return { ok: false, error: allowance.error };

    const normalizedDomain = mode === 'exact' ? parsed.exactHost : parsed.registrableDomain;
    if (this.rules.some((r) => r.domain === normalizedDomain)) {
      return { ok: false, error: `${normalizedDomain} is already in your Anti-Distraction list.` };
    }

    this.rules.push({
      id: makeId('site'),
      domain: normalizedDomain,
      subdomainMode: mode,
      dailyLimitSeconds: allowance.seconds,
      enabled: input.enabled !== false,
      createdAtMs: wallNowMs,
      updatedAtMs: wallNowMs,
    });
    this.ensureUsageRecords(wallNowMs, monoNowMs);
    this.recheckCurrentPresence(wallNowMs, monoNowMs);
    return { ok: true, snapshot: this.getSnapshot(wallNowMs, monoNowMs) };
  }

  updateSiteRule(input, wallNowMs = Date.now(), monoNowMs = 0) {
    const rule = this.rules.find((r) => r.id === input.id);
    if (!rule) return { ok: false, error: 'Website entry not found.' };

    let nextSeconds = rule.dailyLimitSeconds;
    if (input.hours !== undefined || input.minutes !== undefined) {
      const allowance = validateAllowanceInputs(input.hours ?? 0, input.minutes ?? 0);
      if (!allowance.ok) return { ok: false, error: allowance.error };
      nextSeconds = allowance.seconds;
    }

    let nextDomain = rule.domain;
    const nextMode =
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
    if (typeof input.enabled === 'boolean') rule.enabled = input.enabled;
    rule.updatedAtMs = wallNowMs;

    if (oldDomain !== nextDomain && this.usageByDomain[oldDomain]) {
      this.usageByDomain[nextDomain] = { ...this.usageByDomain[oldDomain], domain: nextDomain };
      delete this.usageByDomain[oldDomain];
    }

    const usage = this.usageByDomain[rule.domain];
    if (usage && usage.elapsedMs < rule.dailyLimitSeconds * 1000) {
      usage.limitReachedAtMs = null;
      usage.dismissedForDay = false;
      this.pendingInterventions = this.pendingInterventions.filter((p) => p.domain !== rule.domain);
      if (this.activeWarning && this.activeWarning.domain === rule.domain) {
        this.activeWarning = null;
      }
    }

    this.ensureUsageRecords(wallNowMs, monoNowMs);
    this.recheckCurrentPresence(wallNowMs, monoNowMs);
    return { ok: true, snapshot: this.getSnapshot(wallNowMs, monoNowMs) };
  }

  removeSiteRule(id, wallNowMs = Date.now(), monoNowMs = 0) {
    const idx = this.rules.findIndex((r) => r.id === id);
    if (idx === -1) return { ok: false, error: 'Website entry not found.' };
    const [removed] = this.rules.splice(idx, 1);
    delete this.usageByDomain[removed.domain];
    this.lastInterventionMonoByDomain.delete(removed.domain);
    this.pendingInterventions = this.pendingInterventions.filter((p) => p.domain !== removed.domain);
    if (this.activeWarning && this.activeWarning.domain === removed.domain) {
      this.activeWarning = null;
    }
    this.recheckCurrentPresence(wallNowMs, monoNowMs);
    return { ok: true, snapshot: this.getSnapshot(wallNowMs, monoNowMs) };
  }

  recheckCurrentPresence(wallNowMs, monoNowMs) {
    if (this.activePresence.rawHost) {
      const matched = matchSiteRule(this.activePresence.rawHost, this.rules);
      this.activePresence.matchedRuleDomain = matched.rule ? matched.rule.domain : null;
      this.evaluateMatchedRuleThreshold(matched.rule, wallNowMs, monoNowMs);
    }
  }

  updateSettings(partial, wallNowMs = Date.now(), monoNowMs = 0) {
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

  resetDailyUsage(domain, wallNowMs = Date.now(), monoNowMs = 0) {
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
      if (this.activeWarning && this.activeWarning.domain === d) {
        this.activeWarning = null;
      }
    }
    this.ensureUsageRecords(wallNowMs, monoNowMs);
    this.recheckCurrentPresence(wallNowMs, monoNowMs);
    return this.getSnapshot(wallNowMs, monoNowMs);
  }

  deleteUsageHistory(wallNowMs = Date.now(), monoNowMs = 0) {
    return this.resetDailyUsage(undefined, wallNowMs, monoNowMs);
  }

  getSnapshot(wallNowMs = Date.now(), monoNowMs = 0) {
    this.ensureUsageRecords(wallNowMs, monoNowMs);
    let totalTrackedTodayMs = 0;
    let exceededCount = 0;
    let interventionsToday = 0;
    const usageOut = {};
    for (const rule of this.rules) {
      const usage = this.usageByDomain[rule.domain];
      if (!usage) continue;
      totalTrackedTodayMs += usage.elapsedMs;
      interventionsToday += usage.interventionsToday;
      if (rule.enabled && usage.elapsedMs >= rule.dailyLimitSeconds * 1000) exceededCount += 1;
      usageOut[rule.domain] = { ...usage };
    }

    return {
      settings: { ...this.settings },
      dateKey: this.dateKey,
      nextResetAtMs: computeNextResetAtMs(wallNowMs, this.settings.dailyResetHour),
      rules: this.rules.map((r) => ({ ...r })),
      usageByDomain: usageOut,
      activePresence: { ...this.activePresence },
      extensionStatus: {
        connectionState: this.connectionState,
        paired: this.paired,
        browserName: this.browserName,
        extensionVersion: this.extensionVersion,
        lastHeartbeatAtMs: this.lastHeartbeatWallMs,
        bridgePort: this.bridgePort,
        permissionIssue: this.activePresence.permissionIssue,
        unsupportedReason: this.activePresence.unsupportedReason,
      },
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

module.exports = {
  AntiDistractionTracker,
  HEARTBEAT_STALE_MS,
  MAX_TICK_STEP_MS,
  parseDomainInput,
  normalizeRuleDomain,
  matchSiteRule,
  computeLogicalDateKey,
  validateAllowanceInputs,
};
