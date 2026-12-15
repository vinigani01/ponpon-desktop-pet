export type FileDrawerCategory =
  | 'document'
  | 'image'
  | 'code'
  | 'archive'
  | 'pdf'
  | 'spreadsheet'
  | 'video'
  | 'audio'
  | 'file';

export interface FileDrawerEntry {
  id: string;
  name: string;
  originalPath: string;
  extension: string;
  category: FileDrawerCategory;
  sizeBytes: number;
  addedAtMs: number;
  available: boolean;
  sourceKind: 'reference' | 'preview';
}

export interface FileDrawerSnapshot {
  entries: FileDrawerEntry[];
  lastDropFeedback: {
    addedCount: number;
    duplicateCount: number;
    rejectedCount: number;
    atMs: number;
  } | null;
}

export interface FileDrawerDropCandidate {
  originalPath: string;
  name: string;
  sizeBytes: number;
}

export interface FileDrawerAddResult {
  ok: boolean;
  addedCount: number;
  duplicateCount: number;
  rejectedCount: number;
  error?: string;
  snapshot: FileDrawerSnapshot;
}
