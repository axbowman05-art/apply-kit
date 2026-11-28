// "How did you hear about us?" with Setup left blank (owner's call, 2026-11-27): Handshake, then a job board,
// then any online source. Never a campus or career-fair option, even one that mentions a job board or online.
const test = require('node:test');
const assert = require('node:assert');
const { resolve } = require('../../src/core/answers');
const { sampleProfile } = require('../helpers/sample-profile');

const dd = options => ({ kind: 'dropdown', options, required: true });
const ask = (options, p = sampleProfile()) => resolve('How did you hear about us?', dd(options), p, {}).answer;

test('order: Handshake, then job board, then online', () => {
  assert.strictEqual(ask(['Company Website', 'Job Board', 'Handshake']), 'Handshake');
  assert.strictEqual(ask(['Company Website', 'Job Board', 'Referral']), 'Job Board');
  assert.strictEqual(ask(['Referral', 'Online Search']), 'Online Search');
});

test('campus and career-fair options are never guessed', () => {
  assert.strictEqual(ask(['Campus Job Board', 'Online Career Fair', 'Job Board']), 'Job Board');
  assert.strictEqual(ask(['University Career Center', 'Career Fair', 'Referral']), null);
  assert.strictEqual(ask(['Campus Job Board', 'Company Website']), 'Company Website');
});

test('a career fair the user chose in Setup is still used', () => {
  const p = sampleProfile(); p.answers.howHeard = 'Career fair';
  assert.strictEqual(ask(['Career Fair', 'Handshake'], p), 'Career Fair');
});
