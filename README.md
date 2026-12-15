# Ponpon 3D Desktop Pet

A volumetric, real-time WebGL2 Signed Distance Field (SDF) raymarched 3D hamster desktop companion for Windows & Electron, modeled after the original Ponpon reference videos.

## Runtime & Compatibility

- **Target OS:** Windows 10 / Windows 11 (x64)
- **Tested Development Runtime:** Node.js **v26.14.0** compatible (`engines: >=22.12.0`), zero C++ Build Tools, zero Rust toolchain, zero native Node modules
- **Desktop Shell:** Electron `^45.6.1` (bundles Chromium + Node internally)
- **Renderer:** Pure WebGL2 + GLSL ES 3.00 volumetric SDF raymarching + 2D particle overlay

## Quick Start (Windows PowerShell)

```powershell
npm install
npm start
```

`npm start` automatically runs `prestart` (`scripts/ensure-dist.mjs`) to generate `assets/icon.png` and `assets/icon.ico` and build `dist/index.html` if needed, then launches the transparent, frameless, always-on-top Electron desktop pet window with a Windows System Tray icon.

### Useful Commands

```powershell
npm run dev               # Run browser preview on http://localhost:3000 (with Tray simulator & 3D Angle Inspector)
npm run build             # Build Vite production bundle into dist/
npm run lint              # TypeScript type-check (tsc --noEmit)
npm test                  # Run automated state-machine, shader, arrival, and pipeline tests
npm run generate:icon     # Generate multi-resolution assets/icon.png & assets/icon.ico
npm run dist:win          # Build Windows x64 NSIS installer (release/Ponpon-Setup-<version>.exe)
npm run dist:win:portable # Build single-file portable .exe (release/Ponpon-Portable-<version>.exe)
npm run dist:win:all      # Build both NSIS installer and portable .exe into release/
npm run dist:win:dir      # Package unpacked Windows directory into release/win-unpacked/
npm run package:zip       # Create clean source archive (ponpon-desktop-pet.zip)
```

## Windows Packaging & Distribution

Ponpon uses **electron-builder** (configuration in `package.json` under `"build"` plus custom NSIS hooks in `build/installer.nsh`) to produce native Windows x64 installers with zero external runtime prerequisites—end users do not need Node.js, npm, Electron, or build tools.

- **Primary Installer:** `release/Ponpon-Setup-<version>.exe` (NSIS wizard, per-user LocalAppData install by default with custom install folder option, Start Menu shortcut, optional Desktop shortcut, uninstaller, and upgrade-safe persistence).
- **Optional Portable Build:** `release/Ponpon-Portable-<version>.exe` (single-file standalone executable).
- **Bundled Companion Extension:** `browser-extension/` is copied to `resources/browser-extension/` inside the installed app directory so users can load the Anti-Distraction browser extension without separate downloads.
- **Persistent User Data:** All reminders, Break Together settings, File Drawer entries, Anti-Distraction pairings, and `first-arrival-state.json` live in `%APPDATA%\PonponDesktopPet` and are preserved across upgrades and uninstalls (`deleteAppDataOnUninstall: false`, `build/installer.nsh`).

### Building Locally on Windows

Run the commands below in **Windows PowerShell** from the project root:

```powershell
npm ci
npm run lint
npm test
npm run dist:win
node scripts/verify-windows-artifacts.mjs --mode=nsis --write-checksums
```

To build both the NSIS installer and the portable executable locally:

```powershell
npm run dist:win:all
node scripts/verify-windows-artifacts.mjs --mode=all --write-checksums
```

Build outputs are placed inside `release/` (gitignored).

## GitHub Actions CI & Automated Releases

Two workflows live under `.github/workflows/`:

### 1. Continuous Integration (`.github/workflows/windows-build.yml`)
- **Triggers:** Every push to `main` (or `master`), pull requests targeting `main` (or `master`), and manual **Run workflow** (`workflow_dispatch`, with an optional checkbox to also build the portable `.exe`).
- **Environment:** GitHub-hosted `windows-latest` runner with Node.js `22` LTS and npm lockfile caching.
- **Pipeline Steps:**
  1. `npm ci`
  2. `npm run lint` (`tsc --noEmit`)
  3. `npm test`
  4. `npm run dist:win` (or `dist:win:all` if portable is enabled on manual dispatch)
  5. `node scripts/verify-windows-artifacts.mjs` (validates `Ponpon.exe`, `resources/app.asar`, `resources/app.asar.unpacked/assets/icon.png`, `resources/browser-extension/manifest.json`, installer file size, and SHA-256 checksums)
  6. Uploads `Ponpon-Setup-<version>.exe` (and optional portable `.exe` + `SHA256SUMS.txt`) as downloadable **Workflow Artifacts** in the GitHub Actions run summary (retained for 14 days).
