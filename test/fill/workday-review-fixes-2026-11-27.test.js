// Edge cases from the Codex review of the 2026-11-27 Workday fixes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { jobStates } = require('../../src/core/location');
const { launchBrowser } = require('../../src/fill/browser');
const { myExperience, linkedinUrl } = require('../../src/fill/adapters/workday/experience');
const { outcomeCollector } = require('../../src/fill/adapters/common');
const { sampleProfile } = require('../helpers/sample-profile');

test('country codes: a known foreign code wins, unknown 3-letter prefixes and US territories do not', () => {
  assert.strictEqual(jobStates('IND - Salem').foreign, true);
  assert.ok(!jobStates('NYC - Manhattan').foreign);
  assert.ok(!jobStates('PRI - San Juan').foreign);
});

test('LinkedIn: only real linkedin.com links are rewritten, and /pub/ paths are kept whole', () => {
  assert.strictEqual(linkedinUrl('https://notlinkedin.com/in/jordan'), 'https://notlinkedin.com/in/jordan');
  assert.strictEqual(linkedinUrl('https://linkedin.com/pub/jordan-rivera/1/2/3'), 'https://www.linkedin.com/pub/jordan-rivera/1/2/3');
});

let browser, page;
test.before(async () => { browser = await launchBrowser({ profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ak wd rf ')), headless: true }); page = await browser.newPage(); page.setDefaultTimeout(2500); });
test.after(async () => { await browser.close(); });
const row = (n, company, title) => `<div><input id="workExperience-${n}--jobTitle" value="${title}"><input id="workExperience-${n}--companyName" value="${company}"></div>`;
const val = id => page.inputValue(`[id="${id}"]`);

test('two roles at one employer are matched by title, and "Wegmans, Inc." is the same employer', async () => {
  const p = sampleProfile();
  p.work = [
    { title: 'Shift Lead', company: 'Wegmans', bullets: [] },
    { title: 'Cashier', company: 'Wegmans', bullets: [] },
  ];
  await page.setContent(`<h3>Work Experience</h3>${row(1, 'Wegmans, Inc.', 'Cashier')}${row(2, 'Wegmans, Inc.', 'Shift Lead')}`);
  await myExperience(page, outcomeCollector(), { profile: p, saved: {}, files: {}, log: () => {} }, { company: 'Acme' });
  assert.strictEqual(await val('workExperience-1--jobTitle'), 'Cashier');
  assert.strictEqual(await val('workExperience-2--jobTitle'), 'Shift Lead');
});
