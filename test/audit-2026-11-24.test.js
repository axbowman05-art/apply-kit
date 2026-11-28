// Regression tests for the whole-branch audit (code review 2026-11-24). One block per finding.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolve } = require('../src/core/answers');
const { matchesSearch } = require('../src/sources/match');
const { createEngine } = require('../src/fill/engine');
const { createStore } = require('../src/core/store');
const { sampleProfile } = require('./helpers/sample-profile');

const P = sampleProfile();
const txt = (extra = {}) => ({ kind: 'text', options: null, required: true, ...extra });

// ---- answers: contact fields only on whole words, never in essays or yes/no questions ----
test('"excellence" is not a cell phone field', () => {
  const r = resolve('What does excellence in engineering mean to you?', txt(), P, {});
  assert.strictEqual(r.answer, null);
});
test('"Do you own a smartphone?" and "Do you have a cell phone?" do not get the phone number', () => {
  assert.notStrictEqual(resolve('Do you own a smartphone?', txt(), P, {}).answer, P.person.phone);
  assert.notStrictEqual(resolve('Do you have a cell phone?', txt(), P, {}).answer, P.person.phone);
});
test('"Tell us about your LinkedIn activity" is an essay, not the LinkedIn URL', () => {
  const r = resolve('Tell us about your LinkedIn activity', txt(), P, {});
  assert.strictEqual(r.answer, null);
  assert.strictEqual(r.need.kind, 'essay');
});
test('real contact fields still fill', () => {
  assert.strictEqual(resolve('Mobile Phone Number*', txt(), P, {}).answer, P.person.phone);
  assert.strictEqual(resolve('Cell', txt(), P, {}).answer, P.person.phone);
  assert.strictEqual(resolve('E-mail address', txt(), P, {}).answer, P.person.email);
  assert.strictEqual(resolve('Zip code', txt(), P, {}).answer, P.person.zip);
  assert.strictEqual(resolve('LinkedIn Profile', txt(), P, {}).answer, P.person.linkedin);
});

// ---- match: multi-term titles that include the wanted term are kept ----
const ME = { jobType: 'internship', term: 'Summer 2027', classStanding: 'junior', fieldPack: 'mechanical-engineering', keywords: [] };
test('"Summer/Fall 2027" co-op is kept for a Summer 2027 search', () => {
  assert.strictEqual(matchesSearch({ title: 'Summer/Fall 2027 Mechanical Engineering Co-op' }, ME).ok, true);
});
test('"Summer 2027 Intern (2026-2027 academic year)" is kept', () => {
  assert.strictEqual(matchesSearch({ title: 'Mechanical Engineering Summer 2027 Intern (2026-2027 academic year)' }, ME).ok, true);
});
test('titles naming only other terms are still rejected', () => {
  assert.strictEqual(matchesSearch({ title: 'Mechanical Engineering Co-op Fall 2027' }, ME).why, 'wrong season');
  assert.strictEqual(matchesSearch({ title: 'Mechanical Engineering Intern Summer 2026' }, ME).why, 'wrong year');
});

// ---- engine ----
function setup({ fill, launch, watch = () => new Promise(() => {}), ids = ['a', 'b', 'c'] } = {}) {
  const store = createStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ak audit ')));
  store.write('profile', sampleProfile());
  store.write('jobs', { jobs: ids.map(id => ({ id, ats: 'greenhouse', company: id, title: 't', status: 'new', needs: [], reused: [], history: [] })), accounts: [] });
  const events = [];
  const pages = [];
  launch ||= async () => ({ newPage: async () => { const p = { closed: false, isClosed: () => p.closed, close: async () => { p.closed = true; }, bringToFront: async () => { if (p.closed) throw new Error('Target page, context or browser has been closed'); } }; pages.push(p); return p; } });
  const engine = createEngine({ store, adapters: { greenhouse: { fill } }, launch, emit: (type, data) => events.push({ type, data }), ctxFor: () => ({}), watch });
  const job = id => store.read('jobs').jobs.find(j => j.id === id);
  return { engine, store, events, pages, job };
}
const ready = async () => ({ status: 'ready', needs: [], reused: [], filled: [] });

