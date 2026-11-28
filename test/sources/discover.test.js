// Board discovery without a hand-kept list (community list, seen apply links, pasted links, rotation).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const D = require('../../src/sources/discover');
const { refreshSources } = require('../../src/sources/index');
const { createApi } = require('../../src/main/ipc');
const { createStore } = require('../../src/core/store');
const { sampleProfile } = require('../helpers/sample-profile');

test('boardFromUrl reads Greenhouse, Lever and Workday links and ignores the rest', () => {
  assert.deepStrictEqual(D.boardFromUrl('https://job-boards.greenhouse.io/anduril/jobs/4567?gh_src=x', 'Anduril'),
    { board: { company: 'Anduril', ats: 'greenhouse', slug: 'anduril' }, jobId: 'gh:anduril:4567' });
  assert.strictEqual(D.boardFromUrl('https://boards.greenhouse.io/embed/job_app?for=Acme&token=99').jobId, 'gh:acme:99');
  assert.strictEqual(D.boardFromUrl('https://boards.greenhouse.io/embed/job_app?for=acme&token=../../x').jobId, null); // ids are numbers only
  assert.strictEqual(D.boardFromUrl('https://job-boards.greenhouse.io/acme/jobs/12abc').jobId, null);
  const lv = D.boardFromUrl('https://jobs.lever.co/zoox/0a1b2c3d-1111-2222-3333-444455556666/apply');
  assert.strictEqual(lv.board.slug, 'zoox');
  assert.strictEqual(lv.jobId, 'lv:zoox:0a1b2c3d-1111-2222-3333-444455556666');
  const wd = D.boardFromUrl('https://boeing.wd1.myworkdayjobs.com/en-US/EXTERNAL_CAREERS/job/Seattle-WA/Intern_R123');
  assert.deepStrictEqual(wd.board, { company: 'Boeing', ats: 'workday', host: 'boeing.wd1.myworkdayjobs.com', tenant: 'boeing', site: 'EXTERNAL_CAREERS' });
  assert.strictEqual(wd.jobId, 'wd:boeing:/job/Seattle-WA/Intern_R123');
  assert.strictEqual(D.boardFromUrl('https://boeing.wd1.myworkdayjobs.com/EXTERNAL_CAREERS').jobId, null); // board link, no job
  for (const bad of ['https://jobs.ashbyhq.com/x/1', 'http://jobs.lever.co/zoox', 'https://evil.com/jobs.lever.co/x', 'not a link', '', null])
    assert.strictEqual(D.boardFromUrl(bad), null, String(bad));
});

const listing = (over = {}) => ({ id: 'u1', active: true, is_visible: true, company_name: 'Acme', title: 'Mechanical Engineering Intern',
  url: 'https://job-boards.greenhouse.io/acme/jobs/1', locations: ['Erie, PA'], terms: ['Summer 2027'], category: 'Hardware', date_posted: 1764000000, ...over });
// A real list has thousands of rows; anything under MIN_LISTINGS is treated as broken. Pad with inactive non-board rows.
const full = rows => [...rows, ...Array.from({ length: D.MIN_LISTINGS }, (_, i) => ({ id: 'pad' + i, active: false, title: 'x', url: 'https://example.com/' + i }))];

test('communityJobs keeps active postings for the wanted term, with ids that match the board fetchers', () => {
  const rows = D.communityJobs([
    listing(),
    listing({ id: 'u2', terms: ['Fall 2026'] }),
    listing({ id: 'u3', active: false }),
    listing({ id: 'u4', is_visible: false }),
    listing({ id: 'u5', url: 'https://jobs.ashbyhq.com/acme/9', title: 'Electrical Intern' }),
    listing({ id: 'u6', url: 'https://jobs.lever.co/beta/0a1b2c3d-1111-2222-3333-444455556666' }),
    listing({ id: 'u7', terms: 'Summer 2027', locations: null }), // malformed fields don't break the list
    listing({ id: undefined }),
  ], { jobType: 'internship', term: 'Summer 2027' });
  assert.deepStrictEqual(rows.map(r => r.id), ['gh:acme:1', 'sj:u5', 'lv:beta:0a1b2c3d-1111-2222-3333-444455556666', 'gh:acme:1']);
  assert.strictEqual(rows[0].ats, 'greenhouse');
  assert.strictEqual(rows[1].ats, 'other'); // no filler for Ashby: "open yourself"
  assert.strictEqual(rows[2].applyUrl, 'https://jobs.lever.co/beta/0a1b2c3d-1111-2222-3333-444455556666/apply'); // Lever's form page
  assert.strictEqual(rows[0].team, ''); // the "Hardware" category must not count as a field keyword
  assert.strictEqual(rows[0].source, 'community');
});

