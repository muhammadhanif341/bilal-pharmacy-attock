'use strict';
// Runs the whole ordering flow against a throwaway database.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-test-'));
process.env.DATA_DIR = dataDir;
process.env.ADMIN_PASSWORD = 'test-only-password';

const server = require('../server');
const { db } = require('../lib/db');

let base;
let cookie = '';

const TINY_JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]).toString('base64');

async function request(method, url, body, { auth = false } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, headers: res.headers, data: type.includes('json') ? await res.json() : await res.text() };
}

const product = (name) => db.prepare('SELECT * FROM products WHERE name = ?').get(name);
const order = (items, extra = {}) => ({
  name: 'Test Customer', phone: '0300 1234567', area: 'Attock City',
  address: 'House 1, Test Street, Attock', payment: 'cod', items, ...extra,
});

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('store loads with categories and products', async () => {
  const store = await request('GET', '/api/store');
  assert.equal(store.status, 200);
  assert.equal(store.data.categories.length, 16);
  assert.ok(store.data.categories.every((c) => c.count > 0), 'every category has a product');
  assert.equal(store.data.settings.admin_password_hash, undefined);
  const products = await request('GET', '/api/products?q=khamrah');
  assert.equal(products.data.length, 3);
});

test('every product and category photo exists', () => {
  const rows = db.prepare('SELECT image FROM products UNION SELECT image FROM categories').all();
  const extra = db.prepare('SELECT photos FROM products').all().flatMap((r) => JSON.parse(r.photos));
  const missing = [...rows.map((r) => r.image), ...extra].filter((p) => !fs.existsSync(path.join(__dirname, '..', 'public', p)));
  assert.deepEqual(missing, []);
});

test('every expanding panel on the home page has a department in the shop', async () => {
  const script = (await fs.promises.readFile(path.join(__dirname, '..', 'public', 'js', 'showcase.js'), 'utf8'));
  const window = {};
  new Function('window', script)(window);
  const slugs = (await request('GET', '/api/store')).data.categories.map((c) => c.slug);
  assert.deepEqual(window.BPShowcase.PANELS.filter((s) => !slugs.includes(s.slug)), []);
});

test('every large category card on the home page has a department in the shop', async () => {
  const script = (await fs.promises.readFile(path.join(__dirname, '..', 'public', 'js', 'departments.js'), 'utf8'));
  const window = {};
  new Function('window', script)(window);
  const slugs = (await request('GET', '/api/store')).data.categories.map((c) => c.slug);
  assert.deepEqual(window.BPDepartments.FEATURED.filter((f) => !slugs.includes(f.slug)), []);
});

test('product page gets the extra photos for its gallery', async () => {
  assert.equal((await request('GET', '/api/products/skmei-day-date-watch')).data.product.photos.length, 3);
  assert.deepEqual((await request('GET', '/api/products/panadol-500-mg-tablets')).data.product.photos, []);
});

test('pages are served and files outside public are not', async () => {
  for (const url of ['/', '/shop', '/product/panadol-500-mg-tablets', '/admin']) {
    assert.equal((await request('GET', url)).status, 200, url);
  }
  assert.equal((await request('GET', '/..%2fserver.js')).status, 404);
  assert.equal((await request('GET', '/uploads/..%2f..%2fstore.db')).status, 404);
  assert.equal((await request('GET', '/api/rules')).status, 200);
});

test('order uses server prices, adds delivery fee and reduces stock', async () => {
  const panadol = product('Panadol 500 mg Tablets');
  const res = await request('POST', '/api/orders', order([{ id: panadol.id, qty: 2, price: 1 }]));
  assert.equal(res.status, 200, res.data.error);
  assert.equal(res.data.subtotal, panadol.price * 2);
  assert.equal(res.data.total, panadol.price * 2 + 150);
  assert.equal(product(panadol.name).stock, panadol.stock - 2);

  const tracked = await request('POST', '/api/track', { code: res.data.code, phone: '+923001234567' });
  assert.equal(tracked.data.status, 'new');
  const wrongPhone = await request('POST', '/api/track', { code: res.data.code, phone: '03001111111' });
  assert.equal(wrongPhone.status, 404);
});

test('large orders get free delivery', async () => {
  const chair = product('Office Chair with Mesh Back');
  const res = await request('POST', '/api/orders', order([{ id: chair.id, qty: 1 }]));
  assert.equal(res.data.delivery_fee, 0);
});

test('bad orders are refused', async () => {
  const chair = product('Office Table');
  assert.equal((await request('POST', '/api/orders', order([{ id: chair.id, qty: 40 }]))).status, 409);
  assert.equal((await request('POST', '/api/orders', order([]))).status, 400);
  assert.equal((await request('POST', '/api/orders', order([{ id: chair.id, qty: 1 }], { phone: '123' }))).status, 400);
});

