// Edge cases from the Codex review of the 2026-11-27 audit fixes.
const test = require('node:test');
const assert = require('node:assert');
const { resolve } = require('../../src/core/answers');
const { handshakeAuthAnswer } = require('../../src/fill/adapters/handshake');
const { sampleProfile } = require('../helpers/sample-profile');

const ask = (q, meta, p = sampleProfile()) => resolve(q, { required: true, ...meta }, p, {}).answer;
const yn = { kind: 'radio', options: ['Yes', 'No'] };
const a = { workAuthorized: true, needsSponsorship: false };

test('age: questions that mention "under 18" but are not about the applicant are not answered from age', () => {
  assert.notStrictEqual(ask('Have you supervised employees under 18?', yn), 'No');
  assert.notStrictEqual(ask('Are you not under 18?', yn), 'No');
  assert.notStrictEqual(ask('Are you at least 18 months away from graduation?', yn), 'Yes');
});

test('Handshake: willingness to work without sponsorship is not a Setup answer', () => {
  assert.strictEqual(handshakeAuthAnswer('Are you willing to work without sponsorship?', a), null);
  assert.strictEqual(handshakeAuthAnswer('Can you start without sponsorship paperwork?', a), null);
});

test('Handshake: "visa sponsorship" uses the sponsorship answer; visa type still asks', () => {
  assert.strictEqual(handshakeAuthAnswer('Will you now or in the future require visa sponsorship?', a), false);
  assert.strictEqual(handshakeAuthAnswer('What is your current visa status?', a), null);
});
