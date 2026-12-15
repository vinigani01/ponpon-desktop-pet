import { LocalhostBridgeClient } from './bridgeClient.js';
import { detectBrowserLabel, extractDomainFromTabUrl } from './domain.js';

const STORAGE_KEYS = {
  BRIDGE_PORT: 'ponponBridgePort',
  BRIDGE_TOKEN: 'ponponBridgeToken',
  EXTENSION_PAUSED: 'ponponExtensionPaused',
};

const HEARTBEAT_ALARM = 'ponpon-anti-distraction-heartbeat';
const ACTIVE_HEARTBEAT_MS = 5_000;

export function createExtensionController({ chromeApi = globalThis.chrome, fetchImpl } = {}) {
  const client = new LocalhostBridgeClient({ fetchImpl });
  let paused = false;
  let initialized = false;
  let heartbeatTimer = null;
  let lastState = {
    paired: false,
    connected: false,
    authFailed: false,
    paused: false,
    browserFocused: false,
    currentDomain: null,
    unsupportedReason: null,
    permissionIssue: false,
    bridgePort: null,
    lastError: null,
    lastSyncAtMs: null,
  };

  const manifestVersion = chromeApi?.runtime?.getManifest?.()?.version || '1.0.0';
  const extensionId = chromeApi?.runtime?.id || null;
  const browserName = detectBrowserLabel(typeof navigator !== 'undefined' ? navigator.userAgent : '');

  async function loadStoredConfig() {
    if (!chromeApi?.storage?.local) return;
    const stored = await chromeApi.storage.local.get([
      STORAGE_KEYS.BRIDGE_PORT,
      STORAGE_KEYS.BRIDGE_TOKEN,
      STORAGE_KEYS.EXTENSION_PAUSED,
    ]);
    paused = Boolean(stored[STORAGE_KEYS.EXTENSION_PAUSED]);
    const port = stored[STORAGE_KEYS.BRIDGE_PORT] ?? null;
    const token = stored[STORAGE_KEYS.BRIDGE_TOKEN] ?? null;
    if (port && token) {
      client.setCredentials({ bridgePort: port, bridgeToken: token });
      lastState.paired = true;
      lastState.bridgePort = port;
    } else {
      client.clearCredentials();
      lastState.paired = false;
      lastState.bridgePort = null;
    }
    lastState.paused = paused;
  }

  async function inspectActiveBrowserTab() {
    if (!chromeApi?.tabs || !chromeApi?.windows) {
      return {
        browserFocused: false,
        windowMinimized: false,
        tabActive: false,
        exactHost: null,
        registrableDomain: null,
        unsupportedReason: 'unsupported_api',
        permissionIssue: true,
      };
    }

    try {
      const focusedWindow = await chromeApi.windows.getLastFocused({ populate: false }).catch(() => null);
      const isFocused = Boolean(focusedWindow && focusedWindow.focused && focusedWindow.state !== 'minimized');
      const isMinimized = Boolean(focusedWindow && focusedWindow.state === 'minimized');

      if (!isFocused) {
        return {
          browserFocused: false,
          windowMinimized: isMinimized,
          tabActive: false,
          exactHost: null,
          registrableDomain: null,
          unsupportedReason: null,
          permissionIssue: false,
        };
      }

      const tabs = await chromeApi.tabs.query({ active: true, windowId: focusedWindow.id });
      const activeTab = Array.isArray(tabs) ? tabs[0] : null;
      if (!activeTab) {
        return {
          browserFocused: true,
          windowMinimized: false,
          tabActive: false,
          exactHost: null,
          registrableDomain: null,
          unsupportedReason: 'no_active_tab',
          permissionIssue: false,
        };
      }

      const tabUrl = activeTab.pendingUrl || activeTab.url || '';
      if (!tabUrl) {
        // tabs permission missing or browser withheld URL on restricted context
        return {
          browserFocused: true,
          windowMinimized: false,
          tabActive: true,
          exactHost: null,
          registrableDomain: null,
          unsupportedReason: 'tab_url_unavailable',
          permissionIssue: true,
        };
      }

      const extracted = extractDomainFromTabUrl(tabUrl);
      return {
        browserFocused: true,
        windowMinimized: false,
        tabActive: true,
        exactHost: extracted.exactHost,
        registrableDomain: extracted.registrableDomain,
        unsupportedReason: extracted.unsupportedReason,
        permissionIssue: false,
      };
    } catch {
      return {
        browserFocused: false,
        windowMinimized: false,
        tabActive: false,
        exactHost: null,
        registrableDomain: null,
        unsupportedReason: 'tab_query_error',
        permissionIssue: true,
      };
    }
  }

  async function reportPresence({ bypassBackoff = false } = {}) {
    if (!initialized) {
      await loadStoredConfig();
      initialized = true;
    }

    const tabInfo = await inspectActiveBrowserTab();
    lastState.browserFocused = tabInfo.browserFocused;
    lastState.currentDomain = tabInfo.exactHost;
    lastState.unsupportedReason = tabInfo.unsupportedReason;
    lastState.permissionIssue = tabInfo.permissionIssue;
    lastState.paused = paused;

    if (paused) {
      lastState.connected = false;
      return { ...lastState };
    }

    if (!client.isConfigured()) {
      lastState.paired = false;
      lastState.connected = false;
      return { ...lastState };
    }

    const res = await client.sendPresence(
      {
        browserName,
        extensionVersion: manifestVersion,
        browserFocused: tabInfo.browserFocused,
        windowMinimized: tabInfo.windowMinimized,
        tabActive: tabInfo.tabActive,
        urlOrHost: tabInfo.exactHost,
        permissionIssue: tabInfo.permissionIssue,
        unsupportedBrowser: false,
        unsupportedReason: tabInfo.unsupportedReason,
      },
      { bypassBackoff }
    );

    if (res.ok) {
      lastState.connected = true;
      lastState.authFailed = false;
      lastState.lastError = null;
      lastState.lastSyncAtMs = Date.now();
    } else if (res.authFailed) {
      lastState.connected = false;
      lastState.authFailed = true;
      lastState.lastError = res.error;
    } else {
      lastState.connected = false;
      lastState.lastError = res.error;
    }

    return { ...lastState };
  }

  async function pair({ pairingCode, preferredPort }) {
    const res = await client.pairWithCode({
      pairingCode,
      preferredPort,
      browserName,
      extensionVersion: manifestVersion,
      extensionId,
    });
    if (!res.ok) {
      lastState.lastError = res.error;
      return { ok: false, error: res.error, state: { ...lastState } };
    }

    if (chromeApi?.storage?.local) {
      await chromeApi.storage.local.set({
        [STORAGE_KEYS.BRIDGE_PORT]: res.bridgePort,
        [STORAGE_KEYS.BRIDGE_TOKEN]: res.bridgeToken,
        [STORAGE_KEYS.EXTENSION_PAUSED]: false,
      });
    }
    paused = false;
    lastState.paired = true;
    lastState.authFailed = false;
    lastState.bridgePort = res.bridgePort;
    lastState.lastError = null;

    await reportPresence({ bypassBackoff: true });
    return { ok: true, state: { ...lastState } };
  }

  async function setPaused(nextPaused) {
    paused = Boolean(nextPaused);
    lastState.paused = paused;
    if (chromeApi?.storage?.local) {
      await chromeApi.storage.local.set({ [STORAGE_KEYS.EXTENSION_PAUSED]: paused });
    }
    if (paused) {
      await client.notifyDisconnect();
      lastState.connected = false;
    } else {
      await reportPresence({ bypassBackoff: true });
    }
    return { ...lastState };
  }

  async function disconnectAndUnpair() {
    await client.notifyDisconnect();
    client.clearCredentials();
    paused = false;
    if (chromeApi?.storage?.local) {
      await chromeApi.storage.local.remove([STORAGE_KEYS.BRIDGE_PORT, STORAGE_KEYS.BRIDGE_TOKEN]);
      await chromeApi.storage.local.set({ [STORAGE_KEYS.EXTENSION_PAUSED]: false });
    }
    lastState = {
      ...lastState,
      paired: false,
      connected: false,
      authFailed: false,
      paused: false,
      bridgePort: null,
      lastError: null,
    };
    return { ...lastState };
  }

  function scheduleHeartbeatLoop() {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
    }
    heartbeatTimer = setInterval(() => {
      void reportPresence();
    }, ACTIVE_HEARTBEAT_MS);

    if (chromeApi?.alarms) {
      chromeApi.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 0.5 });
    }
  }

  function bindChromeEvents() {
    if (!chromeApi) return;

    chromeApi.tabs?.onActivated?.addListener(() => {
      void reportPresence({ bypassBackoff: true });
    });
    chromeApi.tabs?.onUpdated?.addListener((_tabId, changeInfo, tab) => {
      if (tab?.active && (changeInfo.url || changeInfo.status === 'complete')) {
        void reportPresence({ bypassBackoff: true });
      }
    });
    chromeApi.tabs?.onRemoved?.addListener(() => {
      void reportPresence({ bypassBackoff: true });
    });
    chromeApi.windows?.onFocusChanged?.addListener(() => {
      void reportPresence({ bypassBackoff: true });
    });
    chromeApi.alarms?.onAlarm?.addListener((alarm) => {
      if (alarm?.name === HEARTBEAT_ALARM) {
        void reportPresence();
      }
    });
    chromeApi.runtime?.onStartup?.addListener(() => {
      scheduleHeartbeatLoop();
      void reportPresence({ bypassBackoff: true });
    });
    chromeApi.runtime?.onInstalled?.addListener(() => {
      scheduleHeartbeatLoop();
      void reportPresence({ bypassBackoff: true });
    });

    chromeApi.runtime?.onMessage?.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg !== 'object') return false;
      if (msg.type === 'ponpon:get-state') {
        void reportPresence({ bypassBackoff: false }).then((state) => sendResponse({ ok: true, state }));
        return true;
      }
      if (msg.type === 'ponpon:pair') {
        void pair({ pairingCode: msg.pairingCode, preferredPort: msg.preferredPort }).then(sendResponse);
        return true;
      }
      if (msg.type === 'ponpon:set-paused') {
        void setPaused(msg.paused).then((state) => sendResponse({ ok: true, state }));
        return true;
      }
      if (msg.type === 'ponpon:unpair') {
        void disconnectAndUnpair().then((state) => sendResponse({ ok: true, state }));
        return true;
      }
      return false;
    });

    scheduleHeartbeatLoop();
    void reportPresence({ bypassBackoff: true });
  }

  return {
    bindChromeEvents,
    reportPresence,
    pair,
    setPaused,
    disconnectAndUnpair,
    getState: () => ({ ...lastState }),
  };
}

if (typeof chrome !== 'undefined' && chrome.runtime && !globalThis.__PONPON_TEST_ENV__) {
  const controller = createExtensionController({ chromeApi: chrome });
  controller.bindChromeEvents();
}
