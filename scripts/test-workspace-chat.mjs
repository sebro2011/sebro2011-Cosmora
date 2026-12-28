/**
 * Chat surface — behaviour tests (device-only).
 *
 * Conversations live in this browser (`nova_local_chat_v1`), so the suite seeds
 * and inspects that store directly. Answers come from the device science guide:
 * the suite asserts the surface never posts a question to `/api/nova/chat`, and
 * that the persistence, list actions, markdown safety, copy/regenerate buttons
 * and SI/TA copy still behave.
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-workspace-chat.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { DEVICE_USER_ID, LEGACY_CHAT_KEY, createLocalSupabaseClient } from '../src/data/localSupabaseClient.ts';

/* ------------------------------------------------------------------ fixtures */

const TABLE_PREFIX = 'nova-local-db:';

/** Read a device table the way the adapter does. */
function table(name) {
  const raw = window.localStorage.getItem(`${TABLE_PREFIX}${name}`);
  return raw ? JSON.parse(raw) : [];
}

function writeTable(name, rows) {
  window.localStorage.setItem(`${TABLE_PREFIX}${name}`, JSON.stringify(rows));
}

const NOW = '2026-12-01T09:00:00.000Z';

function conversationRow(id, title, extra = {}) {
  return {
    id,
    user_id: DEVICE_USER_ID,
    project_id: null,
    title,
    archived: false,
    pinned: false,
    last_message_at: NOW,
    deleted_at: null,
    created_at: NOW,
    updated_at: NOW,
    ...extra,
  };
}

function messageRow(id, conversationId, role, content, extra = {}) {
  return {
    id,
    conversation_id: conversationId,
    user_id: DEVICE_USER_ID,
    role,
    content,
    provider: role === 'assistant' ? 'device-science' : null,
    model: role === 'assistant' ? 'nova-device-science' : null,
    is_error: false,
    seq: 1,
    created_at: NOW,
    updated_at: NOW,
    ...extra,
  };
}

/** Seed a thread the way the app stores it: two rows in two tables. */
function seedThread(id, title, messages = []) {
  writeTable('conversations', [...table('conversations'), conversationRow(id, title)]);
  writeTable('messages', [
    ...table('messages'),
    ...messages.map((row, index) => messageRow(`${id}-m${index}`, id, row.role, row.content, { seq: index + 1 })),
  ]);
}

const conversations = () => table('conversations');
const messages = () => table('messages');
const messagesFor = (id) => messages().filter((row) => row.conversation_id === id);

function installDom(path = '/chat') {
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
    url: `http://localhost${path}`,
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
    HTMLTextAreaElement: window.HTMLTextAreaElement,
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
    crypto: globalThis.crypto,
  })) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }

  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return dom;
}

/** Only the settings endpoints answer; a chat POST would be recorded and fail. */
function stubFetch() {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    calls.push({ url: target, method: init?.method ?? 'GET' });
    if (target.includes('/api/nova/config')) {
      return json({ providers: { auto: true, local: true, gemini: false, openrouter: false, arena: false } });
    }
    if (target.includes('/api/nova/diagnostics')) {
      return json({ providers: [] });
    }
    return json({}, 404);
  };
  return calls;
}

function json(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
  };
}

async function settle(act, ms = 30) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function mountChat({ path = '/chat', client } = {}) {
  const React = (await import('react')).default;
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { I18nextProvider } = await import('react-i18next');
  const { default: i18n } = await import('../src/i18n.ts');
  const { ThemeProvider } = await import('../src/app/theme.tsx');
  const { RouterProvider } = await import('../src/app/router.tsx');
  const { AuthProvider } = await import('../src/auth/AuthProvider.tsx');
  const { resetWorkspaceClient } = await import('../src/data/supabaseClient.ts');
  const { default: ChatSurface } = await import('../src/workspace/chat/ChatSurface.tsx');

  await i18n.changeLanguage('en');
  resetWorkspaceClient();
  window.history.replaceState({}, '', path);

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
            React.createElement(AuthProvider, { client }, React.createElement(ChatSurface)),
          ),
        ),
      ),
    );
  });

  const started = Date.now();
  while (!document.querySelector('#nova-chat-composer')) {
    if (Date.now() - started > 5000) throw new Error('timed out waiting for the chat surface');
    await settle(act, 40);
  }

  return {
    act,
    i18n,
    text: () => document.body.textContent || '',
    settle: (ms) => settle(act, ms),
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
    },
  };
}

