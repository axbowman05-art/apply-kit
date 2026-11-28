// From the live ship test (GlobalFoundries on Workday, 2026-11-27).
const test = require('node:test');
const assert = require('node:assert');
const { jobStates } = require('../../src/core/location');
const { linkedinUrl } = require('../../src/fill/adapters/workday/experience');

test('Workday country-code locations: only USA is home', () => {
  assert.strictEqual(jobStates('SGP - Woodlands').foreign, true);
  assert.strictEqual(jobStates('IND - Bangalore').foreign, true);
  assert.deepStrictEqual(jobStates('USA - Vermont - Essex Junction').states, ['VT']);
  assert.ok(!jobStates('USA - Vermont - Essex Junction').foreign);
  assert.ok(!jobStates('Multiple Locations').foreign);
});

test('LinkedIn links get the www form Workday accepts', () => {
  assert.strictEqual(linkedinUrl('https://linkedin.com/in/jordan-rivera'), 'https://www.linkedin.com/in/jordan-rivera');
  assert.strictEqual(linkedinUrl('linkedin.com/in/jordan-rivera/'), 'https://www.linkedin.com/in/jordan-rivera');
  assert.strictEqual(linkedinUrl('https://www.linkedin.com/in/jordan-rivera?trk=x'), 'https://www.linkedin.com/in/jordan-rivera');
  assert.strictEqual(linkedinUrl('https://example.com/me'), 'https://example.com/me');
});
