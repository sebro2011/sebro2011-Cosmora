import { useEffect, useId, useRef } from 'react';
import { usePersonalization } from '../../app/personalization';
import { useTheme } from '../../app/theme';
import { onPerformanceMode, PERFORMANCE_MODE_KEY, readSavedUserMode } from '../../hooks/performanceMode';
import { onGlassHighlight, type Highlight } from '../useGlassHighlight';
import { baseQuality, displacement, frameBudget, MAP_HEIGHT, MAP_WIDTH, REFRACTION_PROFILES, refractionScale } from './optics';
import { getSitePerformanceLevel, onSitePerformanceLevel, type SitePerformanceLevel } from '../../performance/autoPerformance';
import type { Glint } from './glint';

interface DeviceHints extends Navigator {
  deviceMemory?: number;
  connection?: EventTarget & { saveData?: boolean };
}

/** The three glass materials, after the surfaces the installed
 * `bilalgursen/liquid-glass` skill documents: `liquid` is clear and bends
 * sharply, `frosted` is milky and easiest to read over a busy backdrop, and
 * `hybrid` (the default) frosts to its edge under a bright rim. The material
 * only changes the optics — never layout, behaviour or accessibility. */
export type GlassMaterial = 'hybrid' | 'liquid' | 'frosted';

/** Backdrop blur (px) while a fine pointer is on the glass: interacting
 * glass clears, so what it bends stays legible under the user's hand. At
 * rest the stylesheet's `--lg-blur-lens` for the material applies. */
const CLEAR_BLUR: Record<GlassMaterial, string> = {
  liquid: '1px',
  hybrid: '2px',
  frosted: '5px',
};

/* Several lenses share a size (the welcome screen mounts two). Generating a
 * normal map rasterises up to 768×48 pixels and encodes a PNG data URL, so
 * identical sizes are generated once. The cache is tiny and FIFO: glass
 * surfaces come in a handful of sizes, and a stale entry costs bytes, not
 * correctness — the key is the exact raster size and shape. */
const mapCache = new Map<string, string>();
const MAP_CACHE_LIMIT = 8;

function normalMap(width: number, height: number, pill: boolean, material: GlassMaterial) {
  // The raster size is known before any pixel work: a cache hit must skip
  // the rasterisation as well as the PNG encoding. The material is part of
  // the key: each material bends with its own profile (optics.ts).
  const key = `${Math.min(MAP_WIDTH, Math.max(1, Math.round(width)))}x${Math.min(MAP_HEIGHT, Math.max(1, Math.round(height)))}:${pill ? 'pill' : 'rect'}:${material}`;
  const cached = mapCache.get(key);
  if (cached) return cached;
  const { w, h, pixels } = displacement(width, height, pill, REFRACTION_PROFILES[material]);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.putImageData(new ImageData(pixels, w, h), 0, 0);
  const href = canvas.toDataURL();
  if (href && href !== 'data:,') {
    mapCache.set(key, href);
    if (mapCache.size > MAP_CACHE_LIMIT) {
      const oldest = mapCache.keys().next().value;
      if (oldest) mapCache.delete(oldest);
    }
  }
  return href;
}

/** Mount as the last child of an outer glass surface. Only its backdrop
 * samples the lens. Text, hit targets and menus stay in normal DOM order. */
