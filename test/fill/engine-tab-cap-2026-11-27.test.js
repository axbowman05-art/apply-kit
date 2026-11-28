// A friend clicked "Select all" + Fill: every ready tab stayed open and the computer ran out of memory (2026-11-27).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createEngine, MAX_OPEN_TABS } = require('../../src/fill/engine');
const { createStore } = require('../../src/core/store');
const { sampleProfile } = require('../helpers/sample-profile');

function setup(n, outcome = { status: 'ready', needs: [], reused: [], filled: [] }, maxOpen) {
  const ids = Array.from({ length: n }, (_, i) => 'j' + i);
  const store = createStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ak cap ')));
  store.write('profile', sampleProfile());
  store.write('jobs', { jobs: ids.map(id => ({ id, ats: 'greenhouse', company: id, title: 't', status: 'new', needs: [], reused: [], history: [] })), accounts: [] });
  const events = [];
  const pages = [];
  const launch = async () => ({ newPage: async () => { const p = { closed: false, isClosed: () => p.closed, close: async () => { p.closed = true; }, bringToFront: async () => {} }; pages.push(p); return p; }, close: async () => {} });
  const engine = createEngine({ store, adapters: { greenhouse: { fill: async () => ({ ...outcome }) } }, launch, emit: (type, data) => events.push({ type, data }), watch: () => new Promise(() => {}), ...(maxOpen ? { maxOpen } : {}) });
  const status = id => store.read('jobs').jobs.find(j => j.id === id).status;
  return { engine, ids, events, pages, status };
}

test('the default cap is a small number', () => {
  assert.ok(MAX_OPEN_TABS >= 3 && MAX_OPEN_TABS <= 8, String(MAX_OPEN_TABS));
});

test('a big batch stops opening tabs at the cap; the rest stay queued', async () => {
  const { engine, ids, events, pages, status } = setup(20, undefined, 5);
  await engine.run(ids);
  assert.strictEqual(pages.length, 5);
  assert.deepStrictEqual(ids.slice(0, 5).map(status), Array(5).fill('ready'));
  assert.deepStrictEqual(ids.slice(5).map(status), Array(15).fill('queued'));
  const full = events.find(e => e.type === 'tabs-full');
  assert.ok(full, 'emits tabs-full');
  assert.strictEqual(full.data.max, 5);
  assert.strictEqual(engine.running, false);
  assert.deepStrictEqual(engine.limit(), { open: 5, max: 5, full: true });
});

test('jobs whose tabs close (errors, closed postings) do not count toward the cap', async () => {
  const { engine, ids, pages, status } = setup(8, { status: 'closed', needs: [], reused: [], filled: [] }, 3);
  await engine.run(ids);
  assert.strictEqual(pages.length, 8);
  assert.ok(ids.every(id => status(id) === 'closed'));
});

test('after tabs are submitted or closed, Fill continues with the queued ones', async () => {
  const { engine, ids, pages, status } = setup(6, undefined, 3);
  await engine.run(ids);
  assert.strictEqual(pages.length, 3);
  engine.markApplied('j0');           // submitted
  await pages[1].close();             // closed by hand
  await engine.run(ids.filter(id => status(id) === 'queued'));
  assert.strictEqual(pages.length, 5);
  assert.strictEqual(status('j3'), 'ready');
  assert.strictEqual(status('j4'), 'ready');
  assert.strictEqual(status('j5'), 'queued');
});