- Ordinary commits never publish public GitHub Releases.

### 2. Automated Tag Releases (`.github/workflows/release-windows.yml`)
- **Triggers:** Pushing a semantic version tag matching `v*` (for example `v1.0.0`).
- **Safety Validation:** Fails fast unless the tag matches `vX.Y.Z` (or `vX.Y.Z-prerelease`) **and** matches `"version"` in `package.json`.
- **Publishing:** Runs full checks (`npm ci`, `npm run lint`, `npm test`), builds both `Ponpon-Setup-<version>.exe` and `Ponpon-Portable-<version>.exe`, generates `SHA256SUMS.txt`, uploads a workflow artifact backup, and creates (or idempotently updates) the GitHub Release using `GITHUB_TOKEN`.

#### How to Publish a New Version Release

1. Update `"version"` in `package.json` (and keep `package-lock.json` synced with `npm install --package-lock-only`), then commit and push to `main`:
   ```powershell
   # Example for releasing 1.0.1
   npm version 1.0.1 --no-git-tag-version
   npm install --package-lock-only
   git add package.json package-lock.json
   git commit -m "chore: bump version to 1.0.1"
   git push origin main
   ```
2. Create and push the matching `v*` tag:
   ```powershell
   git tag v1.0.1
   git push origin v1.0.1
   ```
3. Open **GitHub -> Actions -> Release Windows Installer** to watch the build, then download the published `.exe` installers from **GitHub -> Releases**.

## Required GitHub Repository Settings

1. **Actions Workflow Permissions:** Open **Repository Settings -> Actions -> General -> Workflow permissions**:
   - **Recommended:** Keep **Read repository contents and packages permissions** as the default; `.github/workflows/release-windows.yml` explicitly requests `permissions: contents: write` at workflow scope.
   - If your organization policy restricts workflow-level elevation, switch Workflow permissions to **Read and write permissions** so `GITHUB_TOKEN` can create Releases and upload `.exe` assets.
2. **Tag Protection (Recommended):** Under **Repository Settings -> Rules / Tag protection**, restrict `v*` tags so only maintainers can trigger public releases.

## Code Signing & Windows SmartScreen

- **Unsigned Builds (Default):** Without a commercial Authenticode code-signing certificate, GitHub Actions builds cleanly without errors, but Windows Defender SmartScreen will show **"Windows protected your PC"** on unfamiliar downloads until reputation is established or the file is signed. End users who download from the official GitHub Releases page and verify `SHA256SUMS.txt` can click **More info -> Run anyway**.
- **Optional Authenticode Signing via Repository Secrets:** Both Windows workflows support standard `electron-builder` certificate injection automatically when configured in **Repository Settings -> Secrets and variables -> Actions**:
  - `CSC_LINK` — Base64-encoded `.pfx` / `.p12` Windows code-signing certificate (or an HTTPS URL accessible to the runner).
  - `CSC_KEY_PASSWORD` — Password for that `.pfx` / `.p12` certificate.
  - When either secret is absent, workflows skip signing cleanly without failing. Signing secrets are never exposed on `pull_request` runs from forks.

## Architecture

- `electron/`
  - `main.cjs` — Single-instance lock orchestration, `powerMonitor` suspend/wake forwarding, atomic `break-together-state.json`, `reminders-state.json`, & `file-drawer-state.json` persistence, IPC routing, multi-monitor listeners, clean quit
  - `reminders.cjs` — Authoritative main-process Reminders scheduler, atomic `%APPDATA%` JSON storage with `.tmp` recovery, missed-reminder handling, and silent (`silent: true`) Windows toast notifications
  - `fileDrawer.cjs` — Authoritative File Drawer store (`userData/file-drawer-state.json` lightweight metadata references), availability checks, non-destructive entry removal, and native `webContents.startDrag()` drag-out
  - `lifecycle.cjs` — Writable AppData/Temp `userData`, `sessionData`, and Chromium `disk-cache-dir` configuration + file logging (`Logs/startup.log`)
  - `firstArrival.cjs` — Durable one-time First Installation Arrival state (`first-arrival-state.json`) & upgrade receipt preservation across updates
  - `window.cjs` — Transparent, frameless, always-on-top `BrowserWindow` with `skipTaskbar`, click-through forwarding, `ready-to-show` watchdog, and renderer crash recovery
  - `tray.cjs` — Windows System Tray menu (*Break Together* + active session controls, *Reminders*, *File Drawer*, *Feed Seed, Nap, Wake, Zoomies, Hide, Play with Ball, Resize 75–150%, Show/Hide, Restore to Center, Start with Windows, Quit*)
  - `preload.cjs` — Context-isolated `window.ponponDesktop` IPC bridge (including `webUtils.getPathForFile`)
