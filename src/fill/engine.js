// The fill engine: works through a queue of jobs one at a time, each in its own browser tab.
// Adapters fill a page and return an Outcome; they never submit. Tabs for "ready" and "needs you"
// jobs stay open so the user can check and click Submit themselves; we watch for the thank-you page.
const { watchForConfirmation, isConfirmed } = require('./confirm');
const { saveAnswer } = require('../core/answers');
const { norm } = require('../core/norm');

const KEEP_OPEN = new Set(['ready', 'needs_you']);
const UNSUPPORTED = { kind: 'unsupported', detail: "Apply Kit can't fill this kind of application site. Open it and apply yourself." };
// Every ready / needs-you tab stays open until the user submits it. A big "Select all" kept dozens of heavy
// application tabs open and ran a friend's computer out of memory (2026-11-27): stop opening new ones at this many.
const MAX_OPEN_TABS = 5;
const short = e => String((e && e.message) || e).split('\n')[0].slice(0, 200);

function createEngine({ store, adapters, launch, emit = () => {}, ctxFor = () => ({}), watch = watchForConfirmation, confirmed = isConfirmed, maxOpen = MAX_OPEN_TABS }) {
  let browser = null, stopping = false;
  const tabs = new Map(); // jobId -> page

  const readJobs = () => store.read('jobs', { jobs: [], accounts: [] });
  const getJob = id => readJobs().jobs.find(j => j.id === id);
  function update(id, patch, note = '') {
    const J = readJobs();
    const j = J.jobs.find(x => x.id === id);
    if (!j) return null;
    Object.assign(j, patch);
    if (patch.status) (j.history ||= []).push({ at: new Date().toISOString(), status: patch.status, note });
    store.write('jobs', J);
    emit('job', j);
    return j;
  }

  // Startup: tabs from a previous run are gone. Unfinished fills go back to "new"; "ready" stays ready (UI offers Refill).
  (() => {
    const J = readJobs();
    let changed = false;
    for (const j of J.jobs) if (j.status === 'filling' || j.status === 'queued') { j.status = 'new'; (j.history ||= []).push({ at: new Date().toISOString(), status: 'new', note: 'Apply Kit was closed before this finished' }); changed = true; }
    if (changed) store.write('jobs', J);
  })();

  function countClean(mode, outcome) {
    if (mode !== 'watch' || outcome.status !== 'ready' || outcome.needs.length) return;
    const p = store.read('profile');
    if (!p) return;
    p.mode.cleanWatchRuns = (p.mode.cleanWatchRuns || 0) + 1;
    if (p.mode.cleanWatchRuns >= 3 && !p.mode.offeredBackground) { p.mode.offeredBackground = true; emit('offer-background', {}); }
    store.write('profile', p);
  }

  // A tab leaves the open-tab count when its job is submitted or skipped, so close it too (after a moment, so the
  // thank-you page can be seen); otherwise "fill the next ones" would keep piling up tabs. Codex review 2026-11-27.
  function release(id, delayMs) {
    const p = tabs.get(id);
    tabs.delete(id);
    if (!isOpen(p)) return;
    const t = setTimeout(() => { if (![...tabs.values()].includes(p)) p.close().catch(() => {}); }, delayMs);
    t.unref?.();
  }
  function markApplied(id, note = 'You submitted it') {
    release(id, 15000);
    return update(id, { status: 'applied', appliedAt: new Date().toISOString(), needs: [] }, note);
  }

  // Watch a ready / needs-you tab until the user submits (thank-you page) or the tab goes away.
  // One watcher per page: answerNeeds re-fills in the same tab.
  const watched = new WeakSet();
  const confirmedDuringFill = new WeakSet(); // thank-you page seen while an in-place refill was running
  function watchTab(id, page) {
    if (watched.has(page)) return;
    watched.add(page);
    Promise.resolve(watch(page, { shouldStop: () => tabs.get(id) !== page, requireChange: true })).then(done => {
      if (!done || tabs.get(id) !== page) return;
      const status = getJob(id)?.status;
      if (KEEP_OPEN.has(status)) markApplied(id);
      else if (status === 'filling') confirmedDuringFill.add(page); // fillOneInner applies it when the refill ends
    }).catch(() => {}).finally(() => watched.delete(page));
  }

  // A background refresh may have started the browser minimized: bring its window up for watch-mode work.
  async function reveal(page, mode) {
    if (mode !== 'watch' || !browser || !browser.hidden || typeof browser.show !== 'function') return;
    try { await browser.show(page); browser.hidden = false; } catch {}
  }
  async function openPage(mode = 'watch') {
    const page = await browser.newPage();
    await reveal(page, mode);
    return page;
  }

  // opts.page: reuse this tab (resume in place, no navigation). opts.extraSaved: one-time answers (essays).
  const busy = new Set(); // one fill at a time per job (run / refill / answerNeeds can overlap)
  const isOpen = p => p && !(p.isClosed && p.isClosed());

  async function fillOne(job, mode, opts = {}) {
    if (busy.has(job.id)) return { status: 'filling', busy: true, needs: [] };
    busy.add(job.id);
    try { return await fillOneInner(job, mode, opts); } finally { busy.delete(job.id); }
  }

  async function fillOneInner(job, mode, opts) {
    update(job.id, { status: 'filling' });
    const adapter = adapters[job.ats];
    let outcome, page = null, startedConfirmed = false;
    if (!adapter) outcome = { status: 'needs_you', needs: [UNSUPPORTED], reused: [], filled: [] };
    else {
      try { // everything for this job, including opening its tab, stays inside this job's error boundary
        const reuse = isOpen(opts.page) ? opts.page : null; // the user may have closed the tab
        if (reuse) { page = reuse; startedConfirmed = await Promise.resolve(confirmed(reuse)).catch(() => false); }
        else {
          const old = tabs.get(job.id);
          if (old) { tabs.delete(job.id); await old.close().catch(() => {}); }
          if (!(await ensureBrowser(mode))) throw new Error('The browser could not be started.');
          page = await openPage(mode);
        }
        const ctx = ctxFor(job, { mode });
        if (opts.extraSaved) ctx.saved = { ...(ctx.saved || {}), ...opts.extraSaved };
        if (reuse) ctx.navigate = false;
        outcome = await adapter.fill(page, getJob(job.id), ctx);
      } catch (e) {
        if (/has been closed|Target closed|browser.*(closed|disconnected)/i.test(String(e && e.message))) { browser = null; tabs.clear(); } // relaunch next time
        outcome = { status: 'error', needs: [{ kind: 'portal_error', detail: 'Something went wrong on this site: ' + short(e) }], reused: [], filled: [] };
      }
    }
    outcome = { needs: [], reused: [], filled: [], screenshot: null, ...outcome };
    // The user submitted while we were re-filling in place: that wins. The watcher may not have polled yet,
    // so check the page itself once more before it can be closed.
    const submittedMeanwhile = page && (confirmedDuringFill.has(page)
      || (opts.page === page && !startedConfirmed && outcome.status !== 'applied' && await Promise.resolve(confirmed(page)).catch(() => false)));
    if (submittedMeanwhile) {
      confirmedDuringFill.delete(page);
      markApplied(job.id);
      return { ...outcome, status: 'applied', needs: [] };
    }
    if (page) {
      if (KEEP_OPEN.has(outcome.status)) tabs.set(job.id, page);
      else { tabs.delete(job.id); await page.close().catch(() => {}); }
    }
    if (outcome.status === 'applied') { markApplied(job.id, 'Applied'); return outcome; }
    const hasEssay = !!getJob(job.id)?.hasEssay || outcome.needs.some(n => n.kind === 'essay');
    update(job.id, { status: outcome.status, needs: outcome.needs, reused: outcome.reused, screenshot: outcome.screenshot, hasEssay },
      outcome.needs.map(n => n.detail || n.kind).join('; '));
    countClean(mode, outcome);
    if (KEEP_OPEN.has(outcome.status) && page) watchTab(job.id, page);
    return outcome;
  }

  let launching = null; // one launch shared by everyone asking at the same time
  async function ensureBrowser(mode) {
    if (browser) return true;
    if (!launching) launching = (async () => {
      try {
        const b = await launch({ visible: mode === 'watch' });
        // If the user closes Edge/Chrome, forget it so the next fill opens a fresh one.
        if (b && b.ctx && typeof b.ctx.on === 'function') b.ctx.on('close', () => { if (browser === b) { browser = null; tabs.clear(); } });
        if (b) b.hidden = mode !== 'watch';
        browser = b;
        return true;
      } catch (e) { emit('error', { message: e.name === 'BrowserError' ? e.message : 'Could not start the browser: ' + short(e) }); return false; }
      finally { launching = null; }
    })();
    return launching;
  }

  // After "Stop after this one" the rest stay "queued" (the Review screen offers to fill them);
  // `running` tells the UI whether a batch is actually working, and 'run-done' says when it ends.
  // One batch at a time: a second "Fill" while one is working joins its queue (double-clicks are harmless,
  // and a pending "Stop after this one" is not reset).
  let running = false;
  const pending = [];
  const openCount = () => [...tabs].filter(([, p]) => isOpen(p)).length;
  const limit = () => { const open = openCount(); return { open, max: maxOpen, full: open >= maxOpen }; }; // { id, mode }: each job keeps the mode it was asked for
  async function run(jobIds, { mode = 'watch' } = {}) {
    const fresh = jobIds.filter(id => { const s = getJob(id)?.status; return s && s !== 'filling' && !pending.some(q => q.id === id); });
    for (const id of fresh) update(id, { status: 'queued' });
    pending.push(...fresh.map(id => ({ id, mode })));
    if (running) return;
    stopping = false;
    running = true;
    try {
      if (!(await ensureBrowser(mode))) return; // jobs stay "queued"; Review offers "Fill them now" once a browser is installed
      while (pending.length && !stopping) {
        const next = pending.shift();
        const job = getJob(next.id);
        if (!job || job.status !== 'queued') continue; // skipped/removed while waiting
        if (openCount() >= maxOpen) { // too many tabs waiting on the user: the rest stay "queued" for "Fill the next ones"
          emit('tabs-full', { open: openCount(), max: maxOpen, queued: pending.length + 1 });
          break;
        }
        await fillOne(job, next.mode);
      }
    } finally { pending.length = 0; running = false; emit('run-done', {}); }
  }

  // The user answered "Needs you" items: remember non-essay answers, then pick the job back up.
  async function answerNeeds(id, answers = [], { mode = 'watch' } = {}) {
    if (getJob(id)?.status === 'applied') return { status: 'applied', needs: [] }; // the user already submitted in that tab
    let saved = store.read('answers', {});
    const once = {};
    for (const a of answers) {
      if (!a || a.value === undefined || a.value === '') continue;
      if (a.kind === 'essay') once[norm(a.question)] = { kind: 'text', value: a.value, question: a.question };
      else saved = saveAnswer(saved, a.question, { kind: a.kind === 'radio' ? 'radio' : a.kind, value: a.value, options: a.options });
    }
    store.write('answers', saved);
    if (!(await ensureBrowser(mode))) return { status: getJob(id)?.status };
    const page = tabs.get(id);
    return fillOne(getJob(id), mode, { page, extraSaved: once });
  }

  async function refill(id, { mode = 'watch' } = {}) {
    if (!(await ensureBrowser(mode))) return { status: getJob(id)?.status };
    return fillOne(getJob(id), mode);
  }

  return {
    run, answerNeeds, refill, markApplied, limit,
    stop() { stopping = true; },
    closeTab(id) { release(id, 0); },
    openTabs: () => [...tabs].filter(([, p]) => isOpen(p)).map(([id]) => id),
    async focus(id) {
      const p = tabs.get(id);
      if (!isOpen(p)) { tabs.delete(id); return false; } // closed by hand: the UI opens the link instead
      try { await reveal(p, 'watch'); await p.bringToFront(); return true; } catch { tabs.delete(id); return false; } // un-minimize first
    },
    get browser() { return browser; },
    get running() { return running; },
    ensureBrowser, openPage,
    _internal: { update, getJob, fillOne, tabs },
  };
}

module.exports = { createEngine, MAX_OPEN_TABS };
