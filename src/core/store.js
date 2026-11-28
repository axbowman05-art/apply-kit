// Tiny JSON file store in one folder (the app's user-data folder in production).
// Writes are atomic (temp file + rename) so a crash mid-write never leaves half a file.
const fs = require('fs');
const path = require('path');

function createStore(dir) {
  const file = name => path.join(dir, name + '.json');
  return {
    path: file,
    read(name, fallback) {
      const f = file(name);
      let text;
      // Only a missing file means "use the default". Any other failure (antivirus or sync lock, permissions)
      // must not be read as empty, or the next write would replace the user's data with defaults.
      for (let i = 0; ; i++) {
        try { text = fs.readFileSync(f, 'utf8'); break; } catch (e) {
          if (e.code === 'ENOENT') return fallback;
          if (i >= 4 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); // brief wait, then retry
        }
      }
      try { return JSON.parse(text); } catch {
        try { fs.renameSync(f, path.join(dir, `${name}.corrupt-${Date.now()}.json`)); } catch {}
        return fallback;
      }
    },
    write(name, obj) {
      fs.mkdirSync(dir, { recursive: true });
      const f = file(name), tmp = f + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
      fs.renameSync(tmp, f);
    },
  };
}

module.exports = { createStore };
