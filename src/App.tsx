import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PonponStateMachine, type DrawerBoxSnapshot } from './ponpon/animation/stateMachine';
import { loadBreakTogetherState, saveBreakTogetherState } from './ponpon/breakTogether/persistence';
import { chooseSignpostPlacement, type SignpostAnchor } from './ponpon/breakTogether/signpostAnchor';
import { BreakTogetherEngine } from './ponpon/breakTogether/timerEngine';
import type { BreakEngineSnapshot, BreakTogetherConfig } from './ponpon/breakTogether/types';
import { RemindersEngine } from './ponpon/reminders/engine';
import type {
  CreateReminderInput,
  PetOverlayAnchor,
  ReminderActionResult,
  RemindersStateSnapshot,
  UpdateReminderInput,
} from './ponpon/reminders/types';
import {
  FileDrawerDragController,
  type DrawerDragStateSnapshot,
} from './ponpon/fileDrawer/dragState';
import { FileDrawerEngine } from './ponpon/fileDrawer/engine';
import type { FileDrawerAddResult, FileDrawerEntry, FileDrawerSnapshot } from './ponpon/fileDrawer/types';
import {
  loadAntiDistractionPreviewState,
  saveAntiDistractionPreviewState,
} from './ponpon/antiDistraction/persistence';
import { AntiDistractionTracker } from './ponpon/antiDistraction/tracker';
import type {
  AntiDistractionActionResult,
  AntiDistractionSettings,
  AntiDistractionSnapshot,
  AntiDistractionWarningBubble,
  ExtensionPairingStartResult,
  SubdomainMode,
} from './ponpon/antiDistraction/types';
import { WarningDialoguePicker } from './ponpon/antiDistraction/dialogue';
import { AntiDistractionPanel } from './ponpon/ui/AntiDistractionPanel';
import { BreakNotificationToast } from './ponpon/ui/BreakNotificationToast';
import { BreakTogetherPanel } from './ponpon/ui/BreakTogetherPanel';
import { DiagnosticsPanel, type PreviewBackdrop } from './ponpon/ui/DiagnosticsPanel';
import { FileDrawerOverlay } from './ponpon/ui/FileDrawerOverlay';
import { FloatingTimerBadge } from './ponpon/ui/FloatingTimerBadge';
import { PetStage } from './ponpon/ui/PetStage';
import { ReminderSpeechBubble } from './ponpon/ui/ReminderSpeechBubble';
import { RemindersPanel } from './ponpon/ui/RemindersPanel';
import { TraySimulator } from './ponpon/ui/TraySimulator';
import { FirstArrivalController } from './ponpon/firstArrival/controller';
import { loadFirstArrivalState, saveFirstArrivalProgress } from './ponpon/firstArrival/persistence';
import type { FirstArrivalBubble } from './ponpon/firstArrival/types';
import type { CameraPreset, HamsterState, QualityTier, RenderDiagnostics } from './ponpon/types';

