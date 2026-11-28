const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createEngine } = require('../../src/fill/engine');
const { createStore } = require('../../src/core/store');
const { sampleProfile } = require('../helpers/sample-profile');

function setup(adapterFill, jobIds = ['a', 'b', 'c']) {
  const store = createStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ak engine ')));
  store.write('profile', sampleProfile());
  store.write('jobs', { jobs: jobIds.map(id => ({ id, ats: 'greenhouse', company: id, title: 't', status: 'new', needs: [], reused: [], history: [] })), accounts: [] });
  const events = [];
  const pages = [];
  const launch = async () => ({
    newPage: async () => { const p = { closed: false, close: async () => { p.closed = true; }, bringToFront: async () => {} }; pages.push(p); return p; },
    close: async () => {},
  });
  const engine = createEngine({ store, adapters: { greenhouse: { fill: adapterFill } }, launch, emit: (type, data) => events.push({ type, data }), ctxFor: () => ({}), watch: () => new Promise(() => {}) });
  const job = id => store.read('jobs').jobs.find(j => j.id === id);
  return { engine, store, events, pages, job };
}
const ready = async () => ({ status: 'ready', needs: [], reused: [], filled: [], screenshot: null });

test('one adapter crash does not stop the batch', async () => {
  const { engine, job } = setup(async (page, j) => { if (j.id === 'b') throw new Error('selector timeout'); return ready(); });
  await engine.run(['a', 'b', 'c'], { mode: 'watch' });
  assert.strictEqual(job('a').status, 'ready');
  assert.strictEqual(job('b').status, 'error');
  assert.strictEqual(job('b').needs[0].kind, 'portal_error');
  assert.strictEqual(job('c').status, 'ready');
});

test('stop() leaves the rest of the batch queued', async () => {
  let engineRef;
  const { engine, job } = setup(async (page, j) => { if (j.id === 'a') engineRef.stop(); return ready(); });
  engineRef = engine;
  await engine.run(['a', 'b', 'c'], { mode: 'watch' });
  assert.strictEqual(job('a').status, 'ready');
  assert.strictEqual(job('b').status, 'queued');
  assert.strictEqual(job('c').status, 'queued');
});

test('3 clean watch-mode fills offer background mode once', async () => {
  const { engine, events, store } = setup(ready, ['a', 'b', 'c', 'd', 'e', 'f']);
  await engine.run(['a', 'b', 'c', 'd', 'e', 'f'], { mode: 'watch' });
  assert.strictEqual(events.filter(e => e.type === 'offer-background').length, 1);
  assert.strictEqual(store.read('profile').mode.offeredBackground, true);
});

test('fills with Needs do not count as clean', async () => {
  const { engine, events } = setup(async () => ({ status: 'needs_you', needs: [{ kind: 'essay' }], reused: [], filled: [] }));
  await engine.run(['a', 'b', 'c'], { mode: 'watch' });
  assert.strictEqual(events.filter(e => e.type === 'offer-background').length, 0);
});

test('ready and needs_you tabs stay open; closed tabs are closed', async () => {
  const outs = { a: await ready(), b: { status: 'needs_you', needs: [{ kind: 'captcha' }], reused: [], filled: [] }, c: { status: 'closed', needs: [], reused: [], filled: [] } };
  const { engine, pages } = setup(async (p, j) => outs[j.id]);
  await engine.run(['a', 'b', 'c'], { mode: 'background' });
  assert.deepStrictEqual(pages.map(p => p.closed), [false, false, true]);
  assert.deepStrictEqual(engine.openTabs().sort(), ['a', 'b']);
});

test('every status change is emitted and recorded in history', async () => {
  const { engine, events, job } = setup(ready, ['a']);
  await engine.run(['a'], { mode: 'watch' });
  assert.deepStrictEqual(events.filter(e => e.type === 'job').map(e => e.data.status), ['queued', 'filling', 'ready']);
  assert.deepStrictEqual(job('a').history.map(h => h.status), ['queued', 'filling', 'ready']);
});

