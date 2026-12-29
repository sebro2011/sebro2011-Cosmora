/**
 * Auto Performance — one site-wide performance level for COSMORA.
 *
 * The 3D quality engine (`src/three/quality.ts`) already classifies hardware
 * into GPU tiers for WebGL scenes, and the glass lens keeps its own local
 * rules. What was missing is a single level the *whole site* agrees on, so a
 * weak phone does not get a cheap 3D scene inside an expensive page, and a
 * strong desktop that starts dropping frames cools the page down too.
 *
 * This module is the pure, DOM-free core: given device signals it computes
 * the highest level the hardware may use (the ceiling), and a small runtime
 * governor steps the live level down under sustained frame pressure and back
 * up — slowly, with hysteresis — when the device proves it can cope. Every
 * decision here is deterministic and unit-tested; the React provider in
 * `AutoPerformance.tsx` only gathers signals and publishes the result.
 *
 * Levels, weakest to strongest:
 *   eco      — solid surfaces, no glass optics, no WebGL, static decoration
 *   lite     — glass without the SVG lens, capped 3D (tier-1)
 *   balanced — full glass lens, standard 3D (tier-2)
 *   ultra    — glass lens + GPU glint, cinematic 3D (tier-3)
 *
 * The user's explicit performance mode always wins over automation:
 * `optimized` pins eco, `high` is never clamped by the runtime governor.
 * Accessibility preferences (reduced motion, reduced transparency, high
 * contrast, forced colours) are NOT performance signals and are handled by
 * the existing theme/glass rules, never by this module.
 */

export type SitePerformanceLevel = 'eco' | 'lite' | 'balanced' | 'ultra';

export const SITE_LEVELS: readonly SitePerformanceLevel[] = ['eco', 'lite', 'balanced', 'ultra'];

export function levelIndex(level: SitePerformanceLevel): number {
  return SITE_LEVELS.indexOf(level);
}

export function minLevel(a: SitePerformanceLevel, b: SitePerformanceLevel): SitePerformanceLevel {
  return levelIndex(a) <= levelIndex(b) ? a : b;
}

/** Device signals the ceiling decision may use. Everything optional-but-
 * honest: browsers that hide a signal (Safari hides `deviceMemory`, most
 * hide the GPU name) pass null and get the conservative classifier result,
 * never a optimistic guess. */
export interface DeviceSignals {
  /** GPU tier from the existing classifier (`src/three/quality.ts`). */
  gpuTier: 'tier-0' | 'tier-1' | 'tier-2' | 'tier-3';
  cores: number;
  memoryGB: number | null;
  isMobile: boolean;
  saveData: boolean;
  /** NetworkInformation.effectiveType, when the browser offers it. */
  effectiveType?: string | null;
  /** NetworkInformation.downlink in Mbps, when offered. */
  downlinkMbps?: number | null;
  /** Battery at or below 20% and not charging, when Battery API exists. */
  batteryLow?: boolean;
  devicePixelRatio?: number;
}

const TIER_LEVEL: Record<DeviceSignals['gpuTier'], SitePerformanceLevel> = {
  'tier-0': 'eco',
  'tier-1': 'lite',
  'tier-2': 'balanced',
  'tier-3': 'ultra',
};

export function levelForTier(tier: DeviceSignals['gpuTier']): SitePerformanceLevel {
  return TIER_LEVEL[tier];
}

/** The GPU tier a site level permits at most (used to clamp 3D scenes). */
export function tierCapForLevel(level: SitePerformanceLevel): DeviceSignals['gpuTier'] {
  return (['tier-0', 'tier-1', 'tier-2', 'tier-3'] as const)[levelIndex(level)];
}

/**
 * The highest site level this device may use right now. Starts from the GPU
 * classifier's tier, then applies situational caps: a throttled network or a
 * nearly-flat battery hurts the whole page (assets, fonts, video), not just
 * the 3D scene, so they cap the site even on strong hardware.
 */