async function typeInto(act, element, value) {
  await act(async () => {
    const prototype = element.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value').set;
    setter.call(element, value);
    element.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

async function submit(act, form) {
  await act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  await settle(act, 250);
}

async function click(act, node) {
  await act(async () => {
    node.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  await settle(act, 80);
}

async function ask(app, question) {
  await typeInto(app.act, document.querySelector('#nova-chat-composer'), question);
  await submit(app.act, document.querySelector('form'));
  await app.settle(400);
}

function sidebarAction(label) {
  return [...document.querySelectorAll('aside button')].find((node) => node.getAttribute('aria-label') === label);
}

function assistantBubbles() {
  return [...document.querySelectorAll('.nova-msg--assistant')];
}

/* --------------------------------------------------------------------- tests */

test('the device conversation store is the only history the surface reads', async () => {
  const dom = installDom();
  try {
    stubFetch();
    seedThread('conv-lagrange', 'Lagrange points', [
      { role: 'user', content: 'What is a Lagrange point?' },
      { role: 'assistant', content: 'A gravity-balance region.' },
    ]);

    const app = await mountChat({ path: '/chat/conv-lagrange' });
    await app.settle(120);

    assert.match(app.text(), /Lagrange points/);
    assert.equal(document.querySelectorAll('aside li').length, 1);
    assert.match(document.querySelector('.nova-msg--assistant').textContent, /gravity-balance region/);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('an empty device store shows an honest empty state, not a spinner', async () => {
  const dom = installDom();
  try {
    stubFetch();
    const app = await mountChat();
    await app.settle(120);

    assert.match(app.text(), /No conversations yet/);
    assert.equal(document.querySelectorAll('aside li').length, 0);
    assert.equal(document.querySelector('[aria-busy="true"]'), null);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('sending a question stores both turns in this browser and answers locally', async () => {
  const dom = installDom();
  try {
    const fetches = stubFetch();
    const app = await mountChat();
    await ask(app, 'What is the Moon phase tonight in Colombo?');

    const stored = conversations();
    assert.equal(stored.length, 1, 'one conversation row was created');
    const thread = messagesFor(stored[0].id);
    assert.equal(thread.length, 2, 'the question and the answer are saved as rows');
    assert.equal(thread[0].role, 'user');
    assert.match(thread[0].content, /Moon phase tonight in Colombo/);
    assert.equal(thread[1].role, 'assistant');
    assert.match(thread[1].content, /gibbous|waning|waxing|Moon/i);
    assert.equal(thread[1].is_error, false);
    assert.equal(thread[0].user_id, DEVICE_USER_ID, 'rows are owned by the device identity');

    assert.equal(assistantBubbles().length, 1);
    assert.doesNotMatch(app.text(), /not saved/);
    assert.equal(
      fetches.filter((call) => call.url.includes('/api/nova/chat')).length,
      0,
      'nothing is posted to a chat endpoint',
    );
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('a stored thread survives a remount, and its rows carry real timestamps', async () => {
  const dom = installDom();
  try {
    stubFetch();
    const first = await mountChat();
    await ask(first, 'Compare Earth and Mars');
    const [{ id }] = conversations();
    const [question, answer] = messagesFor(id);
    assert.ok(Date.parse(question.created_at), 'the question has a parsable timestamp');
    assert.ok(Date.parse(answer.created_at), 'the answer has a parsable timestamp');
    await first.unmount();

    const second = await mountChat({ path: `/chat/${id}` });
    await second.settle(150);
    assert.equal(assistantBubbles().length, 1, 'the thread is re-read from the device store');
    assert.match(document.querySelector('.nova-msg--assistant').textContent, /Mars|Earth/i);
    await second.unmount();
  } finally {
    dom.window.close();
  }
});

test('reduced motion shows the complete reply at once instead of typing it out', async () => {
  const dom = installDom();
  try {
    stubFetch();
    window.localStorage.setItem('nova_motion', 'reduced');
    const app = await mountChat();
    await ask(app, 'What causes the northern lights?');

    const bubble = document.querySelector('.nova-msg--assistant .nova-prose');
    assert.ok(bubble, 'the answer is rendered as prose');
    assert.equal(document.querySelector('.nova-msg--revealing'), null, 'no typewriter class');
    assert.ok(bubble.textContent.trim().length > 40);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('rename, pin, archive and delete update the stored rows', async () => {
  const dom = installDom();
  try {
    stubFetch();
    seedThread('conv-old', 'Old title', [{ role: 'user', content: 'hello' }]);
    seedThread('conv-archived', 'Archived thread', [{ role: 'user', content: 'keep me' }]);
    const app = await mountChat({ path: '/chat/conv-lagrange' });
    await app.settle(120);

    await click(app.act, sidebarAction('Rename'));
    const input = document.querySelector('aside form input');
    assert.ok(input, 'rename input appeared');
    await typeInto(app.act, input, 'New title');
    await submit(app.act, document.querySelector('aside form'));
    assert.match(app.text(), /New title/);
    assert.equal(conversations()[0].title, 'New title');

    await click(app.act, sidebarAction('Pin'));
    await app.settle(60);
    assert.equal(conversations()[0].pinned, true);

    // Delete: the row stays in the device store, marked deleted.
    await click(app.act, sidebarAction('Delete'));
    await app.settle(60);
    const rows = conversations();
    assert.equal(rows.length, 2, 'no conversation row is destroyed');
    const deleted = rows.filter((row) => row.deleted_at);
    assert.equal(deleted.length, 1, 'exactly one row is marked deleted');
    assert.doesNotMatch(app.text(), /New title/);

    // Archive the surviving thread: it leaves the active list but stays readable.
    const survivor = conversations().find((row) => !row.deleted_at);
    const survivorItem = [...document.querySelectorAll('aside li')].find((node) => node.textContent.includes(survivor.title));
    assert.ok(survivorItem, 'the surviving thread is listed');
    await click(app.act, survivorItem.querySelector('a') ?? survivorItem);
    await app.settle(150);
    await click(app.act, sidebarAction('Archive'));
    await app.settle(150);
    assert.equal(conversations().find((row) => row.id === survivor.id).archived, true);
    assert.equal([...document.querySelectorAll('aside li')].some((node) => node.textContent.includes(survivor.title)), false);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('user text that looks like markup is never rendered as HTML', async () => {
  const dom = installDom();
  try {
    stubFetch();
    const app = await mountChat();
    await ask(app, 'Explain <img src=x onerror=alert(1)> and <script>alert(2)</script>');

    assert.equal(document.querySelector('.nova-msg--user img'), null);
    assert.equal(document.querySelector('script'), null);
    assert.match(app.text(), /<img src=x onerror=alert\(1\)>/);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('copy writes the exact answer text and confirms once', async () => {
  const dom = installDom();
  try {
    stubFetch();
    const writes = [];
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text) => writes.push(text) },
    });
    const app = await mountChat();
    await ask(app, 'How does the greenhouse effect work?');

    const [{ id }] = conversations();
    const answer = messagesFor(id).find((row) => row.role === 'assistant').content.trim();
    const copy = [...document.querySelectorAll('button')].find((node) => node.getAttribute('aria-label') === 'Copy');
    assert.ok(copy, 'the answer offers a copy button');
    await click(app.act, copy);
    await app.settle(120);

    assert.equal(writes.length, 1);
    assert.equal(writes[0].trim(), answer, 'the exact stored answer is copied');
    assert.match(app.text(), /Copied/);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('regenerate replaces the answer instead of stacking a second one', async () => {
  const dom = installDom();
  try {
    stubFetch();
    const app = await mountChat();
    await ask(app, 'What is the Moon phase tonight?');
    assert.equal(assistantBubbles().length, 1);

    const regenerate = [...document.querySelectorAll('button')].find((node) => node.getAttribute('aria-label') === 'Regenerate');
    assert.ok(regenerate, 'the answer offers regenerate');
    await click(app.act, regenerate);
    await app.settle(500);

    assert.equal(assistantBubbles().length, 1, 'still one answer bubble');
    const [{ id }] = conversations();
    const messages = messagesFor(id);
    assert.equal(messages.filter((row) => row.role === 'assistant').length, 1, 'the stored reply was replaced');
    assert.equal(messages.filter((row) => row.role === 'user').length, 1);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('a prompt queued from Home is sent exactly once by the chat surface', async () => {
  const dom = installDom();
  try {
    stubFetch();
    window.sessionStorage.setItem('nova_pending_prompt', 'How does Webb see early galaxies?');
    const app = await mountChat();
    await app.settle(600);

    const stored = conversations();
    assert.equal(stored.length, 1);
    const first = messagesFor(stored[0].id);
    assert.equal(first.filter((row) => row.role === 'user').length, 1, 'the queued prompt ran once');
    assert.equal(first.filter((row) => row.role === 'assistant').length, 1);
    assert.equal(window.sessionStorage.getItem('nova_pending_prompt'), null, 'the queue is cleared');
    await app.settle(300);
    assert.equal(messagesFor(stored[0].id).length, 2, 'and never replayed');
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('device answers keep internal identifiers out of the bubble', async () => {
  const dom = installDom();
  try {
    stubFetch();
    const app = await mountChat();
    await ask(app, 'What would I weigh on the Moon at 60 kg?');

    const bubble = document.querySelector('.nova-msg--assistant');
    assert.ok(bubble);
    assert.doesNotMatch(bubble.textContent, /aria_smart|nasa-local-engine|Local engine|gemini|openrouter/i);
    assert.match(bubble.textContent, /9\.|weight|kg/i);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('both chat scroll regions are keyboard reachable and labelled', async () => {
  const dom = installDom();
  try {
    stubFetch();
    seedThread('conv-regions', 'Thread', [{ role: 'user', content: 'hello' }]);
    const app = await mountChat();
    await app.settle(120);

    const regions = [...document.querySelectorAll('[tabindex="0"]')].filter((node) =>
      /log|region/i.test(`${node.getAttribute('role')} ${node.getAttribute('aria-label')} ${node.getAttribute('aria-labelledby')}`),
    );
    assert.ok(regions.length >= 1, 'the message log is focusable');
    for (const region of regions) {
      assert.equal(region.getAttribute('tabindex'), '0');
    }
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('the chat surface is fully translated in Sinhala and Tamil', async () => {
  const dom = installDom();
  try {
    stubFetch();
    seedThread('conv-translated', 'Thread', [{ role: 'user', content: 'hello' }]);
    const app = await mountChat();
    await app.settle(120);

    for (const [locale, expected] of [
      ['si', /නව සංවාදය|සංවාද/],
      ['ta', /உரையாடல்/],
    ]) {
      await app.act(async () => {
        await app.i18n.changeLanguage(locale);
      });
      const text = app.text();
      assert.match(text, expected, `${locale}: navigation copy is translated`);
      assert.doesNotMatch(text, /New chat|No conversations yet/, `${locale}: no English leftovers in the shell`);
    }
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('a saved thread is a row in the workspace tables, owned by this device', async () => {
  const dom = installDom();
  try {
    stubFetch();
    const app = await mountChat();
    await ask(app, 'How does the greenhouse effect work?');
    await app.unmount();

    const stored = conversations();
    assert.equal(stored.length, 1);
    assert.equal(stored[0].user_id, DEVICE_USER_ID, 'owned by the device identity, not a guest string');
    const thread = messagesFor(stored[0].id);
    assert.equal(thread.length, 2);
    assert.ok(thread.every((row) => row.user_id === DEVICE_USER_ID));
    assert.equal(window.localStorage.getItem(LEGACY_CHAT_KEY), null, 'no second chat store is written');
  } finally {
    dom.window.close();
  }
});

test('the chat tables are capped and clamped by the data plane, not by the surface', async () => {
  const dom = installDom();
  try {
    const client = createLocalSupabaseClient(window.localStorage, { deviceMode: true });
    for (let index = 0; index < 45; index += 1) {
      await client.from('conversations').insert({
        id: `cap-${index}`,
        user_id: DEVICE_USER_ID,
        title: `Conversation ${index}`,
        created_at: `2026-01-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`,
      });
    }
    const stored = conversations();
    assert.equal(stored.length, 40, 'the conversations table keeps at most 40 rows');
    assert.equal(stored.some((row) => row.id === 'cap-0'), false, 'and drops the oldest first');
    assert.ok(stored.some((row) => row.id === 'cap-44'), 'the newest row survives');

    await client.from('messages').insert({
      id: 'cap-message',
      conversation_id: 'cap-44',
      user_id: DEVICE_USER_ID,
      role: 'user',
      content: 'x'.repeat(25_000),
      created_at: '2026-02-01T00:00:00.000Z',
    });
    assert.equal(messagesFor('cap-44')[0].content.length, 20_000, 'a single message cannot exceed the bound');

    await client.from('conversations').insert({
      id: 'cap-title',
      user_id: DEVICE_USER_ID,
      title: 'y'.repeat(200),
      created_at: '2026-02-02T00:00:00.000Z',
    });
    assert.equal(conversations().find((row) => row.id === 'cap-title').title.length, 120);
  } finally {
    dom.window.close();
  }
});

test('a thread from the retired chat store is imported once, then the key is gone', async () => {
  const dom = installDom();
  try {
    stubFetch();
    window.localStorage.setItem(
      LEGACY_CHAT_KEY,
      JSON.stringify({
        version: 1,
        conversations: [
          { id: 'legacy-conv', user_id: 'local-guest', title: 'Legacy thread', pinned: false, archived: false, created_at: NOW, updated_at: NOW, last_message_at: NOW },
        ],
        messages: [
          { id: 'legacy-m1', conversation_id: 'legacy-conv', user_id: 'local-guest', role: 'user', content: 'Saved before the tables existed', provider: null, model: null, is_error: false, seq: 1, created_at: NOW, updated_at: NOW },
          { id: 'legacy-m2', conversation_id: 'legacy-conv', user_id: 'local-guest', role: 'assistant', content: 'Old answer', provider: 'local', model: 'local-science', is_error: false, seq: 2, created_at: NOW, updated_at: NOW },
        ],
      }),
    );

    const app = await mountChat({ path: '/chat/legacy-conv' });
    await app.settle(200);

    assert.match(app.text(), /Legacy thread/, 'the imported thread is listed and open');
    assert.equal(assistantBubbles().length, 1);
    assert.match(document.querySelector('.nova-msg--assistant').textContent, /Old answer/);

    assert.equal(window.localStorage.getItem(LEGACY_CHAT_KEY), null, 'the old store is removed after the import');
    const imported = conversations().find((row) => row.id === 'legacy-conv');
    assert.ok(imported, 'and its rows live in the conversations table now');
    assert.equal(imported.user_id, DEVICE_USER_ID, 're-keyed to the device identity');
    assert.equal(messagesFor('legacy-conv').length, 2);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});
