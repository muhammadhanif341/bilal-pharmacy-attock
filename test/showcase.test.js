'use strict';
// The online copy on Vercel has no lasting disk: it shows the products and keeps nothing.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-show-'));
process.env.DATA_DIR = dataDir;
process.env.VERCEL = '1';

const server = require('../server');
const { db, SHOWCASE } = require('../lib/db');

let base;
const get = async (url) => {
  const res = await fetch(base + url);
  return { status: res.status, data: (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text() };
};

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('the shop can be browsed and says to order on WhatsApp', async () => {
  assert.equal(SHOWCASE, true);
  const store = (await get('/api/store')).data;
  assert.equal(store.online_orders, false);
  assert.match(store.settings.announcement, /Order on WhatsApp/);
  assert.equal(store.categories.length, 16);
  const page = (await get('/api/products/lattafa-ajwad')).data;
  assert.equal(page.product.name, 'Lattafa Ajwad');
  assert.equal(page.reviews.whatsapp, true, 'the reviews section shows, and sends reviews on WhatsApp');
  assert.equal(page.reviews.count, 0);
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/api/rules')).status, 200);
});

test('nothing sent to the online copy is accepted and then lost', async () => {
  for (const url of ['/api/orders', '/api/track', '/api/prescriptions', '/api/products/lattafa-ajwad/reviews', '/api/admin/login']) {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 503, url);
    assert.match((await res.json()).error, /WhatsApp|shop computer/);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0);
});

test('the admin panel stays shut and no password is written', async () => {
  assert.equal((await get('/api/admin/summary')).status, 401);
  assert.equal(fs.existsSync(path.join(dataDir, 'ADMIN-LOGIN.txt')), false);
});

test('the cart becomes a WhatsApp message', () => {
  const context = vm.createContext({ window: {} });
  for (const file of ['common.js', 'ui.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', file), 'utf8'), context);
  }
  const message = context.window.BPUI.orderMessage([
    { name: 'Lattafa Ajwad', qty: 2, price: 5200, rx: 0 },
    { name: 'Some Medicine', qty: 1, price: 100, rx: 1 },
  ]);
  assert.match(message, /2 x Lattafa Ajwad \(Rs 10,400\)/);
  assert.match(message, /Items total: Rs 10,500/);
  assert.match(message, /photo of my prescription/);
  assert.match(message, /My address:/);
});
