'use strict';
const http = require('node:http');
const path = require('node:path');
const { ROOT, DATA_DIR, SHOWCASE } = require('./lib/db');
const { sendImage } = require('./lib/files');
const { HttpError, readJson, sendJson, serveFile } = require('./lib/http');
const { ensureAdminPassword, isSignedIn } = require('./lib/auth');
const seed = require('./lib/seed');

const PUBLIC = path.join(ROOT, 'public');
const routes = [];

function route(method, pattern, handler, options = {}) {
  const regex = new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$');
  routes.push({ method, regex, handler, ...options });
}

require('./lib/api-store')(route);
require('./lib/api-admin')(route);

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src 'self' https://fonts.gstatic.com; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function clientIp(req) {
  // Vercel sets this header itself, so it can be believed there
  const forwarded = (process.env.TRUST_PROXY || process.env.VERCEL) && req.headers['x-forwarded-for'];
  return forwarded ? forwarded.split(',').pop().trim() : req.socket.remoteAddress;
}

async function handleApi(req, res, url) {
  // Nothing sent to a showcase would be kept, so it is turned away with the way that does work
  if (SHOWCASE && req.method !== 'GET') {
    throw new HttpError(
      503,
      url.pathname.startsWith('/api/admin/')
        ? 'The admin panel is not switched on for this online copy. Use it on the shop computer.'
        : 'Online orders are not switched on yet. Please order on WhatsApp.'
    );
  }
  for (const r of routes) {
    const match = r.method === req.method && r.regex.exec(url.pathname);
    if (!match) continue;
    if (r.admin && !isSignedIn(req)) throw new HttpError(401, 'Sign in to continue.');
    let body = {};
    if (req.method !== 'GET') {
      // Requiring JSON blocks other websites from submitting forms to this API.
      if (!(req.headers['content-type'] || '').startsWith('application/json')) {
        throw new HttpError(415, 'The request could not be read.');
      }
      body = await readJson(req);
    }
    const result = await r.handler({ req, res, body, params: { ...match.groups }, query: url.searchParams, ip: clientIp(req) });
    if (result !== undefined) sendJson(res, 200, result);
    return;
  }
  throw new HttpError(404, 'Not found.');
}

function handlePage(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Not allowed.');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    throw new HttpError(400, 'Bad address.');
  }
  if (pathname.startsWith('/uploads/')) {
    if (sendImage(res, pathname.slice('/uploads/'.length), 'product', 'public, max-age=86400')) return;
    throw new HttpError(404, 'Not found.');
  }
  const cache = pathname.startsWith('/images/') ? 'public, max-age=3600' : 'no-cache';
  if (pathname !== '/' && serveFile(res, PUBLIC, pathname.slice(1), cache)) return;
  if (path.extname(pathname)) throw new HttpError(404, 'Not found.');
  const page = pathname === '/admin' || pathname.startsWith('/admin/') ? 'admin.html' : 'index.html';
  serveFile(res, PUBLIC, page);
}

const server = http.createServer(async (req, res) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else handlePage(req, res, url);
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(err);
    if (res.headersSent) return res.end();
    sendJson(res, err.status || 500, {
      error: err instanceof HttpError ? err.message : 'Something went wrong on our side. Try again.',
    });
  }
});

seed();
// On Vercel a made-up password could never be read, so wait for one to be set there
if (!SHOWCASE && (!process.env.VERCEL || (process.env.ADMIN_PASSWORD || '').length >= 8)) ensureAdminPassword();

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  server.listen(port, host, () => {
    console.log(`Bilal Pharmacy store:  http://localhost:${port}`);
    console.log(`Admin panel:           http://localhost:${port}/admin`);
    console.log(`Admin password file:   ${path.join(DATA_DIR, 'ADMIN-LOGIN.txt')} (first run only)`);
  });
}

module.exports = server;
