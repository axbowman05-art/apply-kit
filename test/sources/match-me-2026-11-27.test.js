// Live 2026-11-27: ~190 "mechanical engineering" matches were mostly chip/EE/software roles via
// "hardware", "design engineer" and "cad". These titles are from that run.
const test = require('node:test');
const assert = require('node:assert');
const { matchesSearch } = require('../../src/sources/match');

const me = (extra = {}) => ({ fieldPack: 'mechanical-engineering', keywords: [], jobType: 'internship', term: 'Summer 2027', classStanding: 'junior', ...extra });
const ok = (title, s = me()) => matchesSearch({ title }, s).ok;

for (const title of ['Analog Design Engineer Intern - Power', 'ASIC Design Engineer Intern', 'FPGA Hardware Design Engineer Intern',
  'Hardware Engineer Intern', 'AMS CAD Engineer Intern', 'Software Design Engineer Intern', 'Electrical Design Engineer Intern',
  'Manufacturing Software Engineer Intern', 'Manufacturing Digital Data Intern', 'Economics Intern - Structural IO',
  'Full-Stack Engineer Intern - Cloud Data Management - CAD', 'Power-Thermal Simulation Software Engineer Intern',
  'Physical Design Engineer Intern', 'Hardware Signal Integrity Intern', 'Manufacturing Operations Analytics Intern']) {
  test(`not ME: ${title}`, () => assert.strictEqual(ok(title), false));
}

for (const title of ['Mechanical Engineering Intern', 'Thermal Engineer Intern - Summer 2027', 'Product Design Engineering Intern',
  'Manufacturing Engineering Intern', 'Quality Engineer Intern', 'Propulsion Engineering Intern', 'Mechatronics Intern',
  'Structural Analysis Intern', 'Design Engineer Intern', 'Test Engineer Intern', 'Mechanical Hardware Engineer Intern',
  'Electro-Mechanical Engineering Intern', 'Aerospace Engineering Intern', 'Robotics Engineering Intern', 'HVAC Engineering Intern']) {
  test(`ME: ${title}`, () => assert.strictEqual(ok(title), true));
}

test("the user's own keywords are never excluded", () => {
  assert.strictEqual(ok('Embedded Hardware Intern'), false);
  assert.strictEqual(ok('Embedded Hardware Intern', me({ keywords: ['embedded'] })), true);
});

test('a team name alone cannot sneak in an excluded title', () => {
  assert.strictEqual(matchesSearch({ title: 'Software Engineer Intern', team: 'Manufacturing' }, me()).ok, false);
  assert.strictEqual(matchesSearch({ title: 'Engineering Intern', team: 'Mechanical Engineering' }, me()).ok, true);
});

test('accounting pack is unchanged by the ME excludes', () => {
  const s = { fieldPack: 'accounting-finance', keywords: [], jobType: 'internship', term: 'Summer 2027', classStanding: 'junior' };
  assert.strictEqual(matchesSearch({ title: 'Audit Intern' }, s).ok, true);
  assert.strictEqual(matchesSearch({ title: 'Data Analytics Audit Intern' }, s).ok, true);
});
