// Codex review of the school matcher (2026-11-25).
const test = require('node:test');
const assert = require('node:assert');
const { schoolNames, schoolMatchAny } = require('../../src/fill/adapters/workday/experience');

test('a campus school never picks its parent university, even by close score', () => {
  const n = schoolNames({ school: 'University of North Carolina - Charlotte' });
  assert.strictEqual(n.parent, 'University of North Carolina');
  assert.strictEqual(schoolMatchAny(['University of North Carolina', 'Duke University'], n), null);
  assert.strictEqual(schoolMatchAny(['University of North Carolina', 'University of North Carolina at Charlotte'], n), 'University of North Carolina at Charlotte');
});

test('one-word school names are searched and matched exactly', () => {
  const n = schoolNames({ school: 'MIT' });
  assert.deepStrictEqual(n.search, ['MIT']);
  assert.strictEqual(schoolMatchAny(['MIT', 'Caltech'], n), 'MIT');
});

test('two option rows with the same label are ambiguous', () => {
  assert.strictEqual(schoolMatchAny(['Penn State Erie, The Behrend College', 'Penn State Erie, The Behrend College'], schoolNames({ school: 'x', otherNames: 'Penn State Behrend' })), null);
});