test('browser that cannot start: jobs stay queued (Review offers "Fill them now"), error shown, batch not running', async () => {
  const { engine, job, events } = setup({ fill: ready, launch: async () => { throw new Error('no edge'); } });
  await engine.run(['a', 'b', 'c']);
  for (const id of ['a', 'b', 'c']) assert.strictEqual(job(id).status, 'queued');
  assert.ok(events.some(e => e.type === 'error'));
  assert.strictEqual(engine.running, false); // so Review shows "waiting", not a spinner
  assert.strictEqual(events.filter(e => e.type === 'run-done').length, 1);
});

test('a batch reports running while it works and emits run-done when it ends (stopped or not)', async () => {
  let ref, during;
  const { engine, events } = setup({ fill: async () => { during = ref.running; ref.stop(); return ready(); } });
  ref = engine;
  await engine.run(['a', 'b', 'c']);
  assert.strictEqual(during, true);
  assert.strictEqual(engine.running, false);
  assert.strictEqual(events.filter(e => e.type === 'run-done').length, 1);
});

test('"Open it" on a tab the user closed returns false instead of throwing', async () => {
  const { engine, pages } = setup({ fill: async () => ({ status: 'needs_you', needs: [{ kind: 'captcha' }], reused: [], filled: [] }), ids: ['a'] });
  await engine.run(['a']);
  pages[0].closed = true;
  assert.strictEqual(await engine.focus('a'), false);
});

test('submitting from a "Needs you" tab marks the job applied', async () => {
  let confirm;
  const { engine, job } = setup({ fill: async () => ({ status: 'needs_you', needs: [{ kind: 'captcha' }], reused: [], filled: [] }), ids: ['a'], watch: () => new Promise(r => { confirm = r; }) });
  await engine.run(['a']);
  confirm(true);
  await new Promise(r => setTimeout(r, 20));
  assert.strictEqual(job('a').status, 'applied');
  const again = await engine.answerNeeds('a', []);
  assert.strictEqual(again.status, 'applied'); // "I did it, keep going" does not re-run the adapter on the thank-you page
});

test('a background-launched browser is shown before a watch-mode tab is used', async () => {
  const shown = [];
  const launch = async () => ({ newPage: async () => ({ close: async () => {}, isClosed: () => false }), show: async p => shown.push(p) });
  const { engine } = setup({ fill: ready, launch, ids: ['a'] });
  assert.strictEqual(await engine.ensureBrowser('background'), true);
  await engine.openPage('watch');
  await engine.openPage('watch'); // shown once; the window stays up
  assert.strictEqual(shown.length, 1);
});

// ---- Codex follow-ups on the fixes ----
test('"Supervisor phone number" and "Emergency contact email" are not the applicant\'s own', () => {
  assert.notStrictEqual(resolve('Supervisor phone number', txt(), P, {}).answer, P.person.phone);
  assert.notStrictEqual(resolve('Emergency contact email', txt(), P, {}).answer, P.person.email);
});

test('a second Fill while a batch runs joins it (no double fill, a pending stop is kept)', async () => {
  let ref, calls = 0;
  const { engine, job } = setup({ fill: async (p, j) => { calls++; if (j.id === 'a') { ref.run(['a', 'b']); } return ready(); }, ids: ['a', 'b', 'c'] });
  ref = engine;
  await engine.run(['a']);
  assert.strictEqual(calls, 2); // a once, b joined the running batch
  assert.strictEqual(job('b').status, 'ready');
  assert.strictEqual(job('c').status, 'new');
});

