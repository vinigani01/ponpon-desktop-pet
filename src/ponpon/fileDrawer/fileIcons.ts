import type { FileDrawerCategory } from './types';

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

export function extractExtension(fileName: string): string {
  const base = fileName.trim();
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === base.length - 1) return '';
  return base.slice(dotIdx).toLowerCase();
}

export function classifyFileCategory(fileName: string, mimeType?: string): FileDrawerCategory {
  const ext = extractExtension(fileName);
  if (ext === '.pdf' || mimeType === 'application/pdf') return 'pdf';
  if (IMAGE_EXTS.has(ext) || mimeType?.startsWith('image/')) return 'image';
  if (SHEET_EXTS.has(ext)) return 'spreadsheet';
  if (ARCHIVE_EXTS.has(ext)) return 'archive';
  if (VIDEO_EXTS.has(ext) || mimeType?.startsWith('video/')) return 'video';
  if (AUDIO_EXTS.has(ext) || mimeType?.startsWith('audio/')) return 'audio';
  if (CODE_EXTS.has(ext)) return 'code';
  if (DOC_EXTS.has(ext) || mimeType?.startsWith('text/')) return 'document';
  return 'file';
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(1)} GB`;
}