test('prescription medicine needs a prescription and a pharmacist check', async () => {
  const augmentin = product('Augmentin 625 mg Tablets');
  const refused = await request('POST', '/api/orders', order([{ id: augmentin.id, qty: 1 }]));
  assert.equal(refused.status, 400);
  assert.equal(product(augmentin.name).stock, augmentin.stock, 'stock untouched after a refused order');

  const accepted = await request('POST', '/api/orders', order([{ id: augmentin.id, qty: 1 }], { prescription: TINY_JPEG }));
  assert.equal(accepted.status, 200, accepted.data.error);

  const login = await request('POST', '/api/admin/login', { password: 'test-only-password' });
  cookie = login.headers.get('set-cookie').split(';')[0];
  const row = db.prepare('SELECT * FROM orders WHERE code = ?').get(accepted.data.code);

  const unchecked = await request('PATCH', `/api/admin/orders/${row.id}`, { status: 'confirmed' }, { auth: true });
  assert.equal(unchecked.status, 400);
  const checked = await request('PATCH', `/api/admin/orders/${row.id}`, { status: 'confirmed', rx_checked: true }, { auth: true });
  assert.equal(checked.data.status, 'confirmed');

  const cancelled = await request('PATCH', `/api/admin/orders/${row.id}`, { status: 'cancelled' }, { auth: true });
  assert.equal(cancelled.data.status, 'cancelled');
  assert.equal(product(augmentin.name).stock, augmentin.stock, 'cancelling puts stock back');

  const file = await request('GET', `/api/admin/files/${row.rx_file}`, null, { auth: true });
  assert.equal(file.status, 200);
  assert.equal((await request('GET', `/api/admin/files/${row.rx_file}`)).status, 401, 'prescriptions are private');
});

test('admin pages need a password', async () => {
  for (const url of ['/api/admin/summary', '/api/admin/orders', '/api/admin/products', '/api/admin/settings']) {
    assert.equal((await request('GET', url)).status, 401, url);
  }
  assert.equal((await request('POST', '/api/admin/login', { password: 'wrong' })).status, 401);
});

test('admin can add, edit and delete a product', async () => {
  const body = { name: 'Test Item', category_id: 1, price: 100, stock: 3, active: true, image: '' };
  const created = await request('POST', '/api/admin/products', body, { auth: true });
  assert.equal(created.status, 200, created.data.error);
  const updated = await request('PUT', `/api/admin/products/${created.data.id}`, { ...body, price: 120 }, { auth: true });
  assert.equal(updated.status, 200);
  assert.equal((await request('GET', '/api/products/test-item')).data.product.price, 120);
  assert.equal((await request('DELETE', `/api/admin/products/${created.data.id}`, {}, { auth: true })).status, 200);
  assert.equal((await request('GET', '/api/products/test-item')).status, 404);
});

test('admin can upload a photo and change settings', async () => {
  const upload = await request('POST', '/api/admin/images', { file: TINY_JPEG }, { auth: true });
  assert.equal((await request('GET', upload.data.url)).status, 200);
  const fake = 'data:image/jpeg;base64,' + Buffer.from('<script>').toString('base64');
  assert.equal((await request('POST', '/api/admin/images', { file: fake }, { auth: true })).status, 400);

  const settings = (await request('GET', '/api/admin/settings', null, { auth: true })).data;
  const saved = await request('PUT', '/api/admin/settings', { ...settings, hours: 'Open 9 to 11' }, { auth: true });
  assert.equal(saved.status, 200, saved.data.error);
  assert.equal((await request('GET', '/api/store')).data.settings.hours, 'Open 9 to 11');
});

test('admin can add and remove extra photos', async () => {
  const { url } = (await request('POST', '/api/admin/images', { file: TINY_JPEG }, { auth: true })).data;
  const body = { name: 'Gallery Item', category_id: 1, price: 100, stock: 1, active: true, image: url, photos: [url, url] };
  const created = await request('POST', '/api/admin/products', body, { auth: true });
  assert.equal(created.status, 200, created.data.error);
  assert.deepEqual((await request('GET', '/api/products/gallery-item')).data.product.photos, [url, url]);

  const list = (await request('GET', '/api/admin/products', null, { auth: true })).data;
  assert.deepEqual(list.find((p) => p.id === created.data.id).photos, [url, url]);

  const save = (photos) => request('PUT', `/api/admin/products/${created.data.id}`, { ...body, photos }, { auth: true });
  assert.equal((await save(['https://elsewhere.example/a.jpg'])).status, 400, 'only photos kept by the store');
  assert.equal((await save('not a list')).status, 400);
  assert.equal((await save(Array(8).fill(url))).status, 400, 'no more than 7');
  assert.equal((await save([])).status, 200);
  assert.deepEqual((await request('GET', '/api/products/gallery-item')).data.product.photos, []);
});

