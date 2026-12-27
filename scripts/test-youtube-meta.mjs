import test from 'node:test';
import assert from 'node:assert/strict';

// Pure import/export helpers — no browser APIs, no secrets.
import {
  NOVA_EXPORT_VERSION,
  buildNovaExportPayload,
  parseNovaImportFile
} from '../lib/novaExport.js';

// YouTube ID extraction, duration parsing, the Data API path and the cache —
// server-side, no keys required.
import {
  createDurationCache,
  extractYouTubeId,
  parseIsoDuration,
  parseYoutubeDuration,
  resolveYoutubeDuration,
} from '../server/youtubeMeta.ts';

test('extractYouTubeId parses all public YouTube URL shapes', () => {
  assert.equal(extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://www.youtube.com/embed/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://www.youtube.com/v/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://example.com/not-youtube'), null);
  assert.equal(extractYouTubeId(''), null);
  assert.equal(extractYouTubeId('https://www.youtube.com/watch'), null);
});

test('parseYoutubeDuration reads lengthSeconds from watch page variants', () => {
  assert.equal(
    parseYoutubeDuration('ytInitialPlayerResponse = {"videoDetails":{"lengthSeconds":"360"}};'),
    360
  );
  assert.equal(parseYoutubeDuration('ytInitialPlayerResponse = {"videoDetails":{"lengthSeconds":42}};'), 42);
  assert.equal(
    parseYoutubeDuration('... "microformat":{"playerMetadata":{"lengthSeconds":"123"}} ...'),
    123
  );
  assert.equal(parseYoutubeDuration('<html><body>no player here</body></html>'), null);
  assert.equal(parseYoutubeDuration('ytInitialPlayerResponse = {};'), null);
});

test('buildNovaExportPayload creates a bounded, secret-free payload', () => {
  const messages = [
    { role: 'user', content: 'What is a black hole?' },
    { role: 'assistant', content: 'A region of spacetime...' },
    { role: 'assistant', content: 'leaked-secret', extra: 'ignored' }
  ];
  const payload = buildNovaExportPayload({ messages, language: 'si', model: 'gemini' });
  assert.equal(payload.version, NOVA_EXPORT_VERSION);
  assert.equal(payload.source, 'nova-ai');
  assert.equal(payload.language, 'si');
  assert.equal(payload.model, 'gemini');
  assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(payload.exportedAt));
  assert.equal(payload.messages.length, 3);
  assert.equal(payload.messages[0].role, 'user');
  assert.equal(payload.messages[2].extra, undefined);
  assert.equal(payload.messages[0].content, 'What is a black hole?');
  assert.equal(payload.messages[1].content, 'A region of spacetime...');
  assert.equal(payload.messages[1].extra, undefined);
});

test('parseNovaImportFile accepts valid files and rejects invalid ones', () => {
  const good = JSON.stringify({
    version: NOVA_EXPORT_VERSION,
    exportedAt: '2026-10-29T00:00:00.000Z',
    source: 'nova-ai',
    language: 'ta',
    model: 'local',
    messages: [{ role: 'user', content: 'வணக்கம்' }]
  });
  const { messages, language, model } = parseNovaImportFile(good);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].content, 'வணக்கம்');
  assert.equal(language, 'ta');
  assert.equal(model, 'local');

  assert.throws(() => parseNovaImportFile('not json'), SyntaxError);
  assert.throws(() => parseNovaImportFile(JSON.stringify({ version: 99, messages: [] })), /Invalid NOVA conversation/);
  assert.throws(() => parseNovaImportFile(JSON.stringify({ version: NOVA_EXPORT_VERSION, messages: [] })), /No messages/);
  assert.throws(() => parseNovaImportFile(JSON.stringify({ version: NOVA_EXPORT_VERSION, messages: [{ role: 'hacker', content: 'x' }] })), /No messages/);
});

test('/api/youtube/meta rejects bad input and reports fetch failures', async () => {
  // eslint-disable-next-line no-unused-vars
  const { app } = await import('../server.ts');

  let server;
  try {
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;

    async function request(path) {
      const response = await fetch(base + path);
      return { statusCode: response.status, body: await response.json() };
    }

    const missing = await request('/api/youtube/meta');
    assert.equal(missing.statusCode, 400);
    assert.equal(missing.body.code, 'missing-url');

    const invalid = await request('/api/youtube/meta?url=not-a-youtube-url');
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.body.code, 'invalid-url');

    // No outbound network to YouTube in this sandbox: a valid URL must surface a
    // verification failure rather than fabricate a duration. 502 (upstream
    // unreachable) is the honest status — a 404 would claim the video is gone.
    const valid = await request('/api/youtube/meta?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ');
    assert.equal(valid.statusCode, 502);
    assert.equal(valid.body.videoId, 'dQw4w9WgXcQ');
    assert.equal(valid.body.code, 'YOUTUBE_UNAVAILABLE');
    assert.equal(valid.body.error, 'youtube-unavailable');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
  }
});

