// A friend typed "everything" meaning anywhere in the US and got almost no jobs (2026-11-27).
const test = require('node:test');
const assert = require('node:assert');
const { parseLocation, locationOk } = require('../../src/core/location');

for (const text of ['everything', 'Everywhere', 'anywhere in the U.S.', 'Anywhere in the USA', 'nationwide', 'USA', 'United States', 'all', 'any', 'no preference']) {
  test(`"${text}" means anywhere in the US`, () => {
    const { filter, unknown } = parseLocation(text);
    assert.strictEqual(filter.anywhere, true);
    assert.deepStrictEqual(unknown, []);
  });
}

test('a filter with no places and no remote (saved by an older version) shows every US job', () => {
  const old = { anywhere: false, remote: false, include: { states: [], cities: [] }, exclude: { states: [] } };
  assert.strictEqual(locationOk(old, { states: ['CA'], remote: false }), true);
  assert.strictEqual(locationOk(old, { states: [], remote: false, foreign: true }), false);
});

test('only unreadable text falls back to anywhere, but still warns', () => {
  const { filter, unknown } = parseLocation('Pittsbrgh');
  assert.strictEqual(filter.anywhere, true);
  assert.deepStrictEqual(unknown, ['Pittsbrgh']);
});

test('remote-only and state lists are unchanged', () => {
  const remoteOnly = parseLocation('remote').filter;
  assert.strictEqual(remoteOnly.anywhere, false);
  assert.strictEqual(locationOk(remoteOnly, { states: ['CA'], remote: false }), false);
  const pa = parseLocation('Pennsylvania').filter;
  assert.strictEqual(pa.anywhere, false);
  assert.strictEqual(locationOk(pa, { states: ['CA'], remote: false }), false);
  assert.strictEqual(locationOk(pa, { states: ['PA'], remote: false }), true);
});

test('anywhere but a state still excludes it', () => {
  const f = parseLocation('everything but Texas').filter;
  assert.strictEqual(f.anywhere, true);
  assert.strictEqual(locationOk(f, { states: ['TX'], remote: false }), false);
  assert.strictEqual(locationOk(f, { states: ['OH'], remote: false }), true);
});
