export const PORT_SCAN_START = 47832;
export const PORT_SCAN_END = 47842;

async function fetchWithTimeout(url, options = {}, timeoutMs = 2500, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export class LocalhostBridgeClient {
  constructor(options = {}) {
    this.fetchImpl = options.fetchImpl || globalThis.fetch.bind(globalThis);
    this.bridgePort = options.bridgePort ?? null;
    this.bridgeToken = options.bridgeToken ?? null;
    this.consecutiveFailures = 0;
    this.nextRetryAtMs = 0;
  }

  setCredentials({ bridgePort, bridgeToken }) {
    this.bridgePort = bridgePort ?? null;
    this.bridgeToken = bridgeToken ?? null;
    this.consecutiveFailures = 0;
    this.nextRetryAtMs = 0;
  }

  clearCredentials() {
    this.bridgeToken = null;
    this.consecutiveFailures = 0;
    this.nextRetryAtMs = 0;
  }

  isConfigured() {
    return Boolean(this.bridgeToken && this.bridgePort);
  }

  recordFailure(nowMs = Date.now()) {
    this.consecutiveFailures += 1;
    const backoffMs = Math.min(30_000, 1500 * Math.pow(2, Math.min(4, this.consecutiveFailures - 1)));
    this.nextRetryAtMs = nowMs + backoffMs;
  }

  recordSuccess() {
    this.consecutiveFailures = 0;
    this.nextRetryAtMs = 0;
  }

  shouldWaitBackoff(nowMs = Date.now()) {
    return nowMs < this.nextRetryAtMs;
  }

  async pairWithCode({ pairingCode, preferredPort, browserName, extensionVersion, extensionId }) {
    const cleanCode = String(pairingCode || '').trim().toUpperCase();
    if (!cleanCode) {
      return { ok: false, error: 'Please enter the pairing code from Ponpon.' };
    }

    const ports = [];
    if (Number.isInteger(preferredPort) && preferredPort > 0) {
      ports.push(preferredPort);
    }
    for (let p = PORT_SCAN_START; p <= PORT_SCAN_END; p++) {
      if (!ports.includes(p)) ports.push(p);
    }

    let lastError = 'Could not reach Ponpon on localhost. Make sure Ponpon is running.';
    for (const port of ports) {
      try {
        const res = await fetchWithTimeout(
          `http://127.0.0.1:${port}/api/pair`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              pairingCode: cleanCode,
              browserName,
              extensionVersion,
              extensionId,
            }),
          },
          2000,
          this.fetchImpl
        );
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok && data.bridgeToken) {
          this.setCredentials({ bridgePort: data.port || port, bridgeToken: data.bridgeToken });
          return {
            ok: true,
            bridgePort: data.port || port,
            bridgeToken: data.bridgeToken,
          };
        }
        if (res.status === 401 || res.status === 429) {
          lastError = data.error || 'Invalid or expired pairing code.';
          // Continue scanning only if wrong server answered; usually 401 from Ponpon itself is definitive
          if (data.error) {
            return { ok: false, error: data.error };
          }
        }
      } catch {
        // Port closed -> try next port in local Ponpon range
      }
    }

    return { ok: false, error: lastError };
  }

  async sendPresence(payload, { bypassBackoff = false, nowMs = Date.now() } = {}) {
    if (!this.isConfigured()) {
      return { ok: false, authFailed: false, networkFailed: false, error: 'Not paired' };
    }
    if (!bypassBackoff && this.shouldWaitBackoff(nowMs)) {
      return { ok: false, authFailed: false, networkFailed: true, error: 'Waiting for reconnect backoff' };
    }

    try {
      const res = await fetchWithTimeout(
        `http://127.0.0.1:${this.bridgePort}/api/presence`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Ponpon-Token': this.bridgeToken,
          },
          body: JSON.stringify(payload),
        },
        2200,
        this.fetchImpl
      );

      if (res.status === 401 || res.status === 403) {
        return { ok: false, authFailed: true, networkFailed: false, error: 'Pairing expired or revoked in Ponpon.' };
      }
      if (!res.ok) {
        this.recordFailure(nowMs);
        return { ok: false, authFailed: false, networkFailed: true, error: `Bridge returned ${res.status}` };
      }

      const data = await res.json().catch(() => ({}));
      this.recordSuccess();
      return { ok: true, authFailed: false, networkFailed: false, data };
    } catch {
      this.recordFailure(nowMs);
      return { ok: false, authFailed: false, networkFailed: true, error: 'Ponpon desktop app unreachable' };
    }
  }

  async notifyDisconnect() {
    if (!this.isConfigured()) return;
    try {
      await fetchWithTimeout(
        `http://127.0.0.1:${this.bridgePort}/api/disconnect`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Ponpon-Token': this.bridgeToken,
          },
          body: JSON.stringify({ reason: 'extension_paused_or_unpaired' }),
        },
        1200,
        this.fetchImpl
      );
    } catch {
      // Best-effort disconnect notification
    }
  }
}