test('communityJobs drops links that are not plain public https', () => {
  const bad = ['http://x.com/a', 'https://user:pw@x.com/a', 'https://x.com:8443/a', 'https://127.0.0.1/a', 'https://localhost/a', 'https://[::1]/a', 'javascript:alert(1)'];
  assert.deepStrictEqual(D.communityJobs(bad.map((url, i) => listing({ id: 'b' + i, url })), { jobType: 'internship', term: 'Summer 2027' }), []);
});

test('boardsFromListings collects each board once, including inactive postings', () => {
  const b = D.boardsFromListings([listing(), listing({ id: 'u2', url: 'https://job-boards.greenhouse.io/acme/jobs/2' }), listing({ id: 'u3', active: false, company_name: 'Beta', url: 'https://jobs.lever.co/beta/0a1b2c3d-1111-2222-3333-444455556666' })]);
  assert.deepStrictEqual(b.map(x => x.slug), ['acme', 'beta']);
});

test('communityUrls tries the search year first, and new-grad for full-time', () => {
  assert.match(D.communityUrls({ jobType: 'internship', term: 'Summer 2028' })[0], /Summer2028-Internships/);
  assert.ok(D.communityUrls({ jobType: 'internship', term: 'Summer 2028' }).some(u => /Summer2027-Internships/.test(u)));
  assert.strictEqual(D.communityUrls({ jobType: 'full-time' }).length, 1);
  assert.match(D.communityUrls({ jobType: 'full-time' })[0], /New-Grad-Positions/);
});

test('pickBoards: field boards and user-added always; recent hits next; the rest rotate oldest-first', () => {
  const now = new Date('2026-11-24T00:00:00Z');
  const bundled = [{ company: 'ME Co', ats: 'greenhouse', slug: 'me', fields: ['mechanical-engineering'] }, { company: 'Tax Co', ats: 'greenhouse', slug: 'tax', fields: ['accounting-finance'] }];
  let state = D.learn(D.emptyState(), [1, 2, 3, 4].map(i => ({ company: 'C' + i, ats: 'lever', slug: 'c' + i })), 'community').state;
  state = D.learn(state, [{ company: 'Mine', ats: 'lever', slug: 'mine' }], 'you').state;
  state.seen = { 'lv:c1': { checked: '2026-11-20T00:00:00Z', hit: '2026-10-01T00:00:00Z' }, 'lv:c2': { checked: '2026-11-23T00:00:00Z' }, 'lv:c3': { checked: '2026-11-01T00:00:00Z' } };
  const { boards, total } = D.pickBoards({ bundled, state, search: { fieldPack: 'mechanical-engineering' }, now, rotation: 2 });
  assert.strictEqual(total, 7);
  assert.deepStrictEqual(boards.map(b => b.slug), ['me', 'mine', 'c1', 'tax', 'c4']); // never-checked tax and c4 rotate in; c3, c2 wait
});

test('pickBoards: a pasted link to a bundled board outside the field is searched every time', () => {
  const bundled = [{ company: 'Tax Co', ats: 'greenhouse', slug: 'tax', fields: ['accounting-finance'] }];
  const state = D.learn(D.emptyState(), [{ company: 'Tax Co', ats: 'greenhouse', slug: 'tax' }], 'you').state;
  const { boards } = D.pickBoards({ bundled, state, search: { fieldPack: 'mechanical-engineering' }, rotation: 0 });
  assert.deepStrictEqual(boards.map(b => b.slug), ['tax']);
  assert.deepStrictEqual(boards[0].fields, ['accounting-finance']); // the bundled settings are kept
});

