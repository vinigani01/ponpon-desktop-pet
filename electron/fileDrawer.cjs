'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico', '.avif']);
const CODE_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.py',
  '.html',
  '.css',
  '.scss',
  '.md',
  '.yml',
  '.yaml',
  '.xml',
  '.sh',
  '.ps1',
  '.sql',
]);
const DOC_EXTS = new Set(['.txt', '.doc', '.docx', '.rtf', '.odt', '.pages', '.log']);
const SHEET_EXTS = new Set(['.csv', '.xls', '.xlsx', '.ods', '.tsv']);
const ARCHIVE_EXTS = new Set(['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2']);
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.avi', '.mkv', '.webm', '.wmv']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.flac', '.m4a', '.aac']);

function makeId() {
  if (typeof crypto.randomUUID === 'function') {
    return `fd_${crypto.randomUUID()}`;
  }
  return `fd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function extractExtension(fileName) {
  const base = typeof fileName === 'string' ? fileName.trim() : '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return '';
  return base.slice(dot).toLowerCase();
}

function classifyFileCategory(fileName) {
  const ext = extractExtension(fileName);
  if (ext === '.pdf') return 'pdf';
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (SHEET_EXTS.has(ext)) return 'spreadsheet';
  if (ARCHIVE_EXTS.has(ext)) return 'archive';
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (CODE_EXTS.has(ext)) return 'code';
  if (DOC_EXTS.has(ext)) return 'document';
  return 'file';
}

function canonicalPathKey(filePath) {
  const resolved = path.resolve(String(filePath));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function sanitizeDrawerEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.originalPath !== 'string' || !raw.originalPath.trim()) return null;
  if (!path.isAbsolute(raw.originalPath)) return null;

  const normalizedPath = path.resolve(raw.originalPath);
  const name =
    typeof raw.name === 'string' && raw.name.trim()
      ? path.basename(raw.name.trim())
      : path.basename(normalizedPath);
  if (!name) return null;

  return {
    id: raw.id,
    name,
    originalPath: normalizedPath,
    extension: typeof raw.extension === 'string' ? raw.extension : extractExtension(name),
    category: classifyFileCategory(name),
    sizeBytes:
      typeof raw.sizeBytes === 'number' && Number.isFinite(raw.sizeBytes) && raw.sizeBytes >= 0
        ? raw.sizeBytes
        : 0,
    addedAtMs:
      typeof raw.addedAtMs === 'number' && Number.isFinite(raw.addedAtMs)
        ? raw.addedAtMs
        : Date.now(),
    available: raw.available !== false,
    sourceKind: 'reference',
  };
}

class FileDrawerStore {
  constructor(options = {}) {
    this.filePath = options.filePath || null;
    this.log = typeof options.log === 'function' ? options.log : () => {};
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this.entries = [];
    this.lastDropFeedback = null;
  }

  checkFileStat(targetPath) {
    try {
      const st = fs.statSync(targetPath);
      if (!st.isFile()) {
        return { ok: false, reason: 'not-a-file' };
      }
      return { ok: true, sizeBytes: Number(st.size) || 0 };
    } catch {
      return { ok: false, reason: 'missing' };
    }
  }

  loadFromDisk() {
    this.entries = [];
    this.lastDropFeedback = null;
    if (!this.filePath) return this.getSnapshot();

    const tmpPath = `${this.filePath}.tmp`;
    let parsed = null;
    for (const candidate of [this.filePath, tmpPath]) {
      try {
        if (fs.existsSync(candidate)) {
          const raw = fs.readFileSync(candidate, 'utf8');
          const data = JSON.parse(raw);
          if (data && typeof data === 'object') {
            parsed = data;
            break;
          }
        }
      } catch (err) {
        this.log('WARN', `Failed to read file drawer manifest ${candidate}; ignoring corrupted data`, String(err));
      }
    }

    if (parsed && Array.isArray(parsed.entries)) {
      const seenIds = new Set();
      const seenPaths = new Set();
      for (const rawEntry of parsed.entries) {
        const entry = sanitizeDrawerEntry(rawEntry);
        if (!entry || seenIds.has(entry.id)) continue;
        const key = canonicalPathKey(entry.originalPath);
        if (seenPaths.has(key)) continue;
        seenIds.add(entry.id);
        seenPaths.add(key);

        const stat = this.checkFileStat(entry.originalPath);
        entry.available = stat.ok;
        if (stat.ok) {
          entry.sizeBytes = stat.sizeBytes;
        }
        this.entries.push(entry);
      }
    }

    return this.getSnapshot();
  }

  saveToDisk(nowMs = Date.now()) {
    if (!this.filePath) return true;
    const tmpPath = `${this.filePath}.tmp`;
    const payload = {
      version: 1,
      entries: this.entries,
      savedAtMs: nowMs,
    };
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
      return true;
    } catch (err) {
      this.log('ERROR', 'Failed to atomically save file drawer manifest', String(err));
      return false;
    }
  }

  emitChange() {
    if (this.onChange) {
      this.onChange(this.getSnapshot());
    }
  }

  getSnapshot() {
    return {
      entries: this.entries.map((e) => ({ ...e })),
      lastDropFeedback: this.lastDropFeedback ? { ...this.lastDropFeedback } : null,
    };
  }

  refreshAvailability() {
    let changed = false;
    for (const entry of this.entries) {
      const stat = this.checkFileStat(entry.originalPath);
      const nextAvail = Boolean(stat.ok);
      if (entry.available !== nextAvail) {
        entry.available = nextAvail;
        changed = true;
      }
      if (stat.ok && entry.sizeBytes !== stat.sizeBytes) {
        entry.sizeBytes = stat.sizeBytes;
        changed = true;
      }
    }
    if (changed) {
      this.saveToDisk();
      this.emitChange();
    }
    return this.getSnapshot();
  }

  addFiles(rawPaths, nowMs = Date.now()) {
    if (!Array.isArray(rawPaths)) {
      return {
        ok: false,
        addedCount: 0,
        duplicateCount: 0,
        rejectedCount: 0,
        error: 'Invalid file drop payload.',
        snapshot: this.getSnapshot(),
      };
    }

    let addedCount = 0;
    let duplicateCount = 0;
    let rejectedCount = 0;
    const existingKeys = new Set(this.entries.map((e) => canonicalPathKey(e.originalPath)));

    for (const rawPath of rawPaths) {
      if (typeof rawPath !== 'string' || !rawPath.trim() || !path.isAbsolute(rawPath.trim())) {
        rejectedCount += 1;
        continue;
      }

      const resolved = path.resolve(rawPath.trim());
      const key = canonicalPathKey(resolved);
      const stat = this.checkFileStat(resolved);

      if (!stat.ok) {
        rejectedCount += 1;
        continue;
      }

      if (existingKeys.has(key)) {
        // Refresh availability if re-dropped while marked missing/refreshed
        const existing = this.entries.find((e) => canonicalPathKey(e.originalPath) === key);
        if (existing) {
          existing.available = true;
          existing.sizeBytes = stat.sizeBytes;
        }
        duplicateCount += 1;
        continue;
      }

      const name = path.basename(resolved);
      if (!name) {
        rejectedCount += 1;
        continue;
      }

      existingKeys.add(key);
      this.entries.unshift({
        id: makeId(),
        name,
        originalPath: resolved,
        extension: extractExtension(name),
        category: classifyFileCategory(name),
        sizeBytes: stat.sizeBytes,
        addedAtMs: nowMs,
        available: true,
        sourceKind: 'reference',
      });
      addedCount += 1;
    }

    if (addedCount > 0 || duplicateCount > 0 || rejectedCount > 0) {
      this.lastDropFeedback = { addedCount, duplicateCount, rejectedCount, atMs: nowMs };
      this.saveToDisk(nowMs);
      this.emitChange();
    }

    return {
      ok: addedCount > 0,
      addedCount,
      duplicateCount,
      rejectedCount,
      snapshot: this.getSnapshot(),
      error:
        addedCount === 0 && rejectedCount > 0 && duplicateCount === 0
          ? 'Only regular accessible files can be kept in the drawer.'
          : undefined,
    };
  }

  /**
   * Removes only the drawer entry metadata. Never deletes or modifies the user's original file.
   */
  removeEntry(id) {
    if (typeof id !== 'string' || !id.trim()) {
      return { ok: false, snapshot: this.getSnapshot(), error: 'Invalid drawer item ID.' };
    }
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.id !== id);
    if (this.entries.length === before) {
      return { ok: false, snapshot: this.getSnapshot(), error: 'Drawer entry not found.' };
    }
    this.saveToDisk();
    const snap = this.getSnapshot();
    this.emitChange();
    return { ok: true, snapshot: snap };
  }

  getEntryForDrag(id) {
    if (typeof id !== 'string' || !id.trim()) {
      return { ok: false, reason: 'invalid-id' };
    }
    const entry = this.entries.find((e) => e.id === id);
    if (!entry) {
      return { ok: false, reason: 'not-found' };
    }
    const stat = this.checkFileStat(entry.originalPath);
    if (!stat.ok) {
      if (entry.available) {
        entry.available = false;
        this.saveToDisk();
        this.emitChange();
      }
      return { ok: false, reason: 'missing', snapshot: this.getSnapshot() };
    }
    return { ok: true, entry: { ...entry } };
  }
}

function buildFallbackDragIcon(nativeImage) {
  const size = 32;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const inside = x >= 5 && x <= 26 && y >= 3 && y <= 28;
      if (inside) {
        const border = x === 5 || x === 26 || y === 3 || y === 28;
        buf[idx] = border ? 140 : 251;
        buf[idx + 1] = border ? 105 : 244;
        buf[idx + 2] = border ? 75 : 231;
        buf[idx + 3] = 240;
      } else {
        buf[idx + 3] = 0;
      }
    }
  }
  return nativeImage.createFromBuffer(buf, { width: size, height: size });
}

function createDragIcon(nativeImage, iconPath, log) {
  try {
    if (iconPath && fs.existsSync(iconPath)) {
      const loaded = nativeImage.createFromPath(iconPath);
      if (!loaded.isEmpty()) {
        return loaded.resize({ width: 32, height: 32 });
      }
    }
  } catch (err) {
    if (log) log('WARN', 'Unable to load icon for file drag-out; using fallback icon', String(err));
  }
  return buildFallbackDragIcon(nativeImage);
}

function createFileDrawerService({ app, nativeImage, iconPath, getMainWindow, log }) {
  const filePath = path.join(app.getPath('userData'), 'file-drawer-state.json');
  let cachedDragIcon = null;
  let dragOutActive = false;
  let activeDragEntryId = null;

  const emitSync = (snapshot) => {
    const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
    if (win && !win.isDestroyed()) {
      win.webContents.send('ponpon:drawer-sync', snapshot);
    }
  };

  const store = new FileDrawerStore({
    filePath,
    log,
    onChange: emitSync,
  });

  store.loadFromDisk();

  return {
    getSnapshot: () => store.getSnapshot(),
    refreshAvailability: () => store.refreshAvailability(),
    addFiles: (paths) => store.addFiles(paths, Date.now()),
    removeEntry: (id) => store.removeEntry(id),
    isDraggingOut: () => dragOutActive,
    getActiveDragEntryId: () => activeDragEntryId,
    resetDragState: () => {
      if (!dragOutActive && activeDragEntryId === null) return false;
      dragOutActive = false;
      activeDragEntryId = null;
      const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
      if (win && !win.isDestroyed()) {
        if (typeof win.setIgnoreMouseEvents === 'function') {
          win.setIgnoreMouseEvents(true, { forward: true });
        }
        if (win.webContents && !win.webContents.isDestroyed()) {
          win.webContents.send('ponpon:drawer-drag-end', { ok: false, reason: 'reset', id: null });
        }
      }
      return true;
    },
    startDrag: (senderWebContents, id) => {
      if (dragOutActive) {
        if (log) log('WARN', 'File Drawer startDrag ignored: drag already in progress', { id, activeDragEntryId });
        return { ok: false, reason: 'already-dragging', id };
      }

      const lookup = store.getEntryForDrag(id);
      if (!lookup.ok || !lookup.entry) {
        if (log) log('WARN', 'File Drawer startDrag aborted: entry unavailable', { id, reason: lookup.reason });
        return {
          ok: false,
          reason: lookup.reason,
          id,
          snapshot: lookup.snapshot || store.getSnapshot(),
        };
      }

      if (!senderWebContents || senderWebContents.isDestroyed()) {
        return { ok: false, reason: 'no-sender', id };
      }

      const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
      dragOutActive = true;
      activeDragEntryId = id;
      let dragOk = false;
      let dragReason = null;

      try {
        // Ensure transparent always-on-top overlay is click-through (WS_EX_TRANSPARENT)
        // during Windows DoDragDrop so drops hit underlying apps instead of Ponpon's window.
        if (win && !win.isDestroyed() && typeof win.setIgnoreMouseEvents === 'function') {
          win.setIgnoreMouseEvents(true);
        }
        if (!cachedDragIcon || (typeof cachedDragIcon.isEmpty === 'function' && cachedDragIcon.isEmpty())) {
          cachedDragIcon = createDragIcon(nativeImage, iconPath, log);
        }
        // Pass `file` directly (without overriding via `files[]`) so Windows uses the
        // single-file CF_HDROP path reliably across repeated drags and mixed file types.
        senderWebContents.startDrag({
          file: lookup.entry.originalPath,
          icon: cachedDragIcon,
        });
        dragOk = true;
        return { ok: true, id };
      } catch (err) {
        dragReason = 'drag-failed';
        if (log) log('WARN', 'Electron startDrag failed', String(err));
        return { ok: false, reason: dragReason, id };
      } finally {
        dragOutActive = false;
        activeDragEntryId = null;
        if (win && !win.isDestroyed()) {
          if (typeof win.setIgnoreMouseEvents === 'function') {
            win.setIgnoreMouseEvents(true, { forward: true });
          }
          if (win.webContents && !win.webContents.isDestroyed()) {
            win.webContents.send('ponpon:drawer-drag-end', {
              ok: dragOk,
              reason: dragReason,
              id,
            });
          }
        }
      }
    },
  };
}

module.exports = {
  FileDrawerStore,
  createFileDrawerService,
  classifyFileCategory,
  extractExtension,
  canonicalPathKey,
  sanitizeDrawerEntry,
};
