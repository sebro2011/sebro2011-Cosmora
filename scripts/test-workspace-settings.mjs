/**
 * Settings surface — behaviour tests.
 *
 * Proves the controls actually change behaviour and persist where they claim to:
 * device preferences to localStorage, the chat provider default to this browser's
 * profile row. Provider *diagnostics* are still server-side (`/api/nova/config`
 * and `/api/nova/diagnostics`) — knowing which keys a deployment holds involves
 * no user data — so those cards are tested here unchanged.
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-workspace-settings.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const DEVICE_USER_ID = 'device-local-user';

function installDom({ providers = { auto: true, local: true, gemini: false, openrouter: false, arena: false }, diagnostics } = {}) {
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
    url: 'http://localhost/settings',
    pretendToBeVisual: false,
  });
  const { window } = dom;
  window.scrollTo = () => {};
  window.requestIdleCallback = (callback) => window.setTimeout(callback, 0);
  window.cancelIdleCallback = (id) => window.clearTimeout(id);
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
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

  globalThis.__diagCalls = 0;
  globalThis.fetch = async (input) => {
    const target = String(input);
    let body;
    if (target.includes('/api/nova/diagnostics')) {
      globalThis.__diagCalls += 1;
      globalThis.__diagTarget = target;
      body = diagnostics ?? {
        checkedAt: '2026-11-08T17:20:00.000Z',
        deployment: 'production · ec749df',
        probed: true,
        throttled: false,
        providers: {
          openrouter: {
            provider: 'OpenRouter',
            configured: true,
            endpoint: 'openrouter.ai',
            model: 'openrouter/free',
            status: 'ok',
            code: 'OK',
            httpStatus: 200,
            ms: 165,
          },
          gemini: {
            provider: 'Google Gemini',
            configured: true,
            endpoint: 'generativelanguage.googleapis.com',
            model: 'gemini-2.5-flash',
            status: 'error',
            code: 'PROVIDER_AUTH_ERROR',
            httpStatus: 401,
            ms: 120,
            hint: 'API key rejected by the provider (HTTP 401).',
            upstreamReason: 'API key not valid. Please pass a valid API key.',
          },
          arena: { provider: 'Arena AI', configured: false, endpoint: 'api.arena.ai', model: 'arena_smart.aria', status: 'not-configured', code: 'PROVIDER_NOT_CONFIGURED' },
          local: { provider: 'NOVA Local Space Engine', configured: true, endpoint: 'in-process', model: 'nasa-local-engine', status: 'ok', code: 'OK' },
        },
      };
    } else {
      body = { providers };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => body,
    };
  };

  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return dom;
}

/** Seed the device profile row (what a previous visit would have left behind). */
function seedProfile(patch = {}) {
  const now = new Date().toISOString();
  window.localStorage.setItem(
    'nova-local-db:profiles',
    JSON.stringify([
      {
        id: DEVICE_USER_ID,
        display_name: null,
        locale: 'en',
        theme: 'system',
        reduce_motion: false,
        high_contrast: false,
        sidebar_collapsed: false,
        font_scale: 1,
        preferred_provider: 'auto',
        default_surface: 'home',
        created_at: now,
        updated_at: now,
        ...patch,
      },
    ]),
  );
}

