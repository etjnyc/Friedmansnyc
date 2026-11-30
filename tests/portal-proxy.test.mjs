import test from 'node:test';
import assert from 'node:assert/strict';

const SITE = 'https://friedmans.example';
async function proxyWith(backend, upstream) {
  if (backend === null) delete process.env.PORTAL_BACKEND_ORIGIN; else process.env.PORTAL_BACKEND_ORIGIN = backend;
  globalThis.fetch = upstream;
  return (await import('../netlify/functions/portal-proxy.mjs?' + Math.random())).default;
}
const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; delete process.env.PORTAL_BACKEND_ORIGIN; });

test('forwards portal calls to the configured backend with the cookie and this site as the origin', async () => {
  const calls = [];
  const proxy = await proxyWith('https://backend.example', async (url, init) => { calls.push({url: String(url), init}); return new Response('{"ok":true}', {status: 201, headers: {'content-type': 'application/json', 'set-cookie': '__Host-shulman_portal=abc; Path=/; HttpOnly; Secure', 'x-secret': 'no'}}); });
  const response = await proxy(new Request(SITE + '/api/portal/orders?x=1', {method: 'POST', headers: {origin: SITE, cookie: '__Host-shulman_portal=old', 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4'}, body: '{"a":1}'}));
  assert.equal(response.status, 201); assert.equal(await response.text(), '{"ok":true}');
  assert.match(response.headers.get('set-cookie'), /^__Host-shulman_portal=abc/); assert.equal(response.headers.get('x-secret'), null); assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(calls[0].url, 'https://backend.example/api/portal/orders?x=1');
  const sent = calls[0].init.headers;
  assert.equal(sent.get('origin'), SITE); assert.equal(sent.get('cookie'), '__Host-shulman_portal=old'); assert.equal(sent.get('x-forwarded-for'), null); assert.equal(calls[0].init.body, '{"a":1}');
});

test('never forwards staff administration, unknown actions, other methods or changes from another site', async () => {
  let called = 0;
  const proxy = await proxyWith('https://backend.example', async () => { called++; return new Response('{}'); });
  assert.equal((await proxy(new Request(SITE + '/api/portal/admin'))).status, 404);
  assert.equal((await proxy(new Request(SITE + '/api/portal/orders/../admin'))).status, 404);
  assert.equal((await proxy(new Request(SITE + '/api/portal/anything-else'))).status, 404);
  assert.equal((await proxy(new Request(SITE + '/api/portal/orders', {method: 'DELETE'}))).status, 405);
  assert.equal((await proxy(new Request(SITE + '/api/portal/orders', {method: 'POST', headers: {origin: 'https://evil.example'}, body: '{}'}))).status, 403);
  assert.equal((await proxy(new Request(SITE + '/api/portal/orders', {method: 'POST', body: '{}'}))).status, 403);
  assert.equal(called, 0);
});

test('says it is not connected when no backend is set or the setting is unsafe; reports an unreachable backend', async () => {
  for (const value of [null, 'http://insecure.example', 'https://backend.example/path', 'not a url']) {
    const proxy = await proxyWith(value, async () => { throw new Error('must not be called'); });
    const response = await proxy(new Request(SITE + '/api/portal/session'));
    assert.equal(response.status, 503, String(value)); assert.match((await response.json()).error, /not connected/);
  }
  const proxy = await proxyWith('https://backend.example', async () => { throw new Error('network down'); });
  const response = await proxy(new Request(SITE + '/api/portal/session'));
  assert.equal(response.status, 503); assert.match((await response.json()).error, /temporarily unavailable/);
});

test('artwork parts are forwarded as PUT only for uploads, with a size limit', async () => {
  const calls = [];
  const proxy = await proxyWith('https://backend.example', async (url, init) => { calls.push({url: String(url), init}); return new Response('{"received":3}', {headers: {'content-type': 'application/json'}}); });
  const put = (action, body, origin = SITE) => proxy(new Request(SITE + '/api/portal/' + action + '?id=abc&part=0', {method: 'PUT', headers: {origin, 'content-type': 'application/octet-stream'}, body}));
  assert.equal((await put('upload', new Uint8Array([1, 2, 3]))).status, 200);
  assert.equal(calls[0].url, 'https://backend.example/api/portal/upload?id=abc&part=0'); assert.equal(calls[0].init.method, 'PUT'); assert.equal(calls[0].init.body.byteLength, 3);
  assert.equal((await put('orders', new Uint8Array([1]))).status, 405);
  assert.equal((await put('upload', new Uint8Array([1]), 'https://evil.example')).status, 403);
  assert.equal((await put('upload', new Uint8Array(3 * 1024 * 1024 + 1))).status, 413);
  assert.equal(calls.length, 1);
});

test('catalog images are private GET requests through the same portal session', async () => {
  const calls = [];
  const proxy = await proxyWith('https://backend.example', async (url, init) => {
    calls.push({url, init});
    return new Response(new Uint8Array([255,216,255]), {headers:{'content-type':'image/jpeg'}});
  });
  const path = '/api/portal/thumbnail?location=suram-31&item=menu-dinner';
  const cookie = '__Host-shulman_portal=fixture';
  const response = await proxy(new Request(SITE + path, {headers:{cookie}}));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/jpeg');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(calls[0].url, 'https://backend.example' + path);
  assert.equal(calls[0].init.headers.get('cookie'), cookie);
  assert.equal((await proxy(new Request(SITE + path, {method:'POST', headers:{origin:SITE}}))).status, 405);
  assert.equal(calls.length, 1);
});