test('a customer can send a prescription', async () => {
  const res = await request('POST', '/api/prescriptions', { name: 'Test Customer', phone: '03001234567', file: TINY_JPEG });
  assert.equal(res.status, 200, res.data.error);
  const list = await request('GET', '/api/admin/prescriptions', null, { auth: true });
  assert.equal(list.data.length, 1);
});

// Orders are written straight into the database, so these tests do not use up the order limit
function sale(productId, { code, phone, name = 'Ahmed Raza Khan', status = 'delivered' }) {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO orders (code, name, phone, area, address, payment, subtotal, delivery_fee, total, status)
       VALUES (?, ?, ?, 'Attock City', 'House 1, Test Street, Attock', 'cod', 100, 150, 250, ?)`
    )
    .run(code, name, phone, status);
  db.prepare("INSERT INTO order_items (order_id, product_id, name, price, qty) VALUES (?, ?, 'x', 100, 1)").run(lastInsertRowid, productId);
}

test('only a buyer can review, and the shop approves it before it is shown', async () => {
  const bought = product('Lattafa Ajwad');
  const url = `/api/products/${bought.slug}/reviews`;
  const write = (extra) => request('POST', url, { code: 'BPREVIEW1', phone: '0311 1111111', rating: 5, text: 'Lasts the whole day.', ...extra });
  const shown = async () => (await request('GET', `/api/products/${bought.slug}`)).data.reviews;

  sale(bought.id, { code: 'BPREVIEW1', phone: '03111111111', status: 'packed' });
  assert.match((await write()).data.error, /after your order is delivered/);
  db.prepare("UPDATE orders SET status = 'delivered' WHERE code = 'BPREVIEW1'").run();

  assert.equal((await write({ phone: '03222222222' })).status, 404, 'someone else’s phone');
  const other = product('Lattafa Fakhar (Silver)');
  const notBought = await request('POST', `/api/products/${other.slug}/reviews`, { code: 'BPREVIEW1', phone: '03111111111', rating: 5, text: 'Never bought this one.' });
  assert.match(notBought.data.error, /not in that order/);
  assert.match((await write({ rating: 6 })).data.error, /star rating/);
  assert.match((await write({ text: 'ok' })).data.error, /at least 10/);

  assert.equal((await write()).status, 200);
  assert.match((await write()).data.error, /already reviewed/);
  assert.equal((await shown()).count, 0, 'waits for the shop');

  assert.equal((await request('GET', '/api/admin/reviews')).status, 401);
  assert.equal((await request('GET', '/api/admin/summary', null, { auth: true })).data.new_reviews, 1);
  const [waiting] = (await request('GET', '/api/admin/reviews', null, { auth: true })).data;
  assert.equal(waiting.status, 'new');
  assert.equal(waiting.code, 'BPREVIEW1');
  const set = (status, options = { auth: true }) => request('PATCH', `/api/admin/reviews/${waiting.id}`, { status }, options);
  assert.equal((await set('published', {})).status, 401);
  assert.equal((await set('deleted')).status, 400);
  assert.equal((await set('published')).status, 200);

  sale(bought.id, { code: 'BPREVIEW2', phone: '03333333333', name: 'Sana' });
  assert.equal((await write({ code: 'bpreview2', phone: '03333333333', rating: 4, text: 'Nice, a little strong.' })).status, 200);
  const second = (await request('GET', '/api/admin/reviews', null, { auth: true })).data[0];
  await request('PATCH', `/api/admin/reviews/${second.id}`, { status: 'published' }, { auth: true });

  const reviews = await shown();
  assert.equal(reviews.count, 2);
  assert.equal(reviews.average, 4.5);
  assert.deepEqual(reviews.stars, [1, 1, 0, 0, 0]);
  assert.deepEqual(reviews.list.map((r) => r.name), ['Sana', 'Ahmed K.']);
  assert.doesNotMatch(JSON.stringify(reviews), /0311|0333|BPREVIEW|Raza/, 'no phone, order number or full name');

  assert.equal((await set('hidden')).status, 200);
  assert.equal((await shown()).count, 1);
});

test('tracking a delivered order gives the link for writing a review', async () => {
  const res = await request('POST', '/api/track', { code: 'BPREVIEW1', phone: '03111111111' });
  assert.equal(res.data.status, 'delivered');
  assert.equal(res.data.items[0].slug, product('Lattafa Ajwad').slug);
});
