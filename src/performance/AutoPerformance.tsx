/**
 * AutoPerformanceProvider — gathers device signals once, keeps the site-wide
 * performance level current, and publishes it three ways:
 *   1. React context (`useAutoPerformance`) for components,
 *   2. `onSitePerformanceLevel` (see autoPerformance.ts) for non-React and
 *      hook-level consumers such as the glass lens and the 3D device hook,
 *   3. `data-performance` / `data-gpu-tier` on <html> for CSS and diagnostics.
 *
 * Signal sources, all guarded and all optional: the existing WebGL probe +
 * GPU classifier, CPU cores, device memory, Network Information (effective
 * type / downlink / Save-Data + change events), Battery API (low battery
 * caps the level; it is never required and never blocks startup), viewport
 * class changes, and the user's saved performance mode. On top of the
 * spec ceiling, a single requestAnimationFrame sampler watches real frame
 * times while the tab is visible and lets the runtime governor cool the
 * page down under sustained pressure (and warm it back up, slowly).
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { probeWebGLCapabilities } from '../hooks/useDevicePerformance';
import { onPerformanceMode, readSavedUserMode } from '../hooks/performanceMode';
import { classifyGpuTier, type GpuTier, type PerformanceMode } from '../three/quality';
import {
  createRuntimeGovernor,
  publishSitePerformanceLevel,
  specCeiling,
  type DeviceSignals,
  type RuntimeGovernor,
  type SitePerformanceLevel,
} from './autoPerformance';

export interface AutoPerformanceInfo {
  /** Live site level, or null outside the provider / before detection. */
  level: SitePerformanceLevel | null;
  ceiling: SitePerformanceLevel | null;
  gpuTier: GpuTier | null;
  cores: number;
  memoryGB: number | null;
  isMobile: boolean;
  effectiveType: string | null;
  batteryLow: boolean;
  reason: string;
  userMode: PerformanceMode;
}

const DEFAULT_INFO: AutoPerformanceInfo = {
  level: null,
  ceiling: null,
  gpuTier: null,
  cores: 4,
  memoryGB: null,
  isMobile: false,
  effectiveType: null,
  batteryLow: false,
  reason: 'Auto performance not initialised',
  userMode: 'auto',
};

const AutoPerformanceContext = createContext<AutoPerformanceInfo>(DEFAULT_INFO);

/** Outside the provider this returns `level: null` — "no site-wide opinion" —
 * and every consumer keeps its existing local rules. */
export function useAutoPerformance(): AutoPerformanceInfo {
  return useContext(AutoPerformanceContext);
}

interface NavigatorSignals extends Navigator {
  deviceMemory?: number;
  connection?: EventTarget & {
    saveData?: boolean;
    effectiveType?: string;
    downlink?: number;
  };
  getBattery?: () => Promise<{
    level: number;
    charging: boolean;
    addEventListener?: (type: string, listener: () => void) => void;
    removeEventListener?: (type: string, listener: () => void) => void;
  }>;
}

interface Detection {
  signals: DeviceSignals;
  reason: string;
}

function detect(userMode: PerformanceMode, batteryLow: boolean): Detection {
  const nav = navigator as NavigatorSignals;
  const webgl = probeWebGLCapabilities();
  const cores = nav.hardwareConcurrency || 4;
  const memoryGB = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const isMobile = window.matchMedia('(max-width: 768px)').matches ||
    (('ontouchstart' in window || nav.maxTouchPoints > 0) && window.innerWidth < 1024);
  const tierMode: PerformanceMode = userMode === 'optimized' ? 'auto' : userMode;
  const classification = classifyGpuTier({
    cores,
    memoryGB,
    isMobile,
    supportsWebGL: webgl.supportsWebGL,
    supportsWebGL2: webgl.supportsWebGL2,
    gpuRenderer: webgl.gpuRenderer,
    isSoftwareWebGL: webgl.isSoftwareWebGL,
    saveData: Boolean(nav.connection?.saveData),
  }, tierMode);
  const signals: DeviceSignals = {
    gpuTier: classification.tier,
    cores,
    memoryGB,
    isMobile,
    saveData: Boolean(nav.connection?.saveData),
    effectiveType: nav.connection?.effectiveType ?? null,
    downlinkMbps: typeof nav.connection?.downlink === 'number' ? nav.connection.downlink : null,
    batteryLow,
    devicePixelRatio: window.devicePixelRatio || 1,
  };
  return { signals, reason: classification.reason };
}

