// Dropdown placeholders ("Select One") are never answers (GlobalFoundries live run 2026-11-27).
const test = require('node:test');
const assert = require('node:assert');
const { saveAnswer } = require('../../src/core/answers');

test('a placeholder is never saved as an answer, and is dropped from saved options', () => {
  assert.deepStrictEqual(saveAnswer({}, 'Do you have relatives here?', { kind: 'dropdown', value: 'Select One', options: ['Select One', 'Yes', 'No'] }), {});
  const s = saveAnswer({}, 'Do you have relatives here?', { kind: 'dropdown', value: 'No', options: ['Select One', 'Yes', 'No'] });
  assert.deepStrictEqual(Object.values(s)[0].options, ['Yes', 'No']);
  assert.strictEqual(Object.values(s)[0].value, 'No');
});
