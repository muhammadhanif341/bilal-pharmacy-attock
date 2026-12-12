'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const MAX_BODY = 8 * 1024 * 1024;
const MAX_IMAGE = 5 * 1024 * 1024;

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'That upload is too large. Use a photo under 5 MB.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        const body = text ? JSON.parse(text) : {};
        if (!body || typeof body !== 'object') throw new Error();
        resolve(body);
      } catch {
        reject(new HttpError(400, 'The request could not be read.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

/** Serves a file from inside `baseDir`. Returns false if there is no such file. */
function serveFile(res, baseDir, relativePath, cacheControl = 'no-cache') {
  const full = path.resolve(baseDir, '.' + path.sep + relativePath);
  if (!full.startsWith(path.resolve(baseDir) + path.sep)) return false;
  let stat;
  try {
    stat = fs.statSync(full);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': cacheControl,
  });
  fs.createReadStream(full).pipe(res);
  return true;
}

function imageExtension(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 4).toString('hex') === '89504e47') return 'png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'webp';
  }
  return null;
}

/** Checks a photo sent as a base64 data URL and gives it a new name. */
function readImageData(dataUrl) {
  const match = typeof dataUrl === 'string' && /^data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) throw new HttpError(400, 'Choose a JPG, PNG or WebP photo.');
  const buf = Buffer.from(match[1], 'base64');
  if (buf.length > MAX_IMAGE) throw new HttpError(413, 'That photo is too large. Use one under 5 MB.');
  const ext = imageExtension(buf);
  if (!ext) throw new HttpError(400, 'Choose a JPG, PNG or WebP photo.');
  return { name: `${crypto.randomBytes(16).toString('hex')}.${ext}`, buf };
}

/** Saves a base64 data URL as an image file and returns the new file name. */
function saveImage(dataUrl, dir) {
  const { name, buf } = readImageData(dataUrl);
  fs.writeFileSync(path.join(dir, name), buf);
  return name;
}

/** Trims a text field and checks its length. */
function text(value, label, { min = 0, max = 200 } = {}) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (result.length < min) throw new HttpError(400, min > 1 ? `Enter ${label} (at least ${min} characters).` : `Enter ${label}.`);
  if (result.length > max) throw new HttpError(400, `Keep ${label} under ${max} characters.`);
  return result;
}

function integer(value, label, { min = 0, max = 10_000_000 } = {}) {
  const n = Number(value);
  if (value === '' || value === null || !Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, `Enter ${label} as a whole number from ${min} to ${max}.`);
  }
  return n;
}

/** Pakistani mobile numbers, returned as 03XXXXXXXXX. */
function mobile(value) {
  const digits = String(value || '').replace(/[\s\-()]/g, '');
  const match = /^(?:\+92|0092|92|0)(3\d{9})$/.exec(digits);
  if (!match) throw new HttpError(400, 'Enter a mobile number like 0315 1234567.');
  return '0' + match[1];
}

module.exports = { HttpError, MIME, readJson, sendJson, serveFile, readImageData, saveImage, text, integer, mobile };