test('pickBoards caps recent hits so a refresh never turns into a full scan', () => {
  const now = new Date('2026-11-24T00:00:00Z');
  const many = Array.from({ length: 400 }, (_, i) => ({ company: 'H' + i, ats: 'lever', slug: 'h' + i }));
  const state = D.learn(D.emptyState(), many, 'community').state;
  for (const b of many) state.seen['lv:' + b.slug] = { checked: '2026-11-20T00:00:00Z', hit: '2026-11-20T00:00:00Z' };
  const { boards } = D.pickBoards({ bundled: [], state, search: {}, now, rotation: 10 });
  assert.strictEqual(boards.length, 260);
});

test('recordRefresh marks searched boards checked and matching boards hit; learn never duplicates', () => {
  const now = new Date('2026-11-24T00:00:00Z');
  const s = D.recordRefresh(D.emptyState(), { searched: [{ ats: 'greenhouse', slug: 'a' }], hitKeys: ['gh:a'], now });
  assert.deepStrictEqual(s.seen['gh:a'], { checked: now.toISOString(), hit: now.toISOString() });
  const once = D.learn(D.emptyState(), [{ ats: 'greenhouse', slug: 'a' }], 'community');
  const twice = D.learn(once.state, [{ ats: 'greenhouse', slug: 'a' }], 'you');
  assert.strictEqual(twice.added, 0);
  assert.strictEqual(twice.state.learned.length, 1);
  assert.strictEqual(twice.state.learned[0].from, 'you');
  assert.strictEqual(once.state.learned[0].from, 'community'); // learn does not change the state it was given
});

test('mergeState keeps a board the user added while a refresh was running, and the newest timestamps', () => {
  const latest = D.learn(D.emptyState(), [{ company: 'Added', ats: 'lever', slug: 'added' }], 'you').state;
  latest.seen = { 'gh:a': { checked: '2026-11-25T00:00:00Z' } };
  const ours = D.learn(D.emptyState(), [{ company: 'A', ats: 'greenhouse', slug: 'a' }], 'community').state;
  ours.seen = { 'gh:a': { checked: '2026-11-24T00:00:00Z', hit: '2026-11-24T00:00:00Z' } };
  const m = D.mergeState(latest, ours);
  assert.deepStrictEqual(m.learned.map(b => `${b.slug}:${b.from}`), ['added:you', 'a:community']);
  assert.deepStrictEqual(m.seen['gh:a'], { checked: '2026-11-25T00:00:00Z', hit: '2026-11-24T00:00:00Z' });
});

test('refreshSources with picked boards searches all of them regardless of field tags', async () => {
  let n = 0;
  const ok = { ok: true, status: 200, text: async () => JSON.stringify({ jobs: [] }) };
  await refreshSources([{ ats: 'greenhouse', slug: 'a', fields: ['x'] }, { ats: 'greenhouse', slug: 'b' }], { fieldPack: 'mechanical-engineering' }, { picked: true, fetchImpl: async () => { n++; return ok; } });
  assert.strictEqual(n, 2);
});

function deps(over = {}) {
  const store = createStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ak discover ')));
  const p = sampleProfile(); p.search = { ...p.search, fieldPack: 'mechanical-engineering', jobType: 'internship', term: 'Summer 2027' };
  store.write('profile', p);
  const calls = [];
  return {
    store, calls, boards: [{ company: 'Bundled', ats: 'greenhouse', slug: 'bundled', fields: ['mechanical-engineering'] }],
    engine: { openTabs: () => [], ensureBrowser: async () => false },
    refreshSources: async (boards, search, opts) => { calls.push(boards.map(b => b.slug)); assert.strictEqual(opts.picked, true);
      return { raw: [{ id: 'gh:bundled:1', source: 'greenhouse', ats: 'greenhouse', company: 'Bundled', title: 'Mechanical Engineering Intern', location: 'Erie, PA', url: 'u', applyUrl: 'u' }],
        failed: [{ company: 'Beta', reason: 'timeout' }, { company: 'Somewhere', reason: 'timeout' }], okBoards: new Set(['gh:bundled']) }; },
    fetchCommunity: async () => full([listing(), listing({ id: 'u9', company_name: 'Beta', title: 'Mechanical Design Intern', url: 'https://jobs.ashbyhq.com/beta/1' }),
      listing({ id: 'u8', company_name: 'Beta', active: false, url: 'https://jobs.lever.co/beta/0a1b2c3d-1111-2222-3333-444455556666' })]),
    scanHandshake: async () => ({ raw: [], needLogin: false }),
    ...over,
  };
}

