/**
 * Search surface — behaviour tests.
 *
 * Search now runs over this browser's tables: `nova_search` in the device adapter
 * returns the same shape as the SQL function (kind, id, conversation_id, title,
 * `<mark>` snippet, rank, created_at), so the surface parses one contract whether
 * the rows live in Postgres or in localStorage.
 *
 * These tests cover what the browser does with that answer: the two-character
 * gate, debouncing, the highlight parser, scope chips, error handling, keyboard
 * navigation and the document detail loader.
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-workspace-search.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { DEVICE_USER_ID, createLocalSupabaseClient } from '../src/data/localSupabaseClient.ts';

const NOW = '2026-02-01T10:00:00.000Z';

const DEVICE_USER = {
  id: DEVICE_USER_ID,
  email: null,
  email_confirmed_at: null,
};

function seedRows() {
  const rows = {
    conversations: [
      { id: 'conv-1', user_id: DEVICE_USER_ID, project_id: null, title: 'Radiation budget', archived: false, pinned: false, last_message_at: NOW, deleted_at: null, created_at: NOW, updated_at: NOW },
    ],
    messages: [
      { id: 'msg-1', conversation_id: 'conv-1', user_id: DEVICE_USER_ID, role: 'assistant', content: 'Shielding radiation for the crew keeps the dose inside limits.', provider: 'local', model: 'nasa-local-engine', is_error: false, seq: 1, created_at: '2026-02-01T12:00:00.000Z', updated_at: NOW },
    ],
    documents: [
      { id: 'doc-1', user_id: DEVICE_USER_ID, project_id: null, kind: 'note', title: '<img src=x onerror=alert(1)>', content: 'notes about radiation shielding', language: 'en', metadata: {}, pinned: false, deleted_at: null, created_at: '2026-02-02T10:00:00.000Z', updated_at: NOW },
    ],
    projects: [],
    tasks: [],
    knowledge_files: [
      { id: 'file-1', user_id: DEVICE_USER_ID, project_id: null, name: 'Crew radiation notes.md', mime: 'text/markdown', size_bytes: 40, storage_path: `${DEVICE_USER_ID}/file.md`, extracted_text: 'private radiation source excerpt', index_status: 'ready', created_at: '2026-01-29T10:00:00.000Z' },
    ],
  };
  for (const [table, list] of Object.entries(rows)) {
    window.localStorage.setItem(`nova-local-db:${table}`, JSON.stringify(list));
  }
}

/** A device client whose RPC can be counted and told to fail once. */
function createInstrumentedClient({ failFirst = false } = {}) {
  const storage = {
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: (key) => window.localStorage.removeItem(key),
  };
  const client = createLocalSupabaseClient(storage, { deviceMode: true });
  const calls = [];
  let failure = failFirst;
  const realRpc = client.rpc.bind(client);
  client.rpc = async (fn, args) => {
    calls.push({ name: fn, args });
    if (failure) {
      failure = false;
      return { data: null, error: { message: 'permission denied for function nova_search' } };
    }
    return realRpc(fn, args);
  };
  return { client, calls };
}

function installDom(search = '') {
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
    url: `http://localhost/search${search}`,
    pretendToBeVisual: false,
  });
  const { window } = dom;
  window.scrollTo = () => {};
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  });
  window.Element.prototype.scrollIntoView = () => {};

  for (const [key, value] of Object.entries({
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    Element: window.Element,
    Node: window.Node,
    Event: window.Event,
    CustomEvent: window.CustomEvent,
    MouseEvent: window.MouseEvent,
    KeyboardEvent: window.KeyboardEvent,
    localStorage: window.localStorage,
    sessionStorage: window.sessionStorage,
    getComputedStyle: window.getComputedStyle,
    requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    matchMedia: window.matchMedia,
  })) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }

  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    json: async () => ({ providers: { auto: true, local: true } }),
  });

  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return dom;
}

