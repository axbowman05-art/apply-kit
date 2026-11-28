// Fixes from the pre-ship audit (Codex + Claude, 2026-11-27).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolve } = require('../../src/core/answers');
const { createStore } = require('../../src/core/store');
const { handshakeAuthAnswer } = require('../../src/fill/adapters/handshake');
const { sampleProfile } = require('../helpers/sample-profile');

const ask = (q, meta, p = sampleProfile()) => resolve(q, { required: true, ...meta }, p, {}).answer;
const yn = { kind: 'radio', options: ['Yes', 'No'] };

test('Handshake: "authorized to work without sponsorship" is Yes for an authorized student who needs none', () => {
  const a = { workAuthorized: true, needsSponsorship: false };
  assert.strictEqual(handshakeAuthAnswer('Are you authorized to work in the US without sponsorship?', a), true);
  assert.strictEqual(handshakeAuthAnswer('Will you now or in the future require sponsorship?', a), false);
  assert.strictEqual(handshakeAuthAnswer('Are you legally authorized to work in the United States?', a), true);
});

test('Handshake: needing sponsorship makes "without sponsorship" No', () => {
  assert.strictEqual(handshakeAuthAnswer('Are you authorized to work without sponsorship?', { workAuthorized: true, needsSponsorship: true }), false);
});

test('Handshake: negated, visa or unknown questions are left to the user (no submit)', () => {
  const a = { workAuthorized: true, needsSponsorship: false };
  assert.strictEqual(handshakeAuthAnswer('Do you NOT require sponsorship?', a), null);
  assert.strictEqual(handshakeAuthAnswer('What visa do you hold?', a), null);
  assert.strictEqual(handshakeAuthAnswer('Are you willing to relocate?', a), null);
  assert.strictEqual(handshakeAuthAnswer('Will you require sponsorship?', { workAuthorized: true, needsSponsorship: null }), null);
});

test('"Are you under 18?" gets the opposite of the over-18 answer', () => {
  assert.strictEqual(ask('Are you under 18 years of age?', yn), 'No');
  const p = sampleProfile(); p.answers.over18 = false;
  assert.strictEqual(ask('Are you under the age of 18?', yn, p), 'Yes');
  assert.strictEqual(ask('Are you at least 18 years of age?', yn), 'Yes');
});

test('an academic "minor" question is not read as an age question', () => {
  assert.notStrictEqual(ask('Do you have a minor?', yn), 'No');
});

test('store: a missing file uses the default, other read errors are not treated as empty', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ak store '));
  const store = createStore(dir);
  assert.deepStrictEqual(store.read('profile', { fresh: true }), { fresh: true });
  fs.mkdirSync(path.join(dir, 'jobs.json')); // reading a folder fails with EISDIR, not ENOENT
  assert.throws(() => store.read('jobs', { jobs: [] }));
});
