const test = require('node:test');
const assert = require('node:assert');
const { launchBrowser, BrowserError } = require('../../src/fill/browser');

const fakeLauncher = errFor => {
  const tried = [];
  return { tried, launchPersistentContext: async (dir, opts) => { tried.push(opts.channel); const e = errFor(opts.channel); if (e) throw new Error(e); return { pages: () => [], newPage: async () => ({}), close: async () => {} }; } };
};

test('Windows tries Edge first, then Chrome', async () => {
  const l = fakeLauncher(ch => (ch === 'msedge' ? 'Chromium distribution "msedge" is not found' : null));
  await launchBrowser({ profileDir: 'x', platform: 'win32', launcher: l });
  assert.deepStrictEqual(l.tried, ['msedge', 'chrome']);
});

test('Mac tries Chrome first', async () => {
  const l = fakeLauncher(() => null);
  await launchBrowser({ profileDir: 'x', platform: 'darwin', launcher: l });
  assert.deepStrictEqual(l.tried, ['chrome']);
});

test('no browser installed gives one plain message', async () => {
  const l = fakeLauncher(ch => `Chromium distribution "${ch}" is not found at C:\\x`);
  await assert.rejects(launchBrowser({ profileDir: 'x', platform: 'win32', launcher: l }),
    e => e instanceof BrowserError && e.message === 'Apply Kit needs Microsoft Edge or Google Chrome. Install one and try again.');
});

test('a locked profile gives the already-running message', async () => {
  const l = fakeLauncher(() => 'Failed to create a ProcessSingleton for your profile directory');
  await assert.rejects(launchBrowser({ profileDir: 'x', platform: 'win32', launcher: l }),
    e => e instanceof BrowserError && e.message === 'Apply Kit is already filling in another window. Close it and try again.');
});

test('background mode starts minimized, watch mode does not', async () => {
  const seen = [];
  const l = { launchPersistentContext: async (d, o) => { seen.push(o.args); return { pages: () => [], newPage: async () => ({}), close: async () => {} }; } };
  await launchBrowser({ profileDir: 'x', platform: 'win32', launcher: l, visible: false });
  await launchBrowser({ profileDir: 'x', platform: 'win32', launcher: l, visible: true });
  assert.ok(seen[0].includes('--start-minimized'));
  assert.ok(!seen[1].includes('--start-minimized'));
});
