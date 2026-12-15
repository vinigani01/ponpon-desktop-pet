# Ponpon Anti-Distraction Companion Extension (MV3)

A lightweight, privacy-first browser extension that pairs with the Ponpon Windows Electron desktop pet over localhost (`127.0.0.1`) so Ponpon knows which website is currently focused—without C++ modules, browser remote-debugging flags, URL history logging, or page-content access.

## Permissions & Why Each One Is Required

| Permission | Reason |
| --- | --- |
| `tabs` | Reads only the hostname (`URL.hostname`) of the active foreground tab so Ponpon knows which site is visible. Never reads tab history or page contents. |
| `storage` | Persists the local pairing port, high-entropy extension token (`bridgeToken`), and pause toggle inside `chrome.storage.local`. |
| `alarms` | Keeps MV3 service worker heartbeats reliable after browser idle sleep. |
| `http://127.0.0.1/*` | Communicates strictly with Ponpon's local HTTP bridge bound to `127.0.0.1` (default port `47832`, fallback `47833–47842`). |

No `<all_urls>`, no `history`, no `cookies`, and no content scripts are used.

## Developer Installation (Chrome & Microsoft Edge)

### Google Chrome
1. Launch **Ponpon** on Windows and open **Anti-Distraction Mode** (tray icon → *Anti-Distraction Mode*, or right-click Ponpon's house).
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the `browser-extension/` folder inside your Ponpon project directory.
5. Click the **Ponpon Companion** puzzle/toolbar icon.
6. In Ponpon's **Anti-Distraction Mode** panel, click **Pair Extension** to generate a one-time 60/90-second code, paste it into the extension popup, and click **Connect to Ponpon**.

### Microsoft Edge
1. Open Edge and navigate to `edge://extensions`.
2. Turn on **Developer mode** on the left sidebar.
3. Click **Load unpacked** and select the `browser-extension/` folder.
4. Open the extension popup and pair using the one-time pairing code from Ponpon.

## Production Distribution Notes
- **Chrome Web Store & Edge Add-ons**: For end-users without Developer Mode, zip the contents of `browser-extension/` (excluding dev scripts) and publish to Chrome Web Store / Microsoft Edge Add-ons. Users install in 1 click, then pair once via Ponpon's pairing code.
- **Firefox / Gecko**: Supports Manifest V3 (`tabs`, `storage`, `alarms`, `http://127.0.0.1/*`), though Firefox MV3 uses `background.scripts` alongside or instead of `service_worker` on older builds (`browser_specific_settings.gecko.id`). This directory currently targets Chromium MV3 (Chrome, Edge, Brave, Opera, Vivaldi).

## Privacy Guarantees
- Full URL paths, query strings, URL hashes, page titles, and DOM content are **never transmitted or stored**.
- Internal pages (`chrome://`, `edge://`, `about:`, `file://`, extension pages) are ignored automatically.
- Incognito/InPrivate windows are ignored unless you explicitly grant incognito permission in browser extension settings.
