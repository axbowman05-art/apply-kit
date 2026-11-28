// Updates from GitHub Releases. Windows: download + install on restart (electron-updater).
// Mac (unsigned, can't self-update): tell the user a new version exists, with a download link.
const { app } = require('electron');
const { getJson } = require('../sources/http');
const pkg = require('../../package.json');

const REPO = (pkg.repository && (pkg.repository.url || pkg.repository)) || '';
const slug = () => (String(REPO).match(/github\.com[/:]([^/]+\/[^/.]+)/) || [])[1];
const newer = (a, b) => { const x = a.replace(/^v/, '').split('.').map(Number), y = b.replace(/^v/, '').split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

async function check() {
  if (!app.isPackaged || !slug()) return { upToDate: true };
  try {
    const r = await getJson(`https://api.github.com/repos/${slug()}/releases/latest`, { timeoutMs: 10000 });
    if (r.tag_name && newer(r.tag_name, app.getVersion())) return { upToDate: false, version: r.tag_name.replace(/^v/, ''), url: r.html_url };
    return { upToDate: true };
  } catch { return { upToDate: true, failed: true }; } // a failed lookup must not read as "you're up to date"
}

function startUpdates(emit) {
  if (!app.isPackaged) return;
  let autoUpdater = null;
  const run = async () => {
    try {
      if (process.platform === 'win32') {
        if (!autoUpdater) { // listen once; run() repeats every 6 hours
          autoUpdater = require('electron-updater').autoUpdater;
          autoUpdater.on('update-downloaded', info => emit('update', { version: info.version }));
        }
        await autoUpdater.checkForUpdates();
      } else {
        const r = await check();
        if (!r.upToDate) emit('update', r);
      }
    } catch (e) { console.log('update check failed: ' + e.message); }
  };
  run();
  setInterval(run, 6 * 3600 * 1000).unref();
}

module.exports = { startUpdates, check, newer };
