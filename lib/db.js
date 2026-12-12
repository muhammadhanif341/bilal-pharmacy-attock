'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openRemote } = require('./remote');

const ROOT = path.join(__dirname, '..');
// With an online database (Turso) everything is kept there instead of in files.
const REMOTE = Boolean(process.env.TURSO_DATABASE_URL);
// Vercel has no disk that lasts. Without an online database the shop there only shows its
// products and keeps no orders; customers order on WhatsApp. SHOWCASE=1 does the same anywhere.
const SHOWCASE = !REMOTE && Boolean(process.env.VERCEL || process.env.SHOWCASE);
const TEMPORARY = SHOWCASE || Boolean(process.env.VERCEL);
const DATA_DIR = process.env.DATA_DIR || (TEMPORARY ? path.join(os.tmpdir(), 'bilal-pharmacy') : path.join(ROOT, 'data'));
const PRODUCT_UPLOADS = path.join(DATA_DIR, 'uploads', 'products');
const RX_UPLOADS = path.join(DATA_DIR, 'uploads', 'prescriptions');

for (const dir of [PRODUCT_UPLOADS, RX_UPLOADS]) fs.mkdirSync(dir, { recursive: true });

const db = REMOTE
  ? openRemote(process.env.TURSO_DATABASE_URL, process.env.TURSO_AUTH_TOKEN || '')
  : new DatabaseSync(path.join(DATA_DIR, 'store.db'));

if (!REMOTE) db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

// Online only: uploaded photos live in the database
const FILES = 'CREATE TABLE IF NOT EXISTS files (name TEXT PRIMARY KEY, kind TEXT NOT NULL, data BLOB NOT NULL);';

db.exec(`

  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    urdu TEXT NOT NULL DEFAULT '',
    image TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    category_id INTEGER NOT NULL REFERENCES categories(id),
    unit TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    price INTEGER NOT NULL,
    old_price INTEGER NOT NULL DEFAULT 0,
    stock INTEGER NOT NULL DEFAULT 0,
    image TEXT NOT NULL DEFAULT '',
    rx INTEGER NOT NULL DEFAULT 0,
    featured INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    sample_price INTEGER NOT NULL DEFAULT 0,
    sample_image INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    photos TEXT NOT NULL DEFAULT '[]'
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    area TEXT NOT NULL,
    address TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    payment TEXT NOT NULL,
    subtotal INTEGER NOT NULL,
    delivery_fee INTEGER NOT NULL,
    total INTEGER NOT NULL,
    needs_rx INTEGER NOT NULL DEFAULT 0,
    rx_file TEXT NOT NULL DEFAULT '',
    rx_checked INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id INTEGER,
    name TEXT NOT NULL,
    price INTEGER NOT NULL,
    qty INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS prescriptions (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    file TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- One review per product from each phone number. Only buyers can write one, and staff approve it.
  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    phone TEXT NOT NULL,
    name TEXT NOT NULL,
    area TEXT NOT NULL DEFAULT '',
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (product_id, phone)
  );

  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
` + (REMOTE ? FILES : ''));

// Columns added after the first version. Existing shop data is kept.
if (!REMOTE && !db.prepare('PRAGMA table_info(products)').all().some((column) => column.name === 'photos')) {
  db.exec(`ALTER TABLE products ADD COLUMN photos TEXT NOT NULL DEFAULT '[]'`);
}

/** Settings the shop owner can edit. All of them are shown to customers. */
const DEFAULT_SETTINGS = {
  store_name: 'Bilal Pharmacy',
  tagline: 'Where Health Meets Care',
  phone: '0315-3333040',
  whatsapp: '923153333040',
  address: 'Manzoor Plaza, Burq Road, next to UBL Bank, Attock 43600',
  hours: 'Open daily from 8:45 AM',
  announcement: 'Home delivery available in Attock. Order online or on WhatsApp.',
  delivery_areas: [
    { name: 'Attock City', fee: 150 },
    { name: 'Attock Cantt', fee: 200 },
    { name: 'Nearby villages', fee: 300 },
  ],
  free_delivery_over: 3000,
  bank_details: '',
  instagram: 'https://www.instagram.com/bilalpharmacyatk/',
};

function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : DEFAULT_SETTINGS[key];
}

function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, JSON.stringify(value));
}

function getStoreSettings() {
  const saved = new Map(db.prepare('SELECT key, value FROM settings').all().map((row) => [row.key, row.value]));
  return Object.fromEntries(
    Object.entries(DEFAULT_SETTINGS).map(([key, value]) => [key, saved.has(key) ? JSON.parse(saved.get(key)) : value])
  );
}

function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // The first error is the one worth reporting
    }
    throw err;
  }
}

/** Runs a list of [sql, args] together: all of them or none. */
function writeAll(statements) {
  // Online this is one trip, however long the list is
  if (REMOTE) return db.batch(statements);
  transaction(() => {
    for (const [sql, args] of statements) db.prepare(sql).run(...args);
  });
}

function slugify(text) {
  return (
    String(text)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'item'
  );
}

/** Returns a slug that is not yet used in the table. */
function uniqueSlug(table, text, ignoreId = 0) {
  if (!['products', 'categories'].includes(table)) throw new Error('unknown table');
  const base = slugify(text);
  const taken = db.prepare(`SELECT 1 FROM ${table} WHERE slug = ? AND id != ?`);
  let slug = base;
  for (let n = 2; taken.get(slug, ignoreId); n++) slug = `${base}-${n}`;
  return slug;
}

module.exports = {
  db,
  ROOT,
  DATA_DIR,
  REMOTE,
  SHOWCASE,
  PRODUCT_UPLOADS,
  RX_UPLOADS,
  DEFAULT_SETTINGS,
  getSetting,
  setSetting,
  getStoreSettings,
  transaction,
  writeAll,
  slugify,
  uniqueSlug,
};
