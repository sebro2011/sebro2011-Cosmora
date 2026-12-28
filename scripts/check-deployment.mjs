#!/usr/bin/env node
/**
 * Deployment probe: is this deployment serving the app and the AI config route?
 *
 * The workspace has no server-side data config any more — it runs on this
 * device — so there are only two answers worth checking:
 *
 *   /api/nova/config   the provider config the AI surfaces read
 *   /                the app shell
 *
 * Run it against the site (it needs network; this sandbox has none):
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
  'invalid-response': {
    meaning: 'The request was answered with the wrong content type (usually the app shell instead of JSON).',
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
    const response = await fetch(url, { headers: { Accept: expect === 'json' ? 'application/json' : 'text/html' } });
    const contentType = response.headers.get('content-type') || '';
    const text = await response.text();
    const elapsed = Date.now() - started;

    let verdict = 'ok';
    if (response.status === 404) verdict = 'route-missing';
    else if (response.status >= 500) verdict = 'server-error';
    else if (expect === 'json' && !contentType.includes('json')) verdict = 'invalid-response';
    else if (expect === 'html' && !/text\/html/.test(contentType)) verdict = 'invalid-response';
    else if (expect === 'json') {
      try {
        JSON.parse(text);
      } catch {
        verdict = 'invalid-response';
      }
    }

    return { path, url, status: response.status, contentType, elapsed, verdict, body: text.slice(0, 240) };
  } catch (error) {
    return {
      path,
      url,
      status: 0,
      contentType: '',
      elapsed: Date.now() - started,
      verdict: 'unreachable',
      body: error instanceof Error ? error.message : String(error),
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
  console.log(`  body         ${result.body || '(empty)'}`);
  const verdict = VERDICTS[result.verdict];
  console.log(`  verdict      ${result.verdict} — ${verdict.meaning}`);
  console.log(`  next step    ${verdict.next}`);
}

const failed = results.filter((result) => result.verdict !== 'ok');
console.log(`\n${'='.repeat(60)}`);
if (failed.length === 0) {
  console.log('Every probed endpoint is healthy. The workspace itself needs no server data call.');
  process.exit(0);
}

console.log(`${failed.length} endpoint(s) unhealthy — see the verdicts above.`);
process.exit(1);
