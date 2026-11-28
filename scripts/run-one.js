// Dev tool: run ONE adapter against a live posting in a visible browser, print the Outcome, screenshot it.
// Never submits (the guard blocks it).
//   node scripts/run-one.js <jobId> [--profile=path.json] [--resume=path.pdf] [--keep]
// jobId examples: gh:rocketlab:7984600003   lv:palantir:<uuid>   wd:3m:/job/...   (workday needs --url=<posting url>)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchBrowser } = require('../src/fill/browser');
const { sampleProfile } = require('../test/helpers/sample-profile');

const arg = (k, d) => (process.argv.find(a => a.startsWith(`--${k}=`)) || `--${k}=${d}`).slice(k.length + 3);
(async () => {
  const jobId = process.argv[2] || '';
  if (!/^(gh|lv|wd):/.test(jobId)) { console.error('jobId must start with gh:, lv: or wd: (Handshake has no single-job fill to run here)'); process.exit(1); }
  const ats = { gh: 'greenhouse', lv: 'lever', wd: 'workday' }[jobId.split(':')[0]];
  const adapter = require(`../src/fill/adapters/${ats === 'workday' ? 'workday/index' : ats}`);
  const profile = arg('profile', '') ? JSON.parse(fs.readFileSync(arg('profile', ''), 'utf8')) : sampleProfile();
  const resume = arg('resume', path.join(__dirname, '..', 'test', 'fixtures', 'resumes', 'sample.pdf'));
  const savedFile = arg('saved', '');
  const saved = savedFile && fs.existsSync(savedFile) ? JSON.parse(fs.readFileSync(savedFile, 'utf8')) : {};
  const shots = fs.mkdtempSync(path.join(os.tmpdir(), 'ak run '));
  const b = await launchBrowser({ profileDir: path.join(os.homedir(), '.applykit-dev-profile') });
  const page = await b.newPage();
  page.setDefaultTimeout(10000);
  const job = { id: jobId, ats, company: arg('company', jobId.split(':')[1]), title: '', url: arg('url', ''), applyUrl: arg('url', '') };
  const t0 = Date.now();
  const out = await adapter.fill(page, job, { profile, saved, files: { resume }, log: m => console.log('  log:', m), screenshotPath: () => path.join(shots, 'outcome.png'), password: () => null, accounts: [] });
  const shot = path.join(shots, 'final.png');
  await page.screenshot({ path: shot, fullPage: true });
  console.log(JSON.stringify({ status: out.status, seconds: Math.round((Date.now() - t0) / 1000), filled: out.filled, reused: out.reused, needs: out.needs.map(n => `${n.kind}: ${(n.question || n.detail || '').slice(0, 110)}${n.options ? ' [' + n.options.slice(0, 6).join(' / ') + ']' : ''}`) }, null, 1));
  console.log('screenshot: ' + shot);
  if (!process.argv.includes('--keep')) await b.close();
  process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
