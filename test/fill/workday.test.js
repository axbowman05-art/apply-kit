const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchBrowser } = require('../../src/fill/browser');
const { SubmitBlocked } = require('../../src/fill/guard');
const H = require('../../src/fill/adapters/workday/helpers');
const workday = require('../../src/fill/adapters/workday/index');
const { questions } = require('../../src/fill/adapters/workday/questions');
const { outcomeCollector } = require('../../src/fill/adapters/common');
const { sampleProfile } = require('../helpers/sample-profile');

const FX = path.join(__dirname, '..', 'fixtures', 'pages');
const load = async name => { await page.setContent(fs.readFileSync(path.join(FX, name + '.html'), 'utf8')); await page.evaluate(() => { delete window.CLICKED; delete window.CREATE; }); };
const job = { id: 'wd:acme:/job/X', ats: 'workday', company: 'Acme', url: 'https://acme.wd1.myworkdayjobs.com/Ext/job/X', applyUrl: 'https://acme.wd1.myworkdayjobs.com/Ext/job/X' };
const ctx = (extra = {}) => ({ navigate: false, profile: sampleProfile(), saved: {}, files: {}, log: () => {}, password: () => null, accounts: [], addAccount: () => {}, ...extra });

let browser, page;
test.before(async () => { browser = await launchBrowser({ profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ak wd ')), headless: true }); page = await browser.newPage(); page.setDefaultTimeout(2500); });
test.after(async () => { await browser.close(); });

test('step() reads the progress bar', async () => {
  await load('wd-info');
  assert.strictEqual(await H.step(page), 'My Information');
  await load('wd-review');
  assert.strictEqual(await H.step(page), 'Review');
});

test('next() on the Review page refuses: the footer button is Submit there', async () => {
  await load('wd-review');
  await assert.rejects(H.next(page), SubmitBlocked);
  assert.strictEqual(await page.evaluate(() => window.CLICKED), undefined);
});

test('next() clicks Save and Continue on normal pages', async () => {
  await load('wd-info');
  await H.next(page, { settleMs: 0 });
  assert.strictEqual(await page.evaluate(() => window.CLICKED), 1);
});

test('readField: empty dropdown is null, filled dropdown is its value', async () => {
  await load('wd-questions');
  assert.strictEqual(await H.readField(page.locator('[data-automation-id="formField-q1"]')), null);
  assert.deepStrictEqual(await H.readField(page.locator('[data-automation-id="formField-q2"]')), { kind: 'dropdown', value: 'No' });
});

test('fieldKey prefixes a short label with the nearest heading', async () => {
  await load('wd-questions');
  assert.strictEqual(await H.fieldKey(page.locator('[data-automation-id="formField-q4"]')), 'Most recent internship dates > From');
});

test('questions(): fills what it can, flags required unknowns, leaves answered ones', async () => {
  await load('wd-questions');
  const c = outcomeCollector(ctx());
  await questions(page, c, ctx(), job);
  assert.strictEqual(await page.inputValue('[data-automation-id="formField-q5"] input'), 'https://linkedin.com/in/jordan-rivera');
  assert.ok(c.needs.some(n => /Which shift/.test(n.question)), JSON.stringify(c.needs));
  assert.ok(!c.needs.some(n => /sponsorship/.test(n.question)));
});

test('sign-in page with "ask me each time" is a login Need', async () => {
  await load('wd-signin');
  const out = await workday.fill(page, job, ctx());
  assert.strictEqual(out.status, 'needs_you');
  assert.strictEqual(out.needs[0].kind, 'login');
  assert.strictEqual(await page.evaluate(() => window.CREATE), undefined);
});

const serveAt = async (url, name) => {
  await page.unroute('**/*').catch(() => {});
  await page.route('**/*', r => r.request().url() === url ? r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(path.join(FX, name + '.html'), 'utf8') }) : r.abort());
  await page.goto(url);
  await page.unroute('**/*');
};

test('the saved password is only typed into a real Workday page', async () => {
  await serveAt('https://evil.example.com/login', 'wd-signin');
  const p = sampleProfile(); p.password.mode = 'saved';
  const out = await workday.fill(page, job, ctx({ profile: p, password: () => 'Secret#123' }));
  assert.strictEqual(out.needs[0].kind, 'login');
  assert.strictEqual(await page.inputValue('[data-automation-id="password"]'), '');
});

test('saved password + new tenant creates the account (email, password, verify) and records the host', async () => {
  await serveAt('https://acme.wd1.myworkdayjobs.com/Ext/login', 'wd-signin');
  const added = [];
  const p = sampleProfile(); p.password.mode = 'saved';
  const o = await workday.fill(page, job, ctx({ profile: p, password: () => 'Secret#123', addAccount: h => added.push(h) }));
  assert.strictEqual(await page.inputValue('[data-automation-id="email"]'), 'jordan.rivera@example.edu');
  assert.strictEqual(await page.inputValue('[data-automation-id="password"]'), 'Secret#123');
  assert.strictEqual(await page.inputValue('[data-automation-id="verifyPassword"]'), 'Secret#123');
  assert.strictEqual(await page.evaluate(() => window.CREATE), 1);
  assert.deepStrictEqual(added, ['acme.wd1.myworkdayjobs.com']);
});

test('email verification is an email_code Need', async () => {
  await load('wd-verify');
  const out = await workday.fill(page, job, ctx());
  assert.strictEqual(out.needs[0].kind, 'email_code');
});

test('already on Review: ready, nothing clicked', async () => {
  await load('wd-review');
  const out = await workday.fill(page, job, ctx());
  assert.strictEqual(out.status, 'ready');
  assert.strictEqual(await page.evaluate(() => window.CLICKED), undefined);
});

test('waits for a slow posting page to load its Apply button', async () => {
  await page.setContent('<div id="root">loading…</div><script>setTimeout(()=>{document.getElementById("root").innerHTML=\'<a data-automation-id="adventureButton" href="#" onclick="window.APPLIED=1;return false">Apply</a>\'},1500)</script>');
  await page.evaluate(() => { delete window.APPLIED; });
  await workday.fill(page, job, ctx());
  assert.strictEqual(await page.evaluate(() => window.APPLIED), 1);
});

test('next() only clicks a footer button it recognizes as Save and Continue / Next', async () => {
  await page.setContent('<div data-automation-id="progressBarActiveStep">My Experience</div><div data-automation-id="pageFooter"><button type="button" data-automation-id="pageFooterNextButton" onclick="window.CLICKED=1">Apply Now</button></div>');
  await assert.rejects(H.next(page, { settleMs: 0 }), SubmitBlocked);
  assert.strictEqual(await page.evaluate(() => window.CLICKED), undefined);
});

test('nothing is filled on a page that is not on Workday', async () => {
  await serveAt('https://evil.example.com/apply', 'wd-questions');
  const out = await workday.fill(page, job, ctx());
  assert.strictEqual(out.needs[0].kind, 'redirect');
  assert.strictEqual(await page.inputValue('[data-automation-id="formField-q5"] input'), '');
});
