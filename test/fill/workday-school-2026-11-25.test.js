// Workday school search (2026-11-25): Workday lists "Penn State Erie, The Behrend College",
// the resume says "The Pennsylvania State University - The Behrend College".
const test = require('node:test');
const assert = require('node:assert');
const { schoolNames, schoolMatchAny } = require('../../src/fill/adapters/workday/experience');

const official = { school: 'The Pennsylvania State University - The Behrend College' };
const workdayList = ['Penn State Erie, The Behrend College', 'Penn State Altoona', 'Pennsylvania State University'];

test('the campus part of an official name finds the campus, never the main university', () => {
  const n = schoolNames(official);
  assert.deepStrictEqual(n.match, ['The Pennsylvania State University - The Behrend College', 'Behrend College']);
  assert.ok(n.search.includes('Pennsylvania State University')); // searched, but never used to pick
  assert.strictEqual(schoolMatchAny(workdayList, n.match), 'Penn State Erie, The Behrend College');
  assert.strictEqual(schoolMatchAny(['Penn State Altoona', 'Pennsylvania State University'], n.match), null);
});

test('the user\'s other names for the school are searched and matched', () => {
  const n = schoolNames({ ...official, otherNames: 'Penn State Behrend, Penn State Erie' });
  assert.ok(n.search.includes('Penn State Behrend'));
  assert.strictEqual(schoolMatchAny(['Penn State Erie, The Behrend College', 'Penn State Altoona'], n.match), 'Penn State Erie, The Behrend College');
});

test('a plain school name still matches exactly and ambiguous names match nothing', () => {
  assert.strictEqual(schoolMatchAny(['Ohio State University', 'Kent State University'], schoolNames({ school: 'Ohio State University' }).match), 'Ohio State University');
  assert.strictEqual(schoolMatchAny(['Penn State Erie, The Behrend College', 'Penn State Behrend Online'], schoolNames({ school: 'x', otherNames: 'Penn State Behrend' }).match), null);
  assert.deepStrictEqual(schoolNames({}).search, []);
});
