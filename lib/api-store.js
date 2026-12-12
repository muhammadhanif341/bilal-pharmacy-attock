'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, ROOT, SHOWCASE, RX_UPLOADS, getStoreSettings, transaction } = require('./db');
const { HttpError, saveImage, text, integer, mobile } = require('./http');
const { allow } = require('./auth');
const { reviewsFor, addReview } = require('./reviews');

const PRODUCT_FIELDS = `
  p.id, p.slug, p.name, p.brand, p.unit, p.description, p.price, p.old_price, p.stock,
  p.image, p.rx, p.featured, c.slug AS category, c.name AS category_name
  FROM products p JOIN categories c ON c.id = p.category_id
  WHERE p.active = 1`;

const SORTS = {
  popular: 'p.featured DESC, p.id',
  price_low: 'p.price ASC',
  price_high: 'p.price DESC',
  name: 'p.name COLLATE NOCASE',
  newest: 'p.id DESC',
};

function limitSubmissions(ip) {
  if (!allow(`submit:${ip}`, 15, 10 * 60 * 1000)) {
    throw new HttpError(429, 'Too many requests. Wait a few minutes, or order on WhatsApp.');
  }
}

function orderCode() {
  const taken = db.prepare('SELECT 1 FROM orders WHERE code = ?');
  let code;
  do code = 'BP' + crypto.randomInt(100000, 1000000);
  while (taken.get(code));
  return code;
}

function createOrder(body) {
  const settings = getStoreSettings();
  const name = text(body.name, 'your name', { min: 2, max: 80 });
  const phone = mobile(body.phone);
  const area = settings.delivery_areas.find((a) => a.name === body.area);
  if (!area) throw new HttpError(400, 'Choose your delivery area.');
  const address = text(body.address, 'your full address', { min: 8, max: 300 });
  const notes = text(body.notes, 'the note', { max: 500 });
  const payment = body.payment === 'bank' ? 'bank' : 'cod';

  if (!Array.isArray(body.items) || body.items.length === 0) throw new HttpError(400, 'Your cart is empty.');
  if (body.items.length > 50) throw new HttpError(400, 'An order can have up to 50 different items.');
  const wanted = new Map();
  for (const item of body.items) {
    const id = integer(item?.id, 'the product', { min: 1, max: Number.MAX_SAFE_INTEGER });
    wanted.set(id, (wanted.get(id) || 0) + integer(item?.qty, 'the quantity', { min: 1, max: 50 }));
  }

  let rxFile = '';
  try {
    return transaction(() => {
      const find = db.prepare('SELECT id, name, price, stock, rx FROM products WHERE id = ? AND active = 1');
      const lines = [];
      for (const [id, qty] of wanted) {
        const product = find.get(id);
        if (!product) throw new HttpError(409, 'An item in your cart is no longer sold. Remove it and try again.');
        if (product.stock < qty) {
          throw new HttpError(
            409,
            product.stock === 0 ? `${product.name} is out of stock.` : `Only ${product.stock} of ${product.name} left.`
          );
        }
        lines.push({ ...product, qty });
      }

      const needsRx = lines.some((line) => line.rx);
      if (needsRx) {
        if (body.prescription) rxFile = saveImage(body.prescription, RX_UPLOADS);
        else if (body.rx_on_whatsapp !== true) {
          throw new HttpError(400, 'Add a photo of your prescription, or choose to send it on WhatsApp.');
        }
      }

      const subtotal = lines.reduce((sum, line) => sum + line.price * line.qty, 0);
      const free = settings.free_delivery_over > 0 && subtotal >= settings.free_delivery_over;
      const fee = free ? 0 : area.fee;
      const code = orderCode();
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO orders (code, name, phone, area, address, notes, payment, subtotal, delivery_fee, total, needs_rx, rx_file)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(code, name, phone, area.name, address, notes, payment, subtotal, fee, subtotal + fee, needsRx ? 1 : 0, rxFile);

      const addLine = db.prepare('INSERT INTO order_items (order_id, product_id, name, price, qty) VALUES (?, ?, ?, ?, ?)');
      const takeStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
      for (const line of lines) {
        addLine.run(lastInsertRowid, line.id, line.name, line.price, line.qty);
        takeStock.run(line.qty, line.id);
      }
      return { code, subtotal, delivery_fee: fee, total: subtotal + fee, needs_rx: needsRx, rx_received: Boolean(rxFile) };
    });
  } catch (err) {
    if (rxFile) fs.rmSync(path.join(RX_UPLOADS, rxFile), { force: true });
    throw err;
  }
}

