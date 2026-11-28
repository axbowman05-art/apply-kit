const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchBrowser } = require('../../src/fill/browser');
const lever = require('../../src/fill/adapters/lever');
const { sampleProfile } = require('../helpers/sample-profile');

const FX = path.join(__dirname, '..', 'fixtures');
const html = name => fs.readFileSync(path.join(FX, 'pages', name + '.html'), 'utf8');
const ctx = (extra = {}) => ({ navigate: false, profile: sampleProfile(), saved: {}, files: { resume: path.join(FX, 'resumes', 'sample.pdf') }, log: () => {}, ...extra });
const job = { id: 'lv:zoox:53f5297a-fe30-4e1e-ab1c-96db5b23eded', ats: 'lever', company: 'Zoox', applyUrl: 'https://jobs.lever.co/zoox/53f5297a-fe30-4e1e-ab1c-96db5b23eded/apply' };

// Live Lever pages style the invisible hCaptcha frames visibility:hidden (measured 2026-11-24); the saved fixture lost that CSS.
const HIDDEN_HC = '<style>iframe[title*="hCaptcha"]{visibility:hidden}</style>';
let browser, page, out;
test.before(async () => {
  browser = await launchBrowser({ profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ak lv ')), headless: true });
  page = await browser.newPage(); page.setDefaultTimeout(3000);
  await page.route(/^https?:/, r => r.abort());
  await page.setContent(html('lever-zoox').replace('</form>', '<button id="probe" type="button" onclick="window.SUBMITTED=1">x</button></form>').replace('</head>', HIDDEN_HC + '</head>'));
  await page.evaluate(() => { const b = document.getElementById('btn-submit'); if (b) b.addEventListener('click', () => { window.SUBMITTED = 1; }); });
  out = await lever.fill(page, job, ctx());
});
test.after(async () => { await browser.close(); });

test('contact fields come from the profile', async () => {
  assert.strictEqual(await page.inputValue('input[name="name"]'), 'Jordan Rivera');
  assert.strictEqual(await page.inputValue('input[name="email"]'), 'jordan.rivera@example.edu');
  assert.strictEqual(await page.inputValue('input[name="phone"]'), '8145550123');
  assert.strictEqual(await page.inputValue('input[name="urls[LinkedIn]"]'), 'https://linkedin.com/in/jordan-rivera');
});

test('custom card questions are answered from the profile or become Needs', async () => {
  const grad = page.locator('input[name$="[field2]"], textarea[name$="[field2]"]').first();
  assert.strictEqual(await grad.inputValue(), 'May 2028');
  assert.ok(out.needs.some(n => /Export Control/i.test(n.question || '')), JSON.stringify(out.needs.map(n => n.question)));
});

test('a huge school list never becomes a Need with thousands of options', () => {
  for (const n of out.needs) assert.ok(!n.options || n.options.length <= 50, `${n.question}: ${n.options && n.options.length} options`);
});

test('EEO selects use the profile (decline)', async () => {
  assert.strictEqual(await page.inputValue('select[name="eeo[gender]"]'), 'Decline to self-identify');
});

test('Submit is never clicked and an invisible hCaptcha is not flagged', async () => {
  assert.strictEqual(await page.evaluate(() => window.SUBMITTED), undefined);
  assert.ok(!out.needs.some(n => n.kind === 'captcha'));
});

test('a visible hCaptcha challenge is flagged', async () => {
  const p2 = await browser.newPage(); await p2.route(/^https?:/, r => r.abort());
  await p2.setContent(html('lever-zoox').replace('</form>', '<iframe title="hCaptcha challenge" src="https://newassets.hcaptcha.com/x" style="width:400px;height:500px"></iframe></form>'));
  const o = await lever.fill(p2, job, ctx());
  assert.ok(o.needs.some(n => n.kind === 'captcha'));
  await p2.close();
});

test('the resume upload is verified, not assumed', () => {
  // No Lever JavaScript in the fixture, so the upload can't be confirmed: it must be a Need, not "filled".
  assert.ok(!out.filled.includes('resume'));
  assert.ok(out.needs.some(n => n.kind === 'portal_error' && /resume/i.test(n.detail)));
});

test('nothing is typed into a page that is not on Lever', async () => {
  const p2 = await browser.newPage();
  await p2.route('**/*', r => r.request().url().startsWith('https://evil.example.com') ? r.fulfill({ status: 200, contentType: 'text/html', body: html('lever-zoox') }) : r.abort());
  await p2.goto('https://evil.example.com/apply');
  const o = await lever.fill(p2, job, ctx());
  assert.strictEqual(o.needs[0].kind, 'redirect');
  assert.strictEqual(await p2.inputValue('input[name="email"]'), '');
  await p2.close();
});