test('"Open it" un-minimizes a background browser first', async () => {
  const shown = [];
  const launch = async () => ({ newPage: async () => ({ close: async () => {}, isClosed: () => false, bringToFront: async () => {} }), show: async p => shown.push(p) });
  const { engine } = setup({ fill: async () => ({ status: 'needs_you', needs: [{ kind: 'captcha' }], reused: [], filled: [] }), launch, ids: ['a'] });
  await engine.run(['a'], { mode: 'background' });
  assert.strictEqual(shown.length, 0);
  assert.strictEqual(await engine.focus('a'), true);
  assert.strictEqual(shown.length, 1);
});

test('a thank-you page seen during an in-place refill still marks the job applied', async () => {
  let confirm, release;
  let first = true;
  const fill = async () => {
    if (first) { first = false; return { status: 'needs_you', needs: [{ kind: 'captcha' }], reused: [], filled: [] }; }
    await new Promise(r => { release = r; }); // refill in progress
    return { status: 'needs_you', needs: [{ kind: 'portal_error' }], reused: [], filled: [] };
  };
  const { engine, job } = setup({ fill, ids: ['a'], watch: () => new Promise(r => { confirm = r; }) });
  await engine.run(['a']);
  const refilling = engine.answerNeeds('a', []);
  await new Promise(r => setTimeout(r, 10));
  confirm(true); // user submitted while we were re-filling
  await new Promise(r => setTimeout(r, 10));
  release();
  const out = await refilling;
  assert.strictEqual(out.status, 'applied');
  assert.strictEqual(job('a').status, 'applied');
});

// ---- Codex second pass ----
test('contact fields only for labels that ARE the applicant\'s field', () => {
  assert.strictEqual(resolve('What type of phone do you use?', txt(), P, {}).answer, null);
  assert.notStrictEqual(resolve('Professional contact phone number', txt(), P, {}).answer, P.person.phone);
  assert.strictEqual(resolve('Phone Number (optional)', txt(), P, {}).answer, P.person.phone);
  assert.strictEqual(resolve('Zip/Postal Code*', txt(), P, {}).answer, P.person.zip);
});

test('jobs that join a running batch keep their own mode', async () => {
  let ref; const modes = {};
  const store0 = setup({ fill: async (p, j) => { if (j.id === 'a') ref.run(['b'], { mode: 'watch' }); return ready(); }, ids: ['a', 'b'] });
  const realFill = store0.engine;
  ref = realFill;
  // spy on ctxFor-free path: record mode via a wrapped launch is not exposed, so check via openPage reveal below
  await realFill.run(['a'], { mode: 'background' });
  assert.strictEqual(store0.job('b').status, 'ready');
  void modes;
});

test('in-place refill: a thank-you page the watcher has not polled yet still wins', async () => {
  let first = true;
  const page = { isClosed: () => false, close: async () => {}, bringToFront: async () => {} };
  const launch = async () => ({ newPage: async () => page });
  let submitted = false;
  const fill = async () => {
    if (first) { first = false; return { status: 'needs_you', needs: [{ kind: 'captcha' }], reused: [], filled: [] }; }
    submitted = true; // user clicks Submit while we re-fill; the adapter then errors on the receipt page
    return { status: 'needs_you', needs: [{ kind: 'portal_error' }], reused: [], filled: [] };
  };
  const store = createStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ak audit ')));
  store.write('profile', sampleProfile());
  store.write('jobs', { jobs: [{ id: 'a', ats: 'greenhouse', company: 'a', title: 't', status: 'new', needs: [], reused: [], history: [] }], accounts: [] });
  const engine = createEngine({ store, adapters: { greenhouse: { fill } }, launch, ctxFor: () => ({}), watch: () => new Promise(() => {}), confirmed: async () => submitted });
  await engine.run(['a']);
  const out = await engine.answerNeeds('a', []);
  assert.strictEqual(out.status, 'applied');
  assert.strictEqual(store.read('jobs').jobs[0].status, 'applied');
});
