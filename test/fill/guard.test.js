const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchBrowser } = require('../../src/fill/browser');
const { safeClick, inPageClick, SubmitBlocked } = require('../../src/fill/guard');

let browser, page;
test.before(async () => {
  browser = await launchBrowser({ profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ak guard ')), headless: true });
  page = await browser.newPage();
});
test.after(async () => { await browser.close(); });

const html = body => page.setContent(`<html><body><form onsubmit="window.submitted=true;return false">${body}</form><script>window.clicked=null;document.addEventListener('click',e=>{const b=e.target.closest('button,input,a');if(b)window.clicked=b.id})</script></body></html>`);
const clicked = () => page.evaluate(() => window.clicked);

test('safeClick refuses a Submit button and nothing is clicked', async () => {
  await html('<button id="s" type="button">Submit</button>');
  await assert.rejects(safeClick(page.locator('#s')), SubmitBlocked);
  assert.strictEqual(await clicked(), null);
});

test('safeClick refuses "Submit Application" and "Send application"', async () => {
  await html('<button id="a" type="button"> Submit Application </button><button id="b" type="button">Send application</button>');
  await assert.rejects(safeClick(page.locator('#a')), SubmitBlocked);
  await assert.rejects(safeClick(page.locator('#b')), SubmitBlocked);
});

test('safeClick refuses a submit-type input labelled Apply Now', async () => {
  await html('<input id="i" type="submit" value="Apply Now">');
  await assert.rejects(safeClick(page.locator('#i')), SubmitBlocked);
  assert.strictEqual(await page.evaluate(() => window.submitted), undefined);
});

test('safeClick refuses by aria-label too', async () => {
  await html('<button id="x" type="button" aria-label="Submit"><svg></svg></button>');
  await assert.rejects(safeClick(page.locator('#x')), SubmitBlocked);
});

test('safeClick clicks ordinary buttons, including an Apply link that starts an application', async () => {
  await html('<button id="n" type="button">Save and Continue</button><a id="ap" href="#">Apply</a>');
  await safeClick(page.locator('#n'));
  assert.strictEqual(await clicked(), 'n');
  await safeClick(page.locator('#ap'));
  assert.strictEqual(await clicked(), 'ap');
});

test('safeClick with allowSubmit clicks submit', async () => {
  await html('<button id="s" type="button">Submit</button>');
  await safeClick(page.locator('#s'), { allowSubmit: true });
  assert.strictEqual(await clicked(), 's');
});

test('inPageClick applies the same rule inside the page', async () => {
  await html('<div role="dialog"><button id="go" type="button">Submit Application</button><button id="up" type="button">Upload new</button></div>');
  await assert.rejects(inPageClick(page, '#go'), SubmitBlocked);
  assert.strictEqual(await clicked(), null);
  await inPageClick(page, '#up');
  assert.strictEqual(await clicked(), 'up');
  await inPageClick(page, '#go', { allowSubmit: true });
  assert.strictEqual(await clicked(), 'go');
});

test('inPageClick reports a missing element', async () => {
  await html('<p>nothing</p>');
  await assert.rejects(inPageClick(page, '#nope'), /not found/);
});

test('no adapter calls .click( directly', () => {
  const dir = path.join(__dirname, '..', '..', 'src', 'fill', 'adapters');
  const files = [];
  const walk = d => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') && files.push(p); } };
  if (fs.existsSync(dir)) walk(dir);
  for (const f of files) assert.ok(!/\.click\(/.test(fs.readFileSync(f, 'utf8')), `${f} uses .click( — use safeClick/inPageClick`);
});

test('a default-type "Apply" button outside any form is not a submit (Workday/Handshake start buttons)', async () => {
  await page.setContent('<div><button id="st">Apply</button></div><form><button id="in">Apply</button></form><script>window.clicked=null;document.addEventListener("click",e=>{window.clicked=e.target.id})</script>');
  await safeClick(page.locator('#st'));
  assert.strictEqual(await page.evaluate(() => window.clicked), 'st');
  await assert.rejects(safeClick(page.locator('#in')), SubmitBlocked);
  await inPageClick(page, '#st');
  await assert.rejects(inPageClick(page, '#in'), SubmitBlocked);
});

test('inPageClickText finds a button by its text inside a container and applies the submit rule', async () => {
  const { inPageClickText } = require('../../src/fill/guard');
  await page.setContent('<div role="dialog" id="d"><button>Upload new</button><button>Submit Application</button></div><button>Upload new</button><script>window.clicked=null;document.addEventListener("click",e=>{window.clicked=(e.target.closest("[role=dialog]")?"in:":"out:")+e.target.innerText})</script>');
  await inPageClickText(page, '^Upload new$', { within: '[role="dialog"]' });
  assert.strictEqual(await page.evaluate(() => window.clicked), 'in:Upload new');
  await assert.rejects(inPageClickText(page, '^Submit Application$', { within: '[role="dialog"]' }), SubmitBlocked);
  await assert.rejects(inPageClickText(page, '^Nope$'), /not found/);
});

// ---- Codex phase-2 review ----
test('a covered element is never "clicked through" onto what covers it, and Enter is never pressed', async () => {
  await page.setContent(`<form onsubmit="window.SUBMITTED=1;return false"><input id="t" type="text"><button id="go" type="submit">Submit</button></form>
    <div id="cover" style="position:fixed;inset:0;background:rgba(0,0,0,.01)" onclick="window.COVER=1"><button style="width:100%;height:100%" onclick="window.COVERBTN=1">Submit application</button></div>`);
  await safeClick(page.locator('#t'), { timeout: 500 }).catch(() => {});
  assert.strictEqual(await page.evaluate(() => window.SUBMITTED), undefined);
  assert.strictEqual(await page.evaluate(() => window.COVERBTN), undefined);
});
