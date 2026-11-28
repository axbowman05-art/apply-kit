// Apply Kit main process: one window, one browser (Edge/Chrome) for filling, all data in the user's app-data folder.
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, Notification } = require('electron');

// Dev/test only: APPKIT_USERDATA points the app at a scratch data folder; APPKIT_SMOKE=<png> screenshots the window and quits.
if (process.env.APPKIT_USERDATA) app.setPath('userData', process.env.APPKIT_USERDATA);
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const paths = require('./paths');
const secrets = require('./secrets');
const { createApi, registerHandlers, storedFile } = require('./ipc');
const { startUpdates, check } = require('./updater');
const { createAttention } = require('./attention');
const pkg = require('../../package.json');
const { createStore } = require('../core/store');
const { defaultProfile } = require('../core/profile');
const { pdfToLines, parseResume } = require('../core/resume-parse');
const { refreshSources, checkBoard } = require('../sources/index');
const { fetchCommunity } = require('../sources/discover');
const { scanHandshake } = require('../sources/handshake');
const { launchBrowser } = require('../fill/browser');
const { createEngine } = require('../fill/engine');
const greenhouse = require('../fill/adapters/greenhouse');
const lever = require('../fill/adapters/lever');
const workday = require('../fill/adapters/workday/index');
const { handshakeApplyBatch, externalAdapter, quickAdapter } = require('../fill/adapters/handshake');

let win = null, attention = null;
const emit = (type, data) => {
  if (win && !win.isDestroyed()) win.webContents.send('event', type, data);
  if (type === 'job' && attention) attention.onJob(data);
};
app.setAppUserModelId('com.applykit.app'); // Windows shows notifications only for an app with this id
// Where feedback goes: this repo's GitHub issues, and an email address if package.json "feedback.email" is set.
const repoSlug = (String((pkg.repository && pkg.repository.url) || '').match(/github\.com[/:]([^/]+\/[^/.]+)/) || [])[1];
const FEEDBACK = { issuesUrl: repoSlug ? `https://github.com/${repoSlug}/issues/new` : '', email: (pkg.feedback && pkg.feedback.email) || '' };

app.whenReady().then(() => {
  const store = createStore(paths.userData());
  if (!store.read('profile', null)) store.write('profile', defaultProfile());
  fs.mkdirSync(paths.shots(), { recursive: true });

  const fileOf = (kind, name) => storedFile(paths.files(), kind, name);
  const ctxFor = (job, { mode } = {}) => {
    const p = store.read('profile', defaultProfile());
    return {
      profile: p,
      saved: store.read('answers', {}),
      // No cover letter: one letter isn't right for every company (a KPMG letter went to Northrop, 2026-11-25).
      // A required cover-letter field becomes a question for the user instead.
      files: { resume: fileOf('resume', p.files.resume), transcript: fileOf('transcript', p.files.transcript), references: fileOf('references', p.files.references) },
      password: () => secrets.getPassword(),
      accounts: store.read('jobs', { accounts: [] }).accounts || [],
      addAccount: host => { const J = store.read('jobs', { jobs: [], accounts: [] }); if (!J.accounts.includes(host)) { J.accounts.push(host); store.write('jobs', J); } },
      updateJob: (id, patch) => engine._internal.update(id, patch),
      screenshotPath: j => path.join(paths.shots(), `${String(j.id).replace(/[^\w-]+/g, '_')}-${Date.now()}.png`),
      log: m => console.log(`[${job.id}] ${m}`),
      mode,
    };
  };

  const adapters = { greenhouse, lever, workday, handshake: quickAdapter };
  adapters.other = externalAdapter(adapters);
  const engine = createEngine({ store, adapters, emit, ctxFor, launch: ({ visible }) => launchBrowser({ profileDir: paths.browserProfile(), visible }) });

  const api = createApi({
    store, engine, emit, ctxFor, filesDir: paths.files(), shotsDir: paths.shots(),
    boards: JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'boards.json'), 'utf8')),
    refreshSources, fetchCommunity, checkBoard, scanHandshake, handshakeApplyBatch, secrets, shell,
    dialog: { pick: async opts => { const r = await dialog.showOpenDialog(win, { ...opts, properties: ['openFile'] }); return r.canceled ? null : r.filePaths[0]; } },
    app: { version: () => app.getVersion() }, updater: { check }, feedback: FEEDBACK,
    platform: { win32: 'Windows', darwin: 'Mac' }[process.platform] || process.platform,
    parseResumeFile: async file => parseResume(await pdfToLines(file)),
  });
  registerHandlers(ipcMain, api);

  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 980, minHeight: 640, title: 'Apply Kit', backgroundColor: '#f6f7fb', icon: path.join(__dirname, '..', 'ui', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault()); // the app UI never navigates away
  win.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
  win.on('focus', () => win.flashFrame(false));
  // Ping when an application needs the person or is ready to submit (flash the taskbar + a notification).
  attention = createAttention({
    isFocused: () => !!win && !win.isDestroyed() && win.isFocused(),
    enabled: () => store.read('profile', defaultProfile()).mode.notify !== false,
    flash: () => { if (!win || win.isDestroyed()) return; if (process.platform === 'darwin') app.dock?.bounce('informational'); else win.flashFrame(true); },
    notify: ({ title, body, jobId, status }) => {
      if (!Notification.isSupported()) return;
      const n = new Notification({ title, body, icon: path.join(__dirname, '..', 'ui', 'icon.png') });
      n.on('click', async () => {
        // Ready to submit: bring that application's browser tab forward. Needs you: open Review in Apply Kit.
        if (status === 'ready' && jobId && await engine.focus(jobId).catch(() => false)) return;
        if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); emit('goto', 'review'); }
      });
      n.show();
    },
  });
  if (process.env.APPKIT_SMOKE) {
    win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) console.log('UI error: ' + msg); });
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      fs.writeFileSync(process.env.APPKIT_SMOKE, (await win.webContents.capturePage()).toPNG());
      console.log('SMOKE OK ' + process.env.APPKIT_SMOKE); app.quit();
    }, 2500));
  }
  startUpdates(emit);
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
process.on('unhandledRejection', e => console.log('unhandled: ' + (e && e.message)));