module.exports = function storeRoutes(route) {
  route('GET', '/api/store', () => ({
    online_orders: !SHOWCASE,
    settings: SHOWCASE
      ? { ...getStoreSettings(), announcement: 'Home delivery available in Attock. Order on WhatsApp.' }
      : getStoreSettings(),
    categories: db
      .prepare(
        `SELECT c.slug, c.name, c.urdu, c.image, COUNT(p.id) AS count
         FROM categories c LEFT JOIN products p ON p.category_id = c.id AND p.active = 1
         GROUP BY c.id ORDER BY c.sort, c.name`
      )
      .all(),
  }));

  route('GET', '/api/products', ({ query }) => {
    const where = [];
    const args = [];
    const category = query.get('category');
    if (category) {
      where.push('c.slug = ?');
      args.push(category);
    }
    const q = (query.get('q') || '').trim().slice(0, 60);
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      where.push(`(p.name LIKE ? ESCAPE '\\' OR p.brand LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')`);
      args.push(like, like, like, like);
    }
    if (query.get('featured')) where.push('p.featured = 1');
    if (query.has('ids')) {
      const ids = query.get('ids').split(',').map(Number).filter(Number.isInteger).slice(0, 50);
      if (ids.length === 0) return [];
      where.push(`p.id IN (${ids.map(() => '?').join(',')})`);
      args.push(...ids);
    }
    const order = Object.hasOwn(SORTS, query.get('sort')) ? SORTS[query.get('sort')] : SORTS.popular;
    const filters = where.map((w) => ` AND ${w}`).join('');
    return db.prepare(`SELECT ${PRODUCT_FIELDS}${filters} ORDER BY ${order}`).all(...args);
  });

  route('GET', '/api/products/:slug', ({ params }) => {
    const product = db.prepare(`SELECT p.photos, ${PRODUCT_FIELDS} AND p.slug = ?`).get(params.slug);
    if (!product) throw new HttpError(404, 'This product is not available.');
    product.photos = JSON.parse(product.photos);
    const related = db
      .prepare(`SELECT ${PRODUCT_FIELDS} AND c.slug = ? AND p.id != ? ORDER BY p.featured DESC, p.id LIMIT 4`)
      .all(product.category, product.id);
    // The online copy cannot keep reviews, so its page sends them to the shop on WhatsApp instead
    const reviews = SHOWCASE ? { count: 0, average: 0, stars: [0, 0, 0, 0, 0], list: [], whatsapp: true } : reviewsFor(product.id);
    return { product, related, reviews };
  });

  // POST with the order number and phone, which only the buyer knows
  route('POST', '/api/products/:slug/reviews', ({ params, body, ip }) => {
    if (!allow(`review:${ip}`, 10, 10 * 60 * 1000)) throw new HttpError(429, 'Too many tries. Wait a few minutes.');
    return addReview(params.slug, body);
  });

  route('POST', '/api/orders', ({ body, ip }) => {
    limitSubmissions(ip);
    return createOrder(body);
  });

  // POST so that phone numbers never appear in web addresses or logs.
  route('POST', '/api/track', ({ body, ip }) => {
    if (!allow(`track:${ip}`, 30, 10 * 60 * 1000)) throw new HttpError(429, 'Too many tries. Wait a few minutes.');
    const code = text(body.code, 'your order number', { min: 4, max: 20 }).toUpperCase();
    const order = db
      .prepare('SELECT id, code, status, total, created_at FROM orders WHERE code = ? AND phone = ?')
      .get(code, mobile(body.phone));
    if (!order) throw new HttpError(404, 'No order matches that number and phone. Check both and try again.');
    const items = db
      .prepare(
        `SELECT i.name, i.qty, i.price, p.slug FROM order_items i
         LEFT JOIN products p ON p.id = i.product_id AND p.active = 1 WHERE i.order_id = ?`
      )
      .all(order.id);
    const { id, ...rest } = order;
    return { ...rest, items };
  });

  route('POST', '/api/prescriptions', ({ body, ip }) => {
    limitSubmissions(ip);
    const name = text(body.name, 'your name', { min: 2, max: 80 });
    const phone = mobile(body.phone);
    const address = text(body.address, 'your address', { max: 300 });
    const notes = text(body.notes, 'the note', { max: 500 });
    if (!body.file) throw new HttpError(400, 'Add a photo of your prescription.');
    const file = saveImage(body.file, RX_UPLOADS);
    db.prepare('INSERT INTO prescriptions (name, phone, address, notes, file) VALUES (?, ?, ?, ?, ?)').run(
      name, phone, address, notes, file
    );
    return { ok: true };
  });

  route('GET', '/api/rules', () => ({
    markdown: fs.readFileSync(path.join(ROOT, 'RULES-AND-REGULATIONS.md'), 'utf8'),
  }));
};