test('a job with no adapter goes to Needs you as unsupported', async () => {
  const { engine, store, job } = setup(ready, ['a']);
  const J = store.read('jobs'); J.jobs[0].ats = 'icims'; store.write('jobs', J);
  await engine.run(['a'], { mode: 'watch' });
  assert.strictEqual(job('a').status, 'needs_you');
  assert.strictEqual(job('a').needs[0].kind, 'unsupported');
});

test('browser start failure is reported in plain words and the jobs stay queued', async () => {
  const { store, events } = setup(ready, ['a']);
  const e2 = createEngine({ store, adapters: {}, launch: async () => { throw Object.assign(new Error('Apply Kit needs Microsoft Edge or Google Chrome. Install one and try again.'), { name: 'BrowserError' }); }, emit: (t, d) => events.push({ type: t, data: d }), ctxFor: () => ({}) });
  await e2.run(['a'], { mode: 'watch' });
  assert.ok(events.some(e => e.type === 'error' && /Edge or Google Chrome/.test(e.data.message)));
  assert.strictEqual(store.read('jobs').jobs[0].status, 'queued');
});

// ---- Task 14: needs-you loop, applied detection, restart ----
const { norm } = require('../../src/core/norm');
function setup14(fill, opts = {}) {
  const s = setup(fill, ['a']);
  const e = createEngine({ store: s.store, adapters: { greenhouse: { fill } }, launch: async () => ({ newPage: async () => { const p = { id: Math.random(), close: async () => {}, bringToFront: async () => {} }; s.pages.push(p); return p; } }),
    emit: (t, d) => s.events.push({ type: t, data: d }), ctxFor: (job, o) => ({ saved: s.store.read('answers', {}), ...o }), watch: opts.watch || (() => new Promise(() => {})) });
  return { ...s, engine: e };
}
const Q = 'Which shift do you prefer?*';

test('answerNeeds saves the answer and the job resumes to ready', async () => {
  const fill = async (page, job, ctx) => (ctx.saved[norm(Q)] ? { status: 'ready', needs: [] } : { status: 'needs_you', needs: [{ kind: 'question', question: Q, options: ['Day', 'Night'] }] });
  const { engine, store, job } = setup14(fill);
  await engine.run(['a'], { mode: 'watch' });
  assert.strictEqual(job('a').status, 'needs_you');
  const out = await engine.answerNeeds('a', [{ question: Q, kind: 'dropdown', value: 'Day', options: ['Day', 'Night'] }]);
  assert.strictEqual(out.status, 'ready');
  assert.strictEqual(store.read('answers')[norm(Q)].value, 'Day');
  assert.strictEqual(job('a').status, 'ready');
});

test('essay answers are used once, never saved', async () => {
  const E = 'Why us?*';
  let seen;
  const fill = async (page, job, ctx) => { seen = ctx.saved[norm(E)]; return seen ? { status: 'ready', needs: [] } : { status: 'needs_you', needs: [{ kind: 'essay', question: E }] }; };
  const { engine, store } = setup14(fill);
  await engine.run(['a'], { mode: 'watch' });
  await engine.answerNeeds('a', [{ question: E, kind: 'essay', value: 'Because rockets.' }]);
  assert.strictEqual(seen.value, 'Because rockets.');
  assert.strictEqual(store.read('answers', {})[norm(E)], undefined);
});

test('resuming reuses the open tab without navigating away', async () => {
  const calls = [];
  const fill = async (page, job, ctx) => { calls.push({ page, navigate: ctx.navigate }); return calls.length === 1 ? { status: 'needs_you', needs: [{ kind: 'captcha' }] } : { status: 'ready', needs: [] }; };
  const { engine } = setup14(fill);
  await engine.run(['a'], { mode: 'watch' });
  await engine.answerNeeds('a', []);
  assert.strictEqual(calls[1].page, calls[0].page);
  assert.strictEqual(calls[1].navigate, false);
});

test('when the user submits, the job is marked applied', async () => {
  let fire;
  const { engine, job, events } = setup14(async () => ({ status: 'ready', needs: [] }), { watch: () => new Promise(r => { fire = r; }) });
  await engine.run(['a'], { mode: 'watch' });
  fire(true); await new Promise(r => setTimeout(r, 20));
  assert.strictEqual(job('a').status, 'applied');
  assert.match(job('a').appliedAt, /^\d{4}-\d{2}-\d{2}/);
  assert.ok(events.some(e => e.type === 'job' && e.data.status === 'applied'));
});

