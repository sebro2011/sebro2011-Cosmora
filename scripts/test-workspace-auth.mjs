/**
 * The device workspace provider — behaviour tests.
 *
 * Cosmora has no accounts, so there is no sign-in panel, no password recovery and
 * no cloud probe left to test. What still needs pinning down is what the provider
 * promises a reader on first open:
 *
 *   1. it opens this browser's store and mints the device identity;
 *   2. the profile row is created once and reused on the next visit;
 *   3. browser preferences win over whatever the profile row says;
 *   4. profile edits, export, delete and cloud-export import reach the store;
 *   5. a malformed cloud export is refused before anything is written;
 *   6. the workspace gate shows the surface, never a form.
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-workspace-auth.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

/* ------------------------------------------------------------------- fixtures */

const GOOD_EXPORT = {
  format: 'cosmora-cloud-export-v1',
  version: 1,
  exported_at: '2026-06-01T00:00:00.000Z',
  source_user_id: 'cloud-user-1',
  tables: {
    projects: [
      {
        id: 'project-1',
        user_id: 'cloud-user-1',
        name: 'Project One',
        description: '',
        instructions: '',
        color: null,
        archived: false,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ],
    conversations: [
      {
        id: 'conversation-1',
        user_id: 'cloud-user-1',
        project_id: 'project-1',
        title: 'Migrated chat',
        archived: false,
        pinned: false,
        last_message_at: '2026-01-02T00:00:00.000Z',
        deleted_at: null,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-02T00:00:00.000Z',
      },
    ],
    messages: [
      {
        id: 'message-1',
        conversation_id: 'conversation-1',
        user_id: 'cloud-user-1',
        role: 'user',
        content: 'Where is the ISS?',
        provider: null,
        model: null,
        is_error: false,
        seq: 1,
        created_at: '2026-01-02T00:00:00.000Z',
        updated_at: '2026-01-02T00:00:00.000Z',
      },
    ],
    tasks: [
      {
        id: 'task-1',
        user_id: 'cloud-user-1',
        project_id: 'project-1',
        title: 'Read the sky tonight',
        notes: '',
        status: 'todo',
        priority: 'medium',
        due_date: null,
        position: 1,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ],
    profiles: [{ id: 'cloud-user-1', display_name: 'Cloud Ada' }],
  },
  files: [],
};

function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

/* ----------------------------------------------------------------- jsdom setup */

function installDom() {
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
    url: 'http://localhost/',
    pretendToBeVisual: false,
  });
  const { window } = dom;
  window.scrollTo = () => {};
  window.requestIdleCallback = (cb) => window.setTimeout(cb, 0);
  window.cancelIdleCallback = (id) => window.clearTimeout(id);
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

  // Nothing in a device workspace may call the network. Record any attempt.
  globalThis.__fetches = [];
  globalThis.fetch = async (input) => {
    globalThis.__fetches.push(String(input));
    throw new Error(`unexpected network call: ${String(input)}`);
  };

  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return dom;
}

async function mount(elementFactory) {
  const { act } = await import('react');
  const React = (await import('react')).default;
  const { createRoot } = await import('react-dom/client');
  const { I18nextProvider } = await import('react-i18next');
  const { default: i18n } = await import('../src/i18n.ts');
  const { ThemeProvider } = await import('../src/app/theme.tsx');

  const root = createRoot(document.getElementById('root'));
  await act(async () => {
    root.render(
      React.createElement(
        I18nextProvider,
        { i18n },
        React.createElement(ThemeProvider, null, elementFactory(React)),
      ),
    );
  });

  return {
    act,
    i18n,
    text: () => document.body.textContent || '',
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
    },
  };
}

/** Poll until a condition holds (bounded). Used instead of fixed delays. */
async function until(act, check, label, timeoutMs = 4000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for: ${label}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }
}

