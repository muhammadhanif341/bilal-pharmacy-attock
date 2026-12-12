'use strict';
// The online store as it runs on Vercel with a Turso database: everything works and nothing
// is kept on the host's disk. The database here is a stand-in that speaks the same protocol.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Worker } = require('node:worker_threads');

const root = path.join(__dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-online-'));
const token = crypto.randomBytes(12).toString('hex');
const password = crypto.randomBytes(12).toString('base64url');
// The smallest thing the store accepts as a JPEG
const PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
const DATA_URL = `data:image/jpeg;base64,${PHOTO.toString('base64')}`;

let fake;
let server;
let db;
let base;
let cookie = '';

async function call(url, { method = 'GET', body } = {}) {
  const headers = { ...(cookie && { Cookie: cookie }), ...(body && { 'Content-Type': 'application/json' }) };
  const res = await fetch(base + url, { method, headers, body: body && JSON.stringify(body) });
  const json = (res.headers.get('content-type') || '').includes('json');
  return { status: res.status, headers: res.headers, data: json ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}

const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const product = (slug) => db.prepare('SELECT * FROM products WHERE slug = ?').get(slug);

/** Runs the server's start-up in a second process, as another copy of the online store would. */
function secondCopy(script, extraEnv = {}) {
  const code = `require(${JSON.stringify(path.join(root, 'server'))});
    const { db } = require(${JSON.stringify(path.join(root, 'lib', 'db'))}); ${script}; db.close();`;
  return execFileSync(process.execPath, ['-e', code], { env: { ...process.env, ...extraEnv }, encoding: 'utf8' }).trim();
}

before(async () => {
  fake = new Worker(path.join(root, 'test-helpers', 'fake-turso.js'), {
    workerData: { file: path.join(dataDir, 'remote.db'), token },
  });
  const port = await new Promise((resolve, reject) => {
    fake.once('message', resolve);
    fake.once('error', reject);
  });
  Object.assign(process.env, {
    TURSO_DATABASE_URL: `http://127.0.0.1:${port}`,
    TURSO_AUTH_TOKEN: token,
    VERCEL: '1',
    ADMIN_PASSWORD: password,
    DATA_DIR: dataDir,
  });
  server = require('../server');
  ({ db } = require('../lib/db'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  db.close();
  await fake.terminate();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('the online database', () => {
  test('is filled with the whole shop on first start', async () => {
    const store = (await call('/api/store')).data;
    assert.equal(store.online_orders, true);
    assert.match(store.settings.announcement, /Order online/);
    assert.equal(store.categories.length, 16);
    assert.equal((await call('/api/products')).data.length, 65);
    assert.ok((await call('/api/products/lattafa-ajwad')).data.product.photos.length > 0);
  });

  test('keeps the links between tables', () => {
    assert.throws(
      () => db.prepare('INSERT INTO order_items (order_id, product_id, name, price, qty) VALUES (?, ?, ?, ?, ?)').run(999999, 1, 'x', 1, 1),
      /FOREIGN KEY/
    );
  });

  test('cancels a whole change when one part of it fails', () => {
    const { transaction } = require('../lib/db');
    const insert = 'INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)';
    assert.throws(() =>
      transaction(() => {
        db.prepare(insert).run('half-done', 1);
        throw new Error('stop');
      })
    , /stop/);
    assert.throws(() => db.batch([[insert, ['first', 1]], [insert, ['first', 1]]]), /UNIQUE/);
    assert.equal(count('sessions'), 0);
  });

  test('is reached over HTTPS at the address Turso gives', () => {
    const { endpointFor } = require('../lib/remote');
    assert.equal(endpointFor('libsql://shop-owner.turso.io'), 'https://shop-owner.turso.io/v2/pipeline');
    assert.equal(endpointFor('https://shop-owner.turso.io/'), 'https://shop-owner.turso.io/v2/pipeline');
  });

  test('hands back values as they were put in', () => {
    const { encode, decode } = require('../lib/remote');
    for (const value of [null, 0, -7, 1234567890123, 1.5, 'دوائیں']) assert.equal(decode(encode(value)), value);
    assert.deepEqual(decode(encode(PHOTO)), PHOTO);
  });
});

describe('an order from start to review', () => {
  const customer = { name: 'Ahmed Raza', phone: '0315 1234567', area: 'Attock City', address: 'House 12, Civil Lines, Attock' };
  let ajwad;
  let order;

  test('is placed and takes its items from stock', async () => {
    ajwad = product('lattafa-ajwad');
    const res = await call('/api/orders', { method: 'POST', body: { ...customer, items: [{ id: ajwad.id, qty: 2 }] } });
    assert.equal(res.status, 200, res.data.error);
    order = res.data;
    assert.equal(order.subtotal, ajwad.price * 2);
    assert.equal(product('lattafa-ajwad').stock, ajwad.stock - 2);
    assert.equal(count('order_items'), 1);
  });

  test('is refused whole when there is not enough stock', async () => {
    db.prepare('UPDATE products SET stock = 1 WHERE id = ?').run(ajwad.id);
    const res = await call('/api/orders', { method: 'POST', body: { ...customer, items: [{ id: ajwad.id, qty: 5 }] } });
    assert.equal(res.status, 409);
    assert.match(res.data.error, /Only 1/);
    assert.equal(count('orders'), 1);
  });

  test('can be followed by the customer', async () => {
    const res = await call('/api/track', { method: 'POST', body: { code: order.code, phone: customer.phone } });
    assert.equal(res.data.status, 'new');
    assert.equal(res.data.items[0].slug, 'lattafa-ajwad');
  });

  test('cannot be reviewed before it arrives', async () => {
    const res = await call('/api/products/lattafa-ajwad/reviews', {
      method: 'POST',
      body: { code: order.code, phone: customer.phone, rating: 5, text: 'Very good fragrance.' },
    });
    assert.equal(res.status, 409);
  });

  test('is moved to delivered by staff who signed in', async () => {
    assert.equal((await call('/api/admin/orders')).status, 401);
    assert.equal((await call('/api/admin/login', { method: 'POST', body: { password: 'wrong-password' } })).status, 401);
    const login = await call('/api/admin/login', { method: 'POST', body: { password } });
    assert.equal(login.status, 200, login.data.error);
    cookie = login.headers.get('set-cookie').split(';')[0];

    const [first] = (await call('/api/admin/orders')).data;
    for (const status of ['confirmed', 'packed', 'out_for_delivery', 'delivered']) {
      const res = await call(`/api/admin/orders/${first.id}`, { method: 'PATCH', body: { status } });
      assert.equal(res.data.status, status, res.data.error);
    }
    const summary = (await call('/api/admin/summary')).data;
    assert.equal(summary.today_orders, 1);
    assert.equal(summary.month_sales, order.total);
  });

  test('then has its review shown once staff approve it', async () => {
    const body = { code: order.code, phone: customer.phone, rating: 5, text: 'Very good fragrance, lasts all day.' };
    assert.equal((await call('/api/products/lattafa-ajwad/reviews', { method: 'POST', body })).status, 200);
    assert.equal((await call('/api/products/lattafa-ajwad/reviews', { method: 'POST', body })).status, 409);

    const hidden = (await call('/api/products/lattafa-ajwad')).data.reviews;
    assert.equal(hidden.count, 0);
    assert.equal(hidden.whatsapp, undefined, 'the normal review form is used');

    const [waiting] = (await call('/api/admin/reviews')).data;
    await call(`/api/admin/reviews/${waiting.id}`, { method: 'PATCH', body: { status: 'published' } });
    const shown = (await call('/api/products/lattafa-ajwad')).data.reviews;
    assert.equal(shown.count, 1);
    assert.equal(shown.average, 5);
    assert.equal(shown.list[0].name, 'Ahmed R.');
  });
});

describe('photos and settings online', () => {
  test('a prescription photo is kept in the database and only staff can see it', async () => {
    const saved = cookie;
    cookie = '';
    const sent = await call('/api/prescriptions', {
      method: 'POST',
      body: { name: 'Sana Ali', phone: '0300 7654321', file: DATA_URL },
    });
    assert.equal(sent.status, 200, sent.data.error);
    const { file } = db.prepare('SELECT file FROM prescriptions').get();
    assert.equal((await call(`/api/admin/files/${file}`)).status, 401);
    assert.equal((await call(`/uploads/${file}`)).status, 404, 'not open to the public');

    cookie = saved;
    const seen = await call(`/api/admin/files/${file}`);
    assert.deepEqual(seen.data, PHOTO);
    assert.equal(seen.headers.get('cache-control'), 'private, no-store');
  });

  test('a product photo can be uploaded and shown', async () => {
    const { url } = (await call('/api/admin/images', { method: 'POST', body: { file: DATA_URL } })).data;
    const shown = await call(url);
    assert.equal(shown.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(shown.data, PHOTO);
    assert.equal((await call('/uploads/missing.jpg')).status, 404);
  });

  test('settings saved by staff reach the store', async () => {
    const settings = (await call('/api/admin/settings')).data;
    const res = await call('/api/admin/settings', { method: 'PUT', body: { ...settings, free_delivery_over: 5000 } });
    assert.equal(res.status, 200, res.data.error);
    assert.equal((await call('/api/store')).data.settings.free_delivery_over, 5000);
  });

  test('nothing is written to the host', () => {
    assert.equal(fs.existsSync(path.join(dataDir, 'store.db')), false);
    assert.equal(fs.existsSync(path.join(dataDir, 'ADMIN-LOGIN.txt')), false);
    for (const folder of ['products', 'prescriptions']) {
      assert.deepEqual(fs.readdirSync(path.join(dataDir, 'uploads', folder)), []);
    }
  });
});

describe('starting again', () => {
  test('keeps the orders and does not fill the shop twice', () => {
    const out = secondCopy(`const n = (t) => db.prepare('SELECT COUNT(*) AS n FROM ' + t).get().n;
      console.log([n('orders'), n('products'), n('categories'), n('reviews')].join(' '))`);
    assert.equal(out, '1 65 16 1');
  });

  test('without ADMIN_PASSWORD no one can sign in, and the page says what to add', async () => {
    db.prepare(`DELETE FROM settings WHERE key = 'admin_password_hash'`).run();
    const out = secondCopy(`console.log(db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'admin_password_hash'").get().n)`, {
      ADMIN_PASSWORD: '',
    });
    assert.equal(out, '0', 'no password nobody could read is made up');
    const res = await call('/api/admin/login', { method: 'POST', body: { password } });
    assert.equal(res.status, 503);
    assert.match(res.data.error, /ADMIN_PASSWORD/);
  });
});