async function mountSettings() {
  const React = (await import('react')).default;
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { I18nextProvider } = await import('react-i18next');
  const { default: i18n } = await import('../src/i18n.ts');
  const { ThemeProvider } = await import('../src/app/theme.tsx');
  const { RouterProvider } = await import('../src/app/router.tsx');
  const { AuthProvider } = await import('../src/auth/AuthProvider.tsx');
  const { default: SettingsSurface } = await import('../src/workspace/settings/SettingsSurface.tsx');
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
            React.createElement(AuthProvider, null, React.createElement(SettingsSurface)),
          ),
        ),
      ),
    );
  });

  // Wait for the device store to open (the provider is ready, not a timer).
  const started = Date.now();
  while (!/AI providers/.test(document.body.textContent || '')) {
    if (Date.now() - started > 4000) throw new Error('timed out waiting for settings');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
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

async function click(act, node) {
  await act(async () => {
    node.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

function buttonByText(text) {
  return [...document.querySelectorAll('button')].find((node) => (node.textContent || '').includes(text));
}

const profileRow = () => JSON.parse(window.localStorage.getItem('nova-local-db:profiles') || '[]')[0];

test('the theme control changes the palette and persists the choice', async () => {
  const dom = installDom();
  try {
    const app = await mountSettings();

    const light = buttonByText('Light');
    assert.ok(light, 'light option rendered');
    await click(app.act, light);

    assert.equal(document.documentElement.getAttribute('data-nova-theme'), 'light');
    assert.equal(window.localStorage.getItem('nova_theme'), 'light');
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('contrast and motion switches flip their document attributes', async () => {
  const dom = installDom();
  try {
    const app = await mountSettings();

    const switches = [...document.querySelectorAll('[role="switch"]')];
    const contrast = switches.find((node) => /contrast/i.test(node.getAttribute('aria-label') || ''));
    assert.ok(contrast, 'contrast switch rendered');
    await click(app.act, contrast);
    assert.equal(document.documentElement.getAttribute('data-nova-contrast'), 'high');
    assert.equal(window.localStorage.getItem('nova_contrast'), 'high');

    const motion = switches.find((node) => /motion/i.test(node.getAttribute('aria-label') || ''));
    assert.ok(motion, 'motion switch rendered');
    await click(app.act, motion);
    assert.equal(document.documentElement.getAttribute('data-nova-motion'), 'reduced');
    assert.equal(window.localStorage.getItem('nova_motion'), 'reduced');
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('language switches the whole surface and is persisted', async () => {
  const dom = installDom();
  try {
    const app = await mountSettings();

    const sinhala = [...document.querySelectorAll('[role="radio"]')].find((node) =>
      /සිංහල/.test(node.textContent || ''),
    );
    assert.ok(sinhala, 'Sinhala option rendered');
    await click(app.act, sinhala);
    await app.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    assert.equal(document.documentElement.getAttribute('lang'), 'si');
    assert.match(app.text(), /සැකසුම්|ඇමතුම්|පෙනුම|භාෂාව/);

    const tamil = [...document.querySelectorAll('[role="radio"]')].find((node) =>
      /தமிழ்/.test(node.textContent || ''),
    );
    await click(app.act, tamil);
    await app.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    assert.equal(document.documentElement.getAttribute('lang'), 'ta');
    assert.match(app.text(), /அமைப்புகள்/);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('the provider select is wired to the device profile, not an account', async () => {
  const dom = installDom();
  try {
    seedProfile();
    const app = await mountSettings();

    const select = document.querySelector('select');
    assert.ok(select, 'provider select rendered once the device store is open');
    await app.act(async () => {
      select.value = 'local';
      select.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await app.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });

    assert.equal(profileRow().preferred_provider, 'local', 'the choice is stored on this device');
    assert.equal(profileRow().id, DEVICE_USER_ID, 'and belongs to the device identity');
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('only providers this deployment can call are offered', async () => {
  const dom = installDom();
  try {
    const app = await mountSettings();

    const select = document.querySelector('select');
    const values = [...select.querySelectorAll('option')].map((option) => option.value);
    assert.deepEqual(values, ['auto', 'local'], 'unconfigured online providers are not offered');
    assert.doesNotMatch(app.text(), /Your saved default/);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('a saved default that is no longer configured is called out', async () => {
  const dom = installDom();
  try {
    seedProfile({ preferred_provider: 'gemini' });
    const app = await mountSettings();

    assert.match(app.text(), /Your saved default \(Gemini\) is not configured on this server/);
    const values = [...document.querySelectorAll('select option')].map((option) => option.value);
    assert.equal(values.includes('gemini'), false);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('the AI status card names each provider and its failure reason', async () => {
  const dom = installDom();
  try {
    const app = await mountSettings();

    const text = app.text();
    assert.match(text, /AI providers/);
    assert.match(text, /OpenRouter/);
    assert.match(text, /Working/);
    assert.match(text, /Google Gemini/);
    assert.match(text, /PROVIDER_AUTH_ERROR \(HTTP 401\)/);
    assert.match(text, /Arena AI/);
    assert.match(text, /NOVA Local Space Engine/);

    // The card names the failure code and never echoes the key itself.
    assert.doesNotMatch(text, /AIza|sk-[A-Za-z0-9]/);
    assert.equal(globalThis.__diagCalls, 1, 'checked once on mount');
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('Re-check asks the server again', async () => {
  const dom = installDom();
  try {
    const app = await mountSettings();
    assert.equal(globalThis.__diagCalls, 1);

    const recheck = buttonByText('Re-check');
    assert.ok(recheck, 're-check button rendered');
    await click(app.act, recheck);
    await app.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    assert.equal(globalThis.__diagCalls, 2);
    assert.equal(globalThis.__diagTarget, '/api/nova/diagnostics');
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('an invalid model id is shown as a configuration problem, not an outage', async () => {
  const dom = installDom({
    diagnostics: {
      checkedAt: '2026-11-08T17:20:00.000Z',
      deployment: 'production · ec749df',
      probed: true,
      throttled: false,
      providers: {
        openrouter: { provider: 'OpenRouter', configured: true, endpoint: 'openrouter.ai', model: 'openrouter/free', status: 'ok', code: 'OK', httpStatus: 200, ms: 165 },
        gemini: {
          provider: 'Google Gemini',
          configured: true,
          endpoint: 'generativelanguage.googleapis.com',
          model: 'gemini-3.8-flash',
          status: 'error',
          code: 'PROVIDER_MODEL_NOT_FOUND',
          httpStatus: 404,
          ms: 96,
          modelInvalid: true,
          hint: 'NOVA_GEMINI_MODEL="gemini-3.8-flash" is not a Gemini model id.',
          fallbackModel: { model: 'gemini-flash-latest', ok: true, httpStatus: 200, code: 'OK', ms: 410 },
          modelsTried: ['gemini-3.8-flash', 'gemini-flash-latest'],
          availableModels: ['gemini-3.8-flash', 'gemini-2.5-flash'],
        },
        arena: { provider: 'Arena AI', configured: false, endpoint: 'api.arena.ai', model: 'arena_smart.aria', status: 'not-configured', code: 'PROVIDER_NOT_CONFIGURED' },
        local: { provider: 'NOVA Local Space Engine', configured: true, endpoint: 'in-process', model: 'nasa-local-engine', status: 'ok', code: 'OK' },
      },
    },
  });
  try {
    const app = await mountSettings();

    const line = document.querySelector('[data-testid="ai-status-model-gemini"]');
    assert.ok(line, 'the model problem has its own line');
    assert.match(line.textContent, /model request was not found or rejected/);
    assert.match(line.textContent, /alternative model probe returned a successful status/);
    const models = document.querySelector('[data-testid="ai-status-models-gemini"]');
    assert.ok(models, 'the models this key may use are listed');
    assert.match(models.textContent, /Models listed by the provider: gemini-3\.8-flash, gemini-2\.5-flash/);
    // It must not be dressed up as a key problem: no key verdict was reported.
    assert.equal(document.querySelector('[data-testid="ai-status-key-gemini"]'), null);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('there is no "keep chats on this device" switch, because there is nowhere else', async () => {
  const dom = installDom();
  try {
    const app = await mountSettings();

    const switches = [...document.querySelectorAll('[role="switch"]')]
      .map((node) => node.getAttribute('aria-label') || '');
    assert.equal(switches.some((label) => /keep chats|keeping chats/i.test(label)), false,
      'a storage switch would imply an alternative that no longer exists');
    assert.equal(window.localStorage.getItem('nova_chat_local_only'), null, 'and no such preference is written');

    // The page still says where settings (and therefore everything else) live.
    assert.match(app.text(), /Every setting on this page is stored on this device/i);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('Settings offers no account controls', async () => {
  const dom = installDom();
  try {
    const app = await mountSettings();
    const text = app.text();
    for (const forbidden of [/Sign out/i, /sign in/i, /password/i, /email address/i]) {
      assert.doesNotMatch(text, forbidden, `settings never offers ${forbidden}`);
    }
    assert.equal(document.querySelector('input[type="password"]'), null);
    assert.equal(document.querySelector('input[type="email"]'), null);
    await app.unmount();
  } finally {
    dom.window.close();
  }
});

test('customization rejects unknown assets and section IDs, including corrupted older device settings', async () => {
  const { DEFAULTS, parsePersonalization } = await import('../src/app/personalization.tsx');
  for (const raw of [null, 'not json', 'null', '[]', 'false', '{}']) {
    assert.deepEqual(parsePersonalization(raw), DEFAULTS);
  }
  const data = parsePersonalization(JSON.stringify({
    sky: 'url(https://invalid.example)', glass: 'ultra', accent: 'mint',
    world: '../missing', order: ['chat', 'chat', 'bad', 3, 'signals'],
    hidden: ['earth', 'bad', 'earth'], calendar: 'false',
  }));
  assert.deepEqual(data, { ...DEFAULTS, accent: 'mint',
    order: ['chat', 'signals', 'sky', 'overview', 'earth', 'discovery'], hidden: ['earth'] });
});

test('home arrows preserve the full section list and never wrap or mutate the default', async () => {
  const { moveSection, SECTIONS } = await import('../src/app/personalization.tsx');
  assert.equal(moveSection(SECTIONS, 'sky', -1), SECTIONS);
  assert.equal(moveSection(SECTIONS, 'chat', 1), SECTIONS);
  const moved = moveSection(SECTIONS, 'signals', -1);
  assert.deepEqual(moved.slice(0, 2), ['signals', 'sky']);
  assert.equal(SECTIONS[0], 'sky');
  assert.deepEqual(moveSection(moved, 'signals', 1), SECTIONS);
});

test('each palette has readable buttons and text on the light and dark workspace surfaces', async () => {
  const { PALETTE } = await import('../src/app/personalization.tsx');
  function luminance(color) {
    const linear = color.match(/[0-9a-f]{2}/gi).map(channel => {
      const x = Number.parseInt(channel, 16) / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  }
  for (const { solid, ink, glow, edge } of Object.values(PALETTE)) {
    for (const [light, dark] of [['#ffffff', solid], ['#f1f3f9', ink], [glow, '#1d2130'], [edge, '#081931']]) {
      assert.ok((luminance(light) + 0.05) / (luminance(dark) + 0.05) >= 4.5, light + ' and ' + dark);
    }
  }
});
