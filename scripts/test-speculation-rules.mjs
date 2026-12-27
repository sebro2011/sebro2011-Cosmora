import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import express from 'express';
import { buildCsp, securityHeaders } from '../server/securityHeaders.ts';

const rulesPath = 'public/speculation-rules.json';
const headerValue = '"/speculation-rules.json"';

function readRules() {
  return JSON.parse(readFileSync(rulesPath, 'utf8'));
}

test('speculation rules are conservative, same-origin prefetch only', () => {
  const rules = readRules();
  assert.deepEqual(Object.keys(rules), ['prefetch']);
  assert.equal(rules.prefetch.length, 1);
  const [rule] = rules.prefetch;
  assert.equal(rule.source, 'list');
  assert.equal(rule.eagerness, 'conservative');
  assert.equal(rule.relative_to, 'document');
  assert.deepEqual(rule.urls, ['/explore/earth', '/explore/missions', '/cosmovision']);
  assert.ok(rule.urls.every((url) => url.startsWith('/') && !url.startsWith('//')));
  assert.equal(rule.prerender, undefined);
});

test('Express and Vercel advertise the same external rules without inline-script CSP changes', () => {
  for (const isSecure of [true, false]) {
    assert.equal(securityHeaders({ isSecure })['Speculation-Rules'], headerValue);
  }
  const productionCsp = buildCsp({ isSecure: true });
  const scriptSrc = productionCsp.match(/script-src[^;]*/)?.[0] || '';
  assert.doesNotMatch(scriptSrc, /unsafe-inline|unsafe-eval|inline-speculation-rules/);

  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const catchAll = vercel.headers.find((entry) => entry.source === '/(.*)');
  assert.equal(
    catchAll.headers.find((header) => header.key === 'Speculation-Rules')?.value,
    headerValue,
  );
  const rulesResponse = vercel.headers.find((entry) => entry.source === '/speculation-rules.json');
  assert.equal(
    rulesResponse?.headers.find((header) => header.key === 'Content-Type')?.value,
    'application/speculationrules+json',
  );
});

test('the Express static pipeline serves the rules with the required MIME type', async () => {
  const { app } = await import('../server.ts');
  // The standalone server mounts static/Vite middleware in startServer(). Add
  // the equivalent static mount here so this test exercises the real header
  // middleware without starting a second application listener.
  app.use(express.static('public'));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/speculation-rules.json`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/speculationrules+json');
    assert.equal(response.headers.get('speculation-rules'), headerValue);
    assert.deepEqual(await response.json(), readRules());
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
