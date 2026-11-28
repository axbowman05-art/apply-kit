// Handshake job search (runs in the app's browser, where the user signed in once with their school login).
// Ported from job-search/scripts/handshake.js scan(). Never applies: it only reads postings and the apply dialog.
const { keywordsFor } = require('./match');
const { inPageClickText } = require('../fill/guard');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const HS = 'https://app.joinhandshake.com';

// Proven rules from job-search/scripts/handshake.js (verbatim).
function classify(dlg) {
  const extra = dlg.replace(/Work authorization[\s\S]*?Prefer not to answer these questions/, '');
  if (/\(required\)|Questions from|cover letter/i.test(extra)) return 'quick-questions';
  if (/Attach your transcript/i.test(dlg)) return 'quick-transcript';
  return 'quick-resume';
}

// Which filler fits an apply link, judged by the parsed https hostname (a URL that merely mentions a domain doesn't count).
function atsOf(u) {
  let h;
  try { const x = new URL(u); if (x.protocol !== 'https:') return 'other'; h = x.hostname.toLowerCase().replace(/\.$/, ''); } catch { return 'other'; }
  const is = d => h === d || h.endsWith('.' + d);
  if (is('myworkdayjobs.com') || is('myworkdaysite.com')) return 'workday';
  if (is('greenhouse.io')) return 'greenhouse';
  if (is('lever.co')) return 'lever';
  return 'other';
}

function parseDeadline(text) {
  const m = String(text || '').match(/([A-Z][a-z]{2,8}\.? \d{1,2},? \d{4})/);
  if (!m) return null;
  const d = new Date(m[1].replace('.', ''));
  return isNaN(d) ? null : d.toISOString();
}

function buildQuery(search) {
  const year = (String(search.term || '').match(/20\d\d/) || [''])[0];
  return [keywordsFor(search).slice(0, 3).join(' '), search.jobType === 'internship' ? 'intern' : '', year].filter(Boolean).join(' ');
}

const isLoginPage = (url, text) => /\/(login|sign_in|auth|sso)\b/i.test(url) || /sign in to handshake|log in to handshake/i.test(text || '');

async function jobInfo(page, id) {
  await page.goto(`${HS}/jobs/${id}`, { waitUntil: 'domcontentloaded' });
  await sleep(2500);
  await page.keyboard.press('Escape').catch(() => {});
  return page.evaluate(() => {
    const t = document.body.innerText;
    const btns = [...document.querySelectorAll('button,a')].map(b => b.innerText.trim());
    return {
      title: document.querySelector('h1')?.innerText || '',
      company: [...document.querySelectorAll('main a[href^="/e/"]')].map(a => a.innerText.trim()).find(Boolean) || '',
      deadline: (t.match(/Apply by ([^\n∙]*)/) || [])[1] || '',
      applied: btns.includes('Withdraw application'),
      external: btns.some(x => /Apply externally/.test(x)),
      quick: btns.some(x => /^(Apply|Quick apply)$/.test(x)),
      loc: ((t.match(/At a glance[\s\S]*?\n(?:Onsite|Hybrid|Remote)[^\n]*/) || [''])[0].split('\n').pop()),
      match: (t.match(/You (?:do not )?match[^\n]*/) || [''])[0],
    };
  });
}

async function openApplyDialog(page) {
  await page.keyboard.press('Escape').catch(() => {});
  try { await inPageClickText(page, '^(Apply|Quick apply)$'); } catch { return null; } // opens the dialog; the dialog's own button is "Submit Application"
  for (let i = 0; i < 10; i++) {
    await sleep(500);
    const t = await page.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"]')].find(x => /Apply to/.test(x.innerText)); return d ? d.innerText : null; });
    if (t) return t;
  }
  return null;
}

async function scanHandshake(page, search, { max = 50, known = new Set() } = {}) {
  await page.goto(`${HS}/job-search?query=${encodeURIComponent(buildQuery(search))}&per_page=50`, { waitUntil: 'domcontentloaded' });
  await sleep(5000);
  const text = await page.evaluate(() => document.body ? document.body.innerText.slice(0, 2000) : '');
  if (isLoginPage(page.url(), text)) return { raw: [], needLogin: true };
  const ids = await page.evaluate(() => [...document.querySelectorAll('[data-hook^="job-result-card |"]')].map(c => c.getAttribute('data-hook').split('| ')[1]));
  const raw = [];
  for (const id of ids.slice(0, max)) {
    if (known.has('hs:' + id)) continue;
    const info = await jobInfo(page, id);
    if (info.applied || /do not match/i.test(info.match)) continue;
    let quick = null, ats = 'other';
    if (info.quick) {
      const dlg = await openApplyDialog(page);
      quick = dlg ? classify(dlg) : null;
      ats = quick ? 'handshake' : 'other';
      await page.keyboard.press('Escape').catch(() => {});
    }
    raw.push({ id: 'hs:' + id, source: 'handshake', ats, quick, company: info.company, title: info.title, location: info.loc,
      url: `${HS}/jobs/${id}`, applyUrl: `${HS}/jobs/${id}`, postedAt: null, deadline: parseDeadline(info.deadline), team: '' });
  }
  return { raw, needLogin: false };
}

module.exports = { scanHandshake, classify, parseDeadline, buildQuery, isLoginPage, atsOf, jobInfo, openApplyDialog, HS };
