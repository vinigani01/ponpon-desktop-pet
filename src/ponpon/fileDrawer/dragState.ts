import type { FileDrawerEntry } from './types';

export type DrawerDragPhase = 'idle' | 'starting' | 'dragging_os' | 'recovering';
export type DrawerDragOutcome = 'completed' | 'cancelled' | 'failed';

export interface DrawerDragStateSnapshot {
  phase: DrawerDragPhase;
  activeDragId: number | null;
  activeEntryId: string | null;
  suppressSelfDrop: boolean;
  interactiveBlocked: boolean;
  attemptSeq: number;
  completedCount: number;
  cancelledCount: number;
  failedCount: number;
  lastOutcome: DrawerDragOutcome | null;
  lastReason: string | null;
}

const DEFAULT_RECOVERY_MS = 160;
const DEFAULT_STALE_WATCHDOG_MS = 60_000;

/**
 * Deterministic state machine for File Drawer drag-out operations.
 * Guarantees every drag attempt (completed, cancelled, or failed) cleanly
 * unlocks subsequent drags on the same or any other drawer file.
 */
export class FileDrawerDragController {
  private phase: DrawerDragPhase = 'idle';
  private activeDragId: number | null = null;
  private activeEntryId: string | null = null;
  private startedAtMs = 0;
  private recoverUntilMs = 0;
  private attemptSeq = 0;
  private completedCount = 0;
  private cancelledCount = 0;
  private failedCount = 0;
  private lastOutcome: DrawerDragOutcome | null = null;
  private lastReason: string | null = null;
  private readonly recoveryMs: number;
  private readonly watchdogMs: number;
  private listeners = new Set<(snap: DrawerDragStateSnapshot) => void>();

  constructor(options?: { recoveryMs?: number; watchdogMs?: number }) {
    this.recoveryMs = options?.recoveryMs ?? DEFAULT_RECOVERY_MS;
    this.watchdogMs = options?.watchdogMs ?? DEFAULT_STALE_WATCHDOG_MS;
  }

  public subscribe(listener: (snap: DrawerDragStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(nowMs = Date.now()): void {
    const snap = this.getSnapshot(nowMs);
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  public getSnapshot(nowMs = Date.now()): DrawerDragStateSnapshot {
    if (this.phase === 'recovering' && nowMs >= this.recoverUntilMs) {
      this.phase = 'idle';
      this.activeDragId = null;
      this.activeEntryId = null;
    }
    return {
      phase: this.phase,
      activeDragId: this.activeDragId,
      activeEntryId: this.activeEntryId,
      suppressSelfDrop: this.phase !== 'idle',
      interactiveBlocked: this.phase === 'starting' || this.phase === 'dragging_os',
      attemptSeq: this.attemptSeq,
      completedCount: this.completedCount,
      cancelledCount: this.cancelledCount,
      failedCount: this.failedCount,
      lastOutcome: this.lastOutcome,
      lastReason: this.lastReason,
    };
  }

  public canStart(entry: Pick<FileDrawerEntry, 'id' | 'available'>, nowMs = Date.now()): boolean {
    if (!entry.available || !entry.id) return false;
    if (this.phase === 'recovering' && nowMs >= this.recoverUntilMs) {
      this.phase = 'idle';
      this.activeDragId = null;
      this.activeEntryId = null;
    }
    if (this.phase === 'starting' || this.phase === 'dragging_os') {
      // Auto-recover if a previous drag session exceeded the watchdog limit without finishing
      if (nowMs - this.startedAtMs < this.watchdogMs) {
        return false;
      }
      this.finishDrag(this.activeDragId ?? this.attemptSeq, 'failed', nowMs, 'watchdog-timeout');
    }
    return true;
  }

  public beginDrag(entry: Pick<FileDrawerEntry, 'id' | 'available'>, nowMs = Date.now()): number | null {
    if (!this.canStart(entry, nowMs)) return null;
    this.attemptSeq += 1;
    this.phase = 'starting';
    this.activeDragId = this.attemptSeq;
    this.activeEntryId = entry.id;
    this.startedAtMs = nowMs;
    this.recoverUntilMs = 0;
    this.emit(nowMs);
    return this.activeDragId;
  }

  public markNativeDragRunning(dragId: number): boolean {
    if (this.activeDragId !== dragId || this.phase !== 'starting') {
      return false;
    }
    this.phase = 'dragging_os';
    this.emit();
    return true;
  }

  public finishDrag(
    dragId: number | null,
    outcome: DrawerDragOutcome,
    nowMs = Date.now(),
    reason: string | null = null
  ): boolean {
    if (this.phase !== 'starting' && this.phase !== 'dragging_os') {
      return false;
    }
    if (dragId !== null && this.activeDragId !== dragId) {
      return false;
    }

    if (outcome === 'completed') this.completedCount += 1;
    else if (outcome === 'cancelled') this.cancelledCount += 1;
    else this.failedCount += 1;

    this.lastOutcome = outcome;
    this.lastReason = reason;
    this.activeDragId = null;
    this.activeEntryId = null;
    this.phase = this.recoveryMs > 0 ? 'recovering' : 'idle';
    this.recoverUntilMs = nowMs + this.recoveryMs;
    this.emit(nowMs);
    return true;
  }

  public completeRecovery(nowMs = Date.now()): boolean {
    if (this.phase !== 'recovering') return false;
    if (nowMs < this.recoverUntilMs) return false;
    this.phase = 'idle';
    this.activeDragId = null;
    this.activeEntryId = null;
    this.emit(nowMs);
    return true;
  }

  public forceClearRecovery(): void {
    if (this.phase === 'recovering') {
      this.phase = 'idle';
      this.recoverUntilMs = 0;
      this.emit();
    }
  }

  public forceReset(): void {
    this.phase = 'idle';
    this.activeDragId = null;
    this.activeEntryId = null;
    this.recoverUntilMs = 0;
    this.emit();
  }
}
