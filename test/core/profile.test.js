const test = require('node:test');
const assert = require('node:assert');
const { defaultProfile, validateProfile, isSetupComplete } = require('../../src/core/profile');
const { sampleProfile } = require('../helpers/sample-profile');

test('default profile has the documented shape', () => {
  const p = defaultProfile();
  assert.strictEqual(p.version, 1);
  for (const k of ['person', 'education', 'work', 'skills', 'search', 'location', 'companies', 'answers', 'eeo', 'files', 'password', 'mode']) assert.ok(k in p, k);
  assert.strictEqual(p.search.term, 'Summer 2027');
  assert.strictEqual(p.search.jobType, 'internship');
  assert.strictEqual(p.answers.felony, null);
  assert.strictEqual(p.answers.acceptStandardConsent, false);
  assert.strictEqual(p.password.mode, 'ask');
  assert.deepStrictEqual(p.mode, { cleanWatchRuns: 0, background: false, offeredBackground: false });
});

test('defaultProfile returns a fresh object each time', () => {
  const a = defaultProfile(); a.skills.push('x');
  assert.deepStrictEqual(defaultProfile().skills, []);
});

test('empty profile lists plain-English problems', () => {
  const problems = validateProfile(defaultProfile());
  assert.ok(problems.includes('Add your email'));
  assert.ok(problems.includes('Add your first and last name'));
  assert.ok(problems.includes('Upload your resume'));
  assert.ok(problems.includes('Add your school'));
  assert.ok(problems.includes('Tell us what field you want to work in'));
  assert.ok(!isSetupComplete(defaultProfile()));
});

test('bad email is called out', () => {
  const p = sampleProfile(); p.person.email = 'not-an-email';
  assert.ok(validateProfile(p).includes('Check your email address'));
});

test('a filled profile is complete', () => {
  assert.deepStrictEqual(validateProfile(sampleProfile()), []);
  assert.ok(isSetupComplete(sampleProfile()));
});

test('work authorization must be answered', () => {
  const p = sampleProfile(); p.answers.workAuthorized = null;
  assert.ok(validateProfile(p).includes('Answer whether you are authorized to work in the US'));
});
