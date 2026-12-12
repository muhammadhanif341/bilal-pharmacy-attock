'use strict';
const { db, DEFAULT_SETTINGS, getSetting, getStoreSettings, setSetting, transaction, uniqueSlug } = require('./db');
const { HttpError, text, integer } = require('./http');
const { keepImage, sendImage } = require('./files');
const auth = require('./auth');
const { allReviews, setReviewStatus } = require('./reviews');

/** Which status an order can move to from its current one. */
const NEXT = {
  new: ['confirmed', 'cancelled'],
  confirmed: ['packed', 'cancelled'],
  packed: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

const idParam = (params) => integer(params.id, 'the id', { min: 1, max: Number.MAX_SAFE_INTEGER });

function findOrder(id) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) throw new HttpError(404, 'Order not found.');
  const items = db.prepare('SELECT product_id, name, price, qty FROM order_items WHERE order_id = ?').all(id);
  return { ...order, items, next: NEXT[order.status] || [] };
}

/** Photos beyond the main one, shown in the gallery on the product page. */
const MAX_EXTRA_PHOTOS = 7;

/** An address of a photo kept by this store, or empty. */
function photoPath(value) {
  const image = text(value, 'the photo', { max: 300 });
  if (image && !/^\/(images|uploads)\/[\w./-]+$/.test(image)) throw new HttpError(400, 'Upload the photo again.');
  return image;
}

function productFrom(body) {
  const categoryId = integer(body.category_id, 'a category', { min: 1 });
  if (!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(categoryId)) throw new HttpError(400, 'Choose a category.');
  const image = photoPath(body.image);
  const photos = body.photos ?? [];
  if (!Array.isArray(photos) || photos.length > MAX_EXTRA_PHOTOS) {
    throw new HttpError(400, `A product can have up to ${MAX_EXTRA_PHOTOS} extra photos.`);
  }
  return {
    photos: JSON.stringify(photos.map(photoPath).filter(Boolean)),
    name: text(body.name, 'the product name', { min: 2, max: 120 }),
    brand: text(body.brand, 'the brand', { max: 60 }),
    category_id: categoryId,
    unit: text(body.unit, 'the pack size', { max: 60 }),
    description: text(body.description, 'the description', { max: 1500 }),
    price: integer(body.price, 'the price', { min: 1 }),
    old_price: integer(body.old_price || 0, 'the old price'),
    stock: integer(body.stock, 'the stock', { max: 100000 }),
    image,
    rx: body.rx ? 1 : 0,
    featured: body.featured ? 1 : 0,
    active: body.active ? 1 : 0,
    sample_price: body.sample_price ? 1 : 0,
    sample_image: body.sample_image ? 1 : 0,
  };
}

function categoryFrom(body) {
  const image = photoPath(body.image);
  return {
    name: text(body.name, 'the category name', { min: 2, max: 60 }),
    urdu: text(body.urdu, 'the Urdu name', { max: 60 }),
    image,
    sort: integer(body.sort || 0, 'the position', { max: 1000 }),
  };
}

