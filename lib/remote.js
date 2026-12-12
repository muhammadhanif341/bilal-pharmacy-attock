'use strict';
// A Turso (libSQL) database over HTTPS, used with the same calls as node:sqlite.
// The store's code expects answers straight back, so each request is made on a second
// thread while this one waits. Nothing to install: it is all part of Node.
const { Worker, MessageChannel, receiveMessageOnPort } = require('node:worker_threads');

const SENDER = `
  const { parentPort } = require('node:worker_threads');
  parentPort.on('message', async ({ url, token, body, port, done }) => {
    let reply;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(12000),
      });
      reply = { status: res.status, text: await res.text() };
    } catch (err) {
      reply = { failed: String((err.cause && err.cause.message) || err.message) };
    }
    port.postMessage(reply);
    Atomics.store(done, 0, 1);
    Atomics.notify(done, 0);
  });
`;

// Without this a new connection may not enforce the links between tables
const FOREIGN_KEYS = { type: 'execute', stmt: { sql: 'PRAGMA foreign_keys = ON' } };
const CLOSE = { type: 'close' };

function encode(value) {
  if (value === null || value === undefined) return { type: 'null' };
  if (value instanceof Uint8Array) return { type: 'blob', base64: Buffer.from(value).toString('base64') };
  if (typeof value === 'bigint' || Number.isInteger(value)) return { type: 'integer', value: String(value) };
  if (typeof value === 'number') return { type: 'float', value };
  return { type: 'text', value: String(value) };
}

function decode(cell) {
  if (cell.type === 'null') return null;
  if (cell.type === 'integer') return Number(cell.value);
  if (cell.type === 'blob') return Buffer.from(cell.base64, 'base64');
  return cell.value;
}

/** Turso gives a libsql:// address; its database answers the same name over HTTPS. */
const endpointFor = (address) => address.replace(/^libsql:/, 'https:').replace(/\/+$/, '') + '/v2/pipeline';

function openRemote(address, token) {
  const endpoint = endpointFor(address);
  let worker;
  let open = null; // the connection held while a transaction is running

  function post(url, payload) {
    if (!worker) {
      worker = new Worker(SENDER, { eval: true });
      worker.unref();
    }
    const done = new Int32Array(new SharedArrayBuffer(4));
    const { port1, port2 } = new MessageChannel();
    worker.postMessage({ url, token, body: JSON.stringify(payload), port: port2, done }, [port2]);
    Atomics.wait(done, 0, 0, 15_000);
    const reply = receiveMessageOnPort(port1)?.message;
    port1.close();
    if (!reply) throw new Error('The database did not answer in time.');
    if (reply.failed) throw new Error(`The database could not be reached: ${reply.failed}`);
    if (reply.status !== 200) throw new Error(`The database refused the request (${reply.status}): ${reply.text.slice(0, 200)}`);
    return JSON.parse(reply.text);
  }

  /** Sends requests on one connection. `keep` holds it open for the rest of a transaction. */
  function run(requests, keep) {
    // Never carry on outside a transaction whose connection is gone
    if (open?.lost) throw new Error('The database connection was lost. Try again.');
    const baton = open?.baton ?? null;
    const first = baton ? 0 : 1;
    let data;
    try {
      data = post(open?.url || endpoint, {
        baton,
        requests: [...(baton ? [] : [FOREIGN_KEYS]), ...requests, ...(keep ? [] : [CLOSE])],
      });
    } catch (err) {
      if (open) open.lost = true;
      throw err;
    }
    if (open && keep) {
      open.baton = data.baton;
      if (data.base_url) open.url = data.base_url.replace(/\/+$/, '') + '/v2/pipeline';
      if (!data.baton) open.lost = true;
    }
    const results = data.results.slice(first, first + requests.length);
    const failed = results.find((result) => result.type === 'error');
    if (failed) throw new Error(failed.error.message);
    return results.map((result) => result.response);
  }

  const statement = (sql, args = []) => ({ sql, args: args.map(encode) });

  return {
    prepare(sql) {
      const execute = (args) => run([{ type: 'execute', stmt: statement(sql, args) }], Boolean(open))[0].result;
      const all = (...args) => {
        const { cols, rows } = execute(args);
        return rows.map((row) => Object.fromEntries(cols.map((col, i) => [col.name, decode(row[i])])));
      };
      return {
        all,
        get: (...args) => all(...args)[0],
        run: (...args) => {
          const result = execute(args);
          return { changes: result.affected_row_count, lastInsertRowid: Number(result.last_insert_rowid ?? 0) };
        },
      };
    },

    exec(sql) {
      const word = sql.trim().split(/\s+/)[0].toUpperCase();
      if (word === 'BEGIN') {
        open = { baton: null, url: null, lost: false };
        try {
          run([{ type: 'execute', stmt: statement(sql) }], true);
        } catch (err) {
          open = null;
          throw err;
        }
      } else if (word === 'COMMIT' || word === 'ROLLBACK') {
        try {
          run([{ type: 'execute', stmt: statement(sql) }], false);
        } finally {
          open = null;
        }
      } else {
        run([{ type: 'sequence', sql }], Boolean(open));
      }
    },

    /** Runs a list of [sql, args] in one trip: all of them or none. */
    batch(statements) {
      const ok = (step) => ({ type: 'ok', step });
      const steps = [{ stmt: statement('BEGIN IMMEDIATE') }];
      for (const [sql, args] of statements) steps.push({ stmt: statement(sql, args), condition: ok(steps.length - 1) });
      const commit = steps.length;
      steps.push({ stmt: statement('COMMIT'), condition: ok(commit - 1) });
      steps.push({ stmt: statement('ROLLBACK'), condition: { type: 'not', cond: ok(commit) } });
      const [{ result }] = run([{ type: 'batch', batch: { steps } }], false);
      const error = result.step_errors.find(Boolean);
      if (error) throw new Error(error.message);
    },

    close() {
      worker?.terminate();
      worker = null;
    },
  };
}

module.exports = { openRemote, endpointFor, encode, decode };
