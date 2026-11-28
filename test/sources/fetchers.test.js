const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { getJson, SourceError } = require('../../src/sources/http');
const { fetchGreenhouse } = require('../../src/sources/greenhouse');
const { fetchLever } = require('../../src/sources/lever');
const { fetchWorkday } = require('../../src/sources/workday');

const fx = name => require(path.join(__dirname, '..', 'fixtures', 'sources', name));
const okResponse = body => ({ ok: true, status: 200, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const fakeFetch = body => async () => okResponse(body);

test('fetchGreenhouse maps board jobs to RawJobs', async () => {
  const board = { company: 'SpaceX', ats: 'greenhouse', slug: 'spacex' };
  const jobs = await fetchGreenhouse(board, { fetchImpl: fakeFetch(fx('greenhouse.json')) });
  const src = fx('greenhouse.json').jobs;
  assert.strictEqual(jobs.length, 3);
  assert.strictEqual(jobs[0].ats, 'greenhouse');
  assert.strictEqual(jobs[0].source, 'greenhouse');
  assert.strictEqual(jobs[0].company, 'SpaceX');
  assert.strictEqual(jobs[0].url, src[0].absolute_url);
  assert.strictEqual(jobs[0].id, `gh:spacex:${src[0].id}`);
  assert.strictEqual(jobs[0].location, src[0].location.name);
  assert.strictEqual(jobs[0].postedAt, new Date(src[0].first_published).toISOString());
  assert.strictEqual(jobs[1].deadline, new Date('2026-12-15').toISOString());
});

test('fetchLever maps text, location and createdAt', async () => {
  const board = { company: 'Palantir', ats: 'lever', slug: 'palantir' };
  const src = fx('lever.json');
  const jobs = await fetchLever(board, { fetchImpl: fakeFetch(src) });
  assert.strictEqual(jobs.length, 3);
  assert.strictEqual(jobs[0].title, src[0].text);
  assert.strictEqual(jobs[0].location, src[0].categories.location);
  assert.strictEqual(jobs[0].postedAt, new Date(src[0].createdAt).toISOString());
  assert.strictEqual(jobs[0].applyUrl, src[0].applyUrl);
  assert.strictEqual(jobs[0].team, src[0].categories.team);
  assert.strictEqual(jobs[0].id, `lv:palantir:${src[0].id}`);
});

test('fetchWorkday pages until total is reached', async () => {
  const board = { company: '3M', ats: 'workday', host: '3m.wd1.myworkdayjobs.com', tenant: '3m', site: 'Search' };
  const calls = [];
  const all = Array.from({ length: 45 }, (_, i) => ({ title: `Job ${i}`, externalPath: `/job/US/Job-${i}_R${i}`, locationsText: 'US, Minnesota, Maplewood', postedOn: 'Posted 2 Days Ago' }));
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    return okResponse({ total: 45, jobPostings: all.slice(body.offset, body.offset + body.limit) });
  };
  const now = new Date('2026-11-24T12:00:00Z');
  const jobs = await fetchWorkday(board, { fetchImpl, searchText: 'intern', now });
  assert.strictEqual(calls.length, 3);
  assert.strictEqual(calls[0].url, 'https://3m.wd1.myworkdayjobs.com/wday/cxs/3m/Search/jobs');
  assert.strictEqual(calls[0].body.searchText, 'intern');
  assert.strictEqual(jobs.length, 45);
  assert.strictEqual(jobs[0].url, 'https://3m.wd1.myworkdayjobs.com/Search/job/US/Job-0_R0');
  assert.strictEqual(jobs[0].id, 'wd:3m:/job/US/Job-0_R0');
  assert.strictEqual(jobs[0].postedAt.slice(0, 10), '2026-11-22');
});

test('fetchWorkday reads the real fixture shape', async () => {
  const board = { company: '3M', ats: 'workday', host: '3m.wd1.myworkdayjobs.com', tenant: '3m', site: 'Search' };
  const src = fx('workday.json');
  const fetchImpl = async () => okResponse({ ...src, total: 3 });
  const jobs = await fetchWorkday(board, { fetchImpl, now: new Date('2026-11-24T12:00:00Z') });
  assert.strictEqual(jobs.length, 3);
  assert.strictEqual(jobs[0].location, src.jobPostings[0].locationsText);
  assert.strictEqual(jobs[2].postedAt.slice(0, 10), '2026-11-23'); // "Posted Yesterday"
});

test('getJson rejects HTML with reason not-json', async () => {
  await assert.rejects(getJson('https://x', { fetchImpl: fakeFetch('<html>oops</html>') }),
    e => e instanceof SourceError && e.reason === 'not-json');
});

test('getJson rejects a 404 with reason http-404', async () => {
  const fetchImpl = async () => ({ ok: false, status: 404, text: async () => 'nope' });
  await assert.rejects(getJson('https://x', { fetchImpl }), e => e instanceof SourceError && e.reason === 'http-404');
});

test('getJson times out with reason timeout', async () => {
  const fetchImpl = (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  await assert.rejects(getJson('https://x', { fetchImpl, timeoutMs: 50 }), e => e instanceof SourceError && e.reason === 'timeout');
});

test('nodeFetch (default transport) sends POST JSON and reports status', async () => {
  const http = require('http');
  const { nodeFetch } = require('../../src/sources/http');
  let got;
  const srv = http.createServer((req, res) => {
    let d = ''; req.on('data', c => (d += c));
    req.on('end', () => { got = { method: req.method, body: d, ct: req.headers['content-type'], sfm: req.headers['sec-fetch-mode'] }; res.writeHead(req.url === '/missing' ? 404 : 200); res.end('{"a":1}'); });
  });
  await new Promise(r => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const data = await getJson(base + '/x', { method: 'POST', body: { q: 1 }, fetchImpl: nodeFetch });
    assert.deepStrictEqual(data, { a: 1 });
    assert.strictEqual(got.method, 'POST');
    assert.strictEqual(got.body, '{"q":1}');
    assert.strictEqual(got.ct, 'application/json');
    assert.strictEqual(got.sfm, undefined); // Workday blocks clients that send sec-fetch-* headers
    await assert.rejects(getJson(base + '/missing', { fetchImpl: nodeFetch }), e => e.reason === 'http-404');
  } finally { srv.close(); }
});

test('fetchWorkday keeps paging when later pages report total 0 (real Workday behavior)', async () => {
  const board = { company: 'X', ats: 'workday', host: 'x.wd1.myworkdayjobs.com', tenant: 'x', site: 'S' };
  const all = Array.from({ length: 65 }, (_, i) => ({ title: `Job ${i}`, externalPath: `/job/J${i}`, locationsText: '', postedOn: '' }));
  let calls = 0;
  const fetchImpl = async (url, init) => {
    const { offset, limit } = JSON.parse(init.body); calls++;
    return okResponse({ total: offset === 0 ? 65 : 0, jobPostings: all.slice(offset, offset + limit) });
  };
  const jobs = await fetchWorkday(board, { fetchImpl });
  assert.strictEqual(jobs.length, 65);
  assert.strictEqual(calls, 4);
});

// ---- Codex phase-1 review fixes ----
test('an unexpected JSON shape is a board failure, not an empty board', async () => {
  const gh = { company: 'A', ats: 'greenhouse', slug: 'a' }, lv = { company: 'B', ats: 'lever', slug: 'b' };
  const wd = { company: 'C', ats: 'workday', host: 'c.wd1.myworkdayjobs.com', tenant: 'c', site: 'S' };
  await assert.rejects(fetchGreenhouse(gh, { fetchImpl: fakeFetch({ status: 404, error: 'Job board not found' }) }), e => e.reason === 'bad-shape');
  await assert.rejects(fetchLever(lv, { fetchImpl: fakeFetch({ ok: false, error: 'Document not found' }) }), e => e.reason === 'bad-shape');
  await assert.rejects(fetchWorkday(wd, { fetchImpl: fakeFetch({ errorCode: 'X' }) }), e => e.reason === 'bad-shape');
  assert.deepStrictEqual(await fetchGreenhouse(gh, { fetchImpl: fakeFetch({ jobs: [] }) }), []);
});

test('a Workday scan that hit the page cap is marked partial', async () => {
  const board = { company: 'X', ats: 'workday', host: 'x.wd1.myworkdayjobs.com', tenant: 'x', site: 'S' };
  const fetchImpl = async (url, init) => { const { offset, limit } = JSON.parse(init.body); return okResponse({ total: offset === 0 ? 500 : 0, jobPostings: Array.from({ length: limit }, (_, i) => ({ title: 'J', externalPath: `/job/${offset + i}` })) }); };
  const jobs = await fetchWorkday(board, { fetchImpl });
  assert.strictEqual(jobs.length, 200);
  assert.strictEqual(jobs.partial, true);
});

test('nodeFetch rejects (does not crash) on a malformed redirect', async () => {
  const http = require('http');
  const { nodeFetch } = require('../../src/sources/http');
  const srv = http.createServer((req, res) => { res.writeHead(302, { Location: 'http://[' }); res.end(); });
  await new Promise(r => srv.listen(0, r));
  try { await assert.rejects(getJson(`http://127.0.0.1:${srv.address().port}/`, { fetchImpl: nodeFetch }), e => e instanceof SourceError); }
  finally { srv.close(); }
});
