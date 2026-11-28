const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApi, registerHandlers, CHANNELS } = require('../../src/main/ipc');
const { createStore } = require('../../src/core/store');
const { defaultProfile } = require('../../src/core/profile');
const { sampleProfile } = require('../helpers/sample-profile');

function deps(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ak ipc '));
  const store = createStore(dir);
  store.write('profile', sampleProfile());
  const calls = { run: [], batch: [] };
  const engine = { run: async (ids, o) => { calls.run.push({ ids, o }); }, openTabs: () => ['gh:a:1'], answerNeeds: async () => ({ status: 'ready' }), refill: async () => ({}), focus: async () => true, stop: () => {},
    ensureBrowser: async () => true, browser: { newPage: async () => ({ goto: async () => {}, close: async () => {} }) }, markApplied: () => {}, _internal: { update: () => {} } };
  return {
    store, engine, calls, filesDir: path.join(dir, 'files'),
    boards: [{ company: 'Acme', ats: 'greenhouse', slug: 'acme', fields: ['mechanical-engineering'] }],
    refreshSources: async () => ({ raw: [{ id: 'gh:acme:1', source: 'greenhouse', ats: 'greenhouse', company: 'Acme', title: 'Mechanical Engineering Intern Summer 2027', location: 'Erie, PA', url: 'u', applyUrl: 'u' }], failed: [{ company: 'Broken', reason: 'timeout' }], okBoards: new Set(['gh:acme']) }),
    scanHandshake: async () => ({ raw: [], needLogin: true }),
    handshakeApplyBatch: async (page, jobs, ctx, opts) => { calls.batch.push(opts); return jobs.map(j => ({ id: j.id, status: 'applied', needs: [] })); },
    secrets: { setPassword: () => {}, getPassword: () => null, clear: () => {} },
    dialog: { pick: async () => null }, shell: { openExternal: () => {}, openPath: () => {} },
    app: { version: () => '0.1.0' }, updater: { check: async () => ({ upToDate: true }) }, ctxFor: () => ({}),
    parseResumeFile: async () => ({ person: {}, education: [{}], work: [], skills: [] }),
    ...over,
  };
}

test('every channel the UI uses is registered', () => {
  const names = [];
  registerHandlers({ handle: n => names.push(n) }, createApi(deps()));
  for (const ch of ['profile.get', 'profile.problems', 'profile.save', 'profile.parseResume', 'profile.pickFile', 'location.parse', 'password.set', 'password.has', 'password.clear',
    'jobs.all', 'jobs.list', 'jobs.refresh', 'jobs.skip', 'jobs.restore', 'jobs.toggleDream', 'fill.start', 'fill.stop', 'fill.focus', 'fill.answer', 'fill.refill',
    'handshake.signIn', 'handshake.apply', 'settings.setBackground', 'app.version', 'app.checkUpdates', 'shell.openExternal', 'shell.openScreenshot']) assert.ok(names.includes(ch), ch);
  assert.deepStrictEqual(names.sort(), [...CHANNELS].sort());
});

test('profile.save always stores progress and reports what is missing', async () => {
  const d = deps(); const api = createApi(d);
  const p = defaultProfile(); p.person.firstName = 'Sam';
  const r = await api['profile.save'](p);
  assert.strictEqual(r.ok, false);
  assert.ok(r.problems.includes('Add your email'));
  assert.strictEqual(d.store.read('profile').person.firstName, 'Sam');
});

test('jobs.refresh merges postings, reports failed boards and Handshake login', async () => {
  const d = deps(); const api = createApi(d);
  const r = await api['jobs.refresh']();
  assert.strictEqual(r.added, 1);
  assert.deepStrictEqual(r.failed, [{ company: 'Broken', reason: 'timeout' }]);
  assert.strictEqual(r.handshake, 'needs-login');
  assert.strictEqual(d.store.read('jobs').jobs.length, 1);
});

test('jobs.list returns visible jobs with badges and whether their tab is open', async () => {
  const d = deps(); const api = createApi(d);
  await api['jobs.refresh']();
  const list = await api['jobs.list']();
  assert.strictEqual(list.length, 1);
  assert.deepStrictEqual(list[0].badges, ['auto-fill']);
  assert.strictEqual(list[0].tabOpen, false);
});

test('fill.start hands the ids to the engine without waiting for the batch', async () => {
  const d = deps(); const api = createApi(d);
  assert.strictEqual(await api['fill.start'](['x', 'y'], 'background'), true);
  assert.deepStrictEqual(d.calls.run, [{ ids: ['x', 'y'], o: { mode: 'background' } }]);
});

test('handshake.apply is the confirmed path', async () => {
  const d = deps(); const api = createApi(d);
  const J = { jobs: [{ id: 'hs:1', ats: 'handshake', quick: 'quick-resume', company: 'A', title: 'T', status: 'new', needs: [], history: [] }], accounts: [] };
  d.store.write('jobs', J);
  const r = await api['handshake.apply'](['hs:1']);
  assert.deepStrictEqual(d.calls.batch, [{ confirmed: true }]);
  assert.strictEqual(r[0].status, 'applied');
});

test('only src/main/ipc.js passes confirmed: true', () => {
  const hits = [];
  const walk = d => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith('.js') && /confirmed:\s*true/.test(fs.readFileSync(p, 'utf8'))) hits.push(path.relative(path.join(__dirname, '..', '..'), p)); } };
  walk(path.join(__dirname, '..', '..', 'src'));
  assert.deepStrictEqual(hits, [path.join('src', 'main', 'ipc.js')]);
});

