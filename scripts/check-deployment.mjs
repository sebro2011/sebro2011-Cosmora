#!/usr/bin/env node
/**
 * Deployment probe: is this deployment serving the app and the AI config route?
 *
 * Check both the HTTP status and the public contract. An access challenge
 * can have the expected content type without ever reaching the application.
 *
 *   /api/nova/config   the provider config the AI surfaces read
 *   /                the app shell
 *
 * Run it against the site or a local production server:
 *
 *   npm run check:deployment -- https://your-app.vercel.app
 */

const base = (process.argv[2] || '').replace(/\/+$/, '');
if (!base) {
  console.error('usage: npm run check:deployment -- https://your-app.vercel.app');
  process.exit(2);
}

const ENDPOINTS = [
  { path: '/api/nova/config', expect: 'json' },
  { path: '/', expect: 'html' },
];

const VERDICTS = {
  ok: {
    meaning: 'The endpoint answered with the shape the app expects.',
    next: 'Nothing to do — this part of the deployment is healthy.',
  },
  'route-missing': {
    meaning: 'The deployment is not serving this route at all (404).',
    next: 'Check vercel.json rewrites (`/api/(.*)` → `/api/index`) and that api/index.js is committed and built by `npm run build:api`.',
  },
  'server-error': {
    meaning: 'The function started and crashed (5xx).',
    next: 'Open the deployment logs in Vercel → Functions; a missing or malformed env var is the usual cause.',
  },
  'access-blocked': {
    meaning: 'The host denied or rate-limited this request. App health is unverified.',
    next: 'Check access settings and rate limits, then repeat the check from an authorized client.',
  },
  'http-error': {
    meaning: 'The host returned a non-success status.',
    next: 'Inspect the route and status before treating this deployment as healthy.',
  },
  'invalid-response': {
    meaning: 'The response did not match the COSMORA shell or NOVA configuration.',
    next: 'The rewrite fell through to index.html — confirm the function exists in this deployment and that the request path starts with /api/.',
  },
  unreachable: {
    meaning: 'No answer at all (DNS, offline, or a proxy blocking the request).',
    next: 'Retry from another network; if it always fails, check the deployment URL and any firewall in front of it.',
  },
};

async function probe({ path, expect }) {
  const url = base + path;
  const started = Date.now();
  try {
    const response = await fetch(url, {
      headers: { Accept: expect === 'json' ? 'application/json' : 'text/html' },
      signal: AbortSignal.timeout(15_000),
    });
    const contentType = response.headers.get('content-type') || '';
    const text = await response.text();
    const elapsed = Date.now() - started;

    let verdict = 'ok';
    if (response.status === 404) verdict = 'route-missing';
    else if (response.status >= 500) verdict = 'server-error';
    else if ([401, 403, 429].includes(response.status)) verdict = 'access-blocked';
    else if (!response.ok) verdict = 'http-error';
    else if (expect === 'json' && !contentType.includes('json')) verdict = 'invalid-response';
    else if (expect === 'html' && (!/text\/html/i.test(contentType) || !/<div\b[^>]*\bid=["']root["']/i.test(text))) verdict = 'invalid-response';
    else if (expect === 'json') {
      try {
        const providers = JSON.parse(text)?.providers;
        if (!['auto', 'local', 'arena', 'openrouter', 'gemini'].every(key => typeof providers?.[key] === 'boolean')) {
          verdict = 'invalid-response';
        }
      } catch {
        verdict = 'invalid-response';
      }
    }

    return { path, status: response.status, contentType, elapsed, verdict };
  } catch {
    return {
      path,
      status: 0,
      contentType: '',
      elapsed: Date.now() - started,
      verdict: 'unreachable',
    };
  }
}

console.log(`\nProbing ${base}\n${'='.repeat(60)}`);

const results = [];
for (const endpoint of ENDPOINTS) {
  const result = await probe(endpoint);
  results.push(result);
  console.log(`\n${result.path}`);
  console.log(`  status       ${result.status || '(no response)'} in ${result.elapsed}ms`);
  console.log(`  content-type ${result.contentType || '(none)'}`);
  const verdict = VERDICTS[result.verdict];
  console.log(`  verdict      ${result.verdict} — ${verdict.meaning}`);
  console.log(`  next step    ${verdict.next}`);
}

const failed = results.filter((result) => result.verdict !== 'ok');
console.log(`\n${'='.repeat(60)}`);
if (failed.length === 0) {
  console.log('Both the app shell and NOVA configuration passed.');
  process.exit(0);
}

console.log(`${failed.length} endpoint(s) could not be verified.`);
process.exit(1);
