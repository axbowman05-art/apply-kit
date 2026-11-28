// Live Target run 2026-11-25: Workday keeps aria-expanded="true" for a moment after Escape and then removes
// the list. Reading the options and picking right away clicked the dying list ("type of role" never filled).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchBrowser } = require('../../src/fill/browser');
const { dropdownOptions, pickDropdown } = require('../../src/fill/adapters/workday/helpers');

let browser, page;
test.before(async () => { browser = await launchBrowser({ profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ak wd close ')), headless: true }); page = await browser.newPage(); page.setDefaultTimeout(2500); });
test.after(async () => { await browser.close(); });

// Opens on click; Escape closes it only after 600 ms (aria-expanded stays "true" until then).
const slowClose = `<div data-automation-id="formField-q"><label>Which type of role are you applying for?*</label>
  <button aria-haspopup="listbox" id="b">Select One</button></div>
  <script>
    const b = document.getElementById('b');
    function open() {
      if (document.getElementById('lb')) return;
      b.setAttribute('aria-expanded', 'true'); b.setAttribute('aria-controls', 'lb');
      const ul = document.createElement('ul'); ul.id = 'lb'; ul.setAttribute('role', 'listbox'); ul.tabIndex = -1;
      for (const t of ['Select One', 'Internship', 'Full Time']) {
        const li = document.createElement('li'); li.setAttribute('role', 'option'); li.textContent = t;
        li.onclick = () => { if (ul.dataset.dying) return; b.textContent = t; close(); };
        ul.append(li);
      }
      document.body.append(ul); ul.focus();
    }
    function close() { const ul = document.getElementById('lb'); if (ul) ul.remove(); b.removeAttribute('aria-expanded'); b.removeAttribute('aria-controls'); }
    b.onclick = () => open();
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { const ul = document.getElementById('lb'); if (ul) { ul.dataset.dying = '1'; setTimeout(close, 600); } } });
  </script>`;

test('reading the options and then picking waits for the list to finish closing', async () => {
  await page.setContent(slowClose);
  const field = page.locator('[data-automation-id="formField-q"]');
  assert.deepStrictEqual(await dropdownOptions(page, field), ['Select One', 'Internship', 'Full Time']);
  assert.strictEqual(await pickDropdown(page, field, /^Internship$/), 'Internship');
  assert.strictEqual(await page.innerText('#b'), 'Internship');
});
