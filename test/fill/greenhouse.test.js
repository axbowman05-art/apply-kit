const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchBrowser } = require('../../src/fill/browser');
const greenhouse = require('../../src/fill/adapters/greenhouse');
const { watchForConfirmation } = require('../../src/fill/confirm');
const { sampleProfile } = require('../helpers/sample-profile');

const FX = path.join(__dirname, '..', 'fixtures');
const page_ = name => fs.readFileSync(path.join(FX, 'pages', name + '.html'), 'utf8');
const ctx = (extra = {}) => ({ navigate: false, profile: sampleProfile(), saved: {}, files: { resume: path.join(FX, 'resumes', 'sample.pdf') }, log: () => {}, ...extra });
const job = { id: 'gh:pacificfusion:4515017009', ats: 'greenhouse', company: 'Pacific Fusion', title: 'Intern' };

let browser, page;
test.before(async () => { browser = await launchBrowser({ profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ak gh ')), headless: true }); page = await browser.newPage(); page.setDefaultTimeout(3000); await page.route(/^https?:/, r => r.abort()); });
test.after(async () => { await browser.close(); });

test('fills contact fields from the profile and flags what it cannot answer', async () => {
  await page.setContent(page_('gh-pacificfusion'));
  const out = await greenhouse.fill(page, job, ctx());
  assert.strictEqual(await page.inputValue('#first_name'), 'Jordan');
  assert.strictEqual(await page.inputValue('#last_name'), 'Rivera');
  assert.strictEqual(await page.inputValue('#email'), 'jordan.rivera@example.edu');
  assert.strictEqual(await page.inputValue('#phone'), '8145550123');
  assert.strictEqual(out.status, 'needs_you');
  assert.ok(out.needs.some(n => /U\.S\. Person/.test(n.question || '')), JSON.stringify(out.needs.map(n => n.question)));
});

test('text questions are answered from the profile; optional unknowns are left alone', async () => {
  await page.setContent(page_('gh-pacificfusion'));
  const out = await greenhouse.fill(page, job, ctx());
  assert.strictEqual(await page.inputValue('#question_8593070009'), 'https://linkedin.com/in/jordan-rivera'); // LinkedIn Profile
  assert.strictEqual(await page.inputValue('#question_8593071009'), ''); // Website (optional, unknown)
  assert.ok(!out.needs.some(n => /Anything else/.test(n.question || '')));
  assert.ok(!out.needs.some(n => /^Website/.test(n.question || '')));
});

test('a required checkbox group becomes a Need', async () => {
  await page.setContent(page_('gh-rocketlab'));
  const out = await greenhouse.fill(page, { ...job, id: 'gh:rocketlab:7984600003', company: 'Rocket Lab' }, ctx());
  assert.ok(out.needs.some(n => /Engineering Organization Involvement/.test(n.question || '')), JSON.stringify(out.needs.map(n => n.question)));
});

test('a visible hCaptcha is a captcha Need', async () => {
  await page.setContent(page_('gh-pacificfusion').replace('</form>', '<iframe src="https://newassets.hcaptcha.com/captcha/v1/x" style="width:300px;height:80px"></iframe></form>'));
  const out = await greenhouse.fill(page, job, ctx());
  assert.ok(out.needs.some(n => n.kind === 'captcha'));
});

test('a closed posting is reported closed', async () => {
  await page.setContent('<html><body><h1>Sorry, but this job is no longer accepting applications.</h1></body></html>');
  const out = await greenhouse.fill(page, job, ctx());
  assert.strictEqual(out.status, 'closed');
});

test('a page with no form is a portal problem, not a crash', async () => {
  await page.setContent('<html><body><p>Loading...</p></body></html>');
  const out = await greenhouse.fill(page, job, ctx());
  assert.strictEqual(out.status, 'needs_you');
  assert.strictEqual(out.needs[0].kind, 'portal_error');
});

test('the Submit button is never clicked', async () => {
  await page.setContent(page_('gh-pacificfusion').replace('</form>', '<button id="sub" type="submit" onclick="window.SUBMITTED=1">Submit application</button></form>'));
  await greenhouse.fill(page, job, ctx());
  assert.strictEqual(await page.evaluate(() => window.SUBMITTED), undefined);
});

test('applyUrl builds the direct Greenhouse form URL from the job id', () => {
  assert.strictEqual(greenhouse.applyUrl({ id: 'gh:rocketlab:7984600003', applyUrl: 'https://www.rocketlabusa.com/careers?gh_jid=7984600003' }), 'https://job-boards.greenhouse.io/rocketlab/jobs/7984600003');
});

test('watchForConfirmation sees a thank-you page', async () => {
  await page.setContent('<h1>Thank you for applying!</h1>');
  assert.strictEqual(await watchForConfirmation(page, { timeoutMs: 1000 }), true);
});

test('watchForConfirmation does not fire on a normal page', async () => {
  await page.setContent('<h1>Review your application</h1>');
  assert.strictEqual(await watchForConfirmation(page, { timeoutMs: 500 }), false);
});

test('options are never read from the hidden phone-country list', async () => {
  await page.setContent(page_('gh-pacificfusion'));
  const out = await greenhouse.fill(page, job, ctx());
  assert.ok(!out.needs.some(n => (n.options || []).some(o => /Afghanistan|\+93/.test(o))), JSON.stringify(out.needs.map(n => n.options)));
});

test('school options are fuzzy-matched to the profile school', () => {
  const { pickSchool } = greenhouse;
  const opts = ['Pennsylvania State University - Erie, The Behrend College', 'Pennsylvania State University - Harrisburg', 'Pennsylvania State University - University Park'];
  assert.strictEqual(pickSchool(opts, 'Pennsylvania State University, The Behrend College'), opts[0]);
  assert.strictEqual(pickSchool(opts, 'Penn State'), null);
  assert.strictEqual(pickSchool(['Ohio State University', 'Oklahoma State University'], 'State University'), null);
});

test('a resume upload the page rejects becomes a Need (never silently missing)', async () => {
  // The fixture has no upload JavaScript, so the file name never appears: that must be reported.
  await page.setContent(page_('gh-pacificfusion'));
  const out = await greenhouse.fill(page, job, ctx());
  assert.ok(out.needs.some(n => n.kind === 'portal_error' && /resume/i.test(n.detail)), JSON.stringify(out.needs.map(n => n.detail)));
  assert.ok(!out.filled.includes('resume'));
});

test('applyUrl for a job found elsewhere (Handshake) uses its own Greenhouse link', () => {
  assert.strictEqual(greenhouse.applyUrl({ id: 'hs:123', applyUrl: 'https://job-boards.greenhouse.io/acme/jobs/9' }), 'https://job-boards.greenhouse.io/acme/jobs/9');
});

test('nothing is typed into a page that is not on Greenhouse', async () => {
  const p2 = await browser.newPage();
  await p2.route('**/*', r => r.request().url().startsWith('https://evil.example.com') ? r.fulfill({ status: 200, contentType: 'text/html', body: page_('gh-pacificfusion') }) : r.abort());
  await p2.goto('https://evil.example.com/apply');
  const out = await greenhouse.fill(p2, job, ctx());
  assert.strictEqual(out.status, 'needs_you');
  assert.strictEqual(out.needs[0].kind, 'redirect');
  assert.strictEqual(await p2.inputValue('#first_name'), '');
  await p2.close();
});

test('location picks the right state, not just the right city', () => {
  const { pickLocation } = greenhouse;
  assert.strictEqual(pickLocation(['Springfield, Missouri, United States', 'Springfield, Illinois, United States'], 'Springfield', 'IL'), 'Springfield, Illinois, United States');
  assert.strictEqual(pickLocation(['Springfield, MO', 'Springfield, IL'], 'Springfield', 'IL'), 'Springfield, IL');
  assert.strictEqual(pickLocation(['Springfield, Missouri'], 'Springfield', 'IL'), null);
});

test('generic "thank you for your interest" text or a URL parameter is not a submission', async () => {
  await page.setContent('<h1>Thank you for your interest in Rocket Lab!</h1><p>Apply below.</p>');
  assert.strictEqual(await watchForConfirmation(page, { timeoutMs: 400 }), false);
});

test('a page that already looked "done" when watching started does not count', async () => {
  await page.setContent('<h1>Application submitted</h1>');
  assert.strictEqual(await watchForConfirmation(page, { timeoutMs: 400, requireChange: true }), false);
});

test('a real Greenhouse address is accepted (the site check must not block the real site)', async () => {
  const { onHost } = require('../../src/fill/adapters/common');
  const fake = u => ({ url: () => u });
  assert.strictEqual(onHost(fake('https://job-boards.greenhouse.io/acme/jobs/1'), ['greenhouse.io']), true);
  assert.strictEqual(onHost(fake('https://boards.greenhouse.io/acme'), ['greenhouse.io']), true);
  assert.strictEqual(onHost(fake('https://jobs.lever.co/acme/1/apply'), ['lever.co']), true);
  assert.strictEqual(onHost(fake('https://greenhouse.io.evil.com/'), ['greenhouse.io']), false);
  assert.strictEqual(onHost(fake('http://job-boards.greenhouse.io/'), ['greenhouse.io']), false);
});

test('school search tries the full name, then shorter forms (the full name with a comma finds nothing live)', () => {
  assert.deepStrictEqual(greenhouse.schoolQueries('Pennsylvania State University, The Behrend College'),
    ['Pennsylvania State University, The Behrend College', 'Pennsylvania State University', 'Pennsylvania State']);
  assert.deepStrictEqual(greenhouse.schoolQueries('MIT'), ['MIT']);
});