function settingsFrom(body) {
  if (!Array.isArray(body.delivery_areas) || body.delivery_areas.length === 0 || body.delivery_areas.length > 30) {
    throw new HttpError(400, 'Add at least one delivery area, one per line, like: Attock City = 150');
  }
  const whatsapp = String(body.whatsapp || '').replace(/\D/g, '');
  if (!/^92\d{10}$/.test(whatsapp)) throw new HttpError(400, 'Enter the WhatsApp number with country code, like 923153333040.');
  const instagram = text(body.instagram, 'the Instagram link', { max: 200 });
  if (instagram && !/^https:\/\//.test(instagram)) throw new HttpError(400, 'The Instagram link must start with https://');
  return {
    store_name: text(body.store_name, 'the store name', { min: 2, max: 60 }),
    tagline: text(body.tagline, 'the tagline', { max: 100 }),
    phone: text(body.phone, 'the phone number', { min: 7, max: 30 }),
    whatsapp,
    address: text(body.address, 'the address', { min: 5, max: 200 }),
    hours: text(body.hours, 'the opening hours', { max: 100 }),
    announcement: text(body.announcement, 'the announcement', { max: 160 }),
    delivery_areas: body.delivery_areas.map((a) => ({
      name: text(a?.name, 'each area name', { min: 2, max: 60 }),
      fee: integer(a?.fee, 'each delivery fee', { max: 100000 }),
    })),
    free_delivery_over: integer(body.free_delivery_over, 'the free delivery amount'),
    bank_details: text(body.bank_details, 'the bank details', { max: 400 }),
    instagram,
  };
}

module.exports = function adminRoutes(route) {
  route('POST', '/api/admin/login', ({ req, res, body, ip }) => {
    if (!auth.allow(`login:${ip}`, 8, 15 * 60 * 1000)) throw new HttpError(429, 'Too many tries. Wait 15 minutes.');
    if (!getSetting('admin_password_hash')) {
      throw new HttpError(503, 'No admin password is set yet. Add ADMIN_PASSWORD (8 characters or more) in the project settings, then deploy again.');
    }
    if (!auth.checkPassword(body.password)) throw new HttpError(401, 'That password is not correct.');
    auth.startSession(req, res);
    return { ok: true };
  });

  const admin = (method, pattern, handler) => route(method, pattern, handler, { admin: true });

  admin('POST', '/api/admin/logout', ({ req, res }) => {
    auth.endSession(req, res);
    return { ok: true };
  });

  admin('GET', '/api/admin/summary', () => {
    const one = (sql) => db.prepare(sql).get();
    const today = one(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS value FROM orders
       WHERE status != 'cancelled' AND date(created_at, '+5 hours') = date('now', '+5 hours')`
    );
    return {
      new_orders: one(`SELECT COUNT(*) AS n FROM orders WHERE status = 'new'`).n,
      open_orders: one(`SELECT COUNT(*) AS n FROM orders WHERE status NOT IN ('delivered', 'cancelled')`).n,
      today_orders: today.orders,
      today_value: today.value,
      month_sales: one(
        `SELECT COALESCE(SUM(total), 0) AS n FROM orders WHERE status = 'delivered' AND created_at > datetime('now', '-30 days')`
      ).n,
      new_prescriptions: one(`SELECT COUNT(*) AS n FROM prescriptions WHERE status = 'new'`).n,
      new_reviews: one(`SELECT COUNT(*) AS n FROM reviews WHERE status = 'new'`).n,
      products: one('SELECT COUNT(*) AS n FROM products').n,
      sample_prices: one('SELECT COUNT(*) AS n FROM products WHERE sample_price = 1').n,
      sample_images: one('SELECT COUNT(*) AS n FROM products WHERE sample_image = 1').n,
      low_stock: db.prepare('SELECT id, name, stock FROM products WHERE active = 1 AND stock <= 5 ORDER BY stock, name LIMIT 10').all(),
      recent: db.prepare('SELECT id, code, name, total, status, created_at FROM orders ORDER BY id DESC LIMIT 8').all(),
    };
  });

  admin('GET', '/api/admin/orders', ({ query }) => {
    const status = query.get('status');
    const fields = 'SELECT id, code, name, phone, area, total, status, needs_rx, rx_checked, created_at FROM orders';
    if (status && Object.hasOwn(NEXT, status)) {
      return db.prepare(`${fields} WHERE status = ? ORDER BY id DESC LIMIT 500`).all(status);
    }
    return db.prepare(`${fields} ORDER BY id DESC LIMIT 500`).all();
  });

  admin('GET', '/api/admin/orders/:id', ({ params }) => findOrder(idParam(params)));

  admin('PATCH', '/api/admin/orders/:id', ({ params, body }) => {
    const id = idParam(params);
    transaction(() => {
      const order = findOrder(id);
      if (!order.next.includes(body.status)) throw new HttpError(409, 'This order cannot move to that step. Reload the page.');
      const rxChecked = order.rx_checked || body.rx_checked === true;
      if (body.status === 'confirmed' && order.needs_rx && !rxChecked) {
        throw new HttpError(400, 'A pharmacist must check the prescription before this order is confirmed.');
      }
      if (body.status === 'cancelled') {
        const restock = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
        for (const item of order.items) restock.run(item.qty, item.product_id);
      }
      db.prepare(`UPDATE orders SET status = ?, rx_checked = ?, updated_at = datetime('now') WHERE id = ?`).run(
        body.status, rxChecked ? 1 : 0, id
      );
    });
    return findOrder(id);
  });

  admin('GET', '/api/admin/products', () =>
    db
      .prepare(
        `SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id ORDER BY p.id DESC`
      )
      .all()
      .map((p) => ({ ...p, photos: JSON.parse(p.photos) }))
  );

  admin('POST', '/api/admin/products', ({ body }) => {
    const p = productFrom(body);
    const columns = ['slug', ...Object.keys(p)];
    const { lastInsertRowid } = db
      .prepare(`INSERT INTO products (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
      .run(uniqueSlug('products', p.name), ...Object.values(p));
    return { id: Number(lastInsertRowid) };
  });

  admin('PUT', '/api/admin/products/:id', ({ params, body }) => {
    const id = idParam(params);
    const p = productFrom(body);
    const { changes } = db
      .prepare(`UPDATE products SET ${Object.keys(p).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
      .run(...Object.values(p), id);
    if (!changes) throw new HttpError(404, 'Product not found.');
    return { id };
  });

  admin('DELETE', '/api/admin/products/:id', ({ params }) => {
    const { changes } = db.prepare('DELETE FROM products WHERE id = ?').run(idParam(params));
    if (!changes) throw new HttpError(404, 'Product not found.');
    return { ok: true };
  });

  admin('POST', '/api/admin/images', ({ body }) => ({ url: `/uploads/${keepImage(body.file, 'product')}` }));

  admin('GET', '/api/admin/categories', () =>
    db
      .prepare(
        `SELECT c.*, COUNT(p.id) AS count FROM categories c LEFT JOIN products p ON p.category_id = c.id
         GROUP BY c.id ORDER BY c.sort, c.name`
      )
      .all()
  );

  admin('POST', '/api/admin/categories', ({ body }) => {
    const c = categoryFrom(body);
    db.prepare('INSERT INTO categories (slug, name, urdu, image, sort) VALUES (?, ?, ?, ?, ?)').run(
      uniqueSlug('categories', c.name), c.name, c.urdu, c.image, c.sort
    );
    return { ok: true };
  });

  admin('PUT', '/api/admin/categories/:id', ({ params, body }) => {
    const c = categoryFrom(body);
    const { changes } = db
      .prepare('UPDATE categories SET name = ?, urdu = ?, image = ?, sort = ? WHERE id = ?')
      .run(c.name, c.urdu, c.image, c.sort, idParam(params));
    if (!changes) throw new HttpError(404, 'Category not found.');
    return { ok: true };
  });

  admin('DELETE', '/api/admin/categories/:id', ({ params }) => {
    const id = idParam(params);
    if (db.prepare('SELECT 1 FROM products WHERE category_id = ?').get(id)) {
      throw new HttpError(409, 'Move or delete the products in this category first.');
    }
    db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    return { ok: true };
  });

  admin('GET', '/api/admin/reviews', () => allReviews());

  admin('PATCH', '/api/admin/reviews/:id', ({ params, body }) => setReviewStatus(params.id, body.status));

  admin('GET', '/api/admin/prescriptions', () =>
    db.prepare(`SELECT * FROM prescriptions ORDER BY status = 'new' DESC, id DESC LIMIT 200`).all()
  );

  admin('PATCH', '/api/admin/prescriptions/:id', ({ params, body }) => {
    const status = body.status === 'handled' ? 'handled' : 'new';
    db.prepare('UPDATE prescriptions SET status = ? WHERE id = ?').run(status, idParam(params));
    return { ok: true };
  });

  admin('GET', '/api/admin/files/:name', ({ res, params }) => {
    if (!/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(params.name) || !sendImage(res, params.name, 'rx', 'private, no-store')) {
      throw new HttpError(404, 'File not found.');
    }
  });

  admin('GET', '/api/admin/settings', () => getStoreSettings());

  admin('PUT', '/api/admin/settings', ({ body }) => {
    const next = settingsFrom(body);
    transaction(() => {
      for (const key of Object.keys(DEFAULT_SETTINGS)) setSetting(key, next[key]);
    });
    return next;
  });

  admin('POST', '/api/admin/password', ({ req, res, body, ip }) => {
    if (!auth.allow(`password:${ip}`, 8, 15 * 60 * 1000)) throw new HttpError(429, 'Too many tries. Wait 15 minutes.');
    if (!auth.checkPassword(body.current)) throw new HttpError(400, 'Your current password is not correct.');
    auth.changePassword(text(body.next, 'a new password', { min: 8, max: 100 }));
    auth.startSession(req, res);
    return { ok: true };
  });
};
