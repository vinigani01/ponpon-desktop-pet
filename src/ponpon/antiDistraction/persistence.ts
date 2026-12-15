import type { PersistedAntiDistractionState } from './tracker';

const STORAGE_KEY = 'ponpon.antiDistraction.v1';

export function loadAntiDistractionPreviewState(): PersistedAntiDistractionState | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as PersistedAntiDistractionState;
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
  return null;
}

export function saveAntiDistractionPreviewState(payload: PersistedAntiDistractionState): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    }
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}

export function clearAntiDistractionPreviewState(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}
