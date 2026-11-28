const test = require('node:test');
const assert = require('node:assert');
const { mergeJobs, visibleJobs, badgesFor, boardKeyOf } = require('../../src/core/joblist');
const { sampleProfile } = require('../helpers/sample-profile');

const NOW = new Date('2026-11-24T12:00:00Z');
const raw = (o = {}) => ({ id: 'gh:acme:1', source: 'greenhouse', ats: 'greenhouse', company: 'Acme', title: 'Mechanical Engineering Intern - Summer 2027',
  location: 'Pittsburgh, PA', url: 'https://x/1', applyUrl: 'https://x/1', postedAt: '2026-11-01T00:00:00.000Z', deadline: null, team: '', ...o });
const profile = () => { const p = sampleProfile(); p.location.filter = { anywhere: true, remote: true, include: { states: [], cities: [] }, exclude: { states: [] } }; return p; };

test('boardKeyOf groups jobs by the board they came from', () => {
  assert.strictEqual(boardKeyOf('gh:acme:123'), 'gh:acme');
  assert.strictEqual(boardKeyOf('wd:3m:/job/US/X_R1'), 'wd:3m');
  assert.strictEqual(boardKeyOf('hs:11393887'), 'hs');
});

test('mergeJobs adds new jobs with derived fields', () => {
  const [j] = mergeJobs([], [raw()], profile(), NOW, new Set(['gh:acme']));
  assert.strictEqual(j.status, 'new');
  assert.deepStrictEqual(j.states, ['PA']);
  assert.strictEqual(j.remote, false);
  assert.deepStrictEqual(j.needs, []);
  assert.strictEqual(j.hasEssay, false);
  assert.strictEqual(j.history[0].status, 'new');
});

test('mergeJobs keeps status, needs and history of known jobs, refreshes listing fields', () => {
  const existing = mergeJobs([], [raw()], profile(), NOW, new Set(['gh:acme']));
  existing[0].status = 'needs_you'; existing[0].needs = [{ kind: 'essay' }];
  const [j] = mergeJobs(existing, [raw({ deadline: '2026-12-01T00:00:00.000Z' })], profile(), NOW, new Set(['gh:acme']));
  assert.strictEqual(j.status, 'needs_you');
  assert.deepStrictEqual(j.needs, [{ kind: 'essay' }]);
  assert.strictEqual(j.deadline, '2026-12-01T00:00:00.000Z');
});

test('a job missing from a board that loaded is closed; not when its board failed', () => {
  const existing = mergeJobs([], [raw(), raw({ id: 'lv:beta:9', source: 'lever', ats: 'lever', company: 'Beta' })], profile(), NOW, new Set(['gh:acme', 'lv:beta']));
  const after = mergeJobs(existing, [], profile(), NOW, new Set(['gh:acme'])); // lever board failed this time
  assert.strictEqual(after.find(j => j.id === 'gh:acme:1').status, 'closed');
  assert.strictEqual(after.find(j => j.id === 'lv:beta:9').status, 'new');
});

test('applied jobs are never closed or re-opened by a refresh', () => {
  const existing = mergeJobs([], [raw()], profile(), NOW, new Set(['gh:acme']));
  existing[0].status = 'applied';
  assert.strictEqual(mergeJobs(existing, [], profile(), NOW, new Set(['gh:acme']))[0].status, 'applied');
});

test('visibleJobs sorts dream first, then deadline, then ease, then newest', () => {
  const p = profile(); p.companies.dream = ['Dreamco'];
  const jobs = mergeJobs([], [
    raw({ id: 'gh:a:1', company: 'Alpha', deadline: '2026-12-01T00:00:00.000Z' }),
    raw({ id: 'gh:d:1', company: 'Dreamco', deadline: null }),
    raw({ id: 'gh:b:1', company: 'Bravo', deadline: '2026-11-28T00:00:00.000Z' }),
    raw({ id: 'gh:c:1', company: 'Charlie', postedAt: '2026-11-20T00:00:00.000Z' }),
    raw({ id: 'gh:e:1', company: 'Echo', postedAt: '2026-11-22T00:00:00.000Z' }),
  ], p, NOW, new Set());
  assert.deepStrictEqual(visibleJobs(jobs, p).map(j => j.company), ['Dreamco', 'Bravo', 'Alpha', 'Echo', 'Charlie']);
  assert.strictEqual(visibleJobs(jobs, p)[0].dream, true);
});

