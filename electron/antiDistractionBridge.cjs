'use strict';

const crypto = require('crypto');
const http = require('http');

const DEFAULT_PORT_START = 47832;
const DEFAULT_PORT_END = 47842;
const MAX_BODY_BYTES = 4096;
const PAIRING_TTL_MS = 90_000;
const RATE_WINDOW_MS = 10_000;
const MAX_REQUESTS_PER_WINDOW = 120;
const MAX_PAIR_ATTEMPTS_PER_WINDOW = 8;

const ALLOWED_EXTENSION_ORIGIN_RE = /^(chrome-extension|edge-extension|extension|moz-extension):\/\/([a-z0-9-]+)$/i;

function timingSafeMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseExtensionOrigin(originHeader) {
  if (originHeader === undefined || originHeader === null || originHeader === '') {
    return { allowed: true, extensionId: null, origin: null };
  }
  if (typeof originHeader !== 'string') {
    return { allowed: false, extensionId: null, origin: null };
  }
  const match = ALLOWED_EXTENSION_ORIGIN_RE.exec(originHeader.trim());
  if (!match) {
    return { allowed: false, extensionId: null, origin: originHeader };
  }
  return { allowed: true, extensionId: match[2].toLowerCase(), origin: originHeader.trim() };
}

function readBoundedJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      reject({ status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Request payload exceeds 4KB limit.' });
      return;
    }

    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        req.destroy();
        reject({ status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Request payload exceeds 4KB limit.' });
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject({ status: 400, code: 'INVALID_JSON', message: 'JSON body must be an object.' });
          return;
        }
        resolve(parsed);
      } catch {
        reject({ status: 400, code: 'INVALID_JSON', message: 'Malformed JSON body.' });
      }
    });

    req.on('error', () => {
      if (settled) return;
      settled = true;
      reject({ status: 400, code: 'STREAM_ERROR', message: 'Failed to read request body.' });
    });
  });
}

