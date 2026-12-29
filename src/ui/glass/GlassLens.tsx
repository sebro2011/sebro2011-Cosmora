import { useEffect, useId, useRef } from 'react';
import { usePersonalization } from '../../app/personalization';
import { useTheme } from '../../app/theme';
import { onPerformanceMode, PERFORMANCE_MODE_KEY, readSavedUserMode } from '../../hooks/performanceMode';
import { onGlassHighlight, type Highlight } from '../useGlassHighlight';
import { baseQuality, displacement, frameBudget } from './optics';
import type { Glint } from './glint';

interface DeviceHints extends Navigator {
  deviceMemory?: number;
  connection?: EventTarget & { saveData?: boolean };
}

function normalMap(width: number, height: number, pill: boolean) {
  const canvas = document.createElement('canvas');
  const { w, h, pixels } = displacement(width, height, pill);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.putImageData(new ImageData(pixels, w, h), 0, 0);
  return canvas.toDataURL();
}

/** Mount as the last child of an outer glass surface. Only its backdrop
 * samples the lens. Text, hit targets and menus stay in normal DOM order. */
export function GlassLens({ pill = true, glint = false, paused = false }) {
  const id = 'lg-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const layer = useRef<HTMLSpanElement>(null);
  const image = useRef<SVGFEImageElement>(null);
  const { highContrast, reducedMotion } = useTheme();
  const { prefs: { glass } } = usePersonalization();

  useEffect(() => {
    const overlay = layer.current;
    const host = overlay?.parentElement;
    const map = image.current;
    if (!host || !map || !overlay || typeof window.matchMedia !== 'function') return;

    const nav = navigator as DeviceHints;
    const opaque = window.matchMedia('(forced-colors: active), (prefers-contrast: more), (prefers-reduced-transparency: reduce)');
    const quiet = window.matchMedia('(prefers-reduced-motion: reduce)');
    const small = window.matchMedia('(max-width: 768px), (pointer: coarse)');
    const fine = window.matchMedia('(min-width: 1024px) and (hover: hover) and (pointer: fine)');
    const queries = [opaque, quiet, small, fine];
    const supports = (value: string) => window.CSS?.supports?.('backdrop-filter', value);
    const backdrop = supports('blur(1px)') || window.CSS?.supports?.('-webkit-backdrop-filter', 'blur(1px)');
    const svgBackdrop = Boolean(supports('blur(1px) url("#lens")') &&
      window.SVGFEDisplacementMapElement && window.SVGFEImageElement && window.ResizeObserver);
    const cores = nav.hardwareConcurrency || 4;
    const memoryGB = nav.deviceMemory;
    let mode = readSavedUserMode();
    let slow = false;
    const overBudget = frameBudget();
    let stop = () => {};

    const refresh = () => {
      stop();
      stop = () => {};
      const level = baseQuality({
        opaque: glass === 'solid' || !backdrop || opaque.matches || highContrast,
        reducedMotion: reducedMotion || quiet.matches,
        constrained: glass === 'lite' || slow || paused || document.hidden || small.matches || !!nav.connection?.saveData || mode === 'optimized',
        cores, memoryGB, svgBackdrop,
      });
      host.dataset.glass = level === 'balanced' ? 'lite' : level;
      if (level !== 'balanced') return;

      let active = true;
      let timer = 0;
      let width = 0;
      let height = 0;
      let gpu: Glint | null = null;
      let attempted = false;
      let point: Highlight | null = null;
      const demote = () => {
        if (!active) return;
        slow = true;
        refresh();
      };
      const resize = () => {
        if (!active) return;
        const w = host.offsetWidth;
        const h = host.offsetHeight;
        if (!w || !h || (width === w && height === h)) return;
        width = w;
        height = h;
        try {
          const href = normalMap(w, h, pill);
          if (!href || href === 'data:,') return demote();
          // Percentage dimensions on feImage can resolve against the SVG
          // viewport instead of the backdrop and shift the neutral centre.
          map.setAttribute('width', String(w));
          map.setAttribute('height', String(h));
          map.setAttribute('href', href);
          host.style.setProperty('--lg-lens', 'url("#' + id + '")');
          host.dataset.glass = gpu ? 'ultra' : 'balanced';
          gpu?.draw(w, h, point);
        } catch {
          demote();
        }
      };
      const observer = new ResizeObserver(() => {
        window.clearTimeout(timer);
        timer = window.setTimeout(resize, width ? 120 : 0);
      });
      observer.observe(host);
      const unsubscribe = onGlassHighlight(host, next => {
        point = next;
        if (point && overBudget(point.waitMs)) return demote();
        if (gpu) return gpu.draw(width, height, point);
        if (!point || !glint || !fine.matches || attempted || cores < 8 || (memoryGB ?? 8) < 8) return;
        attempted = true;
        // Defer shader evaluation until a fine pointer interacts with this lens.
        void import('./glint').then(({ createGlint }) => {
          if (!active || !point) {
            attempted = false;
            return;
          }
          gpu = createGlint(overlay, cores, memoryGB, () => {
            gpu?.dispose();
            gpu = null;
            if (active) host.dataset.glass = 'balanced';
          });
          if (gpu) {
            host.dataset.glass = 'ultra';
            gpu.draw(width, height, point);
          }
        }).catch(() => { /* SVG remains usable offline or without GPU support. */ });
      });
      stop = () => {
        active = false;
        unsubscribe();
        window.clearTimeout(timer);
        observer.disconnect();
        gpu?.dispose();
        map.removeAttribute('href');
        for (const prop of ['--lg-lens', '--shine-x', '--shine-y']) host.style.removeProperty(prop);
      };
    };
    const unsubscribeMode = onPerformanceMode(next => { mode = next; refresh(); });
    const storage = (event: StorageEvent) => {
      if (event.key === PERFORMANCE_MODE_KEY || event.key === null) {
        mode = readSavedUserMode();
        refresh();
      }
    };
    queries.forEach(q => q.addEventListener?.('change', refresh));
    nav.connection?.addEventListener?.('change', refresh);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('storage', storage);
    refresh();
    return () => {
      stop();
      delete host.dataset.glass;
      unsubscribeMode();
      queries.forEach(q => q.removeEventListener?.('change', refresh));
      nav.connection?.removeEventListener?.('change', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('storage', storage);
    };
  }, [id, glint, paused, pill, highContrast, reducedMotion, glass]);

  return (
    <span className="lg-optics" aria-hidden="true" ref={layer}>
      <svg width="0" height="0" focusable="false" aria-hidden="true">
        <defs>
          <filter id={id} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feImage ref={image} x="0" y="0" preserveAspectRatio="none" result="normal" />
            <feDisplacementMap in="SourceGraphic" in2="normal" scale="22" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>
    </span>
  );
}
