import { classifyFileCategory, extractExtension } from './fileIcons';
import type {
  FileDrawerAddResult,
  FileDrawerDropCandidate,
  FileDrawerEntry,
  FileDrawerSnapshot,
} from './types';

const STORAGE_KEY = 'ponpon.fileDrawer.v1';

interface PersistedDrawerFile {
  version: 1;
  entries: FileDrawerEntry[];
  savedAtMs: number;
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `fd_${crypto.randomUUID()}`;
  }
  return `fd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function sanitizeDrawerEntry(raw: unknown): FileDrawerEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<FileDrawerEntry>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (typeof r.name !== 'string' || !r.name.trim()) return null;
  if (typeof r.originalPath !== 'string' || !r.originalPath.trim()) return null;

  return {
    id: r.id,
    name: r.name.trim(),
    originalPath: r.originalPath,
    extension: typeof r.extension === 'string' ? r.extension : extractExtension(r.name),
    category: classifyFileCategory(r.name),
    sizeBytes: typeof r.sizeBytes === 'number' && Number.isFinite(r.sizeBytes) && r.sizeBytes >= 0 ? r.sizeBytes : 0,
    addedAtMs: typeof r.addedAtMs === 'number' && Number.isFinite(r.addedAtMs) ? r.addedAtMs : Date.now(),
    available: r.available !== false,
    sourceKind: r.sourceKind === 'preview' ? 'preview' : 'reference',
  };
}

/**
 * Browser-preview & testable FileDrawerEngine backed by localStorage.
 * Stores metadata references only (never reads file contents into memory or modifies user files).
 */
export class FileDrawerEngine {
  private entries: FileDrawerEntry[] = [];
  private lastDropFeedback: FileDrawerSnapshot['lastDropFeedback'] = null;

  public loadFromLocalStorage(): FileDrawerSnapshot {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          return this.hydrate(JSON.parse(raw));
        }
      }
    } catch {
      // Recover cleanly from corrupted or restricted localStorage
    }
    return this.getSnapshot();
  }

  public saveToLocalStorage(nowMs = Date.now()): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const payload: PersistedDrawerFile = {
          version: 1,
          entries: this.entries.map((e) => ({ ...e })),
          savedAtMs: nowMs,
        };
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      }
    } catch {
      // Ignore storage quota / iframe SecurityError
    }
  }

  public hydrate(raw: unknown): FileDrawerSnapshot {
    this.entries = [];
    this.lastDropFeedback = null;
    if (raw && typeof raw === 'object') {
      const obj = raw as Partial<PersistedDrawerFile>;
      if (Array.isArray(obj.entries)) {
        const seenIds = new Set<string>();
        const seenPaths = new Set<string>();
        for (const item of obj.entries) {
          const clean = sanitizeDrawerEntry(item);
          if (!clean || seenIds.has(clean.id)) continue;
          const normKey = clean.originalPath.trim();
          if (seenPaths.has(normKey)) continue;
          seenIds.add(clean.id);
          seenPaths.add(normKey);
          this.entries.push(clean);
        }
      }
    }
    return this.getSnapshot();
  }

  public addCandidates(
    candidates: FileDrawerDropCandidate[],
    options?: { sourceKind?: 'reference' | 'preview'; nowMs?: number }
  ): FileDrawerAddResult {
    const nowMs = options?.nowMs ?? Date.now();
    const sourceKind = options?.sourceKind ?? 'preview';
    let addedCount = 0;
    let duplicateCount = 0;
    let rejectedCount = 0;

    const existingKeys = new Set(this.entries.map((e) => e.originalPath));

    for (const c of candidates) {
      const name = typeof c.name === 'string' ? c.name.trim() : '';
      const rawPath = typeof c.originalPath === 'string' && c.originalPath.trim()
        ? c.originalPath.trim()
        : name
        ? `preview://${name}#${c.sizeBytes}`
        : '';

      if (!name || !rawPath) {
        rejectedCount += 1;
        continue;
      }

      if (existingKeys.has(rawPath)) {
        duplicateCount += 1;
        continue;
      }

      existingKeys.add(rawPath);
      this.entries.unshift({
        id: makeId(),
        name,
        originalPath: rawPath,
        extension: extractExtension(name),
        category: classifyFileCategory(name),
        sizeBytes: typeof c.sizeBytes === 'number' && Number.isFinite(c.sizeBytes) && c.sizeBytes >= 0 ? c.sizeBytes : 0,
        addedAtMs: nowMs,
        available: true,
        sourceKind,
      });
      addedCount += 1;
    }

    if (addedCount > 0 || duplicateCount > 0 || rejectedCount > 0) {
      this.lastDropFeedback = { addedCount, duplicateCount, rejectedCount, atMs: nowMs };
    }

    return {
      ok: addedCount > 0,
      addedCount,
      duplicateCount,
      rejectedCount,
      snapshot: this.getSnapshot(),
    };
  }

  public removeEntry(id: string): FileDrawerSnapshot {
    this.entries = this.entries.filter((e) => e.id !== id);
    return this.getSnapshot();
  }

  public clearFeedback(): FileDrawerSnapshot {
    this.lastDropFeedback = null;
    return this.getSnapshot();
  }

  public getSnapshot(): FileDrawerSnapshot {
    return {
      entries: this.entries.map((e) => ({ ...e })),
      lastDropFeedback: this.lastDropFeedback ? { ...this.lastDropFeedback } : null,
    };
  }
}
