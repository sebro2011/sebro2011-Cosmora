import type { PerformanceMode } from '../three/quality';

export const PERFORMANCE_MODE_KEY = 'nasa_space_perf_mode';

let sessionMode: PerformanceMode | null = null;

export function readSavedUserMode(): PerformanceMode {
  if (typeof window === 'undefined') return 'auto';
  if (sessionMode) return sessionMode;
  try {
    const saved = window.localStorage.getItem(PERFORMANCE_MODE_KEY);
    if (saved === 'optimized' || saved === 'high') return saved;
  } catch {
    // Storage unavailable (SSR, private browsing or sandbox).
  }
  return 'auto';
}

// The browser only emits "storage" in other documents. Notify the glass
// surfaces in this tab as well, including when storage is blocked.
const listeners = new Set<(mode: PerformanceMode) => void>();

export function onPerformanceMode(listener: (mode: PerformanceMode) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function saveUserMode(mode: PerformanceMode) {
  try {
    window.localStorage.setItem(PERFORMANCE_MODE_KEY, mode);
    sessionMode = null;
  } catch {
    sessionMode = mode;
  }
  listeners.forEach(listener => listener(mode));
}
