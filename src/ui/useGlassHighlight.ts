import { useEffect } from 'react';
import { useTheme } from '../app/theme';

const surfaces = [
  '.welcome-screen__content', '.welcome-screen__topics', '.welcome-screen__language',
  '.cosmora-header__row', '.surface-highlight', '.lg-specular', '.nova-card',
].join(',');

export type Highlight = { x: number; y: number; waitMs: number };
const listeners = new WeakMap<HTMLElement, (point: Highlight | null) => void>();

export function onGlassHighlight(surface: HTMLElement, listener: (point: Highlight | null) => void) {
  listeners.set(surface, listener);
  return () => { listeners.delete(surface); };
}

/** One measurement per frame, shared by the CSS rim and optional GPU glint. */
export function useGlassHighlight() {
  const { reducedMotion, highContrast } = useTheme();
  useEffect(() => {
    if (reducedMotion || highContrast || typeof window.matchMedia !== 'function') return;
    const enabled = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    const opaque = window.matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
    let frame = 0;
    let requested = 0;
    let current: HTMLElement | null = null;
    let pointer: PointerEvent | null = null;

    const clear = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (current) {
        current.style.removeProperty('--shine-x');
        current.style.removeProperty('--shine-y');
        listeners.get(current)?.(null);
      }
      current = null;
      pointer = null;
    };
    const paint = () => {
      frame = 0;
      if (!pointer || !current?.isConnected ||
          current.dataset.glass === 'solid' || current.dataset.glass === 'lite') return clear();
      const waitMs = performance.now() - requested;
      const box = current.getBoundingClientRect();
      const x = pointer.clientX - box.left;
      const y = pointer.clientY - box.top;
      current.style.setProperty('--shine-x', x + 'px');
      current.style.setProperty('--shine-y', y + 'px');
      listeners.get(current)?.({ x, y, waitMs });
      pointer = null;
    };
    const move = (event: PointerEvent) => {
      if (!enabled.matches || opaque.matches || document.hidden || event.pointerType === 'touch') {
        if (current) clear();
        return;
      }
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(surfaces) : null;
      if (current !== target) clear();
      if (!target || target.dataset.glass === 'solid' || target.dataset.glass === 'lite') return;
      current = target;
      pointer = event;
      if (!frame) {
        requested = performance.now();
        frame = requestAnimationFrame(paint);
      }
    };
    document.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerleave', clear);
    document.addEventListener('visibilitychange', clear);
    enabled.addEventListener?.('change', clear);
    opaque.addEventListener?.('change', clear);
    return () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerleave', clear);
      document.removeEventListener('visibilitychange', clear);
      enabled.removeEventListener?.('change', clear);
      opaque.removeEventListener?.('change', clear);
      clear();
    };
  }, [reducedMotion, highContrast]);
}