- `src/ponpon/`
  - `breakTogether/` — `timerEngine.ts` (timestamp-based Focus/Break engine with suspend/wake recovery and duplicate/notification guards), `persistence.ts` (Electron JSON + `localStorage` fallback), `types.ts`
  - `reminders/` — `validation.ts` (strict local date/time & DST gap validation), `bubblePlacement.ts` (smart pet/signpost/screen-edge collision avoidance), `engine.ts` (browser-preview scheduler & state manager), `types.ts`
  - `fileDrawer/` — `fileIcons.ts` (category & size formatting), `drawerPlacement.ts` (mini cabinet & drawer bubble layout), `engine.ts` (browser-preview reference manager), `types.ts`
  - `shaders/vertex.glsl` & `shaders/fragment.glsl` — GLSL ES 3.00 SDF raymarcher: continuous spine (rump, mid-back, chest, belly), cheeks, muzzle, whisker pads, cupped 3D ears, glossy eyes with happy/sleep eyelids, pink nose, 4 articulated limbs + paws, stubby tail, procedural golden-and-cream fur shading, plus 3D Wooden Arch House and Sunflower Seed (+25% desktop scale)
  - `animation/` — `poses.ts` (including Study Buddy & stretch poses), `eyes.ts` (including restrained focus cursor glance), `transitions.ts`, `locomotion.ts`, `stateMachine.ts` (centralized elapsed-time state machine with Break Together priority rules)
  - `behaviour/` — `autonomous.ts`, `feeding.ts`, `sleeping.ts` (75s auto-sleep), `interaction.ts` (petting, 1-click flinch, 3-click/2s zoomies, pickup/dangle/landing squash, 60s return greeting)
  - `renderer/` — `webgl2Engine.ts` (shader diagnostics, context-loss recovery, adaptive DPR quality tiers) & `overlay2d.ts` (whiskers, wood shavings nest, Study Buddy miniature book & ticking desk clock, floating hearts, `Zzz`, seed husks)
  - `ui/` — `PetStage.tsx`, `HouseContextMenu.tsx`, `TraySimulator.tsx`, `BreakTogetherPanel.tsx`, `FloatingTimerBadge.tsx`, `BreakNotificationToast.tsx`, `RemindersPanel.tsx`, `ReminderSpeechBubble.tsx`, `FileDrawerOverlay.tsx`, `DiagnosticsPanel.tsx`

## Break Together (Focus & Break Companion)

Break Together turns Ponpon into a calm, completely silent desk companion for simple **Focus** and **Break** cycles (no long breaks, no session counters, and **zero sound**).

### Launching & Controls
- **System Tray / House Menu / Preview Bar:** Select **Break Together** to configure and start a session. If a session is already running, opening Break Together shows the existing active session controls rather than starting a duplicate timer.
- **Active Tray Controls (`Break Together Controls`):** **Show Timer**, **Pause / Resume**, **Skip Current Phase**, **End Session**, and **Settings**, plus live countdown tooltip on hover.
- **Signpost Timer beside Ponpon:** Cute miniature wooden dial & plaque driven by an independent `PET_ANCHORED ↔ SCREEN_ANCHORED` anchor controller (`MM:SS` countdown while running/paused, `Break` / `Focus` when a phase completes). Only appears while a Break Together session is active (`breakActive && phase !== 'idle'`). During **Focus**, it stands beside Ponpon, disappears while Ponpon is picked up/moved, and reappears directly beside Ponpon when settled; during **Break**, it freezes stationarily when Ponpon does zoomies, detaches smoothly to a steady corner when roaming, and glides cleanly back beside Ponpon when Focus returns. Left-click pauses/resumes or starts the next phase; right-click or hover gear opens Settings.

