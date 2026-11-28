// Bridge between the screens and the app. Sandboxed: the page can only call these named actions.
// Keep CHANNELS in sync with src/main/ipc.js (a test checks it).
const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = ["profile.get", "profile.problems", "profile.save", "profile.parseResume", "profile.pickFile", "location.parse",
  "password.set", "password.has", "password.clear", "jobs.all", "jobs.list", "jobs.refresh", "boards.add", "jobs.skip", "jobs.restore", "jobs.toggleDream",
  "fill.start", "fill.stop", "fill.running", "fill.focus", "fill.answer", "fill.refill", "fill.limit", "handshake.signIn", "handshake.apply",
  "settings.setBackground", "settings.setNotify", "app.version", "app.checkUpdates", "shell.openExternal", "shell.openScreenshot",
  "feedback.options", "feedback.open"];

const api = {};
for (const ch of CHANNELS) {
  const [group, name] = ch.split('.');
  (api[group] ||= {})[name] = (...args) => ipcRenderer.invoke(ch, ...args);
}
api.on = (type, fn) => ipcRenderer.on('event', (_e, t, data) => { if (t === type) fn(data); });

contextBridge.exposeInMainWorld('api', api);
