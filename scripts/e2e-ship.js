// Ship gate: drives the REAL app (Electron + IPC + engine + live boards + Edge) through several live
// applications, twice. Never submits (the guard blocks it).
//   Pass 1: fill each job. Questions the app hasn't seen become "Needs you"; the script answers them
//           the way a user would in Review (first option, or a short test text).
//   Pass 2: fill the same jobs again from scratch. Anything already answered must now fill by itself:
//           a non-essay question still asked here is a FAIL.
// Usage:
//   node scripts/e2e-ship.js <dataDir> [--gh=3] [--lv=2] [--wd=0] [--skip=Company A,Company B] [--ids=id1,id2] [--out=<dir>]
//   Workday: when the site needs a sign-in or email code, the script waits (up to 10 min) for you to do it in Edge.
//   E2E_EXE=<path to installed Apply Kit.exe> tests the packaged app instead of the source tree.
// <dataDir> is kept between runs (profile, saved answers, jobs), so a second run reuses what it learned.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron } = require('playwright-core');
const { sampleProfile } = require('../test/helpers/sample-profile');

const arg = (k, d) => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const TERMINAL = ['ready', 'needs_you', 'error', 'closed', 'applied'];
const BAD_NEEDS = ['portal_error', 'unsupported'];

(async () => {
  const ud = process.argv[2] && !process.argv[2].startsWith('--') ? path.resolve(process.argv[2]) : null;
  if (!ud) { console.error('usage: node scripts/e2e-ship.js <dataDir> [--gh=3] [--lv=2] [--ids=a,b]'); process.exit(2); }
  const out = arg('out', fs.mkdtempSync(path.join(os.tmpdir(), 'ak ship ')));
  fs.mkdirSync(out, { recursive: true });
  if (!fs.existsSync(path.join(ud, 'profile.json'))) { // first run: the made-up sample student
    fs.mkdirSync(path.join(ud, 'files'), { recursive: true });
    const p = sampleProfile();
    p.location = { text: 'anywhere, remote ok', filter: { anywhere: true, remote: true, include: { states: [], cities: [] }, exclude: { states: [] } } };
    fs.copyFileSync(path.join(__dirname, '..', 'test', 'fixtures', 'resumes', 'sample.pdf'), path.join(ud, 'files', 'resume.pdf'));
    fs.writeFileSync(path.join(ud, 'profile.json'), JSON.stringify(p, null, 2));
  }

  const exe = process.env.E2E_EXE;
  const app = await _electron.launch({ executablePath: exe || require('electron'), args: exe ? [] : [path.join(__dirname, '..')], env: { ...process.env, APPKIT_USERDATA: ud } });
  app.process().stderr.on('data', d => process.stdout.write('[app-err] ' + d));
  const win = await app.firstWindow();
  const uiErrors = [];
  win.on('pageerror', e => uiErrors.push(e.message));
  const shot = async name => fs.writeFileSync(path.join(out, name.replace(/[^\w.-]+/g, '_') + '.png'), Buffer.from(await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64')), 'base64'));
  const step = m => console.log(`[${new Date().toTimeString().slice(0, 8)}] ${m}`);
  const getJob = id => win.evaluate(async id => (await window.api.jobs.all()).find(j => j.id === id), id);
  const fmt = n => `${n.kind}: ${(n.question || n.detail || '').replace(/\s+/g, ' ').slice(0, 90)}`;
  let failed = false;
  const results = [];
  // Sign-in / email-code steps are the person's job: wait for them, then pick the fill back up (like "Keep going").
  const PERSON = ['login', 'email_code'];
  const waitForPerson = async (id, j) => {
    for (let t = 0; t < 20 && (j.needs || []).some(n => PERSON.includes(n.kind)); t++) {
      if (t === 0) step(`  >>> ${j.company}: SIGN IN in the Edge window (${(j.needs.find(n => PERSON.includes(n.kind)).detail || '').slice(0, 80)}). Waiting…`);
      await new Promise(r => setTimeout(r, 45000));
      await win.evaluate(id => window.api.fill.answer(id, []), id); // "Keep going": same tab, so a sign-in in progress isn't closed
      j = await getJob(id);
    }
    return j;
  };

  try {
    await win.waitForSelector('nav');
    let ids = arg('ids', '').split(',').filter(Boolean);
    if (!ids.length) {
      await win.evaluate(() => { location.hash = 'jobs'; });
      await win.getByRole('button', { name: 'Refresh jobs' }).click();
      step('refreshing jobs from live boards…');
      await win.waitForSelector('#refresh-msg .banner', { timeout: 300000 });
      step('refresh: ' + (await win.locator('#refresh-msg').innerText()).replace(/\s+/g, ' '));
      const want = { greenhouse: +arg('gh', 3), lever: +arg('lv', 2), workday: +arg('wd', 0) };
      const skip = arg('skip', '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      ids = await win.evaluate(async ([want, skip]) => {
        const seen = new Set(skip), picked = [];
        for (const j of await window.api.jobs.list()) { // one job per company, newest list order
          const c = String(j.company).toLowerCase();
          if (!want[j.ats] || seen.has(c)) continue;
          seen.add(c); want[j.ats]--; picked.push(j.id);
        }
        return picked;
      }, [want, skip]);
    }
    if (!ids.length) throw new Error('no jobs to test');
    step('jobs under test: ' + ids.join(', '));

    // ---- Pass 1
    for (const id of ids) {
      const job = await getJob(id);
      step(`PASS 1 ${job.company} — ${job.title}`);
      let r = await win.evaluate(id => window.api.fill.refill(id), id);
      let j = await getJob(id);
      j = await waitForPerson(id, j);
      const first = (j.needs || []).map(fmt);
      // Answer what the app asked, like a user in Review.
      const answers = (j.needs || []).filter(n => ['question', 'essay'].includes(n.kind)).map(n => ({
        question: n.question,
        kind: n.kind === 'essay' ? 'essay' : n.options?.length ? 'dropdown' : 'text',
        value: n.options?.length ? (n.options.find(o => /^no/i.test(o)) || n.options[0]) : n.kind === 'essay' ? 'Test essay answer.' : 'Test answer',
        options: n.options,
      }));
      if (answers.length) { step(`  answering ${answers.length} new question(s)`); r = await win.evaluate(([id, a]) => window.api.fill.answer(id, a), [id, answers]); j = await getJob(id); }
      await shot(`p1-${job.company}`);
      results.push({ id, company: job.company, ats: job.ats, p1Status: j.status, p1First: first, p1After: (j.needs || []).map(fmt), answered: answers.length });
    }

    // ---- Pass 2: same jobs, from scratch
    for (const res of results) {
      step(`PASS 2 ${res.company}`);
      await win.evaluate(id => window.api.fill.refill(id), res.id);
      const j = await waitForPerson(res.id, await getJob(res.id));
      res.p2Status = j.status;
      res.p2Needs = (j.needs || []).map(fmt);
      res.problems = [];
      if (!TERMINAL.includes(j.status) || j.status === 'error') res.problems.push('status ' + j.status);
      if (j.status === 'closed' || res.p1Status === 'closed') res.problems.push('posting closed: not a real test, pick another job');
      for (const n of j.needs || []) {
        if (BAD_NEEDS.includes(n.kind)) res.problems.push('broke: ' + fmt(n));
        if (n.kind === 'question') res.problems.push('asked again: ' + fmt(n));
      }
      await shot(`p2-${res.company}`);
    }
  } catch (e) { failed = true; console.log('E2E FAILED: ' + e.message); await shot('fail').catch(() => {}); }

  console.log('\n================ SHIP TEST RESULTS ================');
  for (const r of results) {
    const ok = r.problems && !r.problems.length;
    if (!ok) failed = true;
    console.log(`\n${ok ? 'PASS' : 'FAIL'}  ${r.company} (${r.ats})  ${r.id}`);
    console.log(`  pass 1: ${r.p1Status}; first asked ${r.p1First.length}, answered ${r.answered}; left: ${JSON.stringify(r.p1After)}`);
    if (r.p2Status) console.log(`  pass 2: ${r.p2Status}; left: ${JSON.stringify(r.p2Needs)}`);
    for (const p of r.problems || []) console.log('  !! ' + p);
  }
  if (uiErrors.length) { failed = true; console.log('\nUI errors: ' + uiErrors.join(' | ')); }
  console.log(`\n${failed ? 'FAILED' : 'ALL PASSED'} — screenshots: ${out}\ndata dir: ${ud}`);
  await app.close().catch(() => {});
  process.exit(failed ? 1 : 0);
})();
