'use strict';
// A stand-in for Turso's SQL over HTTP (the /v2/pipeline protocol), backed by a local SQLite
// file. It runs on its own thread, because the store waits for each answer.
const http = require('node:http');
const { DatabaseSync } = require('node:sqlite');
const { parentPort, workerData } = require('node:worker_threads');

const { file, token } = workerData;
const streams = new Map();
let batons = 0;

const decode = (v) =>
  v.type === 'null' ? null : v.type === 'integer' ? Number(v.value) : v.type === 'blob' ? Buffer.from(v.base64, 'base64') : v.value;

function encode(v) {
  if (v === null) return { type: 'null' };
  if (v instanceof Uint8Array) return { type: 'blob', base64: Buffer.from(v).toString('base64') };
  if (typeof v === 'number') return Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v };
  return { type: 'text', value: v };
}

// Foreign keys start off, so the tests show that the store switches them on itself
function connect() {
  return new DatabaseSync(file, { enableForeignKeyConstraints: false, timeout: 2000 });
}

function execute(db, { sql, args = [] }) {
  const statement = db.prepare(sql);
  const values = args.map(decode);
  const cols = statement.columns().map((c) => ({ name: c.name, decltype: c.type }));
  if (cols.length) {
    const rows = statement.all(...values).map((row) => cols.map((c) => encode(row[c.name])));
    return { cols, rows, affected_row_count: 0, last_insert_rowid: null };
  }
  const { changes, lastInsertRowid } = statement.run(...values);
  return { cols, rows: [], affected_row_count: Number(changes), last_insert_rowid: String(lastInsertRowid) };
}

function batch(db, steps) {
  const results = [];
  const errors = [];
  const holds = (c) => (c.type === 'ok' ? Boolean(results[c.step]) : !holds(c.cond));
  for (const { condition, stmt } of steps) {
    let result = null;
    let error = null;
    if (!condition || holds(condition)) {
      try {
        result = execute(db, stmt);
      } catch (err) {
        error = { message: err.message };
      }
    }
    results.push(result);
    errors.push(error);
  }
  return { step_results: results, step_errors: errors };
}

function pipeline({ baton, requests }) {
  const db = baton ? streams.get(baton) : connect();
  if (!db) throw new Error('unknown baton');
  streams.delete(baton);
  let closed = false;
  const results = requests.map((request) => {
    try {
      let response = { type: request.type };
      if (request.type === 'execute') response.result = execute(db, request.stmt);
      else if (request.type === 'batch') response.result = batch(db, request.batch.steps);
      else if (request.type === 'sequence') db.exec(request.sql);
      else if (request.type === 'close') {
        db.close(); // an unfinished transaction is rolled back
        closed = true;
      } else throw new Error(`unknown request ${request.type}`);
      return { type: 'ok', response };
    } catch (err) {
      return { type: 'error', error: { message: err.message } };
    }
  });
  const next = closed ? null : `baton-${++batons}`;
  if (next) streams.set(next, db);
  return { baton: next, base_url: null, results };
}

const setup = connect();
setup.exec('PRAGMA journal_mode = WAL');
setup.close();

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    let status = 200;
    let reply;
    try {
      if (req.headers.authorization !== `Bearer ${token}`) {
        status = 401;
        reply = { error: 'bad token' };
      } else if (req.method !== 'POST' || req.url !== '/v2/pipeline') {
        status = 404;
        reply = { error: 'not found' };
      } else {
        reply = pipeline(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      }
    } catch (err) {
      status = 400;
      reply = { error: err.message };
    }
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(reply));
  });
});
server.listen(0, '127.0.0.1', () => parentPort.postMessage(server.address().port));
