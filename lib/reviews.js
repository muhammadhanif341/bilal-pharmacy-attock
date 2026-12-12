'use strict';
// Reviews from customers who received the product. Staff approve each one before it is shown.
const { db, transaction } = require('./db');
const { HttpError, text, integer, mobile } = require('./http');

/** Titles and first names that are rarely used on their own. */
const PREFIX = /^(muhammad|mohammad|mohammed|mohd|m\.?|syed|syeda|mian|malik|chaudhry|ch\.?|sheikh|raja|sardar|hafiz|dr\.?)$/i;

/** "Ahmed Raza Khan" becomes "Ahmed K.": enough to feel real, not enough to find the person. */
function publicName(full) {
  const words = String(full).trim().split(/\s+/);
  const keep = words.length > 1 && PREFIX.test(words[0]) ? 2 : 1;
  const last = words.length > keep ? ` ${[...words.at(-1)][0].toUpperCase()}.` : '';
  return words.slice(0, keep).join(' ') + last;
}

/** What the product page shows: the score, how the stars are spread, and the newest reviews. */
function reviewsFor(productId) {
  const rows = db
    .prepare(`SELECT rating, COUNT(*) AS n FROM reviews WHERE product_id = ? AND status = 'published' GROUP BY rating`)
    .all(productId);
  const stars = [5, 4, 3, 2, 1].map((rating) => rows.find((row) => row.rating === rating)?.n || 0);
  const count = stars.reduce((sum, n) => sum + n, 0);
  const total = rows.reduce((sum, row) => sum + row.rating * row.n, 0);
  const list = db
    .prepare(
      `SELECT id, name, area, rating, body AS text, created_at FROM reviews
       WHERE product_id = ? AND status = 'published' ORDER BY id DESC LIMIT 12`
    )
    .all(productId);
  return { count, average: count ? Math.round((total / count) * 10) / 10 : 0, stars, list };
}

/** Saves a review after checking that this person ordered the product and has received it. */
function addReview(slug, body) {
  const product = db.prepare('SELECT id, created_at FROM products WHERE slug = ? AND active = 1').get(slug);
  if (!product) throw new HttpError(404, 'This product is not available.');
  const code = text(body.code, 'your order number', { min: 4, max: 20 }).toUpperCase();
  const phone = mobile(body.phone);
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, 'Choose a star rating from 1 to 5.');
  const comment = text(body.text, 'your review', { min: 10, max: 600 });

  return transaction(() => {
    const order = db.prepare('SELECT id, name, area, status, created_at FROM orders WHERE code = ? AND phone = ?').get(code, phone);
    if (!order) throw new HttpError(404, 'No order matches that number and phone. Check both and try again.');
    const bought = db.prepare('SELECT 1 FROM order_items WHERE order_id = ? AND product_id = ?').get(order.id, product.id);
    // A product added after the order only shares an old id with what was bought
    if (!bought || order.created_at < product.created_at) throw new HttpError(409, 'This product is not in that order.');
    if (order.status !== 'delivered') throw new HttpError(409, 'You can review this after your order is delivered.');
    if (db.prepare('SELECT 1 FROM reviews WHERE product_id = ? AND phone = ?').get(product.id, phone)) {
      throw new HttpError(409, 'You have already reviewed this product. Thank you.');
    }
    db.prepare('INSERT INTO reviews (product_id, order_id, phone, name, area, rating, body) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      product.id, order.id, phone, publicName(order.name), order.area, rating, comment
    );
    return { ok: true };
  });
}

/** Everything for the admin panel, with the ones waiting for approval first. */
function allReviews() {
  return db
    .prepare(
      `SELECT r.id, r.name, r.area, r.rating, r.body AS text, r.status, r.created_at, r.order_id,
              o.code, p.name AS product, p.slug
       FROM reviews r JOIN orders o ON o.id = r.order_id JOIN products p ON p.id = r.product_id
       ORDER BY r.status = 'new' DESC, r.id DESC LIMIT 200`
    )
    .all();
}

function setReviewStatus(id, status) {
  if (!['published', 'hidden'].includes(status)) throw new HttpError(400, 'Choose to show or hide the review.');
  const { changes } = db.prepare('UPDATE reviews SET status = ? WHERE id = ?').run(status, integer(id, 'the id', { min: 1, max: Number.MAX_SAFE_INTEGER }));
  if (!changes) throw new HttpError(404, 'Review not found.');
  return { ok: true };
}

module.exports = { publicName, reviewsFor, addReview, allReviews, setReviewStatus };
