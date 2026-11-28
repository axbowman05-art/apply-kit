// Audit follow-up (Codex pass 2): a job that joins a running batch keeps the mode it was asked for.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createEngine } = require('../src/fill/engine');
const { createStore } = require('../src/core/store');
const { sampleProfile } = require('./helpers/sample-profile');

test('a watch-mode job that joins a background batch runs in watch mode (window shown)', async () => {
  const store = createStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ak mode ')));
  store.write('profile', sampleProfile());
  store.write('jobs', { jobs: ['a', 'b'].map(id => ({ id, ats: 'greenhouse', company: id, title: 't', status: 'new', needs: [], reused: [], history: [] })), accounts: [] });
  const shown = [];
  const launch = async () => ({ newPage: async () => ({ close: async () => {}, isClosed: () => false }), show: async p => shown.push(p) });
  let engine;
  const fill = async (p, j) => { if (j.id === 'a') engine.run(['b'], { mode: 'watch' }); return { status: 'ready', needs: [], reused: [], filled: [] }; };
  engine = createEngine({ store, adapters: { greenhouse: { fill } }, launch, ctxFor: () => ({}), watch: () => new Promise(() => {}) });
  await engine.run(['a'], { mode: 'background' });
  assert.strictEqual(store.read('jobs').jobs.find(j => j.id === 'b').status, 'ready');
  assert.strictEqual(shown.length, 1); // b's watch tab revealed the minimized browser; a's background tab did not
});
