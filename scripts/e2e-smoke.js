// End-to-end smoke test of the REAL app (Electron + IPC + engine + live job boards + Edge), with the made-up
// sample student. Refreshes jobs, fills ONE live Greenhouse posting, and checks it lands in Review. Never submits.
//   node scripts/e2e-smoke.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron } = require('playwright-core');
const { sampleProfile } = require('../test/helpers/sample-profile');

(async () => {
  const out = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'ak e2e '));
  fs.mkdirSync(out, { recursive: true });
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ak e2e data '));
  const p = sampleProfile();
  p.location = { text: 'anywhere, remote ok', filter: { anywhere: true, remote: true, include: { states: [], cities: [] }, exclude: { states: [] } } };
  fs.mkdirSync(path.join(ud, 'files'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'test', 'fixtures', 'resumes', 'sample.pdf'), path.join(ud, 'files', 'resume.pdf'));
  fs.writeFileSync(path.join(ud, 'profile.json'), JSON.stringify(p, null, 2));

  // E2E_EXE=<packaged Apply Kit.exe> tests the built app instead of the source tree.
  const exe = process.env.E2E_EXE;
  const app = await _electron.launch({ executablePath: exe || require('electron'), args: exe ? [] : [path.join(__dirname, '..')], env: { ...process.env, APPKIT_USERDATA: ud } });
  app.process().stdout.on('data', d => process.stdout.write('[app] ' + d)); app.process().stderr.on('data', d => process.stdout.write('[app-err] ' + d));
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', e => errors.push(e.message));
  const shot = async name => fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64')), 'base64'));
  const step = m => console.log(`[${new Date().toTimeString().slice(0, 8)}] ${m}`);
  let ok = false, status = '';
  try {
    await win.waitForSelector('nav');
    await win.evaluate(() => { location.hash = 'jobs'; });
    await win.getByRole('button', { name: 'Refresh jobs' }).click();
    step('refreshing jobs from live boards…');
    await win.waitForSelector('#refresh-msg .banner', { timeout: 300000 });
    step('refresh: ' + (await win.locator('#refresh-msg').innerText()).replace(/\s+/g, ' '));
    await shot('1-jobs');
    const rows = win.locator('tbody tr');
    step(`job rows: ${await rows.count()}`);
    let target = null;
    const ids = await win.evaluate(async () => (await window.api.jobs.list()).filter(j => j.ats === 'greenhouse').slice(0, 1).map(j => j.id));
    if (!ids.length) throw new Error('no Greenhouse job in the list');
    target = ids[0];
    step('filling ' + target);
    await win.evaluate(id => window.api.fill.start([id], 'watch'), target);
    for (let t = 0; t < 120; t++) {
      status = await win.evaluate(async id => (await window.api.jobs.all()).find(j => j.id === id).status, target);
      if (['ready', 'needs_you', 'error', 'closed'].includes(status)) break;
      await new Promise(r => setTimeout(r, 1000));
    }
    step('fill result: ' + status);
    await win.evaluate(() => { location.hash = 'review'; });
    await win.waitForTimeout(1500);
    await shot('2-review');
    const job = await win.evaluate(async id => (await window.api.jobs.all()).find(j => j.id === id), target);
    step('needs: ' + JSON.stringify((job.needs || []).map(n => `${n.kind}: ${(n.question || n.detail || '').slice(0, 70)}`), null, 1));
    step('UI errors: ' + (errors.join(' | ') || 'none'));
    if (status !== 'ready' && status !== 'needs_you') throw new Error('fill ended as ' + status);
    if (errors.length) throw new Error('UI errors: ' + errors.join(' | '));
    ok = true;
  } catch (e) { console.log('E2E FAILED: ' + e.message); await shot('fail').catch(() => {}); }
  await app.close();
  console.log('screenshots: ' + out);
  process.exit(ok ? 0 : 1);
})();
