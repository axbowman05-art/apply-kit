const test = require('node:test');
const assert = require('node:assert');
const { parseLocation, jobStates, locationOk } = require('../../src/core/location');

test('East Coast expands to east-coast states only', () => {
  const { filter } = parseLocation('East Coast');
  for (const s of ['PA', 'NY', 'MA', 'FL']) assert.ok(filter.include.states.includes(s), s);
  assert.ok(!filter.include.states.includes('CA'));
  assert.strictEqual(filter.anywhere, false);
  assert.strictEqual(filter.remote, false);
});

test('near a city includes that city and its state, remote OK sets remote', () => {
  const { filter, unknown } = parseLocation('near Pittsburgh, remote OK');
  assert.deepStrictEqual(filter.include.cities, [{ city: 'Pittsburgh', state: 'PA' }]);
  assert.ok(filter.include.states.includes('PA'));
  assert.strictEqual(filter.remote, true);
  assert.deepStrictEqual(unknown, []);
});

test('anywhere but Texas', () => {
  const { filter } = parseLocation('anywhere but Texas');
  assert.strictEqual(filter.anywhere, true);
  assert.deepStrictEqual(filter.exclude.states, ['TX']);
});

test('city exclusions are not supported and are reported as unknown', () => {
  const { filter, unknown } = parseLocation('Ohio or Michigan, not Detroit');
  assert.ok(filter.include.states.includes('OH'));
  assert.ok(filter.include.states.includes('MI'));
  assert.deepStrictEqual(filter.exclude.states, []);
  assert.deepStrictEqual(unknown, ['not Detroit']);
});

test('state abbreviations and full names both work', () => {
  const { filter } = parseLocation('CA; Washington / Oregon');
  assert.deepStrictEqual([...filter.include.states].sort(), ['CA', 'OR', 'WA']);
});

test('gibberish goes to unknown', () => {
  const { filter, unknown } = parseLocation('somewhere sunny');
  assert.deepStrictEqual(unknown, ['somewhere sunny']);
  assert.deepStrictEqual(filter.include.states, []);
});

test('empty text means anywhere', () => {
  assert.strictEqual(parseLocation('').filter.anywhere, true);
});

test('jobStates reads city/state strings', () => {
  assert.deepStrictEqual(jobStates('Seattle, WA'), { states: ['WA'], remote: false });
  assert.deepStrictEqual(jobStates('Huntsville, Alabama; Denver, CO'), { states: ['AL', 'CO'], remote: false });
  assert.deepStrictEqual(jobStates('US, Minnesota, Maplewood'), { states: ['MN'], remote: false });
  assert.deepStrictEqual(jobStates('Hawthorne, CA'), { states: ['CA'], remote: false });
});

test('jobStates detects remote', () => {
  assert.strictEqual(jobStates('Remote - US').remote, true);
  assert.strictEqual(jobStates('Remote').remote, true);
});

test('jobStates does not read "IN"/"OR"/"ME" inside words or sentences as states', () => {
  assert.deepStrictEqual(jobStates('Toulouse, Occitanie').states, []);
  assert.deepStrictEqual(jobStates('Germany, Munich').states, []);
  assert.deepStrictEqual(jobStates('Charleroi USA').states, []);
});

test('jobStates reads a bare known city', () => {
  assert.deepStrictEqual(jobStates('Pittsburgh').states, ['PA']);
});

test('jobStates flags clearly foreign locations', () => {
  assert.strictEqual(jobStates('Germany, Munich').foreign, true);
  assert.strictEqual(jobStates('Toulouse, France').foreign, true);
  assert.strictEqual(jobStates('Seattle, WA').foreign, undefined);
});

test('locationOk: excluded state is rejected', () => {
  assert.strictEqual(locationOk(parseLocation('anywhere but Texas').filter, jobStates('Austin, TX')), false);
  assert.strictEqual(locationOk(parseLocation('anywhere but Texas').filter, jobStates('Seattle, WA')), true);
});

test('locationOk: remote is not implied', () => {
  assert.strictEqual(locationOk(parseLocation('East Coast').filter, jobStates('Remote')), false);
  assert.strictEqual(locationOk(parseLocation('East Coast, remote ok').filter, jobStates('Remote')), true);
});

test('locationOk: unclear locations are shown', () => {
  assert.strictEqual(locationOk(parseLocation('East Coast').filter, jobStates('Multiple Locations')), true);
  assert.strictEqual(locationOk(parseLocation('East Coast').filter, jobStates('20 Locations')), true);
});

test('locationOk: foreign jobs are hidden for everyone', () => {
  assert.strictEqual(locationOk(parseLocation('anywhere').filter, jobStates('Germany, Munich')), false);
});

test('locationOk: any listed state that matches is enough', () => {
  assert.strictEqual(locationOk(parseLocation('Colorado').filter, jobStates('Huntsville, AL; Denver, CO')), true);
});

test('an excluded state cannot satisfy the include check on a multi-location posting', () => {
  const f = parseLocation('Texas, California, not Texas').filter;
  assert.strictEqual(locationOk(f, jobStates('Austin, TX; Denver, CO')), false);
  assert.strictEqual(locationOk(f, jobStates('Austin, TX; San Diego, CA')), true);
});
