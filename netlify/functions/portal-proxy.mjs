// Forwards the portal's own API calls to the Shulman backend, so the browser
// only ever talks to this site (sign-in cookies stay first-party).
//
// Set PORTAL_BACKEND_ORIGIN in this Netlify site's environment variables to
// the Shulman backend (https://…). Without it the portal says it is not
// connected; it never guesses a backend.
const ACTIONS = new Set(['login', 'logout', 'session', 'password', 'catalog', 'thumbnail', 'orders', 'invoice', 'upload', 'proof']); // never "admin"
const read = name => { try { const v = globalThis.Netlify?.env?.get?.(name); if (v !== undefined) return v; } catch { /* not on Netlify */ } return globalThis.process?.env?.[name]; };

export function backendOrigin() {
  try {
    const url = new URL(String(read('PORTAL_BACKEND_ORIGIN') || ''));
    return url.protocol === 'https:' && url.pathname === '/' && !url.search && !url.hash && !url.username ? url.origin : null;
  } catch { return null; }
}
const reply = (status, error) => Response.json({error}, {status, headers: {'cache-control': 'no-store'}});

export default async request => {
  const url = new URL(request.url), action = url.pathname.replace(/^\/api\/portal\//, '');
  if (!ACTIONS.has(action)) return reply(404, 'Not found.');
  if (action === 'thumbnail' && request.method !== 'GET') return reply(405, 'Method not allowed.');
  // PUT is only for artwork upload parts.
  const write = request.method === 'POST' || (request.method === 'PUT' && action === 'upload');
  if (request.method !== 'GET' && !write) return reply(405, 'Method not allowed.');
  const backend = backendOrigin();
  if (!backend) return reply(503, 'This ordering site is not connected to Shulman yet.');
  const headers = new Headers({'accept': request.headers.get('accept') || '*/*'});
  for (const name of ['cookie', 'content-type']) if (request.headers.get(name)) headers.set(name, request.headers.get(name));
  // The backend checks that changes come from this group's own website, so the
  // Origin it sees is this site, never one supplied by a script elsewhere.
  if (write) {
    if (request.headers.get('origin') !== url.origin) return reply(403, 'Use the ordering website to make changes.');
    headers.set('origin', url.origin);
  }
  let body;
  if (request.method === 'POST') { body = await request.text(); if (body.length > 200000) return reply(413, 'That request is too large.'); }
  if (request.method === 'PUT') { body = await request.arrayBuffer(); if (body.byteLength > 3 * 1024 * 1024) return reply(413, 'That upload part is too large.'); }
  let upstream;
  try { upstream = await fetch(backend + '/api/portal/' + action + url.search, {method: request.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(25000)}); }
  catch { return reply(503, 'The ordering system is temporarily unavailable. Please try again.'); }
  const out = new Headers({'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'});
  for (const name of ['content-type', 'set-cookie', 'x-robots-tag', 'content-disposition', 'content-length', 'content-security-policy']) if (upstream.headers.get(name)) out.set(name, upstream.headers.get(name));
  return new Response(upstream.body, {status: upstream.status, headers: out});
};

export const config = {path: '/api/portal/*'};
