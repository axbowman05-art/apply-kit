// Fixes from the first live Workday run (2026-11-25).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchBrowser } = require('../../src/fill/browser');
const workday = require('../../src/fill/adapters/workday/index');
const { myInformation } = require('../../src/fill/adapters/workday/info');
const { outcomeCollector } = require('../../src/fill/adapters/common');
const { resolve } = require('../../src/core/answers');
const { sampleProfile } = require('../helpers/sample-profile');

const job = { id: 'wd:acme:/job/X', ats: 'workday', company: 'Acme', url: 'https://acme.wd1.myworkdayjobs.com/Ext/job/X', applyUrl: 'https://acme.wd1.myworkdayjobs.com/Ext/job/X' };
const ctx = (extra = {}) => ({ navigate: false, profile: sampleProfile(), saved: {}, files: {}, log: () => {}, password: () => null, accounts: [], addAccount: () => {}, ...extra });

let browser, page;
test.before(async () => { browser = await launchBrowser({ profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ak wd live ')), headless: true }); page = await browser.newPage(); page.setDefaultTimeout(2500); });
test.after(async () => { await browser.close(); });

const serveAt = async (url, html) => {
  await page.unroute('**/*').catch(() => {});
  await page.route('**/*', r => r.request().url() === url ? r.fulfill({ status: 200, contentType: 'text/html', body: html }) : r.abort());
  await page.goto(url);
  await page.unroute('**/*');
};

test('"bank" in the company name does not make "previously worked for" a private question', () => {
  const p = sampleProfile();
  const r = resolve('Have you previously worked for First PREMIER Bank?', { kind: 'radio', options: ['Yes', 'No'], required: true, company: 'First PREMIER Bank' }, p, {});
  assert.notStrictEqual(r.need && r.need.kind, 'sensitive');
  const s = resolve('Bank account number for direct deposit at First PREMIER Bank', { kind: 'text', required: true, company: 'First PREMIER Bank' }, p, {});
  assert.strictEqual(s.need.kind, 'sensitive'); // real bank details are still never filled
});

// A minimal My Information page: source dropdown, address, postal code, phone type (Home / Personal / Work only).
const dd = (key, label, options) => `<div data-automation-id="formField-${key}"><label>${label}</label>
  <button aria-haspopup="listbox" aria-controls="lb-${key}" onclick="document.getElementById('lb-${key}').style.display='block'">Select One</button>
  <ul role="listbox" id="lb-${key}" style="display:none">${options.map(o => `<li role="option" onclick="this.closest('[data-automation-id]').querySelector('button').innerText=this.innerText;this.parentNode.style.display='none'">${o}</li>`).join('')}</ul></div>`;
const text = (key, label) => `<div data-automation-id="formField-${key}"><label>${label}</label><input type="text"></div>`;
const infoPage = `<div data-automation-id="progressBarActiveStep">My Information</div>
  ${dd('source', 'How Did You Hear About Us?*', ['Job Board', 'Career Fair', 'Social Media'])}
  ${text('addressLine1', 'Address Line 1*')}${text('postalCode', 'Postal Code*')}
  ${dd('phoneType', 'Phone Device Type*', ['Home', 'Personal', 'Work'])}`;

test('a part of My Information that breaks does not stop the rest (address, postal code, phone type)', async () => {
  await page.setContent(infoPage);
  const c = outcomeCollector(ctx());
  const answer = c.answer;
  c.answer = (q, meta) => { if (/hear about/i.test(q)) throw new Error('dropdown went away'); return answer(q, meta); };
  await myInformation(page, c, ctx(), job);
  const p = sampleProfile();
  assert.strictEqual(await page.inputValue('[data-automation-id="formField-addressLine1"] input'), p.person.street);
  assert.strictEqual(await page.inputValue('[data-automation-id="formField-postalCode"] input'), p.person.zip);
  assert.strictEqual((await page.innerText('[data-automation-id="formField-phoneType"] button')).trim(), 'Personal'); // no Mobile/Cell offered
  assert.ok(c.needs.some(n => n.kind === 'manual' && /hear about/i.test(n.question)));
});

test('phone type: Mobile wins when offered, and an existing good answer is kept', async () => {
  await page.setContent(`<div data-automation-id="progressBarActiveStep">My Information</div>${dd('phoneType', 'Phone Device Type*', ['Home', 'Personal', 'Mobile'])}`);
  const c = outcomeCollector(ctx());
  await myInformation(page, c, ctx(), job);
  assert.strictEqual((await page.innerText('[data-automation-id="formField-phoneType"] button')).trim(), 'Mobile');
  await page.evaluate(() => { document.querySelector('[data-automation-id="formField-phoneType"] button').innerText = 'Personal'; });
  await myInformation(page, outcomeCollector(ctx()), ctx(), job);
  assert.strictEqual((await page.innerText('[data-automation-id="formField-phoneType"] button')).trim(), 'Personal');
});

// Create Account, then the tenant shows Sign In for the new account (Target). okSignIn=false: the password is wrong.
const createThenSignIn = okSignIn => `<html><body><div id="root"><div data-automation-id="progressBarActiveStep">Create Account/Sign In</div>
  <input data-automation-id="email" type="text"><input data-automation-id="password" type="password"><input data-automation-id="verifyPassword" type="password">
  <input type="checkbox" data-automation-id="createAccountCheckbox">
  <button data-automation-id="createAccountSubmitButton" onclick="window.CREATE=(window.CREATE||0)+1;document.getElementById('root').innerHTML=document.getElementById('signin').innerHTML">Create Account</button></div>
  <template id="signin"><div data-automation-id="progressBarActiveStep">Create Account/Sign In</div><h2>Sign In</h2>
  <input data-automation-id="email" type="text"><input data-automation-id="password" type="password">
  <button data-automation-id="signInSubmitButton" onclick="window.SIGNIN=(window.SIGNIN||0)+1;${okSignIn
    ? "document.getElementById('root').innerHTML='<div data-automation-id=&quot;progressBarActiveStep&quot;>Review</div>'"
    : "document.getElementById('root').insertAdjacentHTML('beforeend','<div data-automation-id=&quot;errorMessage&quot;>Wrong email or password</div>')"}">Sign In</button></template></body></html>`;

test('a new account that lands on Sign In is signed in once with the same password', async () => {
  await serveAt('https://acme.wd1.myworkdayjobs.com/Ext/login', createThenSignIn(true));
  const p = sampleProfile(); p.password.mode = 'saved';
  const added = [];
  const out = await workday.fill(page, job, ctx({ profile: p, password: () => 'Secret#123', addAccount: h => added.push(h) }));
  assert.strictEqual(await page.evaluate(() => window.CREATE), 1);
  assert.strictEqual(await page.evaluate(() => window.SIGNIN), 1);
  assert.strictEqual(out.status, 'ready');
  assert.deepStrictEqual(added, ['acme.wd1.myworkdayjobs.com']);
});

test('a sign-in Workday rejects (e.g. an older account with another password) asks the user to sign in', async () => {
  await serveAt('https://acme.wd1.myworkdayjobs.com/Ext/login', createThenSignIn(false));
  const p = sampleProfile(); p.password.mode = 'saved';
  const out = await workday.fill(page, job, ctx({ profile: p, password: () => 'Secret#123' }));
  assert.strictEqual(await page.evaluate(() => window.SIGNIN), 1);
  assert.strictEqual(out.needs[0].kind, 'login');
  assert.match(out.needs[0].detail, /different password/);
});