test('handlers turn crashes into plain messages', async () => {
  const handlers = {};
  registerHandlers({ handle: (n, f) => { handlers[n] = f; } }, { ...createApi(deps()), 'jobs.all': async () => { throw new Error('disk full\n at x.js:1'); } });
  await assert.rejects(handlers['jobs.all']({}), e => e.message === 'disk full');
});

test('preload exposes exactly the IPC channels', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'preload.js'), 'utf8');
  const list = JSON.parse(src.match(/const CHANNELS = (\[[\s\S]*?\]);/)[1]);
  assert.deepStrictEqual([...list].sort(), [...CHANNELS].sort());
});

test('jobs.refresh only keeps postings that match the search (boards list everything)', async () => {
  const d = deps({ refreshSources: async () => ({ raw: [
    { id: 'gh:acme:1', source: 'greenhouse', ats: 'greenhouse', company: 'Acme', title: 'Mechanical Engineering Intern Summer 2027', location: 'Erie, PA', url: 'u' },
    { id: 'gh:acme:2', source: 'greenhouse', ats: 'greenhouse', company: 'Acme', title: 'Senior Accountant', location: 'Erie, PA', url: 'u' },
    { id: 'gh:acme:3', source: 'greenhouse', ats: 'greenhouse', company: 'Acme', title: 'Software Engineering Intern', location: 'Erie, PA', url: 'u' },
  ], failed: [], okBoards: new Set(['gh:acme']) }) });
  const r = await createApi(d)['jobs.refresh']();
  assert.strictEqual(r.added, 1);
  assert.deepStrictEqual(d.store.read('jobs').jobs.map(j => j.id), ['gh:acme:1']);
});

// ---- final review ----
test('handshake.apply only sends quick-apply jobs that are still eligible', async () => {
  const d = deps(); const api = createApi(d);
  d.store.write('jobs', { jobs: [
    { id: 'hs:1', ats: 'handshake', quick: 'quick-resume', company: 'A', title: 'T', status: 'new', needs: [], history: [] },
    { id: 'hs:2', ats: 'handshake', quick: 'quick-questions', company: 'B', title: 'T', status: 'new', needs: [], history: [] },
    { id: 'hs:3', ats: 'handshake', quick: 'quick-resume', company: 'C', title: 'T', status: 'applied', needs: [], history: [] },
  ], accounts: [] });
  let sent;
  d.handshakeApplyBatch = async (page, jobs) => { sent = jobs.map(j => j.id); return jobs.map(j => ({ id: j.id, status: 'applied', needs: [] })); };
  await createApi(d)['handshake.apply'](['hs:1', 'hs:2', 'hs:3']);
  assert.deepStrictEqual(sent, ['hs:1']);
});

test('refresh does not overwrite job changes made while it was fetching', async () => {
  const d = deps();
  d.store.write('jobs', { jobs: [{ id: 'gh:acme:1', source: 'greenhouse', ats: 'greenhouse', company: 'Acme', title: 'Mechanical Engineering Intern Summer 2027', location: 'Erie, PA', url: 'u', status: 'ready', needs: [], history: [] }], accounts: [] });
  d.refreshSources = async () => {
    const J = d.store.read('jobs'); J.jobs[0].status = 'applied'; J.accounts.push('x.wd1.myworkdayjobs.com'); d.store.write('jobs', J); // happens during the fetch
    return { raw: [{ id: 'gh:acme:1', source: 'greenhouse', ats: 'greenhouse', company: 'Acme', title: 'Mechanical Engineering Intern Summer 2027', location: 'Erie, PA', url: 'u' }], failed: [], okBoards: new Set(['gh:acme']) };
  };
  await createApi(d)['jobs.refresh']();
  const J = d.store.read('jobs');
  assert.strictEqual(J.jobs[0].status, 'applied');
  assert.deepStrictEqual(J.accounts, ['x.wd1.myworkdayjobs.com']);
});

test('screenshots open only from inside the screenshot folder', async () => {
  const opened = [];
  const d = deps({ shell: { openExternal: () => {}, openPath: p => opened.push(p) } });
  d.shotsDir = path.join(os.tmpdir(), 'ak shots');
  const api = createApi(d);
  await api['shell.openScreenshot'](path.join(os.tmpdir(), 'ak shots-evil', 'x.png'));
  await api['shell.openScreenshot'](path.join(d.shotsDir, '..', 'x.png'));
  await api['shell.openScreenshot'](path.join(d.shotsDir, 'job.png'));
  assert.deepStrictEqual(opened, [path.join(d.shotsDir, 'job.png')]);
});

test('profile file names can never point outside the files folder', () => {
  const { fileIn } = require('../../src/main/ipc');
  const dir = path.join(os.tmpdir(), 'ak files');
  assert.strictEqual(fileIn(dir, 'resume.pdf'), path.join(dir, 'resume.pdf'));
  assert.strictEqual(fileIn(dir, '..\..\secrets.txt'), path.join(dir, 'secrets.txt'));
  assert.strictEqual(fileIn(dir, '../../etc/passwd'), path.join(dir, 'passwd'));
  assert.strictEqual(fileIn(dir, ''), null);
});
