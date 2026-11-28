// New Setup fields (2026-11-25): personal email, US citizenship status, second major.
const test = require('node:test');
const assert = require('node:assert');
const { resolve } = require('../../src/core/answers');
const { defaultProfile } = require('../../src/core/profile');
const { sampleProfile } = require('../helpers/sample-profile');

const ask = (q, meta, p) => resolve(q, { required: true, ...meta }, p, {}).answer;
const yn = { kind: 'radio', options: ['Yes', 'No'] };
const CITIZEN_Q = 'Are you a US Citizen, National, Lawful Permanent Resident (i.e. green card holder), Refugee, or Asylee? *';
const OPT_Q = 'If your current employment eligibility is based on F-1 student visa optional practical training (OPT) or another temporary status, please indicate*';

test('new profiles have the three fields, empty', () => {
  const p = defaultProfile();
  assert.strictEqual(p.person.personalEmail, '');
  assert.strictEqual(p.education[0].major2, '');
  assert.strictEqual(p.answers.citizenship, '');
});

test('citizenship: citizen and green card answer the combined question; unset or other asks', () => {
  const p = sampleProfile();
  for (const [c, want] of [['citizen', 'Yes'], ['permanent_resident', 'Yes'], ['other', null], ['', null], [undefined, null]]) {
    p.answers.citizenship = c;
    assert.strictEqual(ask(CITIZEN_Q, yn, p), want, String(c));
  }
});

test('citizenship: "Are you a U.S. citizen?" is No for a permanent resident', () => {
  const p = sampleProfile();
  p.answers.citizenship = 'citizen';
  assert.strictEqual(ask('Are you a U.S. citizen?', yn, p), 'Yes');
  p.answers.citizenship = 'permanent_resident';
  assert.strictEqual(ask('Are you a U.S. citizen?', yn, p), 'No');
});

test('student-visa questions: Not Applicable for citizens, asked otherwise', () => {
  const p = sampleProfile();
  const opts = { kind: 'radio', options: ['Yes', 'No', 'Not Applicable'] };
  p.answers.citizenship = 'citizen';
  assert.strictEqual(ask(OPT_Q, opts, p), 'Not Applicable');
  assert.strictEqual(ask(OPT_Q, yn, p), null); // no "doesn't apply" option: ask
  p.answers.citizenship = 'other';
  assert.strictEqual(ask(OPT_Q, opts, p), null);
});

test('"opt in" questions are not treated as student-visa questions', () => {
  const p = sampleProfile(); p.answers.citizenship = 'citizen';
  const r = resolve('Would you like to opt in to text message updates?', { kind: 'radio', options: ['Yes', 'No', 'Not Applicable'], required: true }, p, {});
  assert.notStrictEqual(r.answer, 'Not Applicable');
});

test('personal email: the non-school address, or the main one if it is not .edu', () => {
  const p = sampleProfile();
  const q = 'What is your permanent e-mail address? Please list a non-school (.edu) e-mail address. *';
  p.person.email = 'me@school.edu'; p.person.personalEmail = '';
  assert.strictEqual(ask(q, { kind: 'text', textarea: true }, p), null);
  p.person.personalEmail = 'me@gmail.com';
  assert.strictEqual(ask(q, { kind: 'text', textarea: true }, p), 'me@gmail.com');
  p.person.email = 'me@outlook.com'; p.person.personalEmail = '';
  assert.strictEqual(ask('Personal email address', { kind: 'text' }, p), 'me@outlook.com');
});

test('second major: "Major(s)" lists both; "Major" is the first', () => {
  const p = sampleProfile();
  p.education[0].major = 'Accounting'; p.education[0].major2 = 'Finance';
  assert.strictEqual(ask('Major(s): *', { kind: 'text' }, p), 'Accounting, Finance');
  assert.strictEqual(ask('Major', { kind: 'text' }, p), 'Accounting');
  p.education[0].major2 = '';
  assert.strictEqual(ask('Major(s): *', { kind: 'text' }, p), 'Accounting');
});
