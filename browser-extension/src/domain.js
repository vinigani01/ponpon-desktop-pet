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
  return /^[a-z]{2,24}$|^xn--[a-z0-9]{2,59}$/.test(tld);
}

export function stripLeadingMobileOrWww(host) {
  const labels = host.split('.').filter(Boolean);
  while (labels.length > 2 && STRIPPABLE_PREFIX_LABELS.has(labels[0])) {
    const rest = labels.slice(1).join('.');
    if (MULTI_LABEL_PUBLIC_SUFFIXES.has(rest)) break;
    labels.shift();
  }
  return labels.join('.');
}

export function extractRegistrableDomain(host) {
  const cleaned = stripLeadingMobileOrWww(host.toLowerCase());
  const labels = cleaned.split('.').filter(Boolean);
  if (labels.length <= 2) return cleaned;
  const lastTwo = labels.slice(-2).join('.');
  if (MULTI_LABEL_PUBLIC_SUFFIXES.has(lastTwo) && labels.length >= 3) {
    return labels.slice(-3).join('.');
  }
  return lastTwo;
}

/**
 * Extracts strictly the sanitized hostname (dropping path, query, hash, and auth).
 * Returns null for chrome://, edge://, about:, file://, extension pages, and local IPs.
 */
export function extractDomainFromTabUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: false, exactHost: null, registrableDomain: null, unsupportedReason: 'empty' };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, exactHost: null, registrableDomain: null, unsupportedReason: 'invalid_url' };
  }

  const protocol = parsed.protocol.toLowerCase();
  if (UNSUPPORTED_SCHEMES.has(protocol)) {
    return {
      valid: false,
      exactHost: null,
      registrableDomain: null,
      unsupportedReason: `internal_${protocol.replace(':', '')}`,
    };
  }
  if (protocol !== 'http:' && protocol !== 'https:') {
    return { valid: false, exactHost: null, registrableDomain: null, unsupportedReason: 'unsupported_scheme' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (!isValidHostnameFormat(hostname)) {
    return {
      valid: false,
      exactHost: null,
      registrableDomain: null,
      unsupportedReason: 'local_or_ip_ignored',
    };
  }

  const exactHost = stripLeadingMobileOrWww(hostname);
  const registrableDomain = extractRegistrableDomain(exactHost);
  return {
    valid: true,
    exactHost,
    registrableDomain,
    unsupportedReason: null,
  };
}

export function detectBrowserLabel(userAgent = '') {
  if (typeof userAgent !== 'string') return 'Chromium Browser';
  if (/Edg\//i.test(userAgent)) return 'Microsoft Edge';
  if (/Brave/i.test(userAgent)) return 'Brave';
  if (/OPR\//i.test(userAgent)) return 'Opera';
  if (/Vivaldi/i.test(userAgent)) return 'Vivaldi';
  if (/Firefox\//i.test(userAgent)) return 'Firefox';
  if (/Chrome\//i.test(userAgent)) return 'Google Chrome';
  return 'Chromium Browser';
}
