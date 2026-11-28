// Dev tool: render each screen with the mock API in headless Edge/Chrome and save screenshots.
//   node scripts/ui-shots.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { launchBrowser } = require('../src/fill/browser');

(async () => {
  const out = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'ak shots '));
  fs.mkdirSync(out, { recursive: true });
  const b = await launchBrowser({ profileDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ak ui ')), headless: true });
  const p = await b.newPage();
  await p.setViewportSize({ width: 1280, height: 900 });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  const url = pathToFileURL(path.join(__dirname, '..', 'src', 'ui', 'index.html')).href;
  const next = async n => { for (let i = 0; i < n; i++) { await p.getByRole('button', { name: 'Next →' }).click(); await p.waitForTimeout(250); } };
  const shots = [['jobs', 'jobs'], ['review', 'review'], ['setup', 'setup-1'], ['setup', 'setup-4', () => next(3)], ['setup', 'setup-6', () => next(5)], ['setup', 'setup-8', () => next(7)], ['history', 'history'], ['guide', 'guide'], ['feedback', 'feedback'], ['settings', 'settings']];
  for (const [hash, name, act] of shots) {
    await p.goto(url + '?' + name + '#' + hash); await p.waitForTimeout(700);
    if (act) await act();
    await p.screenshot({ path: path.join(out, name + '.png') });
  }
  console.log('saved to ' + out + '\nerrors: ' + (errs.length ? errs.join('\n') : 'none'));
  await b.close();
})();