export function specCeiling(signals: DeviceSignals): { ceiling: SitePerformanceLevel; reasons: string[] } {
  let ceiling = levelForTier(signals.gpuTier);
  const reasons: string[] = [];

  const cap = (limit: SitePerformanceLevel, why: string) => {
    if (levelIndex(limit) < levelIndex(ceiling)) {
      ceiling = limit;
      reasons.push(why);
    }
  };

  if (signals.saveData) cap('eco', 'Data Saver preference active');
  const type = (signals.effectiveType || '').toLowerCase();
  if (type === 'slow-2g' || type === '2g') cap('eco', `Very slow connection (${type})`);
  else if (type === '3g') cap('lite', 'Slow connection (3g)');
  if (signals.downlinkMbps != null && signals.downlinkMbps > 0) {
    if (signals.downlinkMbps < 0.4) cap('eco', `Very low bandwidth (${signals.downlinkMbps} Mbps)`);
    else if (signals.downlinkMbps < 1.0) cap('lite', `Low bandwidth (${signals.downlinkMbps} Mbps)`);
  }
  if (signals.batteryLow) cap('lite', 'Battery low and not charging');
  if ((signals.devicePixelRatio ?? 1) >= 3 && signals.cores <= 4) {
    cap('lite', 'High-density display on limited CPU');
  }

  return { ceiling, reasons };
}

/* ------------------------------------------------------------------ *
 * Runtime governor: samples average frame times (one value per ~1s
 * window, supplied by the provider) and moves the live level.
 * Demotion is quick (2 slow windows), promotion is patient (5 fast
 * windows), and changes are separated by a cooldown so the page never
 * oscillates between two looks.
 * ------------------------------------------------------------------ */
export interface RuntimeGovernor {
  readonly level: SitePerformanceLevel;
  sample(avgFrameMs: number): SitePerformanceLevel;
  setCeiling(ceiling: SitePerformanceLevel): SitePerformanceLevel;
}

export const SLOW_FRAME_MS = 34;
export const FAST_FRAME_MS = 19;

export function createRuntimeGovernor(ceiling: SitePerformanceLevel, start?: SitePerformanceLevel): RuntimeGovernor {
  let level = minLevel(start ?? ceiling, ceiling);
  let cap = ceiling;
  let slowWindows = 0;
  let fastWindows = 0;
  let cooldown = 0;

  return {
    get level() {
      return level;
    },
    setCeiling(next: SitePerformanceLevel) {
      cap = next;
      level = minLevel(level, cap);
      slowWindows = 0;
      fastWindows = 0;
      return level;
    },
    sample(avgFrameMs: number) {
      if (!Number.isFinite(avgFrameMs) || avgFrameMs <= 0) return level;
      if (avgFrameMs > SLOW_FRAME_MS) {
        slowWindows += 1;
        fastWindows = 0;
      } else if (avgFrameMs < FAST_FRAME_MS) {
        fastWindows += 1;
        slowWindows = 0;
      } else {
        slowWindows = 0;
        fastWindows = 0;
      }
      if (cooldown > 0) {
        cooldown -= 1;
        return level;
      }
      if (slowWindows >= 2 && levelIndex(level) > 0) {
        level = SITE_LEVELS[levelIndex(level) - 1];
        slowWindows = 0;
        cooldown = 3;
      } else if (fastWindows >= 5 && levelIndex(level) < levelIndex(cap)) {
        level = SITE_LEVELS[levelIndex(level) + 1];
        fastWindows = 0;
        cooldown = 3;
      }
      return level;
    },
  };
}

/* ------------------------------------------------------------------ *
 * Publication: the provider is the only writer; any subsystem (glass
 * lens, 3D hook, ambient decoration) can subscribe without React, the
 * same pattern as `onPerformanceMode`. Before the provider mounts (or
 * in unit tests) the level is null and subscribers simply never fire —
 * every consumer must treat null as "no site-wide opinion".
 * ------------------------------------------------------------------ */
let currentLevel: SitePerformanceLevel | null = null;
const levelListeners = new Set<(level: SitePerformanceLevel) => void>();

export function getSitePerformanceLevel(): SitePerformanceLevel | null {
  return currentLevel;
}

export function onSitePerformanceLevel(listener: (level: SitePerformanceLevel) => void) {
  levelListeners.add(listener);
  return () => {
    levelListeners.delete(listener);
  };
}

/** Provider-only: record and broadcast the live level. */
export function publishSitePerformanceLevel(level: SitePerformanceLevel): void {
  if (level === currentLevel) return;
  currentLevel = level;
  levelListeners.forEach((listener) => listener(level));
}