export default function App() {
  const isElectron = Boolean(typeof window !== 'undefined' && window.ponponDesktop?.isElectron);

  const machineRef = useRef<PonponStateMachine | null>(null);
  if (!machineRef.current) {
    machineRef.current = new PonponStateMachine(
      typeof window !== 'undefined' ? window.innerWidth : 1280,
      typeof window !== 'undefined' ? window.innerHeight : 720
    );
  }

  const breakEngineRef = useRef<BreakTogetherEngine | null>(null);
  if (!breakEngineRef.current) {
    breakEngineRef.current = new BreakTogetherEngine();
  }

  const [breakSnapshot, setBreakSnapshot] = useState<BreakEngineSnapshot>(() =>
    breakEngineRef.current!.getSnapshot(Date.now())
  );
  const [breakPanelOpen, setBreakPanelOpen] = useState(false);
  const [panelHovered, setPanelHovered] = useState(false);
  const [badgeHovered, setBadgeHovered] = useState(false);
  const [toastHovered, setToastHovered] = useState(false);

  const remindersEngineRef = useRef<RemindersEngine | null>(null);
  if (!remindersEngineRef.current) {
    remindersEngineRef.current = new RemindersEngine({ desktopNotificationsSupported: false });
  }
  const [remindersSnapshot, setRemindersSnapshot] = useState<RemindersStateSnapshot>(() =>
    remindersEngineRef.current!.getSnapshot()
  );
  const [remindersPanelOpen, setRemindersPanelOpen] = useState(false);
  const [remindersPanelHovered, setRemindersPanelHovered] = useState(false);
  const [reminderBubbleHovered, setReminderBubbleHovered] = useState(false);

  const antiDistractionRef = useRef<AntiDistractionTracker | null>(null);
  if (!antiDistractionRef.current) {
    antiDistractionRef.current = new AntiDistractionTracker(
      Date.now(),
      typeof performance !== 'undefined' ? performance.now() : 0
    );
  }
  const [antiDistractionSnapshot, setAntiDistractionSnapshot] = useState<AntiDistractionSnapshot>(
    () =>
      antiDistractionRef.current!.getSnapshot(
        Date.now(),
        typeof performance !== 'undefined' ? performance.now() : 0
      )
  );
  const [antiDistractionPanelOpen, setAntiDistractionPanelOpen] = useState(false);
  const [antiDistractionPanelHovered, setAntiDistractionPanelHovered] = useState(false);
  const [activeAdWarning, setActiveAdWarning] = useState<AntiDistractionWarningBubble | null>(
    null
  );
  const [adBubbleReady, setAdBubbleReady] = useState(true);
  const previewDialogueRef = useRef<WarningDialoguePicker>(new WarningDialoguePicker());
  const lastPetBusySentRef = useRef<boolean | null>(null);

  const firstArrivalControllerRef = useRef<FirstArrivalController | null>(null);
  if (!firstArrivalControllerRef.current) {
    firstArrivalControllerRef.current = new FirstArrivalController();
  }
  const [arrivalBubble, setArrivalBubble] = useState<FirstArrivalBubble | null>(null);
  const arrivalBubbleHoveredRef = useRef(false);
  const higherPriorityBubbleActiveRef = useRef(false);

  const fileDrawerEngineRef = useRef<FileDrawerEngine | null>(null);
  if (!fileDrawerEngineRef.current) {
    fileDrawerEngineRef.current = new FileDrawerEngine();
  }
  const [fileDrawerSnapshot, setFileDrawerSnapshot] = useState<FileDrawerSnapshot>(() =>
    fileDrawerEngineRef.current!.getSnapshot()
  );
  const [fileDrawerOpen, setFileDrawerOpen] = useState(false);
  const [fileDrawerHovered, setFileDrawerHovered] = useState(false);
  const [fileDrawerBoxHovered, setFileDrawerBoxHovered] = useState(false);
  const [petFileDragHover, setPetFileDragHover] = useState(false);
  const [drawerBoxAnchor, setDrawerBoxAnchor] = useState<DrawerBoxSnapshot | undefined>(undefined);
  const dragControllerRef = useRef<FileDrawerDragController | null>(null);
  if (!dragControllerRef.current) {
    dragControllerRef.current = new FileDrawerDragController();
  }
  const [drawerDragState, setDrawerDragState] = useState<DrawerDragStateSnapshot>(() =>
    dragControllerRef.current!.getSnapshot()
  );
  const recoveryTimerRef = useRef<number | null>(null);
  const lastIgnoreMouseSentRef = useRef<boolean | null>(null);
  const [petOverlayAnchor, setPetOverlayAnchor] = useState<PetOverlayAnchor>(() => {
    const m = machineRef.current!;
    return {
      petX: m.x,
      petY: m.y,
      floorY: m.floorY,
      scale: m.scale,
      upright: m.pose.upright,
      visible: m.visible,
      width: m.width,
      height: m.height,
      houseX: m.house.x,
      houseVisible: m.house.visible,
    };
  });

  const [signpostAnchor, setSignpostAnchor] = useState<SignpostAnchor>(() => {
    const m = machineRef.current!;
    const p = chooseSignpostPlacement({
      petX: m.x,
      petY: m.y,
      floorY: m.floorY,
      vx: m.vx,
      scale: m.scale,
      width: m.width,
      visible: m.visible,
      state: m.state,
      feedingPhase: m.feedingPhase,
      houseX: m.house.x,
      houseVisible: m.house.visible,
      preferredSide: 'right',
    });
    return {
      x: p.x,
      y: m.floorY,
      scale: m.scale,
      visible: false,
      mode: 'PET_ANCHORED',
      side: p.side,
    };
  });

  const lastPersistMsRef = useRef<number>(0);
  const lastReportedTrayKeyRef = useRef<string>('');

  const [scale, setScale] = useState(1.0);
  const [petVisible, setPetVisible] = useState(true);
  const petVisibleRef = useRef(petVisible);
  petVisibleRef.current = petVisible;
  higherPriorityBubbleActiveRef.current =
    Boolean(activeAdWarning && adBubbleReady) || remindersSnapshot.activeBubbles.length > 0;
  const [houseVisible, setHouseVisible] = useState(true);
  const [startWithWindows, setStartWithWindows] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('auto');
  const [qualityOverride, setQualityOverride] = useState<QualityTier | 'auto'>('auto');
  const [backdrop, setBackdrop] = useState<PreviewBackdrop>('cream');
  const [currentState, setCurrentState] = useState<HamsterState>('idle');
  const [diagnostics, setDiagnostics] = useState<RenderDiagnostics>({
    webgl2Supported: true,
    rendererName: 'Initializing...',
    vendorName: '',
    fps: 60,
    frameTimeMs: 16.6,
    qualityTier: 'high',
    dpr: 1,
    shaderCompileMs: 0,
    contextLostCount: 0,
    fatalError: null,
  });

  const syncBreakState = useCallback(
    (options?: { reason?: 'normal' | 'wake' | 'restart'; persist?: boolean }) => {
      const engine = breakEngineRef.current!;
      const machine = machineRef.current!;
      const nowMs = Date.now();
      const reason = options?.reason ?? 'normal';

      const snap = engine.syncNow(nowMs, reason);

      machine.setBreakBehavior({
        active: snap.active,
        phase: snap.phase,
        paused: snap.paused,
        personality: snap.config.personality,
        enableBreakActivities: snap.config.enableBreakActivities,
        floatingTimerEnabled: snap.config.floatingTimerEnabled,
      });

      if (snap.reminderDue) {
        machine.triggerBreakReminder();
      }

      setBreakSnapshot(snap);

      const trayKey = `${snap.active}:${snap.phase}:${snap.paused}:${snap.formattedTime}:${snap.config.floatingTimerEnabled}`;
      if (trayKey !== lastReportedTrayKeyRef.current) {
        lastReportedTrayKeyRef.current = trayKey;
        window.ponponDesktop?.reportState({
          breakTogether: {
            active: snap.active,
            phase: snap.phase,
            paused: snap.paused,
            formattedTime: snap.formattedTime,
            floatingTimerEnabled: snap.config.floatingTimerEnabled,
          },
        });
      }

      const periodicDue = snap.active && !snap.paused && nowMs - lastPersistMsRef.current >= 5000;
      if (options?.persist || periodicDue) {
        lastPersistMsRef.current = nowMs;
        void saveBreakTogetherState(snap.config, engine.getState(), nowMs);
      }
    },
    []
  );

  // Hydrate persisted Break Together config & active session on startup
  useEffect(() => {
    let cancelled = false;
    void loadBreakTogetherState().then((saved) => {
      if (cancelled || !saved) {
        syncBreakState({ reason: 'restart', persist: false });
        return;
      }
      const engine = breakEngineRef.current!;
      engine.hydrate(saved.config, saved.timer, Date.now());
      syncBreakState({ reason: 'restart', persist: true });
    });
    return () => {
      cancelled = true;
    };
  }, [syncBreakState]);

  // One-time first-installation arrival sequence hydration & stepping
  useEffect(() => {
    let cancelled = false;
    let intervalId: number | null = null;
    const ctrl = firstArrivalControllerRef.current!;

    void loadFirstArrivalState().then((record) => {
      if (cancelled) return;
      ctrl.hydrate(record);
      if (!ctrl.isActive()) {
        machineRef.current?.setFirstArrivalState({ active: false, mode: 'none' });
        setArrivalBubble(null);
        return;
      }

      let lastTickMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      let lastBubbleId: string | null = null;

      const stepArrival = () => {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const dt = Math.min(Math.max((now - lastTickMs) / 1000, 0), 0.1);
        lastTickMs = now;
        const machine = machineRef.current;
        if (!machine) return;

        const out = ctrl.step({
          dt,
          petVisible: petVisibleRef.current && machine.visible,
          petState: machine.state,
          hugPhase: machine.hugPhase,
          feedingPhase: machine.feedingPhase,
          hasActiveSeed: machine.feeding.hasActiveSeed(),
          meaningfulCursorContact: machine.hasMeaningfulFirstArrivalContact(),
          bubbleHovered: arrivalBubbleHoveredRef.current,
          higherPriorityBubbleActive: higherPriorityBubbleActiveRef.current,
        });

        machine.setFirstArrivalState({
          active: out.active,
          mode: out.behaviorMode,
        });
        if (out.triggerCuriousNotice) {
          machine.triggerFirstArrivalNotice();
        }

        const nextBubbleId = out.bubble?.id ?? null;
        if (nextBubbleId !== lastBubbleId) {
          lastBubbleId = nextBubbleId;
          setArrivalBubble(out.bubble);
        }

        for (const patch of out.progressPatches) {
          void saveFirstArrivalProgress(patch);
        }

        if (!out.active && intervalId !== null) {
          window.clearInterval(intervalId);
          intervalId = null;
        }
      };

      stepArrival();
      intervalId = window.setInterval(stepArrival, 80);
    });

    return () => {
      cancelled = true;
      if (intervalId !== null) {
        window.clearInterval(intervalId);
      }
    };
  }, []);

  // Reliable timestamp-based tick + minimize/restore & sleep/wake recovery
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      syncBreakState({ reason: 'normal' });
    }, 250);

    const handleVisibilityOrFocus = () => {
      syncBreakState({ reason: 'normal' });
    };

    const handleBeforeUnload = () => {
      const engine = breakEngineRef.current;
      if (engine) {
        void saveBreakTogetherState(engine.getConfig(), engine.getState(), Date.now());
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [syncBreakState]);

  // Reminders synchronization (authoritative Electron main service in desktop mode, localStorage in browser preview)
  useEffect(() => {
    if (isElectron && window.ponponDesktop) {
      let cancelled = false;
      void window.ponponDesktop.getReminders?.().then((snap) => {
        if (!cancelled && snap) {
          setRemindersSnapshot(snap as RemindersStateSnapshot);
        }
      });
      const unsub = window.ponponDesktop.onRemindersSync?.((snap) => {
        if (snap) {
          setRemindersSnapshot(snap as RemindersStateSnapshot);
        }
      });
      return () => {
        cancelled = true;
        unsub?.();
      };
    }

    const remEngine = remindersEngineRef.current!;
    const initial = remEngine.loadFromLocalStorage(Date.now());
    setRemindersSnapshot(initial);

    const tickPreview = () => {
      const petAvail =
        petVisibleRef.current &&
        (typeof document === 'undefined' || document.visibilityState === 'visible');
      const { changed, snapshot } = remEngine.tick(Date.now(), petAvail);
      if (changed) {
        remEngine.saveToLocalStorage(Date.now());
        setRemindersSnapshot(snapshot);
      }
    };

    tickPreview();
    const intervalId = window.setInterval(tickPreview, 1000);
    const onUnload = () => remEngine.saveToLocalStorage(Date.now());
    window.addEventListener('focus', tickPreview);
    document.addEventListener('visibilitychange', tickPreview);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', tickPreview);
      document.removeEventListener('visibilitychange', tickPreview);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [isElectron]);

  // Keep Electron main process informed whether Ponpon pet is currently visible on the stage
  useEffect(() => {
    window.ponponDesktop?.reportState({ petVisible });
    if (!isElectron && petVisible) {
      const remEngine = remindersEngineRef.current!;
      const { changed, snapshot } = remEngine.tick(
        Date.now(),
        typeof document === 'undefined' || document.visibilityState === 'visible'
      );
      if (changed) {
        remEngine.saveToLocalStorage(Date.now());
        setRemindersSnapshot(snapshot);
      }
    }
  }, [petVisible, isElectron]);

  const triggerBallKickIntervention = useCallback((warning: AntiDistractionWarningBubble) => {
    setActiveAdWarning(warning);
    const machine = machineRef.current;
    const kicked = machine ? machine.commandAntiDistractionKickBall() : false;
    setAdBubbleReady(!kicked);
  }, []);

  // Synchronize Anti-Distraction warning speech bubble timing with Kick the Ball screen impact/rebound
  useEffect(() => {
    if (!activeAdWarning || adBubbleReady) return;

    const checkInterval = window.setInterval(() => {
      const phase = machineRef.current?.getKickBallPhase() ?? 'IDLE';
      if (
        phase === 'SCREEN_IMPACT' ||
        phase === 'REBOUND_BOUNCE_AND_ROLL' ||
        phase === 'PET_RECOVER' ||
        phase === 'IDLE'
      ) {
        setAdBubbleReady(true);
      }
    }, 90);

    const safetyTimeout = window.setTimeout(() => {
      setAdBubbleReady(true);
    }, 3200);

    return () => {
      window.clearInterval(checkInterval);
      window.clearTimeout(safetyTimeout);
    };
  }, [activeAdWarning, adBubbleReady]);

  // Anti-Distraction synchronization (authoritative Electron service in desktop mode, localStorage in preview)
  useEffect(() => {
    if (isElectron && window.ponponDesktop) {
      let cancelled = false;
      void window.ponponDesktop.getAntiDistractionSnapshot?.().then((snap) => {
        if (!cancelled && snap) {
          const typed = snap as AntiDistractionSnapshot;
          setAntiDistractionSnapshot(typed);
          if (!typed.activeWarning) {
            setActiveAdWarning(null);
          }
        }
      });

      const unsubSync = window.ponponDesktop.onAntiDistractionSync?.((snap) => {
        if (snap) {
          const typed = snap as AntiDistractionSnapshot;
          setAntiDistractionSnapshot(typed);
          if (!typed.activeWarning) {
            setActiveAdWarning(null);
          }
        }
      });

      const unsubIntervene = window.ponponDesktop.onAntiDistractionIntervene?.((bubble) => {
        if (bubble) {
          triggerBallKickIntervention(bubble as AntiDistractionWarningBubble);
        }
      });

      const busyTimer = window.setInterval(() => {
        const busy = machineRef.current ? machineRef.current.isBusyForIntervention() : false;
        if (busy !== lastPetBusySentRef.current) {
          lastPetBusySentRef.current = busy;
          window.ponponDesktop?.reportState({ petBusy: busy });
        }
      }, 300);

      return () => {
        cancelled = true;
        unsubSync?.();
        unsubIntervene?.();
        window.clearInterval(busyTimer);
      };
    }

    const tracker = antiDistractionRef.current!;
    const monoNow = typeof performance !== 'undefined' ? performance.now() : 0;
    const saved = loadAntiDistractionPreviewState();
    tracker.hydrate(saved, Date.now(), monoNow);
    setAntiDistractionSnapshot(tracker.getSnapshot(Date.now(), monoNow));
    return undefined;
  }, [isElectron, triggerBallKickIntervention]);

  const applyElectronIgnoreMouse = useCallback(
    (shouldIgnore: boolean, options?: { force?: boolean; syncOnly?: boolean }) => {
      if (!isElectron || !window.ponponDesktop) return;
      const curDrag = dragControllerRef.current?.getSnapshot();
      if (curDrag?.interactiveBlocked && !shouldIgnore) {
        return;
      }
      if (options?.syncOnly) {
        lastIgnoreMouseSentRef.current = shouldIgnore;
        return;
      }
      if (options?.force || lastIgnoreMouseSentRef.current !== shouldIgnore) {
        lastIgnoreMouseSentRef.current = shouldIgnore;
        window.ponponDesktop.setIgnoreMouseEvents(shouldIgnore);
      }
    },
    [isElectron]
  );

  const handleDirectInteractiveHint = useCallback(() => {
    const curDrag = dragControllerRef.current?.getSnapshot();
    if (curDrag?.interactiveBlocked) return;
    applyElectronIgnoreMouse(false);
  }, [applyElectronIgnoreMouse]);

  useEffect(() => {
    const ctrl = dragControllerRef.current!;
    return ctrl.subscribe((snap) => {
      setDrawerDragState(snap);
    });
  }, []);

  const scheduleRecoveryClear = useCallback(() => {
    if (recoveryTimerRef.current !== null) {
      window.clearTimeout(recoveryTimerRef.current);
    }
    recoveryTimerRef.current = window.setTimeout(() => {
      recoveryTimerRef.current = null;
      dragControllerRef.current?.forceClearRecovery();
    }, 170);
  }, []);

  // File Drawer synchronization (authoritative Electron main manifest in desktop mode, localStorage in preview)
  useEffect(() => {
    if (isElectron && window.ponponDesktop) {
      let cancelled = false;
      void window.ponponDesktop.getFileDrawer?.().then((snap) => {
        if (!cancelled && snap) {
          setFileDrawerSnapshot(snap as FileDrawerSnapshot);
        }
      });
      const unsub = window.ponponDesktop.onFileDrawerSync?.((snap) => {
        if (snap) {
          setFileDrawerSnapshot(snap as FileDrawerSnapshot);
        }
      });
      const unsubDragEnd = window.ponponDesktop.onDrawerDragEnd?.((info) => {
        // Main process restores setIgnoreMouseEvents(true, { forward: true }) when DoDragDrop ends.
        lastIgnoreMouseSentRef.current = true;
        const ctrl = dragControllerRef.current!;
        const cur = ctrl.getSnapshot();
        if (cur.interactiveBlocked) {
          const outcome = info?.ok ? 'completed' : info?.reason === 'cancelled' ? 'cancelled' : 'failed';
          ctrl.finishDrag(cur.activeDragId, outcome, Date.now(), info?.reason ?? null);
          scheduleRecoveryClear();
        }
      });
      return () => {
        cancelled = true;
        unsub?.();
        unsubDragEnd?.();
      };
    }

    const drawerEngine = fileDrawerEngineRef.current!;
    setFileDrawerSnapshot(drawerEngine.loadFromLocalStorage());
    return undefined;
  }, [isElectron, scheduleRecoveryClear]);

  // Reset drag hover/self-drag flags reliably when OS/browser drag ends
  useEffect(() => {
    const clearDragState = () => {
      machineRef.current?.setFileDropHover(false);
      setPetFileDragHover(false);
      const ctrl = dragControllerRef.current!;
      const cur = ctrl.getSnapshot();
      // In preview mode (or if HTML5 drag ended locally before native handoff), recover cleanly
      if (!isElectron || cur.phase === 'starting') {
        if (cur.interactiveBlocked) {
          ctrl.finishDrag(cur.activeDragId, 'cancelled', Date.now(), 'dom-dragend');
          scheduleRecoveryClear();
        }
      }
    };
    window.addEventListener('dragend', clearDragState);
    window.addEventListener('drop', clearDragState);
    return () => {
      window.removeEventListener('dragend', clearDragState);
      window.removeEventListener('drop', clearDragState);
      if (recoveryTimerRef.current !== null) {
        window.clearTimeout(recoveryTimerRef.current);
        recoveryTimerRef.current = null;
      }
    };
  }, [isElectron, scheduleRecoveryClear]);

  const handleTrayAction = useCallback(
    (action: string, value?: unknown) => {
      const m = machineRef.current!;
      const engine = breakEngineRef.current!;
      const nowMs = Date.now();

      switch (action) {
        case 'break-open':
          setBreakPanelOpen(true);
          break;
        case 'open-anti-distraction':
          setAntiDistractionPanelOpen(true);
          break;
        case 'open-reminders':
          setRemindersPanelOpen(true);
          break;
        case 'open-file-drawer':
          setFileDrawerOpen(true);
          if (isElectron && window.ponponDesktop?.refreshFileDrawer) {
            void window.ponponDesktop.refreshFileDrawer().then((snap) => {
              if (snap) setFileDrawerSnapshot(snap as FileDrawerSnapshot);
            });
          }
          break;
        case 'break-show-timer': {
          const cur = engine.getSnapshot(nowMs);
          engine.updateConfig({ floatingTimerEnabled: true });
          if (!cur.active || cur.phase === 'idle') {
            setBreakPanelOpen(true);
          }
          syncBreakState({ reason: 'normal', persist: true });
          break;
        }
        case 'break-toggle-floating': {
          const cur = engine.getConfig();
          engine.updateConfig({ floatingTimerEnabled: !cur.floatingTimerEnabled });
          syncBreakState({ reason: 'normal', persist: true });
          break;
        }
        case 'break-pause':
          engine.pause(nowMs);
          syncBreakState({ reason: 'normal', persist: true });
          break;
        case 'break-resume':
          engine.resume(nowMs);
          syncBreakState({ reason: 'normal', persist: true });
          break;
        case 'break-skip':
          engine.skipPhase(nowMs);
          syncBreakState({ reason: 'normal', persist: true });
          break;
        case 'break-end':
          engine.endSession(nowMs);
          syncBreakState({ reason: 'normal', persist: true });
          break;
        case 'power-suspend':
          lastPersistMsRef.current = nowMs;
          void saveBreakTogetherState(engine.getConfig(), engine.getState(), nowMs);
          break;
        case 'power-resume':
          syncBreakState({ reason: 'wake', persist: true });
          break;
        case 'feed-seed':
          m.commandFeedSeed(true);
          break;
        case 'nap':
          m.commandNap();
          break;
        case 'wake':
          m.commandWake();
          break;
        case 'zoomies':
          m.commandZoomies();
          break;
        case 'hide-edge':
          m.commandHideAtEdge();
          break;
        case 'play-ball':
          m.commandPlayBall();
          break;
        case 'kick-ball':
          m.commandKickBall();
          break;
        case 'dismiss-ball':
          m.commandDismissBall();
          break;
        case 'toggle-house':
          m.house.visible = !m.house.visible;
          setHouseVisible(m.house.visible);
          break;
        case 'toggle-visibility':
          m.visible = !m.visible;
          setPetVisible(m.visible);
          break;
        case 'restore-center':
          m.restoreToCenter();
          setPetVisible(true);
          break;
        case 'set-scale': {
          const nextScale = Number(value) || 1;
          m.setScale(nextScale);
          setScale(nextScale);
          break;
        }
        default:
          break;
      }
    },
    [syncBreakState]
  );

  const handleSaveBreakConfig = useCallback(
    (nextConfig: BreakTogetherConfig, options?: { startFocusNow?: boolean }) => {
      const engine = breakEngineRef.current!;
      const nowMs = Date.now();
      engine.updateConfig(nextConfig);
      if (options?.startFocusNow) {
        engine.startFocus(nowMs, { forceRestart: true });
      }
      syncBreakState({ reason: 'normal', persist: true });
    },
    [syncBreakState]
  );

  const handleStartBreakNow = useCallback(() => {
    const engine = breakEngineRef.current!;
    engine.startBreak(Date.now(), { emitStartNotification: false, reason: 'normal' });
    syncBreakState({ reason: 'normal', persist: true });
  }, [syncBreakState]);

  const handleStartFocusNow = useCallback(() => {
    const engine = breakEngineRef.current!;
    engine.startFocus(Date.now(), { forceRestart: true });
    syncBreakState({ reason: 'normal', persist: true });
  }, [syncBreakState]);

  const handleDismissNotification = useCallback(() => {
    const engine = breakEngineRef.current!;
    engine.dismissNotification();
    syncBreakState({ reason: 'normal', persist: true });
  }, [syncBreakState]);

  const handleForcePoseState = (poseId: string) => {
    const m = machineRef.current!;
    m.sleep.resetInactivity();
    if (poseId === 'eat') {
      m.commandFeedSeed(false);
      m.transitionTo('eat', 5.0);
    } else if (poseId === 'zoomies') {
      m.commandZoomies();
    } else if (poseId === 'sleep') {
      m.commandNap();
    } else if (poseId === 'hide-edge') {
      m.commandHideAtEdge();
    } else if (poseId === 'walk') {
      m.moveTargetX = m.x < m.width * 0.5 ? m.width - 100 : 100;
      m.transitionTo('walk', 4.5);
    } else if (poseId === 'pickup') {
      m.y = Math.max(120, m.floorY - 120);
      m.transitionTo('drag', 4.0);
    } else if (poseId === 'pet') {
      m.transitionTo('pet', 3.5);
      m.emitParticle('heart', m.x, m.y - 125 * m.scale);
    } else if (poseId === 'groom') {
      m.transitionTo('groom', 4.0);
    } else {
      m.y = m.floorY;
      m.transitionTo('idle', 4.0);
    }
  };

  const handleCreateReminder = useCallback(
    async (input: CreateReminderInput): Promise<ReminderActionResult> => {
      if (isElectron && window.ponponDesktop?.createReminder) {
        const res = (await window.ponponDesktop.createReminder(
          input as unknown as Record<string, unknown>
        )) as ReminderActionResult;
        if (res.snapshot) setRemindersSnapshot(res.snapshot);
        return res;
      }
      const remEngine = remindersEngineRef.current!;
      const res = remEngine.createReminder(input, Date.now());
      if (res.ok && res.snapshot) {
        remEngine.saveToLocalStorage(Date.now());
        setRemindersSnapshot(res.snapshot);
      }
      return res;
    },
    [isElectron]
  );

  const handleUpdateReminder = useCallback(
    async (input: UpdateReminderInput): Promise<ReminderActionResult> => {
      if (isElectron && window.ponponDesktop?.updateReminder) {
        const res = (await window.ponponDesktop.updateReminder(
          input as unknown as Record<string, unknown>
        )) as ReminderActionResult;
        if (res.snapshot) setRemindersSnapshot(res.snapshot);
        return res;
      }
      const remEngine = remindersEngineRef.current!;
      const res = remEngine.updateReminder(input, Date.now());
      if (res.ok && res.snapshot) {
        remEngine.saveToLocalStorage(Date.now());
        setRemindersSnapshot(res.snapshot);
      }
      return res;
    },
    [isElectron]
  );

  const handleDeleteReminder = useCallback(
    async (id: string): Promise<ReminderActionResult> => {
      if (isElectron && window.ponponDesktop?.deleteReminder) {
        const res = (await window.ponponDesktop.deleteReminder(id)) as ReminderActionResult;
        if (res.snapshot) setRemindersSnapshot(res.snapshot);
        return res;
      }
      const remEngine = remindersEngineRef.current!;
      const res = remEngine.deleteReminder(id);
      if (res.ok && res.snapshot) {
        remEngine.saveToLocalStorage(Date.now());
        setRemindersSnapshot(res.snapshot);
      }
      return res;
    },
    [isElectron]
  );

  const handleToggleReminderNotifications = useCallback(
    async (enabled: boolean) => {
      if (isElectron && window.ponponDesktop?.setReminderSettings) {
        const res = (await window.ponponDesktop.setReminderSettings({
          desktopNotificationsEnabled: enabled,
        })) as ReminderActionResult;
        if (res.snapshot) setRemindersSnapshot(res.snapshot);
        return;
      }
      const remEngine = remindersEngineRef.current!;
      const snap = remEngine.setDesktopNotificationsEnabled(enabled);
      remEngine.saveToLocalStorage(Date.now());
      setRemindersSnapshot(snap);
    },
    [isElectron]
  );

  const handleDismissReminderBubble = useCallback(
    async (bubbleId: string) => {
      if (isElectron && window.ponponDesktop?.dismissReminderBubble) {
        const snap = (await window.ponponDesktop.dismissReminderBubble(
          bubbleId
        )) as RemindersStateSnapshot | null;
        if (snap) setRemindersSnapshot(snap);
        return;
      }
      const remEngine = remindersEngineRef.current!;
      const snap = remEngine.dismissBubble(bubbleId);
      remEngine.saveToLocalStorage(Date.now());
      setRemindersSnapshot(snap);
    },
    [isElectron]
  );

  const handleAcknowledgeMissedReminder = useCallback(
    async (id?: string) => {
      if (isElectron && window.ponponDesktop?.acknowledgeMissedReminder) {
        const snap = (await window.ponponDesktop.acknowledgeMissedReminder(
          id
        )) as RemindersStateSnapshot | null;
        if (snap) setRemindersSnapshot(snap);
        return;
      }
      const remEngine = remindersEngineRef.current!;
      const snap = remEngine.acknowledgeMissed(id);
      remEngine.saveToLocalStorage(Date.now());
      setRemindersSnapshot(snap);
    },
    [isElectron]
  );

  const handleDismissArrivalBubble = useCallback(() => {
    const ctrl = firstArrivalControllerRef.current;
    if (!ctrl || !ctrl.isActive()) {
      setArrivalBubble(null);
      return;
    }
    const patches = ctrl.dismissCurrentBubble();
    setArrivalBubble(null);
    if (!ctrl.isActive()) {
      machineRef.current?.setFirstArrivalState({ active: false, mode: 'none' });
    }
    for (const patch of patches) {
      void saveFirstArrivalProgress(patch);
    }
  }, []);

  const handleArrivalBubbleHoverChange = useCallback((hovering: boolean) => {
    arrivalBubbleHoveredRef.current = hovering;
  }, []);

  const handleAddAntiDistractionSite = useCallback(
    async (input: {
      domain: string;
      hours: number;
      minutes: number;
      subdomainMode: SubdomainMode;
    }): Promise<AntiDistractionActionResult> => {
      if (isElectron && window.ponponDesktop?.addAntiDistractionSite) {
        const res = (await window.ponponDesktop.addAntiDistractionSite(
          input as unknown as Record<string, unknown>
        )) as AntiDistractionActionResult;
        if (res.snapshot) setAntiDistractionSnapshot(res.snapshot);
        return res;
      }
      const tracker = antiDistractionRef.current!;
      const mono = typeof performance !== 'undefined' ? performance.now() : 0;
      const res = tracker.addSiteRule(input, Date.now(), mono);
      if (res.ok && res.snapshot) {
        saveAntiDistractionPreviewState(tracker.toPersistedPayload(Date.now()));
        setAntiDistractionSnapshot(res.snapshot);
      }
      return res;
    },
    [isElectron]
  );

  const handleUpdateAntiDistractionSite = useCallback(
    async (input: {
      id: string;
      hours?: number;
      minutes?: number;
      subdomainMode?: SubdomainMode;
      enabled?: boolean;
    }): Promise<AntiDistractionActionResult> => {
      if (isElectron && window.ponponDesktop?.updateAntiDistractionSite) {
        const res = (await window.ponponDesktop.updateAntiDistractionSite(
          input as unknown as Record<string, unknown>
        )) as AntiDistractionActionResult;
        if (res.snapshot) setAntiDistractionSnapshot(res.snapshot);
        return res;
      }
      const tracker = antiDistractionRef.current!;
      const mono = typeof performance !== 'undefined' ? performance.now() : 0;
      const res = tracker.updateSiteRule(input, Date.now(), mono);
      if (res.ok && res.snapshot) {
        saveAntiDistractionPreviewState(tracker.toPersistedPayload(Date.now()));
        setAntiDistractionSnapshot(res.snapshot);
      }
      return res;
    },
    [isElectron]
  );

  const handleRemoveAntiDistractionSite = useCallback(
    async (id: string): Promise<AntiDistractionActionResult> => {
      if (isElectron && window.ponponDesktop?.removeAntiDistractionSite) {
        const res = (await window.ponponDesktop.removeAntiDistractionSite(
          id
        )) as AntiDistractionActionResult;
        if (res.snapshot) setAntiDistractionSnapshot(res.snapshot);
        return res;
      }
      const tracker = antiDistractionRef.current!;
      const mono = typeof performance !== 'undefined' ? performance.now() : 0;
      const res = tracker.removeSiteRule(id, Date.now(), mono);
      if (res.ok && res.snapshot) {
        saveAntiDistractionPreviewState(tracker.toPersistedPayload(Date.now()));
        setAntiDistractionSnapshot(res.snapshot);
      }
      return res;
    },
    [isElectron]
  );

  const handleUpdateAntiDistractionSettings = useCallback(
    async (partial: Partial<AntiDistractionSettings>): Promise<AntiDistractionActionResult> => {
      if (isElectron && window.ponponDesktop?.updateAntiDistractionSettings) {
        const res = (await window.ponponDesktop.updateAntiDistractionSettings(
          partial as unknown as Record<string, unknown>
        )) as AntiDistractionActionResult;
        if (res.snapshot) setAntiDistractionSnapshot(res.snapshot);
        return res;
      }
      const tracker = antiDistractionRef.current!;
      const mono = typeof performance !== 'undefined' ? performance.now() : 0;
      const res = tracker.updateSettings(partial, Date.now(), mono);
      if (res.ok && res.snapshot) {
        saveAntiDistractionPreviewState(tracker.toPersistedPayload(Date.now()));
        setAntiDistractionSnapshot(res.snapshot);
      }
      return res;
    },
    [isElectron]
  );

  const handleResetAntiDistractionUsage = useCallback(
    async (domain?: string) => {
      if (isElectron && window.ponponDesktop?.resetAntiDistractionUsage) {
        const snap = (await window.ponponDesktop.resetAntiDistractionUsage(
          domain
        )) as AntiDistractionSnapshot | null;
        if (snap) setAntiDistractionSnapshot(snap);
        setActiveAdWarning(null);
        return;
      }
      const tracker = antiDistractionRef.current!;
      const mono = typeof performance !== 'undefined' ? performance.now() : 0;
      const snap = tracker.resetDailyUsage(domain, Date.now(), mono);
      saveAntiDistractionPreviewState(tracker.toPersistedPayload(Date.now()));
      setAntiDistractionSnapshot(snap);
      setActiveAdWarning(null);
    },
    [isElectron]
  );

  const handleDeleteAntiDistractionHistory = useCallback(async () => {
    if (isElectron && window.ponponDesktop?.deleteAntiDistractionHistory) {
      const snap =
        (await window.ponponDesktop.deleteAntiDistractionHistory()) as AntiDistractionSnapshot | null;
      if (snap) setAntiDistractionSnapshot(snap);
      setActiveAdWarning(null);
      return;
    }
    const tracker = antiDistractionRef.current!;
    const mono = typeof performance !== 'undefined' ? performance.now() : 0;
    const snap = tracker.deleteUsageHistory(Date.now(), mono);
    saveAntiDistractionPreviewState(tracker.toPersistedPayload(Date.now()));
    setAntiDistractionSnapshot(snap);
    setActiveAdWarning(null);
  }, [isElectron]);

  const handleStartAntiDistractionPairing =
    useCallback(async (): Promise<ExtensionPairingStartResult> => {
      if (isElectron && window.ponponDesktop?.startAntiDistractionPairing) {
        return (await window.ponponDesktop.startAntiDistractionPairing()) as ExtensionPairingStartResult;
      }
      return {
        ok: false,
        port: null,
        pairingCode: null,
        expiresAtMs: null,
        error: 'Pairing requires the Windows Electron app.',
      };
    }, [isElectron]);

  const handleUnpairAntiDistraction = useCallback(async () => {
    if (isElectron && window.ponponDesktop?.unpairAntiDistractionExtension) {
      const snap =
        (await window.ponponDesktop.unpairAntiDistractionExtension()) as AntiDistractionSnapshot | null;
      if (snap) setAntiDistractionSnapshot(snap);
    }
  }, [isElectron]);

  const handleDismissAntiDistractionWarning = useCallback(
    async (options?: { id?: string; muteForToday?: boolean }) => {
      setActiveAdWarning(null);
      if (isElectron && window.ponponDesktop?.dismissAntiDistractionWarning) {
        const snap = (await window.ponponDesktop.dismissAntiDistractionWarning(
          options
        )) as AntiDistractionSnapshot | null;
        if (snap) setAntiDistractionSnapshot(snap);
        return;
      }
      const tracker = antiDistractionRef.current!;
      const mono = typeof performance !== 'undefined' ? performance.now() : 0;
      tracker.dismissActiveWarning(options, Date.now(), mono);
      saveAntiDistractionPreviewState(tracker.toPersistedPayload(Date.now()));
      setAntiDistractionSnapshot(tracker.getSnapshot(Date.now(), mono));
    },
    [isElectron]
  );

  const handleSimulatePreviewWarning = useCallback(
    (domain: string) => {
      const matchedRule = antiDistractionSnapshot.rules.find((r) => r.domain === domain);
      const limitSeconds = matchedRule?.dailyLimitSeconds ?? 900;
      const bubble: AntiDistractionWarningBubble = {
        id: `preview_${Date.now()}`,
        domain,
        message: previewDialogueRef.current.pick(domain, limitSeconds),
        elapsedSeconds: limitSeconds,
        limitSeconds,
        interventionsToday: 1,
        createdAtMs: Date.now(),
        triggeredKickBall: true,
      };
      setAntiDistractionPanelOpen(false);
      triggerBallKickIntervention(bubble);
    },
    [antiDistractionSnapshot.rules, triggerBallKickIntervention]
  );

  const handleDropFiles = useCallback(
    async (files: FileList) => {
      const list = Array.from(files);
      if (list.length === 0) return;

      if (isElectron && window.ponponDesktop?.addDrawerFiles) {
        const paths = list
          .map((file) => window.ponponDesktop?.getPathForFile?.(file) ?? null)
          .filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
        const res = (await window.ponponDesktop.addDrawerFiles(paths)) as FileDrawerAddResult | undefined;
        if (res?.snapshot) {
          setFileDrawerSnapshot(res.snapshot);
        }
        if (res && res.addedCount > 0) {
          machineRef.current?.triggerFileDropReaction();
        }
        return;
      }

      const drawerEngine = fileDrawerEngineRef.current!;
      const candidates = list.map((file) => ({
        originalPath: `preview://${file.name}#${file.size}`,
        name: file.name,
        sizeBytes: file.size,
      }));
      const res = drawerEngine.addCandidates(candidates, { sourceKind: 'preview', nowMs: Date.now() });
      drawerEngine.saveToLocalStorage(Date.now());
      setFileDrawerSnapshot(res.snapshot);
      if (res.addedCount > 0) {
        machineRef.current?.triggerFileDropReaction();
      }
    },
    [isElectron]
  );

  const handleRemoveDrawerEntry = useCallback(
    async (id: string) => {
      if (isElectron && window.ponponDesktop?.removeDrawerFile) {
        const res = (await window.ponponDesktop.removeDrawerFile(id)) as { snapshot?: FileDrawerSnapshot } | undefined;
        if (res?.snapshot) {
          setFileDrawerSnapshot(res.snapshot);
        }
        return;
      }
      const drawerEngine = fileDrawerEngineRef.current!;
      const snap = drawerEngine.removeEntry(id);
      drawerEngine.saveToLocalStorage(Date.now());
      setFileDrawerSnapshot(snap);
    },
    [isElectron]
  );

  const handleStartDrawerDragOut = useCallback(
    (entry: FileDrawerEntry, e: React.DragEvent<HTMLDivElement>) => {
      const ctrl = dragControllerRef.current!;
      if (!entry.available) {
        e.preventDefault();
        return;
      }

      if (isElectron && entry.sourceKind === 'reference' && window.ponponDesktop?.startDrawerFileDrag) {
        e.preventDefault();
        const dragId = ctrl.beginDrag(entry);
        if (dragId === null) {
          return;
        }
        ctrl.markNativeDragRunning(dragId);
        setFileDrawerHovered(false);
        setFileDrawerBoxHovered(false);
        // Main process validates entry & toggles click-through atomically inside startDrag.
        lastIgnoreMouseSentRef.current = true;

        void (async () => {
          let result: { ok: boolean; reason?: string; snapshot?: unknown } | undefined;
          try {
            result = await window.ponponDesktop?.startDrawerFileDrag?.(entry.id);
          } catch {
            result = { ok: false, reason: 'ipc-error' };
          } finally {
            lastIgnoreMouseSentRef.current = true;
            if (result?.snapshot) {
              setFileDrawerSnapshot(result.snapshot as FileDrawerSnapshot);
            }
            const outcome = result?.ok
              ? 'completed'
              : result?.reason === 'cancelled'
              ? 'cancelled'
              : 'failed';
            if (ctrl.finishDrag(dragId, outcome, Date.now(), result?.reason ?? null)) {
              scheduleRecoveryClear();
            }
          }
        })();
        return;
      }

      const dragId = ctrl.beginDrag(entry);
      if (dragId === null) {
        e.preventDefault();
        return;
      }
      ctrl.markNativeDragRunning(dragId);
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setData('text/plain', entry.name);
      // Fallback clear in preview mode if native dragend is skipped
      window.setTimeout(() => {
        if (ctrl.getSnapshot().activeDragId === dragId) {
          ctrl.finishDrag(dragId, 'completed', Date.now(), 'preview-timeout');
          scheduleRecoveryClear();
        }
      }, 4000);
    },
    [isElectron, scheduleRecoveryClear]
  );

  const handleToggleFileDrawer = useCallback(() => {
    setFileDrawerOpen((prev) => {
      const next = !prev;
      if (next && isElectron && window.ponponDesktop?.refreshFileDrawer) {
        void window.ponponDesktop.refreshFileDrawer().then((snap) => {
          if (snap) setFileDrawerSnapshot(snap as FileDrawerSnapshot);
        });
      }
      return next;
    });
  }, [isElectron]);

  const externalUiInteractive =
    !drawerDragState.interactiveBlocked &&
    (breakPanelOpen ||
      remindersPanelOpen ||
      antiDistractionPanelOpen ||
      panelHovered ||
      remindersPanelHovered ||
      antiDistractionPanelHovered ||
      badgeHovered ||
      toastHovered ||
      reminderBubbleHovered ||
      fileDrawerHovered ||
      fileDrawerBoxHovered ||
      petFileDragHover);

  const fileDrawerVisualState = useMemo(
    () => ({
      open: fileDrawerOpen,
      fileCount: fileDrawerSnapshot.entries.length,
      dragOverActive: petFileDragHover,
      boxHovered: fileDrawerBoxHovered,
    }),
    [fileDrawerOpen, fileDrawerSnapshot.entries.length, petFileDragHover, fileDrawerBoxHovered]
  );

  const bgClass = isElectron
    ? 'electron-transparent-bg'
    : backdrop === 'wallpaper'
    ? 'desktop-wallpaper-bg'
    : 'desktop-preview-bg';

  return (
    <main className={`relative w-screen h-screen overflow-hidden ${bgClass}`}>
      <PetStage
        machineRef={machineRef as React.MutableRefObject<PonponStateMachine>}
        cameraPreset={cameraPreset}
        qualityOverride={qualityOverride}
        externalUiInteractive={externalUiInteractive}
        forceClickThrough={drawerDragState.interactiveBlocked}
        suppressFileDropHover={drawerDragState.suppressSelfDrop}
        fileDrawerVisualState={fileDrawerVisualState}
        onSyncIgnoreMouse={applyElectronIgnoreMouse}
        onBreakAction={handleTrayAction}
        onSignpostAnchorChange={setSignpostAnchor}
        onPetOverlayAnchorChange={setPetOverlayAnchor}
        onDrawerBoxAnchorChange={setDrawerBoxAnchor}
        onFileDragHoverChange={setPetFileDragHover}
        onDropFilesOnPet={(files) => void handleDropFiles(files)}
        onDiagnosticsUpdate={setDiagnostics}
        onStateChange={setCurrentState}
        onSyncExternalScale={setScale}
        onSyncHouseVisibility={setHouseVisible}
        onSyncPetVisibility={setPetVisible}
      />

      <FloatingTimerBadge
        snapshot={breakSnapshot}
        anchor={signpostAnchor}
        onStartFocus={handleStartFocusNow}
        onStartBreak={handleStartBreakNow}
        onPause={() => handleTrayAction('break-pause')}
        onResume={() => handleTrayAction('break-resume')}
        onOpenPanel={() => setBreakPanelOpen(true)}
        onInteractiveHoverChange={setBadgeHovered}
      />

      <FileDrawerOverlay
        open={fileDrawerOpen}
        snapshot={fileDrawerSnapshot}
        isElectron={isElectron}
        dragOverActive={petFileDragHover}
        dragOutActive={drawerDragState.interactiveBlocked}
        petAnchor={petOverlayAnchor}
        drawerBoxAnchor={drawerBoxAnchor}
        signpostAnchor={signpostAnchor}
        toastVisible={Boolean(breakSnapshot.pendingNotification)}
        reminderBubbleActive={
          remindersSnapshot.activeBubbles.length > 0 ||
          remindersSnapshot.missedReminders.length > 0 ||
          Boolean(activeAdWarning && adBubbleReady) ||
          Boolean(arrivalBubble)
        }
        onToggleOpen={handleToggleFileDrawer}
        onClose={() => setFileDrawerOpen(false)}
        onDropFiles={(files) => void handleDropFiles(files)}
        onRemoveEntry={(id) => void handleRemoveDrawerEntry(id)}
        onStartDragOut={handleStartDrawerDragOut}
        onDirectInteractiveHint={handleDirectInteractiveHint}
        onMoveDrawerBox={(nextX, nextY) => machineRef.current?.moveDrawerBoxManual(nextX, nextY)}
        onBoxHoverChange={setFileDrawerBoxHovered}
        onInteractiveHoverChange={setFileDrawerHovered}
      />

      <ReminderSpeechBubble
        activeBubbles={remindersSnapshot.activeBubbles}
        missedReminders={remindersSnapshot.missedReminders}
        antiDistractionWarning={activeAdWarning}
        antiDistractionReadyToShow={adBubbleReady}
        arrivalBubble={arrivalBubble}
        petAnchor={petOverlayAnchor}
        signpostAnchor={signpostAnchor}
        toastVisible={Boolean(breakSnapshot.pendingNotification)}
        onDismissBubble={(id) => void handleDismissReminderBubble(id)}
        onDismissAntiDistraction={(opts) => void handleDismissAntiDistractionWarning(opts)}
        onDismissArrivalBubble={handleDismissArrivalBubble}
        onAcknowledgeMissed={(id) => void handleAcknowledgeMissedReminder(id)}
        onInteractiveHoverChange={setReminderBubbleHovered}
        onArrivalBubbleHoverChange={handleArrivalBubbleHoverChange}
      />

      <BreakNotificationToast
        notification={breakSnapshot.pendingNotification}
        onStartBreak={handleStartBreakNow}
        onStartFocus={handleStartFocusNow}
        onDismiss={handleDismissNotification}
        onInteractiveHoverChange={setToastHovered}
      />

      <BreakTogetherPanel
        open={breakPanelOpen}
        snapshot={breakSnapshot}
        onClose={() => setBreakPanelOpen(false)}
        onSaveConfig={handleSaveBreakConfig}
        onPause={() => handleTrayAction('break-pause')}
        onResume={() => handleTrayAction('break-resume')}
        onSkipPhase={() => handleTrayAction('break-skip')}
        onEndSession={() => handleTrayAction('break-end')}
        onStartBreakNow={handleStartBreakNow}
        onStartFocusNow={handleStartFocusNow}
        onInteractiveHoverChange={setPanelHovered}
      />

      <RemindersPanel
        open={remindersPanelOpen}
        snapshot={remindersSnapshot}
        isElectron={isElectron}
        onClose={() => setRemindersPanelOpen(false)}
        onCreateReminder={handleCreateReminder}
        onUpdateReminder={handleUpdateReminder}
        onDeleteReminder={handleDeleteReminder}
        onToggleDesktopNotifications={handleToggleReminderNotifications}
        onInteractiveHoverChange={setRemindersPanelHovered}
      />

      <AntiDistractionPanel
        open={antiDistractionPanelOpen}
        snapshot={antiDistractionSnapshot}
        isElectron={isElectron}
        onClose={() => setAntiDistractionPanelOpen(false)}
        onAddSite={handleAddAntiDistractionSite}
        onUpdateSite={handleUpdateAntiDistractionSite}
        onRemoveSite={handleRemoveAntiDistractionSite}
        onUpdateSettings={handleUpdateAntiDistractionSettings}
        onResetUsage={handleResetAntiDistractionUsage}
        onDeleteHistory={handleDeleteAntiDistractionHistory}
        onStartPairing={handleStartAntiDistractionPairing}
        onUnpairExtension={handleUnpairAntiDistraction}
        onSimulatePreviewWarning={!isElectron ? handleSimulatePreviewWarning : undefined}
        onInteractiveHoverChange={setAntiDistractionPanelHovered}
      />

      {!isElectron && (
        <>
          <TraySimulator
            scale={scale}
            visible={petVisible}
            houseVisible={houseVisible}
            startWithWindows={startWithWindows}
            diagnosticsOpen={diagnosticsOpen}
            breakSnapshot={breakSnapshot}
            missedRemindersCount={remindersSnapshot.missedReminders.length}
            drawerCount={fileDrawerSnapshot.entries.length}
            antiDistractionExceededCount={antiDistractionSnapshot.summary.exceededCount}
            antiDistractionEnabled={antiDistractionSnapshot.settings.enabled}
            onAction={handleTrayAction}
            onToggleStartWithWindows={() => setStartWithWindows((v) => !v)}
            onToggleDiagnostics={() => setDiagnosticsOpen((v) => !v)}
          />

          <DiagnosticsPanel
            open={diagnosticsOpen}
            onClose={() => setDiagnosticsOpen(false)}
            cameraPreset={cameraPreset}
            onSelectCameraPreset={setCameraPreset}
            currentState={currentState}
            onForcePoseState={handleForcePoseState}
            qualityOverride={qualityOverride}
            onChangeQuality={setQualityOverride}
            backdrop={backdrop}
            onChangeBackdrop={setBackdrop}
            diagnostics={diagnostics}
          />
        </>
      )}
    </main>
  );
}