test('on startup, unfinished fills go back to new; ready jobs stay ready without a tab', () => {
  const { store } = setup(ready, ['a', 'b', 'c']);
  const J = store.read('jobs'); J.jobs[0].status = 'ready'; J.jobs[1].status = 'filling'; J.jobs[2].status = 'queued'; store.write('jobs', J);
  const e = createEngine({ store, adapters: {}, launch: async () => ({}), emit: () => {} });
  const after = store.read('jobs').jobs.map(j => j.status);
  assert.deepStrictEqual(after, ['ready', 'new', 'new']);
  assert.deepStrictEqual(e.openTabs(), []);
});

test('refill fills a ready job again in a new tab', async () => {
  let n = 0;
  const { engine, job } = setup14(async () => { n++; return { status: 'ready', needs: [] }; });
  await engine.run(['a'], { mode: 'watch' });
  await engine.refill('a');
  assert.strictEqual(n, 2);
  assert.strictEqual(job('a').status, 'ready');
});

// ---- Codex phase-2 review: engine robustness ----
test('a closed browser fails that job cleanly, relaunches, and the batch continues', async () => {
  const s = setup(ready, ['a', 'b']);
  let launches = 0, first = true;
  const e = createEngine({ store: s.store, adapters: { greenhouse: { fill: ready } }, emit: () => {}, ctxFor: () => ({}), watch: () => new Promise(() => {}),
    launch: async () => { launches++; return { newPage: async () => { if (first) { first = false; throw new Error('Target page, context or browser has been closed'); } return { close: async () => {}, isClosed: () => false }; } }; } });
  await e.run(['a', 'b'], { mode: 'watch' });
  assert.strictEqual(s.job('a').status, 'error');
  assert.strictEqual(s.job('b').status, 'ready');
  assert.strictEqual(launches, 2);
});

test('resuming after the user closed the tab opens a fresh one and keeps the one-time answers', async () => {
  const E = 'Why us?*';
  const calls = [];
  const fill = async (page, job, ctx) => { calls.push({ page, navigate: ctx.navigate, essay: ctx.saved[norm(E)] }); return calls.length === 1 ? { status: 'needs_you', needs: [{ kind: 'essay', question: E }] } : { status: 'ready', needs: [] }; };
  const { engine } = setup14(fill);
  await engine.run(['a'], { mode: 'watch' });
  calls[0].page.isClosed = () => true;
  await engine.answerNeeds('a', [{ question: E, kind: 'essay', value: 'Rockets.' }]);
  assert.notStrictEqual(calls[1].page, calls[0].page);
  assert.notStrictEqual(calls[1].navigate, false);
  assert.strictEqual(calls[1].essay.value, 'Rockets.');
});

test('a job already being filled is not filled twice at once', async () => {
  let release, n = 0;
  const fill = async () => { n++; await new Promise(r => { release = r; }); return { status: 'ready', needs: [] }; };
  const { engine } = setup14(fill);
  const first = engine.run(['a'], { mode: 'watch' });
  await new Promise(r => setTimeout(r, 20));
  const second = await engine.refill('a');
  assert.strictEqual(second.busy, true);
  release(); await first;
  assert.strictEqual(n, 1);
});

test('a browser the user closed is relaunched instead of reused', async () => {
  const s = setup(ready, ['a', 'b']);
  let launches = 0; const listeners = {};
  const e = createEngine({ store: s.store, adapters: { greenhouse: { fill: ready } }, emit: () => {}, ctxFor: () => ({}), watch: () => new Promise(() => {}),
    launch: async () => { launches++; return { ctx: { on: (ev, f) => { listeners[ev] = f; } }, newPage: async () => ({ close: async () => {}, isClosed: () => false }) }; } });
  await e.run(['a'], { mode: 'watch' });
  listeners.close(); // user closed Edge
  await e.run(['b'], { mode: 'watch' });
  assert.strictEqual(launches, 2);
});