function createAntiDistractionBridge({
  initialToken = null,
  initialPairedExtensionId = null,
  preferredPort = DEFAULT_PORT_START,
  portScanEnd = DEFAULT_PORT_END,
  log = () => {},
  onPresence = () => ({}),
  onDisconnect = () => {},
  onStatusQuery = () => ({}),
  onPaired = () => {},
}) {
  // Secret token lives strictly in main-process bridge & extension local storage (never sent to renderer IPC).
  let bridgeToken = typeof initialToken === 'string' && initialToken.length >= 32
    ? initialToken
    : crypto.randomBytes(32).toString('hex');
  let pairedExtensionId = typeof initialPairedExtensionId === 'string' ? initialPairedExtensionId : null;
  let activePairing = null; // { code, expiresAtMs, attempts }

  const requestTimestamps = [];
  const pairTimestamps = [];
  let server = null;
  let boundPort = null;

  function checkRateLimit(timestamps, maxCount) {
    const now = Date.now();
    while (timestamps.length > 0 && now - timestamps[0] > RATE_WINDOW_MS) {
      timestamps.shift();
    }
    if (timestamps.length >= maxCount) {
      return false;
    }
    timestamps.push(now);
    return true;
  }

  function sendJson(res, statusCode, payload, allowedOrigin = null) {
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };
    if (allowedOrigin) {
      headers['Access-Control-Allow-Origin'] = allowedOrigin;
      headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type, X-Ponpon-Token';
      headers['Vary'] = 'Origin';
    }
    res.writeHead(statusCode, headers);
    res.end(JSON.stringify(payload));
  }

  function validatePresenceSchema(body) {
    if (typeof body.browserFocused !== 'boolean') {
      return { ok: false, error: 'browserFocused must be a boolean.' };
    }
    if (body.windowMinimized !== undefined && typeof body.windowMinimized !== 'boolean') {
      return { ok: false, error: 'windowMinimized must be a boolean.' };
    }
    if (body.tabActive !== undefined && typeof body.tabActive !== 'boolean') {
      return { ok: false, error: 'tabActive must be a boolean.' };
    }
    if (body.urlOrHost !== undefined && body.urlOrHost !== null) {
      if (typeof body.urlOrHost !== 'string' || body.urlOrHost.length > 512) {
        return { ok: false, error: 'urlOrHost must be a string <= 512 characters.' };
      }
    }
    if (body.browserName !== undefined && body.browserName !== null) {
      if (typeof body.browserName !== 'string' || body.browserName.length > 48) {
        return { ok: false, error: 'Invalid browserName.' };
      }
    }
    if (body.extensionVersion !== undefined && body.extensionVersion !== null) {
      if (typeof body.extensionVersion !== 'string' || body.extensionVersion.length > 24) {
        return { ok: false, error: 'Invalid extensionVersion.' };
      }
    }
    return {
      ok: true,
      payload: {
        browserFocused: body.browserFocused,
        windowMinimized: Boolean(body.windowMinimized),
        tabActive: body.tabActive !== false,
        urlOrHost: body.urlOrHost ?? null,
        browserName: body.browserName ?? null,
        extensionVersion: body.extensionVersion ?? null,
        permissionIssue: Boolean(body.permissionIssue),
        unsupportedBrowser: Boolean(body.unsupportedBrowser),
        unsupportedReason: typeof body.unsupportedReason === 'string' ? body.unsupportedReason.slice(0, 64) : null,
      },
    };
  }

  async function handleRequest(req, res) {
    const originCheck = parseExtensionOrigin(req.headers.origin);
    if (!originCheck.allowed) {
      sendJson(res, 403, { ok: false, error: 'Origin not permitted.' });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, originCheck.origin
        ? {
            'Access-Control-Allow-Origin': originCheck.origin,
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, X-Ponpon-Token',
            Vary: 'Origin',
          }
        : {});
      res.end();
      return;
    }

    if (!checkRateLimit(requestTimestamps, MAX_REQUESTS_PER_WINDOW)) {
      sendJson(res, 429, { ok: false, error: 'Rate limit exceeded.' }, originCheck.origin);
      return;
    }

    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');

    // Ephemeral one-time pairing exchange (issues high-entropy token directly to extension)
    if (req.method === 'POST' && reqUrl.pathname === '/api/pair') {
      if (!checkRateLimit(pairTimestamps, MAX_PAIR_ATTEMPTS_PER_WINDOW)) {
        sendJson(res, 429, { ok: false, error: 'Too many pairing attempts.' }, originCheck.origin);
        return;
      }

      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        sendJson(res, 415, { ok: false, error: 'Content-Type must be application/json.' }, originCheck.origin);
        return;
      }

      let body;
      try {
        body = await readBoundedJsonBody(req);
      } catch (err) {
        sendJson(res, err.status || 400, { ok: false, error: err.message || 'Bad request.' }, originCheck.origin);
        return;
      }

      const submittedCode = typeof body.pairingCode === 'string' ? body.pairingCode.trim().toUpperCase() : '';
      if (!activePairing || Date.now() > activePairing.expiresAtMs) {
        activePairing = null;
        sendJson(res, 401, { ok: false, error: 'Pairing code expired or not active.' }, originCheck.origin);
        return;
      }

      activePairing.attempts += 1;
      if (activePairing.attempts > 5) {
        activePairing = null;
        sendJson(res, 429, { ok: false, error: 'Too many invalid pairing attempts. Generate a new code.' }, originCheck.origin);
        return;
      }

      if (!timingSafeMatch(submittedCode, activePairing.code)) {
        sendJson(res, 401, { ok: false, error: 'Invalid pairing code.' }, originCheck.origin);
        return;
      }

      // Pairing succeeded: invalidate ephemeral code immediately and pin extension ID if known
      activePairing = null;
      bridgeToken = crypto.randomBytes(32).toString('hex');
      pairedExtensionId = originCheck.extensionId || (typeof body.extensionId === 'string' ? body.extensionId.slice(0, 64).toLowerCase() : null);

      onPaired({
        bridgeToken,
        pairedExtensionId,
        browserName: typeof body.browserName === 'string' ? body.browserName.slice(0, 48) : null,
        extensionVersion: typeof body.extensionVersion === 'string' ? body.extensionVersion.slice(0, 24) : null,
      });

      sendJson(
        res,
        200,
        {
          ok: true,
          bridgeToken,
          port: boundPort,
        },
        originCheck.origin
      );
      return;
    }

    // All operational endpoints require authenticated bridge token + matching extension ID if pinned
    const suppliedToken = typeof req.headers['x-ponpon-token'] === 'string' ? req.headers['x-ponpon-token'] : '';
    if (!timingSafeMatch(suppliedToken, bridgeToken)) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized extension token.' }, originCheck.origin);
      return;
    }
    if (pairedExtensionId && originCheck.extensionId && pairedExtensionId !== originCheck.extensionId) {
      sendJson(res, 403, { ok: false, error: 'Extension ID mismatch.' }, originCheck.origin);
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/status') {
      const status = onStatusQuery();
      sendJson(res, 200, { ok: true, status }, originCheck.origin);
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/presence') {
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        sendJson(res, 415, { ok: false, error: 'Content-Type must be application/json.' }, originCheck.origin);
        return;
      }
      let body;
      try {
        body = await readBoundedJsonBody(req);
      } catch (err) {
        sendJson(res, err.status || 400, { ok: false, error: err.message || 'Bad request.' }, originCheck.origin);
        return;
      }

      const valid = validatePresenceSchema(body);
      if (!valid.ok) {
        sendJson(res, 400, { ok: false, error: valid.error }, originCheck.origin);
        return;
      }

      const result = onPresence(valid.payload);
      sendJson(res, 200, { ok: true, ...result }, originCheck.origin);
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/disconnect') {
      onDisconnect();
      sendJson(res, 200, { ok: true }, originCheck.origin);
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Not found.' }, originCheck.origin);
  }

  function tryListenPort(port) {
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        void handleRequest(req, res).catch((err) => {
          log('ERROR', 'Unhandled Anti-Distraction bridge error', String(err));
          if (!res.headersSent) {
            sendJson(res, 500, { ok: false, error: 'Internal server error.' });
          }
        });
      });
      srv.once('error', (err) => {
        reject(err);
      });
      srv.listen(port, '127.0.0.1', () => {
        const addr = srv.address();
        resolve({ srv, port: typeof addr === 'object' && addr ? addr.port : port });
      });
    });
  }

  return {
    async start() {
      if (server) return boundPort;
      if (preferredPort === 0) {
        const res = await tryListenPort(0);
        server = res.srv;
        boundPort = res.port;
        return boundPort;
      }
      let lastErr = null;
      for (let p = preferredPort; p <= portScanEnd; p++) {
        try {
          const res = await tryListenPort(p);
          server = res.srv;
          boundPort = res.port;
          log('INFO', `Anti-Distraction localhost bridge listening on 127.0.0.1:${boundPort}`);
          return boundPort;
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr || new Error('Unable to bind Anti-Distraction bridge port on 127.0.0.1');
    },

    getPort() {
      return boundPort;
    },

    startPairingSession() {
      // Clear 8-char alphanumeric pairing code without lookalikes (I/O/0/1)
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const bytes = crypto.randomBytes(8);
      let code = '';
      for (let i = 0; i < 8; i++) {
        code += alphabet[bytes[i] % alphabet.length];
      }
      const formattedCode = `${code.slice(0, 4)}-${code.slice(4)}`;
      const expiresAtMs = Date.now() + PAIRING_TTL_MS;
      activePairing = {
        code: formattedCode,
        expiresAtMs,
        attempts: 0,
      };
      return {
        ok: boundPort !== null,
        port: boundPort,
        pairingCode: formattedCode,
        expiresAtMs,
      };
    },

    revokeToken() {
      bridgeToken = crypto.randomBytes(32).toString('hex');
      pairedExtensionId = null;
      activePairing = null;
      return bridgeToken;
    },

    getAuthRecord() {
      return {
        bridgeToken,
        pairedExtensionId,
      };
    },

    async stop() {
      if (!server) return;
      const toClose = server;
      server = null;
      boundPort = null;
      await new Promise((resolve) => {
        toClose.close(() => resolve());
      });
    },
  };
}

module.exports = {
  createAntiDistractionBridge,
  DEFAULT_PORT_START,
  DEFAULT_PORT_END,
  MAX_BODY_BYTES,
  parseExtensionOrigin,
};
