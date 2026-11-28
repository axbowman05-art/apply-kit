// Helpers shared by the portal adapters. Clicks go through the guard only.
const { safeClick } = require('../guard');
const { resolve } = require('../../core/answers');
const { norm } = require('../../core/norm');

const sleep = ms => new Promise(r => setTimeout(r, ms));

function outcomeCollector(ctx) {
  const needs = [], filled = [], reused = [];
  return {
    needs, filled, reused,
    need(n) { if (!needs.some(x => x.kind === n.kind && x.question === n.question)) needs.push(n); },
    // Run resolve() and record what happened. Returns the answer or null.
    answer(question, meta) {
      const r = resolve(question, meta, ctx.profile, ctx.saved || {});
      if (r.need) this.need(r.need);
      if (r.answer && r.source === 'saved') reused.push({ question, value: r.answer });
      return r.answer;
    },
  };
}

// Fill a text box only if it is empty (never overwrite what the portal or the user already put there).
async function fillIfEmpty(locator, value) {
  if (!value) return false;
  const el = locator.first();
  if (!(await el.count())) return false;
  if ((await el.inputValue().catch(() => '')).trim()) return false;
  await el.fill(String(value));
  return true;
}

async function visibleCaptcha(page) {
  for (const f of await page.locator('iframe[src*="hcaptcha"], iframe[title*="hCaptcha" i], .h-captcha iframe').all()) {
    if (!(await f.isVisible().catch(() => false))) continue; // invisible-mode widgets are visibility:hidden (Lever, 2026-11-24)
    const box = await f.boundingBox().catch(() => null);
    if (box && box.height > 30 && box.width > 30) return true;
  }
  return false;
}

async function screenshot(page, ctx, job) {
  if (!ctx.screenshotPath) return null;
  const p = ctx.screenshotPath(job);
  await page.screenshot({ path: p, fullPage: true }).catch(() => {});
  return p;
}

// Pick the school option whose words best overlap the profile school. Only a clear winner counts.
function pickSchool(options, school) {
  const words = s => new Set(norm(s).split(' ').filter(w => w.length > 1));
  const want = words(school);
  if (want.size < 2) return null;
  const scored = options.map(o => { const w = words(o); const inter = [...w].filter(x => want.has(x)).length; return { o, s: inter / new Set([...w, ...want]).size }; })
    .sort((a, b) => b.s - a.s);
  if (!scored.length || scored[0].s < 0.75) return null;
  if (scored[1] && scored[0].s - scored[1].s < 0.2) return null;
  return scored[0].o;
}

// Is the page actually on one of these sites (https)? about:blank / data: pages (tests) count as yes.
function onHost(page, domains) {
  const u = page.url();
  if (/^(about:blank|data:)/.test(u)) return true;
  let x; try { x = new URL(u); } catch { return false; }
  if (x.protocol !== 'https:') return false;
  const h = x.hostname.toLowerCase().replace(/\.$/, ''); // drop a trailing dot only
  return domains.some(d => h === d || h.endsWith('.' + d));
}
const redirectNeed = page => ({ kind: 'redirect', question: null, options: null, detail: `This application sent us to another website (${(() => { try { return new URL(page.url()).host; } catch { return 'unknown'; } })()}). Apply Kit only fills known job sites, so open it and apply yourself.` });

function finish(c, extra = {}) {
  return { status: c.needs.length ? 'needs_you' : 'ready', needs: c.needs, reused: c.reused, filled: c.filled, screenshot: null, ...extra };
}

module.exports = { sleep, outcomeCollector, fillIfEmpty, visibleCaptcha, screenshot, finish, safeClick, pickSchool, onHost, redirectNeed };
