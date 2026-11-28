// The optional reusable job-site password, encrypted with the OS keychain (Electron safeStorage).
// Stored only on this computer in userData/secrets.bin.
const fs = require('fs');
const path = require('path');
const { safeStorage } = require('electron');
const { userData } = require('./paths');

const FILE = () => path.join(userData(), 'secrets.bin');

function setPassword(str) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Saving passwords is not available on this computer. Choose "ask me each time".');
  fs.mkdirSync(userData(), { recursive: true });
  fs.writeFileSync(FILE(), safeStorage.encryptString(String(str)));
}

function getPassword() {
  try { return safeStorage.decryptString(fs.readFileSync(FILE())); } catch { return null; }
}

function clear() { try { fs.unlinkSync(FILE()); } catch (e) { if (e.code !== 'ENOENT') throw e; } } // a failed delete must not look like success

module.exports = { setPassword, getPassword, clear };
