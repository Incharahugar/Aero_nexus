import {
  DEFAULT_DETECTION_THRESHOLDS,
  type DetectionHistoryEntry,
  type DetectionThresholds,
} from './detectionTypes';
import { validateThresholds } from './detectionEngine';

const THRESHOLDS_KEY = 'aeronexus.engine.thresholds.v1';
const HISTORY_KEY = 'aeronexus.engine.history.v1';
const MAX_HISTORY_ENTRIES = 200;

export function loadEngineThresholds(): DetectionThresholds {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_DETECTION_THRESHOLDS };
  }
  try {
    const raw = window.localStorage.getItem(THRESHOLDS_KEY);
    if (!raw) return { ...DEFAULT_DETECTION_THRESHOLDS };
    const parsed = JSON.parse(raw) as Partial<DetectionThresholds>;
    const validation = validateThresholds(parsed);
    return validation.ok && validation.value
      ? validation.value
      : { ...DEFAULT_DETECTION_THRESHOLDS };
  } catch {
    return { ...DEFAULT_DETECTION_THRESHOLDS };
  }
}

export function saveEngineThresholds(thresholds: DetectionThresholds): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(THRESHOLDS_KEY, JSON.stringify(thresholds));
  } catch {
    // Ignore storage quota errors in restricted contexts.
  }
}

export function loadDetectionHistory(): DetectionHistoryEntry[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DetectionHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveDetectionHistory(entries: DetectionHistoryEntry[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const trimmed = entries.slice(0, MAX_HISTORY_ENTRIES);
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors in restricted contexts.
  }
}

export function clearDetectionHistoryStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.removeItem(HISTORY_KEY);
}