test('easier jobs come first when deadlines tie', () => {
  const p = profile();
  const jobs = mergeJobs([], [
    raw({ id: 'gh:a:1', company: 'Essayco' }),
    raw({ id: 'hs:5', source: 'handshake', ats: 'handshake', company: 'Quickco', quick: 'quick-resume' }),
    raw({ id: 'gh:m:1', company: 'Midco' }),
  ], p, NOW, new Set());
  jobs.find(j => j.company === 'Essayco').hasEssay = true;
  assert.deepStrictEqual(visibleJobs(jobs, p).map(j => j.company), ['Quickco', 'Midco', 'Essayco']);
});

test('avoid list hides companies by loose name match', () => {
  const p = profile(); p.companies.avoid = ['boeing'];
  const jobs = mergeJobs([], [raw({ company: 'The Boeing Company' }), raw({ id: 'gh:x:2', company: 'Acme' })], p, NOW, new Set());
  assert.deepStrictEqual(visibleJobs(jobs, p).map(j => j.company), ['Acme']);
});

test('applied, skipped and closed jobs are hidden', () => {
  const p = profile();
  const jobs = mergeJobs([], ['applied', 'skipped', 'closed', 'new'].map((s, i) => raw({ id: `gh:x:${i}`, company: s })), p, NOW, new Set());
  jobs.forEach(j => (j.status = j.company));
  assert.deepStrictEqual(visibleJobs(jobs, p).map(j => j.company), ['new']);
});

test('jobs outside the search or location are hidden', () => {
  const p = profile(); p.location.filter = { anywhere: false, remote: false, include: { states: ['PA'], cities: [] }, exclude: { states: [] } };
  const jobs = mergeJobs([], [
    raw({ id: 'gh:x:1', company: 'InPA' }),
    raw({ id: 'gh:x:2', company: 'InCA', location: 'Hawthorne, CA' }),
    raw({ id: 'gh:x:3', company: 'Software', title: 'Software Engineering Intern' }),
    raw({ id: 'gh:x:4', company: 'Abroad', location: 'Munich, Germany' }),
  ], p, NOW, new Set());
  assert.deepStrictEqual(visibleJobs(jobs, p).map(j => j.company), ['InPA']);
});

test('same posting from Handshake and Greenhouse shows once, as the Greenhouse one', () => {
  const p = profile();
  const jobs = mergeJobs([], [
    raw({ id: 'hs:77', source: 'handshake', ats: 'other', company: 'Acme Corp', title: 'Mechanical Engineering Intern - Summer 2027' }),
    raw({ id: 'gh:acme:1', company: 'Acme', title: 'Mechanical Engineering Intern – Summer 2027' }),
  ], p, NOW, new Set());
  const v = visibleJobs(jobs, p);
  assert.strictEqual(v.length, 1);
  assert.strictEqual(v[0].id, 'gh:acme:1');
});

test('badges', () => {
  assert.deepStrictEqual(badgesFor({ ats: 'handshake', quick: 'quick-resume' }, []), ['1-click']);
  assert.deepStrictEqual(badgesFor({ ats: 'greenhouse' }, []), ['auto-fill']);
  assert.deepStrictEqual(badgesFor({ ats: 'greenhouse', hasEssay: true }, []), ['auto-fill', 'has essay']);
  assert.deepStrictEqual(badgesFor({ ats: 'workday', url: 'https://3m.wd1.myworkdayjobs.com/Search/job/X' }, []), ['auto-fill', 'needs account']);
  assert.deepStrictEqual(badgesFor({ ats: 'workday', url: 'https://3m.wd1.myworkdayjobs.com/Search/job/X' }, ['3m.wd1.myworkdayjobs.com']), ['auto-fill']);
  assert.deepStrictEqual(badgesFor({ ats: 'other' }, []), ['open yourself']);
});

test('dedupe needs the same employer, not just the same first word', () => {
  const p = profile();
  const jobs = mergeJobs([], [
    raw({ id: 'hs:1', source: 'handshake', ats: 'other', company: 'Delta Air Lines' }),
    raw({ id: 'gh:delta:1', company: 'Delta Electronics' }),
  ], p, NOW, new Set());
  assert.strictEqual(visibleJobs(jobs, p).length, 2);
});
