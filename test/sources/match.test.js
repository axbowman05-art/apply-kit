const test = require('node:test');
const assert = require('node:assert');
const { matchesSearch, keywordsFor } = require('../../src/sources/match');

const ME = { jobType: 'internship', term: 'Summer 2027', classStanding: 'junior', fieldPack: 'mechanical-engineering', keywords: [] };
const ACCT = { ...ME, fieldPack: 'accounting-finance' };

const cases = [
  ['Mechanical Engineering Intern - Summer 2027', '', true],
  ['2027 Summer Internship, Manufacturing', '', true],
  ['Propulsion Intern', 'Engineering', true],
  ['Mechanical Engineering Co-op Fall 2027', '', false],
  ['Mechanical Engineer Intern Summer 2026', '', false],
  ['Mechanical Engineer II', '', false],
  ['PhD Intern, Thermal Sciences', '', false],
  ['Software Engineering Intern', '', false],
  ['Tax Intern Summer 2027', '', false],
];

for (const [title, team, expected] of cases) {
  test(`ME search: "${title}" -> ${expected}`, () => {
    const r = matchesSearch({ title, team }, ME);
    assert.strictEqual(r.ok, expected, r.why);
    assert.strictEqual(typeof r.why, 'string');
  });
}

test('accounting pack accepts a tax internship', () => {
  assert.strictEqual(matchesSearch({ title: 'Tax Intern Summer 2027', team: '' }, ACCT).ok, true);
});

test('field keyword can come from the team', () => {
  assert.strictEqual(matchesSearch({ title: 'Summer 2027 Intern', team: 'Manufacturing Engineering' }, ME).ok, true);
});

test('keywords are whole words (no "tax" inside "syntax")', () => {
  assert.strictEqual(matchesSearch({ title: 'Syntax Research Intern', team: '' }, ACCT).ok, false);
});

test('full-time search rejects internships and accepts others', () => {
  const FT = { ...ME, jobType: 'full-time' };
  assert.strictEqual(matchesSearch({ title: 'Mechanical Engineering Intern', team: '' }, FT).ok, false);
  assert.strictEqual(matchesSearch({ title: 'Mechanical Design Engineer I', team: '' }, FT).ok, true);
});

test('graduate standing allows PhD/Master titles', () => {
  const G = { ...ME, classStanding: 'graduate' };
  assert.strictEqual(matchesSearch({ title: 'PhD Intern, Thermal Sciences', team: '' }, G).ok, true);
});

test('custom keywords with no pack', () => {
  const S = { ...ME, fieldPack: null, keywords: ['robotics'] };
  assert.strictEqual(matchesSearch({ title: 'Robotics Intern', team: '' }, S).ok, true);
  assert.strictEqual(matchesSearch({ title: 'Mechanical Intern', team: '' }, S).ok, false);
});

test('keywordsFor merges pack and custom keywords without duplicates', () => {
  const k = keywordsFor({ ...ME, keywords: ['Robotics', 'mechanical'] });
  assert.ok(k.includes('mechanical'));
  assert.ok(k.includes('robotics'));
  assert.ok(k.includes('cad'));
  assert.strictEqual(k.filter(x => x === 'mechanical').length, 1);
});

test('season names in the title and other years are rejected for summer', () => {
  assert.strictEqual(matchesSearch({ title: 'Spring 2027 Manufacturing Intern', team: '' }, ME).ok, false);
  assert.strictEqual(matchesSearch({ title: 'Winter Co-op, Mechanical', team: '' }, ME).ok, false);
});