/* ---------------------- YouTube meta: Data API + cache ---------------------- */

test('parseIsoDuration reads API v3 contentDetails durations', () => {
  assert.equal(parseIsoDuration('PT1M2S'), 62);
  assert.equal(parseIsoDuration('PT1H2M3S'), 3723);
  assert.equal(parseIsoDuration('PT45S'), 45);
  assert.equal(parseIsoDuration('P1DT1S'), 86_401);
  assert.equal(parseIsoDuration('PT0S'), null, 'a zero duration is not a duration');
  assert.equal(parseIsoDuration('P'), null);
  assert.equal(parseIsoDuration(''), null);
  assert.equal(parseIsoDuration(undefined), null);
});

test('a configured YOUTUBE_API_KEY uses contentDetails instead of scraping', async () => {
  const cache = createDurationCache({ now: () => 1_000 });
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return {
      ok: true,
      status: 200,
      json: async () => ({ items: [{ contentDetails: { duration: 'PT4M13S' } }] }),
    };
  };

  const resolved = await resolveYoutubeDuration('dQw4w9WgXcQ', {
    apiKey: 'test-api-key',
    fetchImpl,
    cache,
    now: () => 1_000,
  });
  assert.equal(resolved.durationSeconds, 253);
  assert.equal(resolved.source, 'data-api');
  assert.equal(calls.length, 1);
  assert.match(calls[0], /googleapis\.com\/youtube\/v3\/videos\?part=contentDetails&id=dQw4w9WgXcQ/);
  assert.equal(calls[0].includes('www.youtube.com'), false, 'no watch-page scrape when keyed');
});

test('a video duration is cached, so a repeat lookup costs nothing', async () => {
  const cache = createDurationCache({ now: () => 5_000 });
  let requests = 0;
  const fetchImpl = async () => {
    requests += 1;
    return {
      ok: true,
      status: 200,
      json: async () => ({ items: [{ contentDetails: { duration: 'PT2M' } }] }),
    };
  };

  await resolveYoutubeDuration('abcdefghijk', { apiKey: 'k', fetchImpl, cache, now: () => 5_000 });
  const second = await resolveYoutubeDuration('abcdefghijk', { apiKey: 'k', fetchImpl, cache, now: () => 6_000 });
  assert.equal(requests, 1, 'the second lookup is a cache hit');
  assert.equal(second.durationSeconds, 120);
  assert.equal(second.source, 'cache');
});

test('the cache is bounded and expires', async () => {
  let clock = 0;
  const cache = createDurationCache({ ttlMs: 100, max: 2, now: () => clock });
  cache.set('aaaaaaaaaaa', { durationSeconds: 1, source: 'data-api', fetchedAt: 0 });
  cache.set('bbbbbbbbbbb', { durationSeconds: 2, source: 'data-api', fetchedAt: 0 });
  cache.set('ccccccccccc', { durationSeconds: 3, source: 'data-api', fetchedAt: 0 });
  assert.equal(cache.size(), 2, 'never more than max entries');
  assert.equal(cache.get('aaaaaaaaaaa'), null, 'the oldest entry was evicted');
  clock = 101;
  assert.equal(cache.get('bbbbbbbbbbb'), null, 'entries expire');
});

test('a rejected API key degrades to the watch page instead of failing', async () => {
  const cache = createDurationCache();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes('googleapis.com')) return { ok: false, status: 403, json: async () => ({}) };
    return {
      ok: true,
      status: 200,
      text: async () => 'ytInitialPlayerResponse = {"videoDetails":{"lengthSeconds":"900"}};',
    };
  };
  const resolved = await resolveYoutubeDuration('dQw4w9WgXcQ', { apiKey: 'expired', fetchImpl, cache });
  assert.equal(resolved.durationSeconds, 900);
  assert.equal(resolved.source, 'watch-page');
  assert.equal(calls.length, 2, 'quota/key failure falls back rather than 500s');
});

test('a deleted video is still reported as not found', async () => {
  const cache = createDurationCache();
  const fetchImpl = async () => ({ ok: false, status: 404, json: async () => ({}) });
  await assert.rejects(
    () => resolveYoutubeDuration('dQw4w9WgXcQ', { apiKey: '', fetchImpl, cache }),
    (error) => error.message === 'video-not-found',
  );
});
