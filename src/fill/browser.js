// Opens the browser already on this computer (Edge on Windows, Chrome on Mac) with Apply Kit's own
// profile folder, so logins (Handshake, Workday) are remembered between runs. No browser download.
const { chromium } = require('playwright-core');

class BrowserError extends Error { constructor(msg) { super(msg); this.name = 'BrowserError'; } }
const MISSING = 'Apply Kit needs Microsoft Edge or Google Chrome. Install one and try again.';
const LOCKED = 'Apply Kit is already filling in another window. Close it and try again.';
const LOCK_RE = /ProcessSingleton|already in use|user data directory is already|profile.*(lock|in use)/i;

async function launchBrowser({ profileDir, visible = true, headless = false, platform = process.platform, launcher = chromium } = {}) {
  const channels = platform === 'win32' ? ['msedge', 'chrome'] : ['chrome', 'msedge'];
  const args = visible ? [] : ['--start-minimized'];
  for (const channel of channels) {
    let ctx;
    try {
      ctx = await launcher.launchPersistentContext(profileDir, { channel, headless, viewport: null, args, acceptDownloads: false, chromiumSandbox: true } /* Playwright otherwise adds --no-sandbox */);
    } catch (e) {
      if (LOCK_RE.test(e.message || '')) throw new BrowserError(LOCKED);
      continue;
    }
    // show(page): un-minimize the window holding this tab (a background refresh starts minimized).
    const show = async page => {
      const s = await ctx.newCDPSession(page);
      try {
        const { windowId } = await s.send('Browser.getWindowForTarget');
        await s.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
      } finally { await s.detach().catch(() => {}); }
      await page.bringToFront();
    };
    return { ctx, newPage: () => ctx.newPage(), close: () => ctx.close(), show };
  }
  throw new BrowserError(MISSING);
}

module.exports = { launchBrowser, BrowserError };
