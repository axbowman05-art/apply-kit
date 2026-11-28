const test = require('node:test');
const assert = require('node:assert');
const { refreshSources } = require('../../src/sources/index');

const ok = body => ({ ok: true, status: 200, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const search = { jobType: 'internship', term: 'Summer 2027', classStanding: 'junior', fieldPack: 'mechanical-engineering', keywords: [] };

test('one broken board does not stop the refresh', async () => {
  const boards = [
    { company: 'Acme', ats: 'greenhouse', slug: 'acme', fields: ['mechanical-engineering'] },
    { company: 'Broken', ats: 'greenhouse', slug: 'broken', fields: ['mechanical-engineering'] },
    { company: 'Beta', ats: 'lever', slug: 'beta', fields: ['mechanical-engineering'] },
  ];
  const fetchImpl = async url => {
    if (url.includes('/broken/')) return ok('<html>maintenance</html>');
    if (url.includes('greenhouse')) return ok({ jobs: [{ id: 1, title: 'ME Intern', location: { name: 'Erie, PA' }, absolute_url: 'https://a/1' }] });
    return ok([{ id: 'x', text: 'Design Intern', categories: { location: 'Remote' }, hostedUrl: 'https://b/x', createdAt: 0 }]);
  };
  const r = await refreshSources(boards, search, { fetchImpl });
  assert.strictEqual(r.raw.length, 2);
  assert.deepStrictEqual(r.failed, [{ company: 'Broken', reason: 'not-json' }]);
  assert.deepStrictEqual([...r.okBoards].sort(), ['gh:acme', 'lv:beta']);
});

test('only boards tagged with the user field are fetched', async () => {
  const boards = [
    { company: 'Acme', ats: 'greenhouse', slug: 'acme', fields: ['mechanical-engineering'] },
    { company: 'Taxco', ats: 'greenhouse', slug: 'taxco', fields: ['accounting-finance'] },
  ];
  const seen = [];
  const fetchImpl = async url => { seen.push(url); return ok({ jobs: [] }); };
  await refreshSources(boards, search, { fetchImpl });
  assert.strictEqual(seen.length, 1);
  assert.match(seen[0], /acme/);
});

test('a custom-keyword search (no field pack) fetches every board', async () => {
  const boards = [{ company: 'A', ats: 'greenhouse', slug: 'a', fields: ['x'] }, { company: 'B', ats: 'greenhouse', slug: 'b', fields: ['y'] }];
  let n = 0;
  await refreshSources(boards, { ...search, fieldPack: null, keywords: ['robotics'] }, { fetchImpl: async () => { n++; return ok({ jobs: [] }); } });
  assert.strictEqual(n, 2);
});

test('a partial scan loads jobs but does not count as a complete board', async () => {
  const boards = [{ company: 'Big', ats: 'workday', host: 'big.wd1.myworkdayjobs.com', tenant: 'big', site: 'S', fields: ['mechanical-engineering'] }];
  const fetchImpl = async (url, init) => { const { offset, limit } = JSON.parse(init.body); return ok({ total: offset === 0 ? 900 : 0, jobPostings: Array.from({ length: limit }, (_, i) => ({ title: 'J', externalPath: `/job/${offset + i}` })) }); };
  const r = await refreshSources(boards, search, { fetchImpl });
  assert.strictEqual(r.raw.length, 200);
  assert.strictEqual(r.okBoards.size, 0);
  assert.deepStrictEqual(r.failed, []);
});
