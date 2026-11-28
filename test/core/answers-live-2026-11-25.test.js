// Questions from the live run on 2026-11-25 (National Life Group on Greenhouse, HCVT on Lever) that the
// profile already answers.
const test = require('node:test');
const assert = require('node:assert');
const { resolve } = require('../../src/core/answers');
const { sampleProfile } = require('../helpers/sample-profile');

const ask = (q, meta, p = sampleProfile()) => resolve(q, { required: true, ...meta }, p, {}).answer;
const yn = { kind: 'radio', options: ['Yes', 'No'] };

test('"lawful authorization to work" uses the work-authorization answer', () => {
  const p = sampleProfile(); p.answers.workAuthorized = true;
  assert.strictEqual(ask('Do you have lawful authorization to work in the U.S.?*', yn, p), 'Yes');
  p.answers.workAuthorized = false;
  assert.strictEqual(ask('Do you have lawful authorization to work in the U.S.?*', yn, p), 'No');
});

test('sponsorship questions still use the sponsorship answer', () => {
  const p = sampleProfile(); p.answers.workAuthorized = true; p.answers.needsSponsorship = false;
  assert.strictEqual(ask('Will you now or in the future require sponsorship for work authorization?', yn, p), 'No');
});

test('a GPA threshold question with Yes/No compares the GPA', () => {
  const p = sampleProfile(); p.education[0].gpa = '3.62';
  assert.strictEqual(ask('Is your overall GPA a 3.00 or above? *', yn, p), 'Yes');
  assert.strictEqual(ask('Is your overall GPA a 3.80 or above? *', yn, p), 'No');
  assert.strictEqual(ask('What is your GPA?', { kind: 'text' }, p), '3.62');
});

test('question-style name, address and major labels come from the profile', () => {
  const p = sampleProfile();
  assert.strictEqual(ask('What is your Legal First and Last Name? *', { kind: 'text' }, p), `${p.person.firstName} ${p.person.lastName}`);
  assert.strictEqual(ask('What is your permanent address? Please list your full address including apartment number, city, state, and zip code. *', { kind: 'text', textarea: true }, p),
    `${p.person.street}, ${p.person.city}, ${p.person.state} ${p.person.zip}`);
  p.education[0].major = 'Accounting ';
  assert.strictEqual(ask('Major(s): *', { kind: 'text' }, p), 'Accounting');
});

test('an address question is asked when the profile address is incomplete', () => {
  const p = sampleProfile(); p.person.zip = '';
  assert.strictEqual(ask('What is your permanent address? *', { kind: 'text', textarea: true }, p), null);
});