export function GlassLens({ pill = true, glint = false, paused = false, material = 'hybrid' }: {
  pill?: boolean;
  glint?: boolean;
  paused?: boolean;
  material?: GlassMaterial;
}) {
  const id = 'lg-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const layer = useRef<HTMLSpanElement>(null);
  const image = useRef<SVGFEImageElement>(null);
  const displace = useRef<SVGFEDisplacementMapElement>(null);
  const { highContrast, reducedMotion } = useTheme();
  const { prefs: { glass } } = usePersonalization();

  useEffect(() => {
    const overlay = layer.current;
    const host = overlay?.parentElement;
    const map = image.current;
    if (!host || !map || !overlay || typeof window.matchMedia !== 'function') return;
    host.dataset.glassMaterial = material;

    /* Off-screen glass does no optical work: no new normal maps, no GPU
     * draws. Sticky headers and the welcome screen are on screen when they
     * matter, and a lens nobody can see should cost nothing. */
    let visible = true;
    let onVisible = () => {};
    const visibility = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(entries => {
          const next = entries[0]?.isIntersecting ?? true;
          if (next === visible) return;
          visible = next;
          if (visible) onVisible();
        })
      : null;
    visibility?.observe(host);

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
    /* Site-wide auto performance: `eco` makes the lens solid, `lite` keeps
     * it out of the balanced tier. Null (no provider / tests) changes
     * nothing. The user's saved mode and personalisation still win: they
     * feed the same refresh through their own subscriptions. */
    let siteLevel: SitePerformanceLevel | null = getSitePerformanceLevel();
    let slow = false;
    const overBudget = frameBudget();
    let stop = () => {};

    const refresh = () => {
      stop();
      stop = () => {};
      const level = baseQuality({
        opaque: glass === 'solid' || siteLevel === 'eco' || !backdrop || opaque.matches || highContrast,
        reducedMotion: reducedMotion || quiet.matches,
        constrained: glass === 'lite' || siteLevel === 'lite' || slow || paused || document.hidden || small.matches || !!nav.connection?.saveData || mode === 'optimized',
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
        if (!active || !visible) return;
        const w = host.offsetWidth;
        const h = host.offsetHeight;
        if (!w || !h || (width === w && height === h)) return;
        width = w;
        height = h;
        try {
          const href = normalMap(w, h, pill, material);
          if (!href || href === 'data:,') return demote();
          // Percentage dimensions on feImage can resolve against the SVG
          // viewport instead of the backdrop and shift the neutral centre.
          map.setAttribute('width', String(w));
          map.setAttribute('height', String(h));
          map.setAttribute('href', href);
          // The bend follows the surface's thickness and its material: a
          // short pill refracts less than the tall header, and clear
          // `liquid` glass bends harder over a thinner rim than hybrid.
          displace.current?.setAttribute('scale', String(Math.round(refractionScale(w, h, REFRACTION_PROFILES[material]) * 10) / 10));
          host.style.setProperty('--lg-lens', 'url("#' + id + '")');
          host.dataset.glass = gpu ? 'ultra' : 'balanced';
          gpu?.draw(w, h, point);
        } catch {
          demote();
        }
      };
      onVisible = resize;
      const observer = new ResizeObserver(() => {
        window.clearTimeout(timer);
        timer = window.setTimeout(resize, width ? 120 : 0);
      });
      observer.observe(host);
      const unsubscribe = onGlassHighlight(host, next => {
        point = next;
        // Dynamic transparency: glass under the pointer clears (less blur,
        // sharper refraction); at rest it frosts back for readability. This
        // only ever runs for a fine pointer — the highlight source already
        // refuses touch, reduced motion, reduced transparency and contrast.
        if (point) host.style.setProperty('--lg-blur-lens', CLEAR_BLUR[material]);
        else host.style.removeProperty('--lg-blur-lens');
        if (!visible) return;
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
          }, {
            // The adapted Studio preset's light, per material: clear glass
            // splits colour more and glares harder; hybrid keeps the house
            // values, frosted stays calm so text over it stays readable.
            dispersion: REFRACTION_PROFILES[material].dispersion,
            glare: material === 'liquid' ? 1.35 : material === 'frosted' ? 0.8 : 1,
          });
          if (gpu) {
            host.dataset.glass = 'ultra';
            gpu.draw(width, height, point);
          }
        }).catch(() => { /* SVG remains usable offline or without GPU support. */ });
      });
      stop = () => {
        active = false;
        onVisible = () => {};
        unsubscribe();
        window.clearTimeout(timer);
        observer.disconnect();
        gpu?.dispose();
        map.removeAttribute('href');
        for (const prop of ['--lg-lens', '--lg-blur-lens', '--shine-x', '--shine-y']) host.style.removeProperty(prop);
      };
    };
    const unsubscribeMode = onPerformanceMode(next => { mode = next; refresh(); });
    const unsubscribeSite = onSitePerformanceLevel(next => { siteLevel = next; refresh(); });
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
      visibility?.disconnect();
      delete host.dataset.glass;
      delete host.dataset.glassMaterial;
      unsubscribeMode();
      unsubscribeSite();
      queries.forEach(q => q.removeEventListener?.('change', refresh));
      nav.connection?.removeEventListener?.('change', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('storage', storage);
    };
  }, [id, glint, paused, pill, material, highContrast, reducedMotion, glass]);

  return (
    <span className="lg-optics" aria-hidden="true" ref={layer}>
      <svg width="0" height="0" focusable="false" aria-hidden="true">
        <defs>
          <filter id={id} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feImage ref={image} x="0" y="0" preserveAspectRatio="none" result="normal" />
            <feDisplacementMap ref={displace} in="SourceGraphic" in2="normal" scale="22" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>
    </span>
  );
}
