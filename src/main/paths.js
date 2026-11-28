// Where Apply Kit keeps everything on this computer (Electron's per-user app data folder).
const path = require('path');
const { app } = require('electron');

const userData = () => app.getPath('userData');
module.exports = {
  userData,
  files: () => path.join(userData(), 'files'),
  browserProfile: () => path.join(userData(), 'browser-profile'),
  shots: () => path.join(userData(), 'screenshots'),
};
