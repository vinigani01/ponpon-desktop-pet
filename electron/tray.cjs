'use strict';

const fs = require('fs');
const path = require('path');
const { Tray, Menu, nativeImage } = require('electron');
const { logMessage } = require('./lifecycle.cjs');

let tray = null;

function loadTrayIcon(iconPath) {
  try {
    if (fs.existsSync(iconPath)) {
      const img = nativeImage.createFromPath(iconPath);
      if (!img.isEmpty()) {
        return img.resize({ width: 16, height: 16 });
      }
    }
  } catch (err) {
    logMessage('WARN', 'Failed to load tray icon from path; using fallback image', String(err));
  }

  // Fallback 16x16 warm golden pixel buffer if icon file is missing
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dx = x - 7.5;
      const dy = y - 7.5;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d <= 6.8) {
        buf[idx] = 223;     // R
        buf[idx + 1] = 132; // G
        buf[idx + 2] = 59;  // B
        buf[idx + 3] = 255; // A
      } else {
        buf[idx + 3] = 0;
      }
    }
  }
  return nativeImage.createFromBuffer(buf, { width: size, height: size });
}

function createSystemTray({
  iconPath,
  initialScale = 1,
  initialVisible = true,
  initialHouseVisible = true,
  initialStartWithWindows = false,
  onCommand,
  onToggleVisibility,
  onRestoreCenter,
  onToggleStartup,
  onQuit,
}) {
  let currentScale = initialScale;
  let isVisible = initialVisible;
  let houseVisible = initialHouseVisible;
  let startWithWindows = initialStartWithWindows;
  let breakState = {
    active: false,
    phase: 'idle',
    paused: false,
    formattedTime: '25:00',
    floatingTimerEnabled: true,
  };
  let antiDistractionState = {
    enabled: true,
    connectionState: 'not_installed',
    exceededCount: 0,
    monitoredCount: 0,
  };

  const icon = loadTrayIcon(iconPath);
  tray = new Tray(icon);
  tray.setToolTip('Ponpon 3D Desktop Pet');

  function formatPhaseTitle(phase) {
    switch (phase) {
      case 'focus':
        return 'Focus';
      case 'focus_complete':
        return 'Focus Complete';
      case 'break':
        return 'Break';
      case 'break_complete':
        return 'Break Complete';
      default:
        return 'Ready';
    }
  }

  function updateTooltip() {
    if (!tray || tray.isDestroyed()) return;
    if (breakState.active && breakState.phase !== 'idle') {
      const status = breakState.paused ? 'Paused' : formatPhaseTitle(breakState.phase);
      tray.setToolTip(`Ponpon — Break Together (${status} · ${breakState.formattedTime})`);
    } else {
      tray.setToolTip('Ponpon 3D Desktop Pet');
    }
  }

  function rebuildMenu() {
    const breakActive = Boolean(breakState.active && breakState.phase !== 'idle');
    const isFocusPhase = Boolean(breakState.active && breakState.phase === 'focus');
    const isRunningPhase = breakState.phase === 'focus' || breakState.phase === 'break';
    const breakSection = [
      {
        label: breakActive
          ? `Break Together (${formatPhaseTitle(breakState.phase)} · ${breakState.formattedTime})`
          : 'Break Together',
        click: () => onCommand('break-open'),
      },
    ];

    if (breakActive) {
      const sessionItems = [
        {
          label: breakState.floatingTimerEnabled ? 'Show Timer (Focus Pill)' : 'Show Timer',
          click: () => onCommand('break-show-timer'),
        },
        ...(isRunningPhase
          ? [
              breakState.paused
                ? { label: 'Resume', click: () => onCommand('break-resume') }
                : { label: 'Pause', click: () => onCommand('break-pause') },
            ]
          : []),
        {
          label: 'Skip Current Phase',
          click: () => onCommand('break-skip'),
        },
        {
          label: 'End Session',
          click: () => onCommand('break-end'),
        },
        { type: 'separator' },
        {
          label: 'Settings',
          click: () => onCommand('break-open'),
        },
      ];
      breakSection.push({
        label: 'Break Together Controls',
        submenu: sessionItems,
      });
    }

    const adLabel = !antiDistractionState.enabled
      ? 'Anti-Distraction (Off)'
      : antiDistractionState.exceededCount > 0
      ? `Anti-Distraction (${antiDistractionState.exceededCount} over limit)`
      : antiDistractionState.connectionState === 'connected'
      ? `Anti-Distraction (Active · ${antiDistractionState.monitoredCount})`
      : 'Anti-Distraction Mode';

    const template = [
      { label: 'Ponpon 3D Desktop Pet', enabled: false },
      { type: 'separator' },
      ...breakSection,
      { label: adLabel, click: () => onCommand('open-anti-distraction') },
      { label: 'Reminders', click: () => onCommand('open-reminders') },
      { label: 'File Drawer', click: () => onCommand('open-file-drawer') },
      { type: 'separator' },
      { label: 'Feed Seed', enabled: !isFocusPhase, click: () => onCommand('feed-seed') },
      { label: 'Nap', click: () => onCommand('nap') },
      { label: 'Wake', click: () => onCommand('wake') },
      { label: 'Zoomies', enabled: !isFocusPhase, click: () => onCommand('zoomies') },
      { label: 'Hide', click: () => onCommand('hide-edge') },
      { label: 'Play with Ball', enabled: !isFocusPhase, click: () => onCommand('play-ball') },
      { type: 'separator' },
      {
        label: 'Resize',
        submenu: [
          {
            label: 'Small (75%)',
            type: 'radio',
            checked: Math.abs(currentScale - 0.75) < 0.05,
            click: () => {
              currentScale = 0.75;
              onCommand('set-scale', 0.75);
              rebuildMenu();
            },
          },
          {
            label: 'Normal (100%)',
            type: 'radio',
            checked: Math.abs(currentScale - 1.0) < 0.05,
            click: () => {
              currentScale = 1.0;
              onCommand('set-scale', 1.0);
              rebuildMenu();
            },
          },
          {
            label: 'Large (125%)',
            type: 'radio',
            checked: Math.abs(currentScale - 1.25) < 0.05,
            click: () => {
              currentScale = 1.25;
              onCommand('set-scale', 1.25);
              rebuildMenu();
            },
          },
          {
            label: 'Extra Large (150%)',
            type: 'radio',
            checked: Math.abs(currentScale - 1.5) < 0.05,
            click: () => {
              currentScale = 1.5;
              onCommand('set-scale', 1.5);
              rebuildMenu();
            },
          },
        ],
      },
      {
        label: houseVisible ? 'Hide House' : 'Show House',
        click: () => {
          houseVisible = !houseVisible;
          onCommand('toggle-house');
          rebuildMenu();
        },
      },
      {
        label: isVisible ? 'Hide Ponpon Window' : 'Show Ponpon Window',
        click: () => {
          isVisible = onToggleVisibility();
          rebuildMenu();
        },
      },
      {
        label: 'Restore to Center',
        click: () => {
          isVisible = true;
          onRestoreCenter();
          rebuildMenu();
        },
      },
      { type: 'separator' },
      {
        label: 'Start with Windows',
        type: 'checkbox',
        checked: startWithWindows,
        click: (menuItem) => {
          startWithWindows = onToggleStartup(menuItem.checked);
          rebuildMenu();
        },
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => onQuit(),
      },
    ];

    tray.setContextMenu(Menu.buildFromTemplate(template));
    updateTooltip();
  }

  tray.on('click', () => {
    isVisible = onToggleVisibility();
    rebuildMenu();
  });

  tray.on('double-click', () => {
    isVisible = true;
    onRestoreCenter();
    rebuildMenu();
  });

  rebuildMenu();
  logMessage('INFO', 'System tray initialized');

  return {
    setVisibleState(visible) {
      isVisible = Boolean(visible);
      rebuildMenu();
    },
    setHouseVisibleState(visible) {
      houseVisible = Boolean(visible);
      rebuildMenu();
    },
    setScaleState(scale) {
      currentScale = Number(scale) || 1;
      rebuildMenu();
    },
    setBreakTogetherState(nextBreak) {
      const merged = {
        active: Boolean(nextBreak?.active),
        phase: typeof nextBreak?.phase === 'string' ? nextBreak.phase : 'idle',
        paused: Boolean(nextBreak?.paused),
        formattedTime: typeof nextBreak?.formattedTime === 'string' ? nextBreak.formattedTime : '25:00',
        floatingTimerEnabled:
          typeof nextBreak?.floatingTimerEnabled === 'boolean' ? nextBreak.floatingTimerEnabled : true,
      };
      const changed =
        merged.active !== breakState.active ||
        merged.phase !== breakState.phase ||
        merged.paused !== breakState.paused ||
        merged.formattedTime !== breakState.formattedTime ||
        merged.floatingTimerEnabled !== breakState.floatingTimerEnabled;
      if (!changed) return;
      const structuralChange =
        merged.active !== breakState.active ||
        merged.phase !== breakState.phase ||
        merged.paused !== breakState.paused ||
        merged.floatingTimerEnabled !== breakState.floatingTimerEnabled;
      breakState = merged;
      if (structuralChange) {
        rebuildMenu();
      } else {
        // Update tooltip cleanly every second without closing an open native menu on Windows
        updateTooltip();
      }
    },
    setAntiDistractionState(nextAd) {
      const merged = {
        enabled: typeof nextAd?.enabled === 'boolean' ? nextAd.enabled : true,
        connectionState: typeof nextAd?.connectionState === 'string' ? nextAd.connectionState : 'not_installed',
        exceededCount: Number(nextAd?.exceededCount) || 0,
        monitoredCount: Number(nextAd?.monitoredCount) || 0,
      };
      if (
        merged.enabled === antiDistractionState.enabled &&
        merged.connectionState === antiDistractionState.connectionState &&
        merged.exceededCount === antiDistractionState.exceededCount &&
        merged.monitoredCount === antiDistractionState.monitoredCount
      ) {
        return;
      }
      antiDistractionState = merged;
      rebuildMenu();
    },
    destroy() {
      if (tray && !tray.isDestroyed()) {
        tray.destroy();
        tray = null;
      }
    },
  };
}

module.exports = { createSystemTray };
