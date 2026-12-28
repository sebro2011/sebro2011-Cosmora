/**
 * The small storage abstraction the workspace provider and its tests share.
 *
 * It survived the removal of the outbox because two things still need it: the
 * device-preferences mirror (`preferences.ts`) and the legacy-thread importer,
 * both of which must keep working when `localStorage` is blocked (private mode,
 * embedded webviews) instead of throwing on first paint.
 */

export interface StorageLike {
  /** False when this is process-lifetime fallback memory, not restart-safe storage. */
  persistent?: boolean;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    persistent: false,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

/** localStorage when available, otherwise explicitly non-durable process memory. */
export function defaultStorage(): StorageLike {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const probe = 'nova_probe';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return {
        persistent: true,
        getItem: (key) => window.localStorage.getItem(key),
        setItem: (key, value) => window.localStorage.setItem(key, value),
        removeItem: (key) => window.localStorage.removeItem(key),
      };
    }
  } catch {
    /* storage blocked: fall through to memory so the app still runs */
  }
  return memoryStorage();
}
