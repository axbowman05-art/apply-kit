const test = require('node:test');
const assert = require('node:assert');
const { classify, parseDeadline, buildQuery, isLoginPage, atsOf } = require('../../src/sources/handshake');
const { handshakeApplyBatch } = require('../../src/fill/adapters/handshake');

// Dialog texts shaped like real Handshake "Apply to <Company>" dialogs (job-search/scripts/handshake.js classify()).
const RESUME_ONLY = 'Apply to Lord Corporation\nResume\nJordan_Rivera_Resume.pdf\nUpload new\nWork authorization\nAre you authorized to work in the US?\nYes\nNo\nWill you require sponsorship?\nYes\nNo\nPrefer not to answer these questions\nSubmit Application';
const TRANSCRIPT = RESUME_ONLY.replace('Work authorization', 'Attach your transcript\nUpload new\nWork authorization');
const QUESTIONS = RESUME_ONLY.replace('Submit Application', 'Questions from Lord Corporation\nWhy are you interested? (required)\nSubmit Application');

test('classify ports the proven Handshake dialog rules', () => {
  assert.strictEqual(classify(RESUME_ONLY), 'quick-resume');
  assert.strictEqual(classify(TRANSCRIPT), 'quick-transcript');
  assert.strictEqual(classify(QUESTIONS), 'quick-questions');
  assert.strictEqual(classify(RESUME_ONLY.replace('Submit Application', 'Add a cover letter\nSubmit Application')), 'quick-questions');
});

test('parseDeadline reads "Apply by" text', () => {
  assert.strictEqual(parseDeadline('Dec 15, 2026 at 11:59 PM').slice(0, 10), '2026-12-15');
  assert.strictEqual(parseDeadline(''), null);
  assert.strictEqual(parseDeadline('soon'), null);
});

test('buildQuery uses the field keywords, job type and year', () => {
  const q = buildQuery({ jobType: 'internship', term: 'Summer 2027', fieldPack: 'mechanical-engineering', keywords: [] });
  assert.match(q, /^mechanical .*intern 2027$/);
  assert.strictEqual(buildQuery({ jobType: 'full-time', term: 'Summer 2027', fieldPack: null, keywords: ['robotics'] }), 'robotics 2027');
});

test('isLoginPage spots the sign-in wall', () => {
  assert.ok(isLoginPage('https://app.joinhandshake.com/login', ''));
  assert.ok(isLoginPage('https://psu.joinhandshake.com/auth/sso', ''));
  assert.ok(isLoginPage('https://app.joinhandshake.com/job-search', 'Sign in to Handshake\nEmail'));
  assert.ok(!isLoginPage('https://app.joinhandshake.com/job-search', 'Jobs\nSaved'));
});

test('atsOf maps external apply links', () => {
  assert.strictEqual(atsOf('https://3m.wd1.myworkdayjobs.com/x'), 'workday');
  assert.strictEqual(atsOf('https://job-boards.greenhouse.io/acme/jobs/1'), 'greenhouse');
  assert.strictEqual(atsOf('https://jobs.lever.co/acme/1'), 'lever');
  assert.strictEqual(atsOf('https://careers.example.com/x'), 'other');
});

test('the batch apply refuses to run without the user\'s confirmation', async () => {
  await assert.rejects(handshakeApplyBatch({}, [{ id: 'hs:1' }], {}, { confirmed: false }), /needs the user to confirm/);
  await assert.rejects(handshakeApplyBatch({}, [{ id: 'hs:1' }], {}), /needs the user to confirm/);
});

test('atsOf judges by the real hostname, not words anywhere in the URL', () => {
  assert.strictEqual(atsOf('https://evil.example.com/?next=greenhouse.io'), 'other');
  assert.strictEqual(atsOf('https://jobs.lever.co.evil.com/x'), 'other');
  assert.strictEqual(atsOf('http://jobs.lever.co/acme/1'), 'other'); // not https
  assert.strictEqual(atsOf('https://boards.greenhouse.io/acme/jobs/1'), 'greenhouse');
  assert.strictEqual(atsOf('not a url'), 'other');
});

test('work authorization radios are matched by question, not position, and verified', async () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const { launchBrowser } = require('../../src/fill/browser');
  const { setWorkAuth } = require('../../src/fill/adapters/handshake');
  const b = await launchBrowser({ profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ak hs ')), headless: true });
  const p = await b.newPage();
  const group = (q, name) => `<div><p id="${name}-q">${q}</p><div role="radiogroup" aria-labelledby="${name}-q"><label><input type="radio" name="${name}">Yes</label><label><input type="radio" name="${name}">No</label></div></div>`;
  try {
    // Sponsorship comes FIRST here (reversed).
    await p.setContent(`<div role="dialog">Apply to Acme ${group('Will you now or in the future require sponsorship?', 's')}${group('Are you authorized to work in the US?', 'a')}</div>`);
    assert.strictEqual(await setWorkAuth(p, { workAuthorized: true, needsSponsorship: false }), true);
    assert.deepStrictEqual(await p.evaluate(() => [...document.querySelectorAll('input')].map(i => i.checked)), [false, true, true, false]);
    // An unknown extra question means: don't submit.
    await p.setContent(`<div role="dialog">Apply to Acme ${group('Are you authorized to work in the US?', 'a')}${group('Are you a veteran?', 'v')}</div>`);
    assert.strictEqual(await setWorkAuth(p, { workAuthorized: true, needsSponsorship: false }), false);
  } finally { await b.close(); }
});

test('an external Handshake job on an unsupported site never loops back into itself', async () => {
  const { externalAdapter } = require('../../src/fill/adapters/handshake');
  const H = require('../../src/fill/adapters/handshake');
  let calls = 0;
  const adapters = {}; adapters.other = externalAdapter(adapters, async () => { calls++; if (calls > 3) throw new Error('loop'); return { applyUrl: 'https://careers.example.com/x', ats: 'other' }; });
  const out = await adapters.other.fill({}, { id: 'hs:9', source: 'handshake' }, {});
  assert.strictEqual(out.status, 'needs_you');
  assert.strictEqual(out.needs[0].kind, 'unsupported');
  assert.strictEqual(calls, 1);
});
