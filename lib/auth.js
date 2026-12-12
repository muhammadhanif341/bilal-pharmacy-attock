'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { db, DATA_DIR, getSetting, setSetting } = require('./db');

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const COOKIE = 'bp_admin';

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}

function checkPassword(password) {
  const stored = getSetting('admin_password_hash');
  if (!stored || typeof password !== 'string' || password.length > 200) return false;
  const [salt, hash] = stored.split(':');
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(salt, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

function changePassword(password) {
  setSetting('admin_password_hash', hashPassword(password));
  db.prepare('DELETE FROM sessions').run();
  fs.rmSync(path.join(DATA_DIR, 'ADMIN-LOGIN.txt'), { force: true });
}

/** On first run, creates the admin password and writes it to data/ADMIN-LOGIN.txt. */
function ensureAdminPassword() {
  if (getSetting('admin_password_hash')) return;
  const fromEnv = process.env.ADMIN_PASSWORD;
  const password = fromEnv || crypto.randomBytes(9).toString('base64url');
  setSetting('admin_password_hash', hashPassword(password));
  if (!fromEnv) {
    fs.writeFileSync(
      path.join(DATA_DIR, 'ADMIN-LOGIN.txt'),
      `Bilal Pharmacy admin panel\nOpen: /admin\nPassword: ${password}\n\nChange it in Admin > Settings. This file is deleted when you do.\n`
    );
  }
}

const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');

function tokenFrom(req) {
  const match = new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]+)`).exec(req.headers.cookie || '');
  return match ? match[1] : null;
}

function cookie(req, value, maxAgeSeconds) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`;
}

function startSession(req, res) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)').run(digest(token), Date.now() + SESSION_MS);
  res.setHeader('Set-Cookie', cookie(req, token, SESSION_MS / 1000));
}

function endSession(req, res) {
  const token = tokenFrom(req);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(digest(token));
  res.setHeader('Set-Cookie', cookie(req, '', 0));
}

function isSignedIn(req) {
  const token = tokenFrom(req);
  if (!token) return false;
  return Boolean(db.prepare('SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > ?').get(digest(token), Date.now()));
}

const hits = new Map();

/** Allows `max` calls per key in each time window. */
function allow(key, max, windowMs) {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return false;
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return true;
}

module.exports = { checkPassword, changePassword, ensureAdminPassword, startSession, endSession, isSignedIn, allow };
