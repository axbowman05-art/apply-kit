// Workday pre-fills work entries from the resume and can reorder them. Each profile job must go into the
// entry with its company, else an empty or new entry, never over a different company (GlobalFoundries 2026-11-27).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchBrowser } = require('../../src/fill/browser');
const { myExperience } = require('../../src/fill/adapters/workday/experience');
const { outcomeCollector } = require('../../src/fill/adapters/common');
const { sampleProfile } = require('../helpers/sample-profile');

let browser, page;
test.before(async () => { browser = await launchBrowser({ profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ak wd work ')), headless: true }); page = await browser.newPage(); page.setDefaultTimeout(2500); });
test.after(async () => { await browser.close(); });

const entry = (n, company = '', title = '') => `<div class="e">
  <input id="workExperience-${n}--jobTitle" value="${title}"><input id="workExperience-${n}--companyName" value="${company}">
  <input id="workExperience-${n}--location"><textarea id="workExperience-${n}--roleDescription"></textarea></div>`;
const pageWith = entries => `<html><body><div id="sec"><h3>Work Experience</h3><div id="list">${entries}</div>
  <button data-automation-id="add-button" onclick="var n=document.querySelectorAll('.e').length+1;document.getElementById('list').insertAdjacentHTML('beforeend', window.entry(n))">Add Another</button></div>
  <script>window.entry = n => ${JSON.stringify(entry('__N__'))}.split('__N__').join(n);</script></body></html>`;
const ctx = () => ({ profile: sampleProfile(), saved: {}, files: {}, log: () => {} });
const val = id => page.inputValue(`[id="${id}"]`);

test('the profile job goes into the entry that already has its company, not the first one', async () => {
  await page.setContent(pageWith(entry(1, 'Lord Corporation', 'Manufacturing Engineering Intern') + entry(2, 'Wegmans', '')));
  await myExperience(page, outcomeCollector(), ctx(), { company: 'Acme' });
  assert.strictEqual(await val('workExperience-1--companyName'), 'Lord Corporation');
  assert.strictEqual(await val('workExperience-1--jobTitle'), 'Manufacturing Engineering Intern');
  assert.strictEqual(await val('workExperience-2--jobTitle'), 'Cashier');
});

test('when every entry holds another company, a new entry is added instead of overwriting one', async () => {
  await page.setContent(pageWith(entry(1, 'Lord Corporation', 'Manufacturing Engineering Intern')));
  await myExperience(page, outcomeCollector(), ctx(), { company: 'Acme' });
  assert.strictEqual(await val('workExperience-1--companyName'), 'Lord Corporation');
  assert.strictEqual(await val('workExperience-2--companyName'), 'Wegmans');
});
