import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { JSDOM } from 'jsdom';

// The component imports its stylesheet; jsdom tests intentionally ignore CSS.
registerHooks({
  load(url, context, nextLoad) {
    return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
  },
});

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/explore/labs#time',
});
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
for (const [key, value] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  location: dom.window.location,
  history: dom.window.history,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  MouseEvent: dom.window.MouseEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  localStorage: dom.window.localStorage,
  sessionStorage: dom.window.sessionStorage,
  getComputedStyle: dom.window.getComputedStyle,
  requestAnimationFrame: (callback) => setTimeout(() => callback(Date.now()), 0),
  cancelAnimationFrame: (id) => clearTimeout(id),
})) {
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
}
dom.window.matchMedia = (query) => ({
  matches: false,
  media: query,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
  dispatchEvent() {
    return false;
  },
});
globalThis.matchMedia = dom.window.matchMedia;
dom.window.scrollTo = () => {};
dom.window.HTMLCanvasElement.prototype.getContext = () => null;

const React = (await import('react')).default;
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { default: ScienceLabs } = await import('../src/features/beyond/ScienceLabs.tsx');

async function waitFor(predicate, message) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
  assert.fail(message);
}

test('Science Labs search and filters keep the current experiment mounted', async (t) => {
  const host = document.getElementById('root');
  const root = createRoot(host);
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
  });

  await act(async () => {
    root.render(React.createElement(ScienceLabs, { lang: 'en' }));
  });
  await waitFor(
    () => host.textContent.includes('Cosmic Time Machine') && host.querySelectorAll('.lab-directory a').length === 17,
    'the initial lab and directory should render',
  );
  assert.equal(host.querySelectorAll('.lab-filters button').length, 5);

  const input = host.querySelector('input[type="search"]');
  const setInputValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setInputValue.call(input, 'gravity');
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  await waitFor(() => host.querySelector('.lab-directory a[href="#gravity"]'), 'search should find the gravity lab');
  assert.ok(host.querySelector('.labs > div[hidden]'), 'the active experiment should be hidden, not unmounted');

  const physics = [...host.querySelectorAll('.lab-filters button')].find((button) => button.textContent === 'Physics');
  await act(async () => physics.click());
  await waitFor(
    () => host.querySelectorAll('.lab-directory a').length === 1,
    'search and category filters should combine',
  );
  assert.equal(host.querySelector('.lab-directory a').getAttribute('href'), '#gravity');

  const clear = host.querySelector('.lab-results__meta button');
  await act(async () => clear.click());
  await waitFor(
    () => host.querySelectorAll('.lab-directory a').length === 17 && !host.querySelector('.labs > div[hidden]'),
    'clearing filters should restore the experiment and full directory',
  );
});