### Configuration Options (Saved Across Restarts)
- **Focus duration:** Default `25` minutes (`1–120` min custom or quick presets).
- **Break duration:** Default `5` minutes (`1–60` min custom or quick presets).
- **Ponpon's focus personality:**
  - **Sleepy Companion (default):** Settles peacefully into its wood-shavings nest during Focus.
  - **Quiet Companion:** Sits upright beside you with calm breathing, muted cursor glances, and rare brief grooming.
  - **Study Buddy:** Reads a miniature open book and occasionally glances toward a tiny ticking desk clock.
- **Session preferences:** Automatically start breaks, Enable Ponpon's break activities, Show timer beside Ponpon, and Notification persistence (*Until dismissed*, `8s`, `15s`, `30s`).

### Architecture Notes (Timer, Sleep/Wake, & State Priorities)
- **Timestamp Timer Engine:** Remaining time is always calculated from `targetEndTimeMs - Date.now()` (or `remainingMsWhenPaused` while paused). Throttled rendering, minimized windows, OS restarts, and Windows sleep/wake (`powerMonitor` `suspend`/`resume`) recover accurately without resetting expired timers to full duration or firing duplicate alerts. While Windows is suspended, animations naturally pause with the OS; any phase that expired during sleep delivers its calm visual completion toast upon wake.
- **Interaction & Animation Priority:** Active user pickup, drag, fall, and petting keep priority while staying calm during Focus. During **Focus**, seed feeding, zoomies (including triple-click & menus), autonomous wandering, and exaggerated chest-hug animations are disabled/suppressed; completion stretches/greetings wait safely until any user drag finishes. During **Break** (when enabled), Ponpon celebrates softly and explores playfully with controlled strolling, sniffing, grooming, or occasional zoomies, then winds down cleanly when Break ends or pauses.

## Reminders (100% Silent)

- **Access:** Select **Reminders** from Ponpon's right-click context menu or the System Tray.
- **Management Panel:** Create (`+ New reminder`), edit upcoming reminders, delete reminders, and toggle **Desktop notifications** (`silent: true` Windows toast notifications alongside speech bubbles when running the Electron desktop app). Zero audio playback or sound settings exist anywhere.
- **Validation & Time Handling:** Rejects empty messages, invalid calendar dates, nonexistent spring-forward DST gap times, and past date/times using local wall-clock time; optionally schedules an early heads-up (`5m`, `10m`, `15m`, `30m`, or `1h` before).
- **Speech Bubble & Missed Notes:** Displays a charming animated speech bubble next to Ponpon that wraps long messages, avoids overlapping Ponpon or the Break Together signpost, queues close reminders cleanly, and stays dismissible. If a reminder elapses while Ponpon is hidden, minimized, or closed, it is retained once as a missed reminder and shown as a small clickable note above Ponpon's head when he next appears.

## File Drawer (Drag-In & Drag-Out)

- **Access & Mini Cabinet:** Drop files directly onto Ponpon from Windows Explorer, or open **File Drawer** from Ponpon's right-click menu or the System Tray. A miniature pastel filing cabinet appears beside Ponpon whenever files are held or hovered over Ponpon.
- **Reference-Only Storage (Non-Destructive):** Stores lightweight metadata references (`originalPath`, filename, category, byte size via `fs.statSync`) atomically in `%APPDATA%/.../file-drawer-state.json` without copying file contents into memory or moving/deleting user files. Removing a row deletes only the drawer entry. If an original file is moved or deleted, it stays visible as **Unavailable** with a **Remove** button.
- **Native Drag-Out:** Dragging an available row calls Electron's `webContents.startDrag({ file, icon })` to hand the real Windows file path to Explorer folders, browser upload inputs, email composers, or other drop-accepting apps (target support varies by the receiving Windows application; browser preview mode supports drop/list management only since web browsers have no OS file path drag-out).

## Interactions

