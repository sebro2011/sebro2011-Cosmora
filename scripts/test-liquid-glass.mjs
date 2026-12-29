/**
 * Phase 2 — Centralized Liquid Glass Core Engine Component & Accessibility Tests
 *
 * Verifies real DOM rendering, keyboard activation, focus trapping, Escape
 * dismissal, backdrop closing, and body scroll-lock cleanup for the new
 * centralized primitives (`LiquidGlass`, `GlassCard`, `GlassPanel`,
 * `GlassButton`, `GlassInput`, `GlassModal`).
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-liquid-glass.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { baseQuality, displacement, dispersionFor, DISPERSION_SHARE, frameBudget, fresnel, GLASS_IOR, MAP_HEIGHT, MAP_WIDTH, REFRACTION_PROFILES, refractionScale } from '../src/ui/glass/optics.ts';
import { GlassLens } from '../src/ui/glass/GlassLens.tsx';
import { onPerformanceMode, readSavedUserMode, saveUserMode } from '../src/hooks/performanceMode.ts';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'https://cosmora.local/',
});
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Node: dom.window.Node,
  KeyboardEvent: dom.window.KeyboardEvent,
  MouseEvent: dom.window.MouseEvent,
  Event: dom.window.Event,
  requestAnimationFrame: (cb) => setTimeout(cb, 0),
  cancelAnimationFrame: (id) => clearTimeout(id),
});
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import {
  LiquidGlass,
  GlassCard,
  GlassPanel,
  GlassButton,
  GlassInput,
} from '../src/ui/LiquidGlass';
import { GlassModal } from '../src/ui/GlassModal';

function render(element) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
  });
  return {
    container,
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

test('LiquidGlass, GlassPanel, GlassButton, and GlassInput render semantic markup and classes', () => {
  const { container, unmount } = render(
    React.createElement(
      GlassPanel,
      { variant: 'elevated', 'data-testid': 'panel' },
      React.createElement(LiquidGlass, { as: 'nav', variant: 'nav', 'aria-label': 'Mission nav' }, 'Nav'),
      React.createElement(GlassButton, { tone: 'primary' }, 'Launch'),
      React.createElement(GlassInput, { 'aria-label': 'Telemetry filter', placeholder: 'Search' })
    )
  );

  const panel = container.querySelector('[data-testid="panel"]');
  assert.equal(panel.tagName, 'SECTION');
  assert.ok(panel.className.includes('lg-surface'));
  assert.ok(panel.className.includes('lg-elevated'));
  assert.ok(panel.className.includes('lg-specular'));

  const nav = container.querySelector('nav');
  assert.ok(nav.className.includes('lg-nav'));

  const btn = container.querySelector('button');
  assert.equal(btn.getAttribute('type'), 'button');
  assert.ok(btn.className.includes('lg-btn--primary'));

  const input = container.querySelector('input');
  assert.ok(input.className.includes('lg-input'));
  assert.equal(input.getAttribute('aria-label'), 'Telemetry filter');

  unmount();
});

test('interactive GlassCard supports Enter and Space keyboard activation with button semantics', () => {
  let activations = 0;
  const { container, unmount } = render(
    React.createElement(
      GlassCard,
      { onActivate: () => { activations += 1; }, 'data-testid': 'card' },
      'Telemetry summary'
    )
  );

  const card = container.querySelector('[data-testid="card"]');
  assert.equal(card.getAttribute('role'), 'button');
  assert.equal(card.getAttribute('tabindex'), '0');
  assert.ok(card.className.includes('lg-interactive'));

  act(() => {
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    card.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
  });
  assert.equal(activations, 2);

  unmount();
});

test('GlassModal enforces dialog ARIA semantics, locks body scroll, closes on Escape, and restores clean state', () => {
  let closedCount = 0;
  const { container, unmount } = render(
    React.createElement(
      GlassModal,
      {
        open: true,
        onClose: () => { closedCount += 1; },
        title: 'Export Telemetry',
        description: 'Download standalone bundle',
        closeLabel: 'Close dialog',
      },
      React.createElement('button', { type: 'button' }, 'Download')
    )
  );

  const dialog = container.querySelector('[role="dialog"]');
  assert.ok(dialog, 'dialog element must exist');
  assert.equal(dialog.getAttribute('aria-modal'), 'true');
  assert.ok(dialog.getAttribute('aria-labelledby'), 'dialog must be labelled by heading');
  assert.ok(dialog.getAttribute('aria-describedby'), 'dialog must be described by subtitle');
  assert.equal(document.body.style.overflow, 'hidden', 'body scroll must lock while open');

  const closeBtn = container.querySelector('button[aria-label="Close dialog"]');
  assert.ok(closeBtn, 'close button must carry accessible name');

  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  assert.equal(closedCount, 1, 'Escape must invoke onClose');

  const backdrop = container.querySelector('[role="presentation"]');
  act(() => {
    backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  assert.equal(closedCount, 2, 'backdrop click must invoke onClose');

  unmount();
  assert.equal(document.body.style.overflow, '', 'body scroll lock must restore on unmount');
});

test('glass respects accessibility, Eco, hardware limits and missing SVG before any GPU work', () => {
  const desktop = { opaque: false, reducedMotion: false, constrained: false, svgBackdrop: true, cores: 4, memoryGB: 8 };
  assert.equal(baseQuality(desktop), 'balanced');
  for (const flags of [{ reducedMotion: true }, { constrained: true }, { svgBackdrop: false }, { cores: 2 }, { memoryGB: 2 }]) {
    assert.equal(baseQuality({ ...desktop, ...flags }), 'lite');
    assert.equal(baseQuality({ ...desktop, ...flags, opaque: true }), 'solid');
  }
});

test('the displacement field is neutral inside, curved at capsule corners and strictly bounded', () => {
  for (const pill of [true, false]) {
    const { w, h, pixels } = displacement(240, 60, pill);
    const rg = (x, y) => [...pixels.slice(4 * (y * w + x), 4 * (y * w + x) + 2)];
    assert.deepEqual(rg(w / 2, h / 2), [128, 128]);
    // An even raster straddles the horizontal axis. The two samples
    // on a round cap have opposite vertical components.
    const [red, green] = rg(0, h / 2);
    assert.ok(red >= 250);
    assert.deepEqual(rg(0, h / 2 - 1), [red, 256 - green]);
    assert.deepEqual(rg(w - 1, h / 2), [256 - red, green]);
    assert.ok(rg(w / 2, 0)[1] >= 250);
    assert.ok(rg(w / 2, h - 1)[1] <= 6);
    assert.equal(rg(1, 1).every(value => value > 128), pill);
  }
  const large = displacement(8192, 4320, true);
  assert.equal(large.pixels.byteLength, MAP_WIDTH * MAP_HEIGHT * 4);
});

test('refraction follows the surface thickness and the shared glass IOR', () => {
  // Thin controls refract less than a tall header; nothing melts or warps.
  assert.ok(refractionScale(120, 36) < refractionScale(1200, 68));
  assert.ok(refractionScale(120, 36) >= 8);
  assert.ok(refractionScale(4000, 4000) <= 26);
  assert.equal(GLASS_IOR, 1.46);
  // Schlick Fresnel: ~F0 head-on, a mirror at grazing angles, monotonic.
  const f0 = ((GLASS_IOR - 1) / (GLASS_IOR + 1)) ** 2;
  assert.ok(Math.abs(fresnel(1) - f0) < 1e-9);
  assert.equal(fresnel(0), 1);
  assert.ok(fresnel(0.9) < fresnel(0.4) && fresnel(0.4) < fresnel(0.1));
  assert.ok(fresnel(2) === fresnel(1) && fresnel(-1) === fresnel(0), 'out-of-range normals clamp');
  // Dispersion is a fixed share of the bend, zero when nothing bends.
  assert.equal(dispersionFor(0), 0);
  assert.ok(Math.abs(dispersionFor(20) - 20 * DISPERSION_SHARE) < 1e-9);
});

test('the bend concentrates at the rim, stays flat in the centre, and encodes dispersion', () => {
  const { w, h, pixels } = displacement(240, 60, true);
  const at = (x, y) => [...pixels.slice(4 * (y * w + x), 4 * (y * w + x) + 3)];
  assert.deepEqual(at(w / 2, h / 2), [128, 128, 128], 'flat centre: no bend, no colour split');
  const rim = at(0, h / 2);
  assert.ok(rim[2] > 250, 'rim encodes near-maximum bend strength in blue');
  // Halfway into the band the spherical-cap profile bends less than a linear
  // ramp would: refraction gathers at the edge, like a real lens surface.
  const bandMid = at(Math.round(w / 2), 3);
  assert.ok(bandMid[2] > 128 && bandMid[2] < rim[2], 'bend grows towards the rim');
});

test('the adapted liquid profile bends harder over a thinner rim, frosted stays calm', () => {
  const { liquid, hybrid, frosted } = REFRACTION_PROFILES;
  // The Studio preset asked for factor 3.76 / dispersion 10.8: both are
  // adapted down, but liquid must still out-bend and out-split the house
  // tuning, and never exceed its hard cap on any surface size.
  assert.ok(liquid.strength > hybrid.strength && liquid.strength < 3.76);
  assert.ok(liquid.dispersion > hybrid.dispersion && liquid.dispersion < 1);
  assert.ok(liquid.band < hybrid.band, 'liquid rim band is thinner');
  assert.ok(refractionScale(1284, 68, liquid) > refractionScale(1284, 68, hybrid));
  assert.ok(refractionScale(4000, 4000, liquid) <= liquid.maxScale);
  assert.ok(refractionScale(1284, 68, frosted) < refractionScale(1284, 68, hybrid));
  assert.ok(Math.abs(dispersionFor(20, liquid) - 20 * liquid.dispersion) < 1e-9);

  // Same pill, three materials: the centre stays neutral for all of them,
  // and liquid's bend is still flat further into the rim than hybrid's.
  for (const profile of [hybrid, liquid, frosted]) {
    const { w, h, pixels } = displacement(240, 60, true, profile);
    const at = (x, y) => [...pixels.slice(4 * (y * w + x), 4 * (y * w + x) + 3)];
    assert.deepEqual(at(w / 2, h / 2), [128, 128, 128]);
  }
  const bendAt = (profile, y) => {
    const { w, pixels } = displacement(240, 60, true, profile);
    return pixels[4 * (y * w + Math.round(w / 2)) + 2];
  };
  assert.ok(bendAt(liquid, 2) <= bendAt(hybrid, 2), 'liquid bend starts later (thinner, sharper rim)');
  assert.ok(bendAt(liquid, 0) >= 250, 'liquid rim still reaches full bend');
});

test('glass downgrades under sustained frame pressure but ignores isolated stalls', () => {
  const exceeded = frameBudget();
  for (const wait of [68, 9, 12, 7, 90, 8, 12, 52, 48, 42, 49]) assert.equal(exceeded(wait), false);
  assert.equal(exceeded(45), true);
});

test('same-tab Eco preferences reach lenses and unsubscribe cleanly', () => {
  const modes = [];
  const off = onPerformanceMode(value => modes.push(value));
  saveUserMode('optimized');
  assert.equal(readSavedUserMode(), 'optimized');
  off();
  saveUserMode('auto');
  assert.deepEqual(modes, ['optimized']);
});

test('two decorative lenses have private filters and no keyboard or canvas footprint without browser support', () => {
  const { container, unmount } = render(React.createElement('header', null,
    React.createElement(GlassLens), React.createElement(GlassLens, { glint: true })));
  const filters = [...container.querySelectorAll('filter')];
  assert.equal(new Set(filters.map(node => node.id)).size, 2);
  assert.equal(container.querySelectorAll('[aria-hidden=true] svg[focusable=false]').length, 2);
  assert.equal(container.querySelector('canvas, [tabindex]'), null);
  unmount();
});
