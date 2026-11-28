// electron-builder afterPack hook: put the Apply Kit icon on the Windows .exe.
// The build sets win.signAndEditExecutable: false (winCodeSign's archive has macOS symlinks that Windows can't
// extract without Developer Mode), which also skips the icon. rcedit-x64.exe itself extracts fine, so we run it
// from electron-builder's cache. If it isn't there, the build still succeeds with the default icon.
// Release builds on GitHub Actions turn signAndEditExecutable back on instead (see .github/workflows/release.yml).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function findRcedit() {
  const root = path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache', 'winCodeSign');
  if (!fs.existsSync(root)) return null;
  for (const d of fs.readdirSync(root)) {
    const exe = path.join(root, d, 'rcedit-x64.exe');
    if (fs.existsSync(exe)) return exe;
  }
  return null;
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const icon = path.join(context.packager.projectDir, 'build', 'icon.ico');
  const rcedit = findRcedit();
  if (!rcedit) { console.warn('  • afterPack: rcedit not found, the .exe keeps the default icon'); return; }
  execFileSync(rcedit, [exe, '--set-icon', icon]);
  console.log('  • afterPack: icon set on', path.basename(exe));
};
