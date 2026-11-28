// Second live Workday run (2026-11-25): side-by-side Sign In / Create Account forms, and dropdown options covered by a layer.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchBrowser } = require('../../src/fill/browser');
const workday = require('../../src/fill/adapters/workday/index');
const { pickDropdown } = require('../../src/fill/adapters/workday/helpers');
const { safeClick } = require('../../src/fill/guard');
const { sampleProfile } = require('../helpers/sample-profile');

const job = { id: 'wd:acme:/job/X', ats: 'workday', company: 'Acme', url: 'https://acme.wd1.myworkdayjobs.com/Ext/job/X', applyUrl: 'https://acme.wd1.myworkdayjobs.com/Ext/job/X' };
const ctx = (extra = {}) => ({ navigate: false, profile: sampleProfile(), saved: {}, files: {}, log: () => {}, password: () => null, accounts: [], addAccount: () => {}, ...extra });

let browser, page;
test.before(async () => { browser = await launchBrowser({ profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ak wd live2 ')), headless: true }); page = await browser.newPage(); page.setDefaultTimeout(2500); });
test.after(async () => { await browser.close(); });

const serveAt = async (url, html) => {
  await page.unroute('**/*').catch(() => {});
  await page.route('**/*', r => r.request().url() === url ? r.fulfill({ status: 200, contentType: 'text/html', body: html }) : r.abort());
  await page.goto(url);
  await page.unroute('**/*');
};

// Create Account (first in the page) and Sign In side by side.
const bothForms = `<html><body><div id="root"><div data-automation-id="progressBarActiveStep">Create Account/Sign In</div>
  <div id="create"><h2>Create Account</h2><input data-automation-id="email" type="text"><input data-automation-id="password" type="password"><input data-automation-id="verifyPassword" type="password">
  <input type="checkbox" data-automation-id="createAccountCheckbox"><button data-automation-id="createAccountSubmitButton" onclick="window.CREATE=1">Create Account</button></div>
  <div id="signin"><h2>Sign In</h2><input data-automation-id="email" type="text"><input data-automation-id="password" type="password">
  <button data-automation-id="signInSubmitButton" onclick="window.SIGNIN={e:document.querySelector('#signin [data-automation-id=email]').value,p:document.querySelector('#signin [data-automation-id=password]').value};document.getElementById('root').innerHTML='<div data-automation-id=&quot;progressBarActiveStep&quot;>Review</div>'">Sign In</button></div>
  </div></body></html>`;

test('a known account signs in through the Sign In form even when Create Account is shown first', async () => {
  await serveAt('https://acme.wd1.myworkdayjobs.com/Ext/login', bothForms);
  const p = sampleProfile(); p.password.mode = 'saved';
  const out = await workday.fill(page, job, ctx({ profile: p, password: () => 'Secret#123', accounts: ['acme.wd1.myworkdayjobs.com'] }));
  assert.deepStrictEqual(await page.evaluate(() => window.SIGNIN), { e: p.person.email, p: 'Secret#123' });
  assert.strictEqual(await page.evaluate(() => window.CREATE), undefined);
  assert.strictEqual(out.status, 'ready');
});

test('a new account is created through the Create Account form when both are shown', async () => {
  await serveAt('https://acme.wd1.myworkdayjobs.com/Ext/login', bothForms.replace('window.CREATE=1', "window.CREATE=document.querySelector('#create [data-automation-id=verifyPassword]').value"));
  const p = sampleProfile(); p.password.mode = 'saved';
  await workday.fill(page, job, ctx({ profile: p, password: () => 'Secret#123' })).catch(() => {});
  assert.strictEqual(await page.evaluate(() => window.CREATE), 'Secret#123');
});

// Each option has a transparent layer on top that does the picking (Workday's pattern).
const coveredDropdown = `<div data-automation-id="formField-q"><label>Are you open to relocation?*</label>
  <button aria-haspopup="listbox" aria-controls="lb" onclick="document.getElementById('lb').style.display='block'">Select One</button>
  <ul role="listbox" id="lb" style="display:none;position:relative">${['Yes', 'No'].map((o, i) => `<li role="option" style="position:relative;height:30px">${o}
    <div style="position:absolute;inset:0" onclick="document.querySelector('[aria-controls=lb]').innerText='${o}';document.getElementById('lb').style.display='none'"></div></li>`).join('')}</ul></div>`;

test('a dropdown option covered by its own layer is still picked', async () => {
  await page.setContent(coveredDropdown);
  const picked = await pickDropdown(page, page.locator('[data-automation-id="formField-q"]'), /^No$/);
  assert.strictEqual(picked, 'No');
  assert.strictEqual((await page.innerText('[aria-controls=lb]')).trim(), 'No');
});

test('the pointer click never lands on a Submit button covering the target', async () => {
  await page.setContent(`<form><button id="t" type="button" onclick="window.T=1" style="position:absolute;top:10px;left:10px;width:100px;height:30px">Pick</button>
    <button type="submit" onclick="event.preventDefault();window.SUB=1" style="position:absolute;top:0;left:0;width:200px;height:60px">Submit</button></form>`);
  await safeClick(page.locator('#t'), { timeout: 500 }).catch(() => {});
  assert.strictEqual(await page.evaluate(() => window.SUB), undefined);
});
