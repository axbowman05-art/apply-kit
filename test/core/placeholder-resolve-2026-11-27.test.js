// "Select One" never reaches a Needs-you question as a choice (GlobalFoundries live run 2026-11-27).
const test = require('node:test');
const assert = require('node:assert');
const { resolve } = require('../../src/core/answers');
const { sampleProfile } = require('../helpers/sample-profile');

test('placeholders are removed from the options a user is asked to pick from', () => {
  const r = resolve('Are you currently bound by any non-compete agreement?', { kind: 'dropdown', required: true, options: ['Select One', 'Yes', 'No'] }, sampleProfile(), {});
  assert.deepStrictEqual(r.need.options, ['Yes', 'No']);
});