async function click(app, element) {
  await app.act(async () => {
    element.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await app.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

/**
 * A probe surface: it renders the provider's state and exposes the actions the
 * profile screen uses, so the tests drive the real provider, not a copy of it.
 */
function probeFactory(storage, capture) {
  return async (React) => {
    const { useAuth, AuthProvider } = await import('../src/auth/AuthProvider.tsx');
    function Probe() {
      const auth = useAuth();
      globalThis.__probe = auth;
      capture.auth = auth;
      return React.createElement(
        'div',
        null,
        React.createElement('span', { id: 'status' }, auth.status),
        React.createElement('span', { id: 'user' }, auth.user?.id ?? ''),
        React.createElement('span', { id: 'name' }, auth.profile?.display_name ?? ''),
        React.createElement('span', { id: 'theme' }, auth.profile?.theme ?? ''),
        React.createElement(
          'button',
          { id: 'rename', type: 'button', onClick: () => void auth.updateProfile({ display_name: 'Ada' }) },
          'rename',
        ),
        React.createElement(
          'button',
          { id: 'export', type: 'button', onClick: async () => { capture.export = await auth.exportData(); } },
          'export',
        ),
        React.createElement(
          'button',
          {
            id: 'import-good',
            type: 'button',
            onClick: async () => { capture.import = await auth.importCloudExport(GOOD_EXPORT); },
          },
          'import good',
        ),
        React.createElement(
          'button',
          {
            id: 'import-bad',
            type: 'button',
            onClick: async () => {
              capture.import = await auth.importCloudExport({ format: 'something-else', version: 9 });
            },
          },
          'import bad',
        ),
        React.createElement(
          'button',
          { id: 'delete', type: 'button', onClick: async () => { capture.delete = await auth.deleteAllData(); } },
          'delete',
        ),
      );
    }
    return React.createElement(AuthProvider, { storage }, React.createElement(Probe));
  };
}

/**
 * The device store lives in `window.localStorage` (that is what the client uses);
 * the provider's `storage` prop only carries preferences and the migration
 * marker. Tests read rows through the same place the app writes them.
 */
function rows(dom, table) {
  return JSON.parse(dom.window.localStorage.getItem(`nova-local-db:${table}`) || '[]');
}

async function openWorkspace(storage, seed) {
  const dom = installDom();
  const { resetWorkspaceClient } = await import('../src/data/supabaseClient.ts');
  resetWorkspaceClient();
  if (seed) for (const [key, value] of Object.entries(seed)) storage.setItem(key, value);
  const capture = {};
  const app = await mount(probeFactory(storage, capture));
  await until(app.act, () => document.getElementById('status')?.textContent === 'ready', 'workspace ready');
  return { dom, app, capture };
}

/* ----------------------------------------------------------------------- tests */

test('the workspace opens on this device without touching the network', async () => {
  const { dom, app } = await openWorkspace(memoryStorage());
  try {
    assert.equal(document.getElementById('status').textContent, 'ready');
    assert.equal(document.getElementById('user').textContent, 'device-local-user');
    assert.deepEqual(globalThis.__fetches, [], 'opening the workspace makes no request');
    assert.equal(dom.window.localStorage.getItem('nova-auth') !== null, true, 'a device session exists');
  } finally {
    dom.window.close();
  }
});

test('the profile row is created once and reused on the next visit', async () => {
  const dom = installDom();
  const { resetWorkspaceClient } = await import('../src/data/supabaseClient.ts');
  resetWorkspaceClient();
  try {
    const storage = memoryStorage();
    const capture = {};
    const first = await mount(probeFactory(storage, capture));
    await until(first.act, () => document.getElementById('status')?.textContent === 'ready', 'first open');
    const before = rows(dom, 'profiles');
    assert.equal(before.length, 1, 'one profile row for the device identity');
    await first.unmount();

    // A second visit in the same browser: a fresh provider, the same store.
    resetWorkspaceClient();
    const second = await mount(probeFactory(memoryStorage(), {}));
    await until(second.act, () => document.getElementById('status')?.textContent === 'ready', 'second open');
    const after = rows(dom, 'profiles');
    assert.equal(after.length, 1, 'a second visit does not duplicate the profile');
    assert.equal(after[0].created_at, before[0].created_at, 'the existing row is reused');
  } finally {
    dom.window.close();
  }
});

test('browser preferences win over the stored profile, without a sync round-trip', async () => {
  const storage = memoryStorage({ nova_theme: 'dark', nova_motion: 'reduced' });
  const { dom, app } = await openWorkspace(storage);
  try {
    assert.equal(document.getElementById('theme').textContent, 'dark');
    const profileRows = rows(dom, 'profiles');
    assert.equal(profileRows[0].theme, 'dark', 'the device value is mirrored into the row');
    assert.equal(profileRows[0].reduce_motion, true);
    assert.deepEqual(globalThis.__fetches, [], 'mirroring happens locally');
  } finally {
    dom.window.close();
  }
});

test('a profile edit lands in the device store and in provider state', async () => {
  const storage = memoryStorage();
  const { dom, app } = await openWorkspace(storage);
  try {
    await click(app, document.getElementById('rename'));
    assert.equal(document.getElementById('name').textContent, 'Ada');
    assert.equal(rows(dom, 'profiles')[0].display_name, 'Ada');
  } finally {
    dom.window.close();
  }
});

test('export returns the workspace payload the app downloads', async () => {
  const storage = memoryStorage();
  const { dom, app, capture } = await openWorkspace(storage);
  try {
    await click(app, document.getElementById('import-good'));
    await click(app, document.getElementById('export'));
    assert.equal(capture.export.ok, true);
    assert.equal(capture.export.value.format, 'nova-workspace-export-v1');
    assert.equal(capture.export.value.projects.length, 1);
    assert.equal(capture.export.value.messages.length, 1);
  } finally {
    dom.window.close();
  }
});

test('a cloud export is imported idempotently, re-keyed to the device identity', async () => {
  const storage = memoryStorage();
  const { dom, app, capture } = await openWorkspace(storage);
  try {
    await click(app, document.getElementById('import-good'));
    assert.equal(capture.import.ok, true, 'the import succeeds');
    assert.equal(capture.import.value.tables.projects, 1);
    assert.equal(capture.import.value.tables.messages, 1);

    const messages = rows(dom, 'messages');
    assert.equal(messages.length, 1);
    assert.equal(messages[0].user_id, 'device-local-user', 'rows belong to this device');
    assert.equal(messages[0].conversation_id, 'conversation-1', 'ids are preserved for links');

    // The device profile keeps its own identity; only the name may travel.
    const profiles = rows(dom, 'profiles');
    assert.equal(profiles.length, 1);
    assert.equal(profiles[0].id, 'device-local-user');

    // Importing the same file again changes nothing.
    await click(app, document.getElementById('import-good'));
    assert.equal(rows(dom, 'messages').length, 1, 'a repeated import does not duplicate rows');
  } finally {
    dom.window.close();
  }
});

test('a malformed cloud export is refused before anything is written', async () => {
  const storage = memoryStorage();
  const { dom, app, capture } = await openWorkspace(storage);
  try {
    await click(app, document.getElementById('import-bad'));
    assert.equal(capture.import.ok, false);
    assert.equal(capture.import.code, 'invalid-export');
    assert.equal(dom.window.localStorage.getItem('nova-local-db:projects'), null, 'nothing was written');
  } finally {
    dom.window.close();
  }
});

test('deleting workspace data empties the tables and keeps the device identity', async () => {
  const storage = memoryStorage();
  const { dom, app, capture } = await openWorkspace(storage);
  try {
    await click(app, document.getElementById('import-good'));
    await click(app, document.getElementById('delete'));
    assert.equal(capture.delete.ok, true);
    assert.equal(rows(dom, 'messages').length, 0);
    assert.equal(document.getElementById('user').textContent, 'device-local-user', 'identity survives');
  } finally {
    dom.window.close();
  }
});

test('the gate shows the workspace, never a sign-in form', async () => {
  const dom = installDom();
  const { resetWorkspaceClient } = await import('../src/data/supabaseClient.ts');
  resetWorkspaceClient();
  try {
    const { AuthProvider } = await import('../src/auth/AuthProvider.tsx');
    const { default: RequireAuth } = await import('../src/auth/RequireAuth.tsx');
    const app = await mount((React) =>
      React.createElement(
        AuthProvider,
        { storage: memoryStorage() },
        React.createElement(
          RequireAuth,
          null,
          React.createElement('p', { id: 'surface' }, 'workspace'),
        ),
      ),
    );
    await until(app.act, () => Boolean(document.getElementById('surface')), 'surface rendered');
    assert.equal(document.querySelector('input[type="email"]'), null, 'no email field');
    assert.equal(document.querySelector('input[type="password"]'), null, 'no password field');
    await app.unmount();
  } finally {
    dom.window.close();
  }
});
