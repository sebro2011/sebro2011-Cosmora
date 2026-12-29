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
import { baseQuality, displacement, frameBudget, MAP_HEIGHT, MAP_WIDTH } from '../src/ui/glass/optics.ts';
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
