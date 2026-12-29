/**
 * Liquid Glass navigation dock — shared primitives & both bottom bars.
 *
 * The workspace `MobileBar` and the Explore `MobileTabBar` are two shells for
 * one visual idea: a floating liquid-glass dock whose active capsule springs
 * between destinations with a glowing icon. This suite pins that the two
 * bars share `src/ui/LiquidGlassDock.tsx`, that the tokenised dock styles in
 * `liquid-glass.css` keep their accessibility guards (reduced motion,
 * high contrast, forced colours) and add no backdrop blur over scrolling
 * content, and that the old per-item active fills are gone so the capsule
 * is the only active background.
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-liquid-glass-dock.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function setupDom() {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'https://cosmora.local/',
  });
  const keys = [
    'window',
    'document',
    'HTMLElement',
    'SVGElement',
    'Element',
    'Node',
    'Event',
    'KeyboardEvent',
    'MouseEvent',
    'CustomEvent',
    'MutationObserver',
    'getComputedStyle',
  ];
  const prev = {};
  for (const k of keys) {
    prev[k] = globalThis[k];
    globalThis[k] = dom.window[k];
  }
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
  dom.window.requestAnimationFrame = globalThis.requestAnimationFrame;
  dom.window.cancelAnimationFrame = globalThis.cancelAnimationFrame;

  dom.window.matchMedia = () => ({
    matches: false,
    media: '',
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });

  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() {
      return 100;
    },
  });
  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() {
      return 40;
    },
  });
  Object.defineProperty(dom.window.HTMLElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value() {
      return { width: 100, height: 40, top: 0, left: 0, right: 100, bottom: 40 };
    },
  });

  return {
    dom,
    cleanup() {
      for (const k of keys) {
        if (prev[k] === undefined) delete globalThis[k];
        else globalThis[k] = prev[k];
      }
      if (prevNavigator) Object.defineProperty(globalThis, 'navigator', prevNavigator);
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCancelRaf;
      dom.window.close();
    },
  };
}

test('both bottom bars share the dock primitives with distinct layout ids', () => {
  const dock = read('src/ui/LiquidGlassDock.tsx');
  assert.ok(dock.includes('export function DockIndicator'), 'shared DockIndicator exists');
  assert.ok(dock.includes('export function DockIcon'), 'shared DockIcon exists');
  assert.ok(dock.includes('layoutId={layoutId}'), 'indicator animates via a shared layout id');
  assert.ok(dock.includes('useTheme()'), 'dock honours the in-app reduced-motion setting');
  assert.ok(dock.includes('useReducedMotion()'), 'dock honours the OS reduced-motion preference');
  assert.ok(
    dock.includes("className=\"lg-dock__indicator\""),
    'reduced-motion fallback renders the same static capsule class',
  );

  const workspaceBar = read('src/app/MobileBar.tsx');
  assert.ok(workspaceBar.includes('lg-dock'), 'workspace bar carries the lg-dock surface');
  assert.ok(workspaceBar.includes('DockIndicator'), 'workspace bar uses the shared indicator');
  assert.ok(workspaceBar.includes('DockIcon'), 'workspace bar uses the shared icon tile');
  assert.ok(
    workspaceBar.includes('layoutId="cosmora-workspace-dock-indicator"'),
    'workspace dock has its own layout id',
  );
  assert.ok(workspaceBar.includes('active={menuOpen}'), 'open drawer lights the More item like a destination');
  assert.ok(workspaceBar.includes('min-h-[48px]') && workspaceBar.includes('lg-nav') && workspaceBar.includes('lg:hidden'),
    'workspace bar keeps >=48px targets, lg-nav surface and the lg breakpoint');

  const exploreBar = read('src/ui/MobileTabBar.tsx');
  assert.ok(exploreBar.includes('lg-dock'), 'explore bar carries the lg-dock surface');
  assert.ok(exploreBar.includes('DockIndicator') && exploreBar.includes('DockIcon'),
    'explore bar uses the shared dock primitives');
  assert.ok(
    exploreBar.includes('layoutId="cosmora-explore-dock-indicator"'),
    'explore dock has its own layout id, distinct from the workspace dock',
  );
  assert.ok(exploreBar.includes('min-h-[48px]') && exploreBar.includes('lg-nav'),
    'explore bar keeps >=48px targets and the lg-nav surface');
});

test('dock styles are tokenised, guarded, and add no backdrop blur over scrolling content', () => {
  const css = read('src/styles/liquid-glass.css');
  const dockStart = css.indexOf('Liquid Glass Navigation Dock');
  assert.ok(dockStart > 0, 'liquid-glass.css has a dedicated dock section');
  const dock = css.slice(dockStart);

  assert.match(dock, /\.lg-dock\s*\{[\s\S]*?var\(--lg-border-strong\)/, 'dock surface uses the border token');
  assert.match(dock, /\.lg-dock__indicator\s*\{[\s\S]*?var\(--lg-active-fill\)/, 'capsule uses the active-fill token');
  assert.match(dock, /0 0 18px color-mix\(in srgb, var\(--lg-accent\)/, 'capsule glow uses the accent token');
  assert.match(dock, /\.lg-dock__item\[aria-current='page'\] \.lg-dock__icon/, 'active icon glow is keyed to aria-current');
  assert.match(dock, /drop-shadow\(0 0 7px color-mix\(in srgb, var\(--lg-accent\)/, 'icon halo uses the accent token');
  assert.ok(!dock.includes('backdrop-filter: blur('), 'dock must not add a blur pass over scrolling content');
  assert.match(dock, /@media \(prefers-reduced-motion: no-preference\)/, 'entrance animation waits for no-preference');
  assert.match(dock, /:root:not\(\[data-nova-motion='reduced'\]\) \.lg-dock/, 'entrance animation honours the in-app setting');
  assert.match(dock, /@media \(prefers-reduced-motion: reduce\)/, 'reduced-motion guard exists');
  assert.match(dock, /\[data-nova-contrast='high'\] \.lg-dock__indicator/, 'high-contrast guard exists');
  assert.match(dock, /@media \(forced-colors: active\)/, 'forced-colours guard exists');
});

test('old per-item active fills are gone so the capsule is the only active background', () => {
  const workspaceCss = read('src/styles/workspace.css');
  assert.match(
    workspaceCss,
    /\.nova-mobile-bar__item\[aria-current='page'\][^{]*\{[^}]*background:\s*transparent/,
    'workspace item no longer paints its own active fill over the capsule',
  );
  assert.ok(!/\.nova-mobile-bar__item\[aria-current='page'\] \.nova-mobile-bar__icon,\s*\n?\.nova-mobile-bar__item\[aria-expanded='true'\] \.nova-mobile-bar__icon \{\s*background:/.test(workspaceCss),
    'workspace icon tile no longer paints a second pill behind the icon');

  const exploreCss = read('src/styles/explore-shell.css');
  assert.match(
    exploreCss,
    /\.cosmora-dock \.lg-dock__item\[aria-current="page"\] \{[^}]*background:\s*transparent/,
    'explore dock item stays transparent so the capsule shows through',
  );
  assert.ok(!exploreCss.includes('.cosmora-dock button span:first-child'),
    'dock sizing no longer keys off span position (the indicator is a span now)');
  assert.ok(exploreCss.includes('.cosmora-dock .lg-dock__icon'), 'dock icon sizing uses the class hook');
});

test('DOM: MobileTabBar renders the capsule inside the active item and moves it on tab change', async () => {
  const { dom, cleanup } = setupDom();
  try {
    const i18n = (await import('../src/i18n.ts')).default;
    const { default: MobileTabBar } = await import('../src/ui/MobileTabBar.tsx');
    const container = dom.window.document.getElementById('root');
    const root = createRoot(container);
    const render = (activeTab) =>
      act(async () => {
        root.render(
          React.createElement(
            I18nextProvider,
            { i18n },
            React.createElement(MobileTabBar, { activeTab, lang: 'en', onTabChange: () => {} }),
          ),
        );
      });

    await render('earth');
    const nav = dom.window.document.querySelector('nav[data-nav="primary-mobile"]');
    assert.ok(nav, 'explore dock nav renders');
    assert.ok(nav.className.includes('lg-dock'), 'nav carries the lg-dock surface');

    const earthBtn = nav.querySelector('button[aria-label="Earth"]');
    assert.ok(earthBtn, 'Earth item renders');
    assert.equal(earthBtn.getAttribute('aria-current'), 'page');
    assert.ok(earthBtn.querySelector('.lg-dock__indicator'), 'capsule sits inside the active item');
    assert.ok(earthBtn.querySelector('.lg-dock__icon'), 'icon tile carries the dock icon hook');
    assert.ok(earthBtn.querySelector('.lg-dock__label'), 'label carries the dock label hook');
    assert.equal(nav.querySelectorAll('.lg-dock__indicator').length, 1, 'exactly one capsule exists');

    await render('saved');
    const savedBtn = nav.querySelector('button[aria-label="Saved"]');
    assert.ok(savedBtn.querySelector('.lg-dock__indicator'), 'capsule followed the active tab');
    assert.equal(nav.querySelectorAll('.lg-dock__indicator').length, 1, 'still exactly one capsule after switching');

    await act(async () => {
      root.unmount();
    });
  } finally {
    cleanup();
  }
});