async function mountWith(label, element, client, ready) {
  const React = (await import('react')).default;
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { I18nextProvider } = await import('react-i18next');
  const { default: i18n } = await import('../src/i18n.ts');
  const { ThemeProvider } = await import('../src/app/theme.tsx');
  const { RouterProvider } = await import('../src/app/router.tsx');
  const { AuthProvider } = await import('../src/auth/AuthProvider.tsx');
  const { resetWorkspaceClient } = await import('../src/data/supabaseClient.ts');

  await i18n.changeLanguage('en');
  resetWorkspaceClient();

  const root = createRoot(document.getElementById('root'));
  await act(async () => {
    root.render(
      React.createElement(
        I18nextProvider,
        { i18n },
        React.createElement(
          ThemeProvider,
          null,
          React.createElement(
            RouterProvider,
            null,
            React.createElement(AuthProvider, { client }, element),
          ),
        ),
      ),
    );
  });

  // The provider opens the device store asynchronously; wait for the surface.
  const isReady = ready ?? (() =>
    Boolean(document.querySelector('input[type="search"]')) ||
    /could not be loaded|not found/i.test(document.body.textContent || ''));
  const started = Date.now();
  while (!isReady()) {
    if (Date.now() - started > 4000) throw new Error(`timed out waiting for ${label}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }

  return {
    act,
    i18n,
    text: () => document.body.textContent || '',
    settle: async (ms = 320) => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, ms));
      });
    },
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
    },
  };
}

async function mountSearch(client) {
  const { default: SearchSurface } = await import('../src/workspace/search/SearchSurface.tsx');
  const React = (await import('react')).default;
  return mountWith('SearchSurface', React.createElement(SearchSurface), client);
}

async function mountDocumentDetail(client, documentId) {
  const { default: DocumentDetailSurface } = await import('../src/workspace/documents/DocumentDetailSurface.tsx');
  const React = (await import('react')).default;
  return mountWith(
    'DocumentDetailSurface',
    React.createElement(DocumentDetailSurface, { documentId }),
    client,
    () => /Radiation notes|not found|could not be loaded/i.test(document.body.textContent || ''),
  );
}

function setInputValue(act, input, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  return act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

function searchInput() {
  return document.querySelector('input[type="search"]');
}

function resultItems() {
  return [...document.querySelectorAll('ul[aria-label="Search results"] li')];
}

test('the surface waits for two characters before searching', async () => {
  const dom = installDom();
  try {
    seedRows();
    const { client, calls } = createInstrumentedClient();
    const app = await mountSearch(client);

    assert.match(app.text(), /Type at least two characters to search/);
    await setInputValue(app.act, searchInput(), 'r');
    await app.settle();
    assert.equal(calls.length, 0, 'a single character never reaches the search');
    assert.equal(resultItems().length, 0);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('typing debounces into one search and renders every kind it can open', async () => {
  const dom = installDom();
  try {
    seedRows();
    const { client, calls } = createInstrumentedClient();
    const app = await mountSearch(client);

    const input = searchInput();
    await setInputValue(app.act, input, 'rad');
    await setInputValue(app.act, input, 'radia');
    await setInputValue(app.act, input, 'radiation');
    await app.settle();

    assert.equal(calls.length, 1, 'one call for a burst of typing');
    assert.equal(calls[0].name, 'nova_search');
    assert.equal(calls[0].args.query, 'radiation');

    const items = resultItems();
    assert.equal(items.length, 4, 'message, document, conversation and knowledge hit');
    // The list is ordered by the search's own ranking, so find each kind by its
    // label rather than assuming a position.
    const byKind = (label) => items.find((item) => item.textContent.includes(label));
    for (const label of ['Message', 'Document', 'Conversation', 'Star Library source']) {
      assert.ok(byKind(label), `${label} hit rendered`);
    }
    assert.equal(byKind('Document').querySelector('a')?.getAttribute('href'), '/documents/doc-1', 'a document hit opens its detail route');
    assert.equal(byKind('Conversation').querySelector('a')?.getAttribute('href'), '/chat/conv-1');
    assert.equal(byKind('Message').querySelector('a')?.getAttribute('href'), '/chat/conv-1');
    assert.equal(byKind('Star Library source').querySelector('a')?.getAttribute('href'), '/knowledge');

    // The highlight is real markup, and the title that looks like HTML stays text.
    assert.ok(document.querySelectorAll('mark').length >= 1, 'matches are highlighted');
    assert.match(document.querySelector('mark').textContent, /radiation/i);
    assert.equal(document.querySelector('img'), null, 'no element is created from user text');
    assert.match(app.text(), /<img src=x onerror=alert\(1\)>/);

    assert.match(app.text(), /4 match\(es\)/);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('scope chips filter the list without another query', async () => {
  const dom = installDom();
  try {
    seedRows();
    const { client, calls } = createInstrumentedClient();
    const app = await mountSearch(client);

    await setInputValue(app.act, searchInput(), 'radiation');
    await app.settle();
    assert.equal(calls.length, 1);

    const chip = [...document.querySelectorAll('button')].find((node) =>
      (node.textContent || '').startsWith('Documents'),
    );
    assert.ok(chip, 'documents chip rendered with a count');
    assert.match(chip.textContent, /Documents 1/);

    await app.act(async () => {
      chip.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });

    assert.equal(resultItems().length, 1);
    assert.match(resultItems()[0].textContent, /Document/);
    assert.equal(chip.getAttribute('aria-pressed'), 'true');

    const knowledgeChip = [...document.querySelectorAll('button')].find((node) =>
      (node.textContent || '').startsWith('Star Library'),
    );
    assert.ok(knowledgeChip, 'knowledge scope is offered');
    await app.act(async () => {
      knowledgeChip.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.equal(resultItems().length, 1);
    assert.match(resultItems()[0].textContent, /Star Library source/);
    assert.equal(resultItems()[0].querySelector('a')?.getAttribute('href'), '/knowledge');

    assert.equal(calls.length, 1, 'filtering is local');
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('a failed search shows an error with a retry that recovers', async () => {
  const dom = installDom();
  try {
    seedRows();
    const { client, calls } = createInstrumentedClient({ failFirst: true });
    const app = await mountSearch(client);

    await setInputValue(app.act, searchInput(), 'radiation');
    await app.settle();

    const alert = document.querySelector('[role="alert"]');
    assert.ok(alert, 'a failure surfaces as an alert, not as "no results"');
    assert.match(alert.textContent, /permission denied/);
    assert.doesNotMatch(app.text(), /No matches for/);

    const retry = [...document.querySelectorAll('button')].find((node) => node.textContent === 'Try again');
    await app.act(async () => {
      retry.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await app.settle();

    assert.equal(calls.length, 2, 'one failed attempt, then one retry');
    assert.equal(document.querySelector('[role="alert"]'), null);
    assert.equal(resultItems().length, 4);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('document hits open their detail route, and chat hits open the thread', async () => {
  const dom = installDom();
  try {
    seedRows();
    const { client } = createInstrumentedClient();
    const app = await mountSearch(client);

    await setInputValue(app.act, searchInput(), 'radiation');
    await app.settle();

    const items = resultItems();
    const documentItem = items.find((item) => item.textContent.includes('Document'));
    const messageItem = items.find((item) => item.textContent.includes('Message'));
    assert.equal(messageItem.querySelector('a').getAttribute('href'), '/chat/conv-1');
    assert.equal(documentItem.querySelector('a')?.getAttribute('href'), '/documents/doc-1');

    // Keyboard: ArrowDown moves past the first row, and Enter opens the row it
    // landed on. The destination is whatever the second row links to.
    const input = searchInput();
    const secondHref = items[1].querySelector('a')?.getAttribute('href');
    await app.act(async () => {
      input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    await app.act(async () => {
      input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    assert.equal(window.location.pathname, secondHref);

    // The conversation link still opens its owning thread.
    await app.act(async () => {
      messageItem.querySelector('a').dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    assert.equal(window.location.pathname, '/chat/conv-1');
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('document detail loads the device row and treats its content as text', async () => {
  const dom = installDom();
  try {
    window.localStorage.setItem(
      'nova-local-db:documents',
      JSON.stringify([
        {
          id: 'doc-1',
          user_id: DEVICE_USER_ID,
          project_id: null,
          kind: 'note',
          title: 'Radiation notes',
          content: 'Crew shielding notes <img src=x onerror=alert(1)>',
          language: 'en',
          metadata: {},
          pinned: false,
          deleted_at: null,
          created_at: NOW,
          updated_at: NOW,
        },
      ]),
    );
    const { client } = createInstrumentedClient();
    const app = await mountDocumentDetail(client, 'doc-1');
    await app.settle(200);

    const text = app.text();
    assert.match(text, /Radiation notes/);
    assert.match(text, /<img src=x onerror=alert\(1\)>/, 'the content is shown verbatim');
    assert.equal(document.querySelector('img'), null, 'and never parsed as markup');
    await app.unmount();
  } finally {
    dom.window.close();
  }
});
