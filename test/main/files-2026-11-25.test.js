// 2026-11-25: stored files keep their own names (recruiters see them), and no cover letter is
// ever attached (one letter isn't right for every company; a KPMG letter went to Northrop).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApi, storedFile, safeName } = require('../../src/main/ipc');
const { createStore } = require('../../src/core/store');
const { sampleProfile } = require('../helpers/sample-profile');
const { launchBrowser } = require('../../src/fill/browser');
const greenhouse = require('../../src/fill/adapters/greenhouse');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ak files '));

test('a picked file keeps its own name, one file per kind', async () => {
  const dir = tmp();
  const src = path.join(dir, 'Jordan Rivera Transcript.pdf');
  const src2 = path.join(dir, 'Newer Transcript.PDF');
  fs.writeFileSync(src, 'a'); fs.writeFileSync(src2, 'b');
  const store = createStore(dir); store.write('profile', sampleProfile());
  let pick = src;
  const api = createApi({ store, engine: { openTabs: () => [] }, filesDir: path.join(dir, 'files'), dialog: { pick: async () => pick } });
  assert.strictEqual(await api['profile.pickFile']('transcript'), 'Jordan Rivera Transcript.pdf');
  pick = src2;
  assert.strictEqual(await api['profile.pickFile']('transcript'), 'Newer Transcript.pdf');
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'files', 'transcript')), ['Newer Transcript.pdf']);
});

test('file names are made safe and never leave the files folder', () => {
  assert.strictEqual(safeName('C:\\Users\\me\\My: Resume?.pdf', 'resume'), 'My Resume.pdf');
  assert.strictEqual(safeName('/x/...pdf', 'resume'), 'resume.pdf');
  const dir = tmp();
  assert.strictEqual(storedFile(dir, 'resume', '../../evil.pdf'), path.join(dir, 'evil.pdf'));
});

test('older profiles with files/resume.pdf still find their file', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'resume.pdf'), 'x');
  assert.strictEqual(storedFile(dir, 'resume', 'resume.pdf'), path.join(dir, 'resume.pdf'));
  fs.mkdirSync(path.join(dir, 'resume')); fs.writeFileSync(path.join(dir, 'resume', 'Mine.pdf'), 'y');
  assert.strictEqual(storedFile(dir, 'resume', 'Mine.pdf'), path.join(dir, 'resume', 'Mine.pdf'));
});

test('Greenhouse: an optional cover letter is left empty; a required one asks the user', async () => {
  const browser = await launchBrowser({ profileDir: tmp(), headless: true });
  try {
    const page = await browser.newPage(); page.setDefaultTimeout(3000);
    await page.route(/^https?:/, r => r.abort());
    const html = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'pages', 'gh-rocketlab.html'), 'utf8');
    const ctx = { navigate: false, profile: sampleProfile(), saved: {}, files: { resume: path.join(__dirname, '..', 'fixtures', 'resumes', 'sample.pdf') }, log: () => {} };
    const job = { id: 'gh:rocketlab:1', ats: 'greenhouse', company: 'Rocket Lab', title: 'Intern' };
    await page.setContent(html);
    let out = await greenhouse.fill(page, job, ctx);
    assert.ok(!out.needs.some(n => n.question === 'Cover letter'));
    assert.strictEqual(await page.locator('input#cover_letter').evaluate(e => e.files.length).catch(() => 0), 0);
    await page.setContent(html.replace('aria-labelledby="upload-label-cover_letter" aria-required="false"', 'aria-labelledby="upload-label-cover_letter" aria-required="true"'));
    out = await greenhouse.fill(page, job, ctx);
    const need = out.needs.find(n => n.question === 'Cover letter');
    assert.ok(need && /Rocket Lab/.test(need.detail));
  } finally { await browser.close(); }
});
