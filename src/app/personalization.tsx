import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

// Device-only. Store known IDs, never user-supplied URLs, styles or markup.
export const PERSONALIZATION_KEY = 'cosmora:personalization:v1';
export const SECTIONS = ['sky', 'signals', 'overview', 'earth', 'discovery', 'chat'] as const;
export const ACCENTS = ['blue', 'mint', 'violet', 'coral', 'gold'] as const;
export const SKIES = ['nebula', 'aurora', 'night'] as const;
export const WORLDS = ['earth', 'moon', 'mars'] as const;
export const GLASS = ['auto', 'lite', 'solid'] as const;
export type Section = typeof SECTIONS[number];
export type Accent = typeof ACCENTS[number];
export interface Personalization {
  accent: Accent;
  sky: typeof SKIES[number];
  world: typeof WORLDS[number];
  glass: typeof GLASS[number];
  calendar: boolean;
  order: readonly Section[];
  hidden: readonly Section[];
}

export const DEFAULTS: Personalization = {
  accent: 'blue', sky: 'nebula', world: 'earth', glass: 'auto',
  calendar: true, order: SECTIONS, hidden: [],
};

// Each accent has separate shades for the night sky, a solid button with
// white text, and text on a light background. Keep default theme tokens intact.
export const PALETTE = {
  blue:   { glow: '#a5dcff', edge: '#b8baff', solid: '#375cea', ink: '#2445c4' },
  mint:   { glow: '#79f0cb', edge: '#83d8ff', solid: '#087460', ink: '#025547' },
  violet: { glow: '#d6b5ff', edge: '#edb8f2', solid: '#7840c2', ink: '#5d239e' },
  coral:  { glow: '#ffadac', edge: '#ffd291', solid: '#b73351', ink: '#97243b' },
  gold:   { glow: '#ffd57b', edge: '#ffb48d', solid: '#925507', ink: '#734207' },
} as const;

function choice<T extends string>(allowed: readonly T[], input: unknown): T {
  return allowed.find(value => value === input) ?? allowed[0];
}

export function parsePersonalization(raw: string | null): Personalization {
  if (!raw) return DEFAULTS;
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return DEFAULTS;
    const value = data as Record<string, unknown>;
    const sections = (list: unknown): Section[] =>
      Array.isArray(list) ? list.filter((id): id is Section => SECTIONS.some(key => key === id)) : [];
    return {
      accent: choice(ACCENTS, value.accent), sky: choice(SKIES, value.sky),
      world: choice(WORLDS, value.world), glass: choice(GLASS, value.glass),
      calendar: value.calendar !== false,
      order: [...new Set([...sections(value.order), ...SECTIONS])],
      hidden: [...new Set(sections(value.hidden))],
    };
  } catch {
    return DEFAULTS;
  }
}

export function moveSection(order: readonly Section[], id: Section, step: -1 | 1) {
  const index = order.indexOf(id);
  const target = index + step;
  if (index < 0 || target < 0 || target >= order.length) return order;
  const result = [...order];
  [result[index], result[target]] = [result[target], result[index]];
  return result;
}

function read() {
  try { return parsePersonalization(window.localStorage.getItem(PERSONALIZATION_KEY)); }
  catch { return DEFAULTS; }
}

const Preferences = createContext<{ prefs: Personalization; save: (next: Personalization) => boolean }>({
  prefs: DEFAULTS, save: () => false,
});

export function PersonalizationProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState(read);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === PERSONALIZATION_KEY || event.key === null) setPrefs(read());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const save = useCallback((next: Personalization) => {
    setPrefs(next);
    try {
      if (next === DEFAULTS) window.localStorage.removeItem(PERSONALIZATION_KEY);
      else window.localStorage.setItem(PERSONALIZATION_KEY, JSON.stringify(next));
      return true;
    } catch {
      return false;
    }
  }, []);
  const value = useMemo(() => ({ prefs, save }), [prefs, save]);
  return <Preferences.Provider value={value}>{children}</Preferences.Provider>;
}

export function usePersonalization() { return useContext(Preferences); }
