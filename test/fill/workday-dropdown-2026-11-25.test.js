// Live run 2026-11-25 (First PREMIER, Northrop): every Workday dropdown pick hung 30 s and was reported as unanswered.
// Workday picks the option on mousedown and removes the list; a sticky footer can cover the open list.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchBrowser } = require('../../src/fill/browser');
const H = require('../../src/fill/adapters/workday/helpers');
const { questions } = require('../../src/fill/adapters/workday/questions');
const { outcomeCollector } = require('../../src/fill/adapters/common');
const { sampleProfile } = require('../helpers/sample-profile');

let browser, page;
test.before(async () => { browser = await launchBrowser({ profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ak wd dd ')), headless: true }); page = await browser.newPage(); page.setDefaultTimeout(2500); await page.setViewportSize({ width: 900, height: 600 }); });
test.after(async () => { await browser.close(); });

// Options select on mousedown and the list is removed; a fixed footer covers the bottom of the window.
const dd = (id, label, options) => `<div data-automation-id="formField-${id}" style="margin-top:420px"><label>${label}</label>
  <button aria-haspopup="listbox" aria-controls="lb-${id}" aria-expanded="false" onclick="const l=document.getElementById('lb-${id}');l.style.display='block';this.setAttribute('aria-expanded','true')">Select One</button>
  <ul role="listbox" id="lb-${id}" style="display:none">${options.map(o => `<li role="option" style="height:40px" onmousedown="const f=this.closest('[data-automation-id]');f.querySelector('button').innerText=this.innerText;f.querySelector('button').setAttribute('aria-expanded','false');this.parentNode.style.display='none'">${o}</li>`).join('')}</ul></div>`;
const footer = '<div data-automation-id="pageFooter" style="position:fixed;bottom:0;left:0;right:0;height:300px;background:#fff">footer</div>';

test('a dropdown that picks on mousedown under a sticky footer is filled quickly', async () => {
  await page.setContent(`<div data-automation-id="progressBarActiveStep">Application Questions</div>
    ${dd('auth', 'Are you legally authorized to work in the United States?*', ['Select One', 'Yes', 'No'])}
    ${dd('age', 'Are you over 18 years of age?*', ['Select One', 'Yes', 'No'])}<div style="height:800px"></div>${footer}`);
  const ctx = { profile: sampleProfile(), saved: {}, log: () => {} };
  const c = outcomeCollector(ctx);
  const t = Date.now();
  await questions(page, c, ctx, { company: 'Acme' });
  assert.ok(Date.now() - t < 20000, `took ${Date.now() - t} ms`);
  assert.strictEqual((await page.innerText('[data-automation-id="formField-auth"] button')).trim(), 'Yes');
  assert.strictEqual((await page.innerText('[data-automation-id="formField-age"] button')).trim(), 'Yes');
  assert.deepStrictEqual(c.needs, []);
});

test('pickDropdown reports nothing when the click did not take', async () => {
  await page.setContent(`<div data-automation-id="formField-x"><label>Q*</label><button aria-haspopup="listbox" aria-controls="lb-x" onclick="document.getElementById('lb-x').style.display='block'">Select One</button>
    <ul role="listbox" id="lb-x" style="display:none"><li role="option">Yes</li><li role="option">No</li></ul></div>`);
  assert.strictEqual(await H.pickDropdown(page, page.locator('[data-automation-id="formField-x"]'), /^Yes$/), null);
});
