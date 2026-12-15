import type { SiteAllowanceRule, SubdomainMode } from './types';

// Focused Public Suffix List subset for multi-label registries & public cloud hosting suffixes.
const MULTI_LABEL_PUBLIC_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'gov.uk',
  'ac.uk',
  'me.uk',
  'net.uk',
  'sch.uk',
  'ltd.uk',
  'plc.uk',
  'com.au',
  'net.au',
  'org.au',
  'edu.au',
  'gov.au',
  'id.au',
  'co.jp',
  'ne.jp',
  'or.jp',
  'ac.jp',
  'ad.jp',
  'ed.jp',
  'go.jp',
  'gr.jp',
  'com.br',
  'net.br',
  'org.br',
  'gov.br',
  'com.mx',
  'org.mx',
  'gob.mx',
  'co.kr',
  'ne.kr',
  'or.kr',
  're.kr',
  'pe.kr',
  'go.kr',
  'com.sg',
  'org.sg',
  'edu.sg',
  'gov.sg',
  'net.sg',
  'co.in',
  'net.in',
  'org.in',
  'firm.in',
  'gen.in',
  'ind.in',
  'com.cn',
  'net.cn',
  'org.cn',
  'gov.cn',
  'edu.cn',
  'com.tw',
  'org.tw',
  'net.tw',
  'edu.tw',
  'com.hk',
  'org.hk',
  'net.hk',
  'edu.hk',
  'co.nz',
  'org.nz',
  'net.nz',
  'govt.nz',
  'co.za',
  'org.za',
  'net.za',
  'com.tr',
  'org.tr',
  'net.tr',
  'com.ar',
  'com.co',
  'com.pe',
  'com.pl',
  'com.ua',
  'co.id',
  'web.id',
  'my.id',
  'com.my',
  'com.ph',
  'com.vn',
  'co.th',
  'or.th',
  'in.th',
  'co.il',
  'org.il',
  'ac.il',
  'com.es',
  'org.es',
  'nom.es',
  'com.pt',
  'co.ke',
  'com.ng',
  'com.eg',
  'com.sa',
  'co.ae',
  'github.io',
  'gitlab.io',
  'pages.dev',
  'vercel.app',
  'netlify.app',
  'blogspot.com',
  'herokuapp.com',
  'onrender.com',
  'azurewebsites.net',
  'fly.dev',
]);

const STRIPPABLE_PREFIX_LABELS = new Set(['www', 'm', 'mobile']);

const UNSUPPORTED_SCHEMES = new Set([
  'chrome:',
  'edge:',
  'about:',
  'chrome-extension:',
  'extension:',
  'moz-extension:',
  'safari-extension:',
  'file:',
  'view-source:',
  'devtools:',
  'data:',
  'javascript:',
  'blob:',
  'brave:',
  'opera:',
  'vivaldi:',
]);

export interface ParsedDomainResult {
  valid: boolean;
  ignored: boolean;
  unsupportedReason: string | null;
  exactHost: string | null;
  registrableDomain: string | null;
}

function isIpv4OrIpv6(host: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  if (host.includes(':')) return true;
  return false;
}

function isValidHostnameFormat(host: string): boolean {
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

export function stripLeadingMobileOrWww(host: string): string {
  const labels = host.split('.').filter(Boolean);
  while (labels.length > 2 && STRIPPABLE_PREFIX_LABELS.has(labels[0])) {
    const candidateRest = labels.slice(1).join('.');
    if (MULTI_LABEL_PUBLIC_SUFFIXES.has(candidateRest)) {
      break;
    }
    labels.shift();
  }
  return labels.join('.');
}

export function extractRegistrableDomain(host: string): string {
  const cleaned = stripLeadingMobileOrWww(host.toLowerCase());
  const labels = cleaned.split('.').filter(Boolean);
  if (labels.length <= 2) {
    return cleaned;
  }
  const lastTwo = labels.slice(-2).join('.');
  if (MULTI_LABEL_PUBLIC_SUFFIXES.has(lastTwo) && labels.length >= 3) {
    return labels.slice(-3).join('.');
  }
  return lastTwo;
}

/**
 * Parses either a full browser URL or a user-entered domain/hostname string
 * into normalized domain identifiers without ever logging paths, queries, or fragments.
 */
export function parseDomainInput(rawInput: string | null | undefined): ParsedDomainResult {
  if (typeof rawInput !== 'string') {
    return { valid: false, ignored: true, unsupportedReason: 'empty', exactHost: null, registrableDomain: null };
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, ignored: true, unsupportedReason: 'empty', exactHost: null, registrableDomain: null };
  }

  // Detect unsupported browser schemes early without storing full URL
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
      return {
        valid: false,
        ignored: true,
        unsupportedReason: 'unsupported_scheme',
        exactHost: null,
        registrableDomain: null,
      };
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
    const localReason =
      hostname === 'localhost' || isIpv4OrIpv6(hostname) ? 'local_or_ip_ignored' : 'invalid_domain';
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

  return {
    valid: true,
    ignored: false,
    unsupportedReason: null,
    exactHost,
    registrableDomain,
  };
}

export function normalizeRuleDomain(rawInput: string, mode: SubdomainMode = 'registrable'): string | null {
  const parsed = parseDomainInput(rawInput);
  if (!parsed.valid || !parsed.exactHost || !parsed.registrableDomain) {
    return null;
  }
  return mode === 'exact' ? parsed.exactHost : parsed.registrableDomain;
}

/**
 * Matches a live browser host against configured site rules.
 * Prefers exact subdomain matches first, then registrable root rules.
 */
export function matchSiteRule(
  rawHostOrUrl: string | null | undefined,
  rules: readonly SiteAllowanceRule[]
): { rule: SiteAllowanceRule | null; exactHost: string | null; registrableDomain: string | null } {
  const parsed = parseDomainInput(rawHostOrUrl);
  if (!parsed.valid || !parsed.exactHost || !parsed.registrableDomain) {
    return { rule: null, exactHost: null, registrableDomain: null };
  }

  // 1. Exact host match (supports subdomainMode === 'exact' or exact domain entry)
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.domain === parsed.exactHost) {
      return { rule, exactHost: parsed.exactHost, registrableDomain: parsed.registrableDomain };
    }
  }

  // 2. Registrable domain match (for rules with subdomainMode === 'registrable')
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.subdomainMode === 'registrable' && rule.domain === parsed.registrableDomain) {
      return { rule, exactHost: parsed.exactHost, registrableDomain: parsed.registrableDomain };
    }
  }

  return { rule: null, exactHost: parsed.exactHost, registrableDomain: parsed.registrableDomain };
}