- **Petting:** Move cursor gently back and forth over Ponpon -> happy closed `^_^` eyes + floating hearts.
- **Click:** Single click -> brief flinch. **Triple-click within 2 seconds** -> Zoomies!
- **Pickup & Drag:** Click and hold Ponpon to pick up (vertical dangle + velocity pendulum swing), release to drop with squash-and-stretch landing.
- **Wooden House:** Left-click to drop a sunflower seed; right-click for the context menu (*Feed Seed*, *Break Together*, etc.).
- **Seeds:** Drag a seed near Ponpon or let it sit on the desktop — Ponpon tracks it, walks over, holds it in both paws, puffs cheeks, and nibbles it.
- **Sleep & Wake:** Curls down into a wood-shavings nest after ~75 seconds of inactivity (or via Tray -> *Nap*). Interact or click Tray -> *Wake* to wake smoothly.
- **Hiding:** Periodically trots to the screen edge and peeks with its rounded rump & stubby tail facing out.

## Troubleshooting

- **`npm ci` fails or `npm run lint` throws `Unable to resolve @typescript/typescript-win32-x64` on Windows:** `package-lock.json` lost cross-platform `optionalDependencies` if updated incrementally on Linux. Regenerate a clean cross-platform lockfile from `package.json` (`Remove-Item package-lock.json; npm install --package-lock-only --ignore-scripts`), commit `package-lock.json`, and push again.
- **GitHub Actions fails downloading Electron or building NSIS:** Transient network issues downloading the Electron binary mirror usually clear on **Re-run failed jobs**. Confirm `build/installer.nsh`, `assets/icon.ico`, and `assets/icon.png` are committed (check `.gitignore` does not exclude `build/`).
- **Release workflow fails on tag validation:** Ensure the pushed git tag starts with `v` followed by the exact version in `package.json` (for example, `package.json` `"version": "1.0.0"` -> `git tag v1.0.0`).
- **Release workflow fails uploading release assets (403 Resource not accessible by integration):** Verify **Repository Settings -> Actions -> General -> Workflow permissions** allows `contents: write` for workflows.
- **Missing files or broken tray/toast icon in packaged `.exe`:** Verify `npm run dist:win:dir` and `node scripts/verify-windows-artifacts.mjs --mode=dir` confirm `release/win-unpacked/resources/app.asar`, `resources/app.asar.unpacked/assets/icon.png`, and `resources/browser-extension/manifest.json` exist.
- **Windows Defender SmartScreen warning:** Unsigned installers trigger SmartScreen on first launch. Click **More info -> Run anyway**, or configure `CSC_LINK` + `CSC_KEY_PASSWORD` secrets for Authenticode signing.
- **Blank window or WebGL2 error:** Check `PonponDesktopPet/Logs/startup.log` inside `%APPDATA%`. Update your Intel/AMD/NVIDIA GPU driver so WebGL2 hardware acceleration is active.
- **Pet moved off-screen after monitor change:** Right-click the System Tray icon -> **Restore to Center** (or double-click the tray icon).
- **Previous Chromium cache permission errors:** Resolved automatically by `electron/lifecycle.cjs`, which creates and tests writable `SessionData` and `DiskCache` directories before `app.whenReady()`.

## Verification Checklist

- [x] Real-time WebGL2 GLSL ES 3.00 SDF volumetric rendering (no 2D sprite rotation)
- [x] Reference-accurate side profile, front view, 3/4 view, and rear rump/tail silhouette
- [x] Smooth quadruped walk/run gait with visible alternating limb lift & ground contact
- [x] Smooth pose transitions between quadruped, upright sit, eat, groom, sleep, study, dangle, and squash
- [x] Interactive petting, 1-click flinch, 3-click zoomies, pickup/drag/land, seed feeding, wooden house, red ball, 75s auto-sleep, 60s greeting, edge peeking
- [x] **Break Together** Focus & Break companion with timestamp engine, atomic restart persistence, `powerMonitor` sleep/wake recovery, 3 focus personalities, break activities, tray controls, floating timer pill, and purely silent visual notifications
- [x] Complete Electron desktop shell with transparent click-through window, single-instance lock, writable cache paths, and full System Tray menu
- [x] Node.js v26.14.0 compatible dependencies (zero native C++/Rust build tools)

## Known Limitations

- In browser preview mode (`npm run dev`), Windows OS-level features (*Start with Windows*, desktop transparency over other apps, native tray icon, and Windows `powerMonitor` suspend/resume events) are simulated via the top-right System Tray menu and `localStorage`; run `npm start` locally on Windows for the native desktop overlay and atomic `%APPDATA%` JSON persistence.
- Hardware WebGL2 acceleration must be supported by the host Windows GPU driver; in headless Linux cloud containers without a GPU/display server, live Windows Electron desktop execution cannot be run directly and requires testing on Windows 10/11 locally.