export function AutoPerformanceProvider({ children }: { children: ReactNode }) {
  const [userMode, setUserMode] = useState<PerformanceMode>(readSavedUserMode);
  const [batteryLow, setBatteryLow] = useState(false);
  const [level, setLevel] = useState<SitePerformanceLevel | null>(null);
  const [info, setInfo] = useState<Omit<AutoPerformanceInfo, 'level' | 'userMode'>>(() => ({
    ceiling: null,
    gpuTier: null,
    cores: 4,
    memoryGB: null,
    isMobile: false,
    effectiveType: null,
    batteryLow: false,
    reason: 'Checking hardware...',
  }));
  const governorRef = useRef<RuntimeGovernor | null>(null);
  const levelRef = useRef<SitePerformanceLevel | null>(null);

  const applyLevel = (next: SitePerformanceLevel) => {
    if (levelRef.current === next) return;
    levelRef.current = next;
    setLevel(next);
  };

  /* Re-detect signals and reset the ceiling whenever a signal source says
   * something changed. Runs on mount and on connection/battery/resize/mode
   * events — never on a timer, and the WebGL probe is cached. */
  useEffect(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    const nav = navigator as NavigatorSignals;
    let disposed = false;
    let battery: Awaited<ReturnType<NonNullable<NavigatorSignals['getBattery']>>> | null = null;
    let resizeTimer = 0;

    const refresh = () => {
      if (disposed) return;
      const { signals, reason } = detect(userMode, batteryLow);
      const { ceiling, reasons } = specCeiling(signals);
      if (!governorRef.current) governorRef.current = createRuntimeGovernor(ceiling);
      const governor = governorRef.current;
      governor.setCeiling(ceiling);
      const next = userMode === 'optimized' ? 'eco' : governor.level;
      applyLevel(next);
      setInfo({
        ceiling,
        gpuTier: signals.gpuTier,
        cores: signals.cores,
        memoryGB: signals.memoryGB,
        isMobile: signals.isMobile,
        effectiveType: signals.effectiveType ?? null,
        batteryLow,
        reason: reasons.length > 0 ? `${reason} • ${reasons.join(' • ')}` : reason,
      });
    };

    const onBattery = () => {
      if (battery) setBatteryLow(battery.level <= 0.2 && !battery.charging);
    };
    if (typeof nav.getBattery === 'function') {
      nav.getBattery().then((b) => {
        if (disposed) return;
        battery = b;
        onBattery();
        b.addEventListener?.('levelchange', onBattery);
        b.addEventListener?.('chargingchange', onBattery);
      }).catch(() => { /* Battery API is best-effort only. */ });
    }

    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(refresh, 250);
    };
    refresh();
    const offMode = onPerformanceMode((mode) => setUserMode(mode));
    nav.connection?.addEventListener?.('change', refresh);
    window.addEventListener('resize', onResize);
    return () => {
      disposed = true;
      window.clearTimeout(resizeTimer);
      offMode();
      nav.connection?.removeEventListener?.('change', refresh);
      window.removeEventListener('resize', onResize);
      if (battery) {
        battery.removeEventListener?.('levelchange', onBattery);
        battery.removeEventListener?.('chargingchange', onBattery);
      }
    };
    // batteryLow changes flow back through state, not through this effect:
    // `detect` reads it via the refresh closure registered below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userMode]);

  /* Battery state is a signal, so a change re-runs detection. Kept separate
   * so the battery object itself is only fetched once above. */
  useEffect(() => {
    if (levelRef.current === null) return;
    const { signals, reason } = detect(userMode, batteryLow);
    const { ceiling, reasons } = specCeiling(signals);
    governorRef.current?.setCeiling(ceiling);
    if (userMode === 'optimized') applyLevel('eco');
    else if (governorRef.current) applyLevel(governorRef.current.level);
    setInfo((prev) => ({
      ...prev,
      ceiling,
      batteryLow,
      reason: reasons.length > 0 ? `${reason} • ${reasons.join(' • ')}` : reason,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batteryLow]);

  /* Publish: <html> dataset for CSS/diagnostics + the module-level bus. */
  useEffect(() => {
    if (!level) return;
    document.documentElement.dataset.performance = level;
    if (info.gpuTier) document.documentElement.dataset.gpuTier = info.gpuTier;
    publishSitePerformanceLevel(level);
    return () => {
      delete document.documentElement.dataset.performance;
    };
  }, [level, info.gpuTier]);

  /* Runtime pressure sampler: one rAF loop for the whole site, only while
   * the tab is visible, only in auto mode. Eco mode is pinned by the user,
   * high mode is an explicit override — neither is second-guessed here. */
  useEffect(() => {
    if (userMode !== 'auto' || typeof window === 'undefined') return;
    let raf = 0;
    let frames = 0;
    let windowStart = performance.now();
    let lastTick = windowStart;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (document.hidden) {
        frames = 0;
        windowStart = now;
        lastTick = now;
        return;
      }
      // A gap over 250ms is a tab switch, a shader compile or a GC pause,
      // not sustained load: restart the window instead of punishing it.
      if (now - lastTick > 250) {
        frames = 0;
        windowStart = now;
      }
      lastTick = now;
      frames += 1;
      if (now - windowStart >= 1000 && frames > 0) {
        const avg = (now - windowStart) / frames;
        const governor = governorRef.current;
        if (governor) applyLevel(governor.sample(avg));
        frames = 0;
        windowStart = now;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [userMode]);

  const value = useMemo<AutoPerformanceInfo>(
    () => ({ ...info, level, userMode }),
    [info, level, userMode],
  );

  return <AutoPerformanceContext.Provider value={value}>{children}</AutoPerformanceContext.Provider>;
}

export default AutoPerformanceProvider;
