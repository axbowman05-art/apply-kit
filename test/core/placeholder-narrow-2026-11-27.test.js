// The placeholder filter only removes exact placeholder wording (Codex review 2026-11-27).
const test = require('node:test');
const assert = require('node:assert');
const { resolve, saveAnswer } = require('../../src/core/answers');
const { sampleProfile } = require('../helpers/sample-profile');

test('real choices like "Choose" or "--Other--" stay; "-- Select --" and "Select..." go', () => {
  const r = resolve('Which shift do you want?', { kind: 'dropdown', required: true, options: ['-- Select --', 'Select...', 'Choose', '--Other--', 'Day'] }, sampleProfile(), {});
  assert.deepStrictEqual(r.need.options, ['Choose', '--Other--', 'Day']);
});

test('a typed answer that happens to read "Select One" is saved as written', () => {
  const s = saveAnswer({}, 'Favorite product line', { kind: 'text', value: 'Select One' });
  assert.strictEqual(Object.values(s)[0].value, 'Select One');
});
