// Codex review of the pings and Feedback tab (2026-11-27).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAttention } = require('../../src/main/attention');
const { createApi } = require('../../src/main/ipc');
const { createStore } = require('../../src/core/store');
const { sampleProfile } = require('../helpers/sample-profile');

const wait = ms => new Promise(r => setTimeout(r, ms));

test('a job submitted before the ping goes out is dropped from it', async () => {
  const notes = [];
  const a = createAttention({ delayMs: 30, isFocused: () => false, flash: () => {}, notify: n => notes.push(n) });
  a.onJob({ id: '1', company: 'Zoox', status: 'ready' });
  a.onJob({ id: '1', company: 'Zoox', status: 'applied' });
  await wait(80);
  assert.strictEqual(notes.length, 0);
});

test('a grouped ping has no single job to jump to, so its click opens Review', async () => {
  const notes = [];
  const a = createAttention({ delayMs: 30, isFocused: () => false, flash: () => {}, notify: n => notes.push(n) });
  a.onJob({ id: '1', company: 'Zoox', status: 'needs_you' });
  a.onJob({ id: '2', company: 'Neuralink', status: 'ready' });
  await wait(80);
  assert.strictEqual(notes[0].jobId, null);
  assert.strictEqual(notes[0].status, 'several');
});

const mk = shell => {
  const store = createStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ak fb2 ')));
  store.write('profile', sampleProfile());
  return createApi({ store, engine: { openTabs: () => [] }, feedback: { issuesUrl: 'https://github.com/o/r/issues/new', email: 'kit@example.com' }, app: { version: () => '0.1.0' }, shell });
};

test('a failed browser/email launch is reported as not opened', async () => {
  const a = mk({ openExternal: async () => { throw new Error('no handler'); } });
  assert.strictEqual(await a['feedback.open']('github', { text: 'x' }), false);
});

test('emoji and wide characters never split, and the encoded email link stays under 2,000 characters', async () => {
  const opened = [];
  const a = mk({ openExternal: async u => { opened.push(u); } });
  await a['feedback.open']('email', { text: '😀 é '.repeat(3000) });
  await a['feedback.open']('github', { text: '😀'.repeat(6000) });
  assert.ok(opened[0].length <= 1900, String(opened[0].length));
  assert.doesNotThrow(() => decodeURIComponent(opened[1]));
});
