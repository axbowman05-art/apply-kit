// Save a live application page's DOM as a test fixture.
//   node scripts/capture-fixture.js <url> <name> [--private] [--wait=ms] [--headed]
// --headed opens a visible browser and waits for you to press Enter in this terminal before saving
// (use it to log in or click through to the page you want). Pages with personal data: use --private.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { launchBrowser } = require('../src/fill/browser');

(async () => {
  const [url, name] = process.argv.slice(2).filter(a => !a.startsWith('--'));
  const priv = process.argv.includes('--private');
  const headed = process.argv.includes('--headed');
  const wait = +((process.argv.find(a => a.startsWith('--wait=')) || '--wait=4000').split('=')[1]);
  if (!url || !name) { console.log('usage: node scripts/capture-fixture.js <url> <name> [--private] [--wait=ms] [--headed]'); process.exit(1); }
  const profileDir = headed ? path.join(os.homedir(), '.applykit-dev-profile') : fs.mkdtempSync(path.join(os.tmpdir(), 'ak cap '));
  const b = await launchBrowser({ profileDir, headless: !headed });
  const page = await b.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(wait);
  if (headed) { console.log('Get the page ready, then press Enter here to save it.'); await new Promise(r => process.stdin.once('data', r)); }
  const dir = path.join(__dirname, '..', 'test', 'fixtures', 'pages', priv ? 'private' : '');
  fs.mkdirSync(dir, { recursive: true });
  const html = (await page.content()).replace(/<script\b[\s\S]*?<\/script>/gi, '');
  fs.writeFileSync(path.join(dir, name + '.html'), html);
  console.log(`saved ${path.join(dir, name + '.html')} (${html.length} bytes) from ${page.url()}`);
  await b.close();
  process.exit(0);
})();