test('refresh adds community postings now and searches the boards they name from the next refresh', async () => {
  const d = deps();
  const r = await createApi(d)['jobs.refresh']();
  assert.deepStrictEqual(d.store.read('jobs').jobs.map(j => j.id).sort(), ['gh:acme:1', 'gh:bundled:1', 'sj:u9']);
  assert.deepStrictEqual(d.calls[0], ['bundled']);
  assert.strictEqual(r.community, 'ok');
  assert.deepStrictEqual(r.failed.map(f => f.company), ['Beta', 'Somewhere']); // Beta wasn't searched this time: still reported
  const st = d.store.read('boards');
  assert.ok(st.seen['gh:acme'].hit); // its posting matched: searched every refresh from now on
  const r2 = await createApi(d)['jobs.refresh']();
  assert.deepStrictEqual(d.calls[1].sort(), ['acme', 'beta', 'bundled']);
  assert.strictEqual(r2.companies, 3);
  assert.deepStrictEqual(r2.failed.map(f => f.company), ['Somewhere']); // Beta is now a rotating community board: quiet
});

test('the company board wins over the community copy of the same posting', async () => {
  const d = deps({ fetchCommunity: async () => full([listing({ url: 'https://job-boards.greenhouse.io/bundled/jobs/1', company_name: 'Wrong Name', title: 'Mechanical Engineering Intern (old title)' })]) });
  await createApi(d)['jobs.refresh']();
  const j = d.store.read('jobs').jobs.find(x => x.id === 'gh:bundled:1');
  assert.strictEqual(j.company, 'Bundled');
  assert.strictEqual(j.source, 'greenhouse');
});

test('a community posting that leaves the list closes; a failed or tiny list closes nothing', async () => {
  const d = deps();
  await createApi(d)['jobs.refresh']();
  d.fetchCommunity = async () => full([listing()]);
  await createApi(d)['jobs.refresh']();
  assert.strictEqual(d.store.read('jobs').jobs.find(j => j.id === 'sj:u9').status, 'closed');
  for (const broken of [async () => { throw new Error('offline'); }, async () => [listing()]]) {
    const d2 = deps();
    await createApi(d2)['jobs.refresh']();
    d2.fetchCommunity = broken;
    const r = await createApi(d2)['jobs.refresh']();
    assert.strictEqual(r.community, 'failed');
    assert.strictEqual(d2.store.read('jobs').jobs.find(j => j.id === 'sj:u9').status, 'new');
  }
});

test('a Handshake job that turned out to apply on Workday teaches that board', async () => {
  const d = deps({ fetchCommunity: undefined });
  d.store.write('jobs', { jobs: [{ id: 'hs:1', source: 'handshake', ats: 'workday', company: 'Deere', title: 'x', status: 'applied', history: [],
    applyUrl: 'https://johndeere.wd5.myworkdayjobs.com/en-US/JohnDeere/job/Moline/Intern_R1' }], accounts: [] });
  const r = await createApi(d)['jobs.refresh']();
  assert.ok(d.store.read('boards').learned.some(b => b.tenant === 'johndeere' && b.site === 'JohnDeere'));
  assert.strictEqual(r.community, 'off');
});

test('boards.add: rejects other sites, checks the board, keeps the real name, and is searched every refresh', async () => {
  const d = deps({ fetchCommunity: undefined, checkBoard: async b => ({ count: 7, name: b.ats === 'greenhouse' ? 'Acme Robotics' : null }) });
  const api = createApi(d);
  const bad = await api['boards.add']('https://www.indeed.com/viewjob?jk=1');
  assert.strictEqual(bad.ok, false);
  const r = await api['boards.add']('https://job-boards.greenhouse.io/acmerobotics');
  assert.deepStrictEqual(r, { ok: true, company: 'Acme Robotics', count: 7, already: false });
  assert.strictEqual((await api['boards.add']('https://job-boards.greenhouse.io/acmerobotics/jobs/5')).already, true);
  await api['jobs.refresh']();
  assert.ok(d.calls[0].includes('acmerobotics'));
  const down = createApi({ ...d, checkBoard: async () => { throw new Error('404'); } });
  assert.strictEqual((await down['boards.add']('https://jobs.lever.co/nope')).ok, false);
});
