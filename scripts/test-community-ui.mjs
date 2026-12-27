import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { registerHooks } from 'node:module';

registerHooks({ load(url, context, nextLoad) {
  return url.endsWith('.css')
    ? { format: 'module', source: '', shortCircuit: true }
    : nextLoad(url, context);
} });

let dom;
let React;
let act;
let createRoot;
let AuthProvider;
let CommunityPage;
let originalWindow;

before(async () => {
  const { JSDOM } = await import('jsdom');
  originalWindow = globalThis.window;
  dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost/explore/community',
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
  })) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  dom.window.matchMedia = (query) => ({
    matches: false, media: query, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    dispatchEvent() { return false; },
  });
  globalThis.matchMedia = dom.window.matchMedia;
  dom.window.scrollTo = () => {};

  React = (await import('react')).default;
  ({ act } = await import('react'));
  ({ createRoot } = await import('react-dom/client'));
  ({ AuthProvider } = await import('../src/auth/AuthProvider.tsx'));
  ({ default: CommunityPage } = await import('../src/community/CommunityPage.tsx'));
});

after(async () => {
  dom?.window.close();
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
});

async function renderCommunity(lang = 'en') {
  const host = document.getElementById('root');
  const root = createRoot(host);
  await act(async () => {
    root.render(React.createElement(AuthProvider, { deviceOnly: true },
      React.createElement(CommunityPage, { lang })));
    await new Promise((resolve) => setTimeout(resolve, 250));
  });
  for (let attempt = 0; attempt < 40 && !host.querySelector('.community-post-card'); attempt += 1) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 25)); });
  }
  return { host, root };
}

function seedLocalFeed() {
  const now = new Date().toISOString();
  localStorage.setItem('nova-local-db:community_posts', JSON.stringify([
    { id: 'p1', author_id: 'local-workspace-user', body: 'Mars observation from Colombo',
      status: 'local', created_at: now },
    { id: 'p2', author_id: 'local-workspace-user', body: 'A question about lunar eclipses',
      status: 'local', created_at: now },
  ]));
  localStorage.setItem('nova-local-db:community_comments', JSON.stringify([
    { id: 'c1', post_id: 'p1', author_id: 'local-workspace-user',
      body: 'Interesting observation', status: 'local', created_at: now },
  ]));
  localStorage.setItem('nova-local-db:community_profiles', JSON.stringify([
    { user_id: 'local-workspace-user', display_name: 'Nova Explorer', status: 'local' },
  ]));
}

test('Community redesign renders the modern shell, social cards and live local feed', async () => {
  localStorage.clear();
  seedLocalFeed();
  const { host, root } = await renderCommunity();
  try {
    assert.equal(host.querySelectorAll('.community-post-card').length, 2);
    assert.ok(host.querySelector('.community-overview'));
    assert.ok(host.querySelector('.community-composer__heading .community-avatar'));
    assert.ok(host.querySelector('.community-post-header .community-avatar'));
    assert.match(host.querySelector('.community-stats').textContent, /posts\s*2/);
    assert.match(host.querySelector('.community-stats').textContent, /replies\s*1/);
    assert.ok(host.querySelector('.community-search input'));
    assert.ok(host.querySelector('.community-feed-filters'));
    assert.ok(host.querySelector('.community-post-actions'));
    assert.equal(host.querySelectorAll('.community-action svg').length >= 3, true);
    assert.ok(host.textContent.includes('Mars observation from Colombo'));
    assert.ok(host.querySelector('.community-overview .community-eyebrow').textContent.includes('COSMORA COMMUNITY'));
    assert.ok(host.textContent.includes('Explore the conversation'));
  } finally {
    await act(async () => { root.unmount(); });
    host.replaceChildren();
    localStorage.clear();
  }
});

test('Community redesign keeps the English, Sinhala and Tamil overview copy', async () => {
  for (const [lang, eyebrow] of [
    ['en', 'COSMORA COMMUNITY'],
    ['si', 'COSMORA ප්‍රජාව'],
    ['ta', 'COSMORA சமூகம்'],
  ]) {
    localStorage.clear();
    seedLocalFeed();
    const { host, root } = await renderCommunity(lang);
    try {
      assert.ok(host.querySelector('.community-overview .community-eyebrow').textContent.includes(eyebrow));
      assert.ok(host.querySelector('.community-feed-heading h2'));
      assert.equal(host.querySelectorAll('.community-post-card').length, 2);
    } finally {
      await act(async () => { root.unmount(); });
      host.replaceChildren();
    }
  }
  localStorage.clear();
});
