'use strict';
// Uploaded photos: files on the shop computer, rows in the database when it is online,
// because an online host keeps no files.
const fs = require('node:fs');
const path = require('node:path');
const { db, REMOTE, PRODUCT_UPLOADS, RX_UPLOADS } = require('./db');
const { MIME, readImageData, saveImage, serveFile } = require('./http');

const DIRS = { product: PRODUCT_UPLOADS, rx: RX_UPLOADS };

/** Keeps a photo sent as a data URL and returns its new name. */
function keepImage(dataUrl, kind) {
  if (!REMOTE) return saveImage(dataUrl, DIRS[kind]);
  const { name, buf } = readImageData(dataUrl);
  db.prepare('INSERT INTO files (name, kind, data) VALUES (?, ?, ?)').run(name, kind, buf);
  return name;
}

/** Removes a photo whose order was not saved. Online, the cancelled transaction has done this. */
function dropImage(name, kind) {
  if (!REMOTE) fs.rmSync(path.join(DIRS[kind], name), { force: true });
}

/** Sends a kept photo. Returns false if there is none of that name and kind. */
function sendImage(res, name, kind, cacheControl) {
  if (!REMOTE) return serveFile(res, DIRS[kind], name, cacheControl);
  const row = db.prepare('SELECT data FROM files WHERE name = ? AND kind = ?').get(name, kind);
  if (!row) return false;
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(name).toLowerCase()] || 'application/octet-stream',
    'Content-Length': row.data.length,
    'Cache-Control': cacheControl,
  });
  res.end(row.data);
  return true;
}

module.exports = { keepImage, dropImage, sendImage };
