// Handshake: (1) the confirmed quick-apply batch — the ONLY code allowed to press a submit button, and only
// after the user checked the list and clicked "Apply to these N"; (2) external Handshake jobs: find the
// company's own application link and hand it to the matching adapter.
const { inPageClickText } = require('../guard');
const { jobInfo, openApplyDialog, classify, atsOf } = require('../../sources/handshake');
const { sleep } = require('./common');

const DIALOG = '[role="dialog"]';
const need = (kind, detail) => ({ status: 'needs_you', needs: [{ kind, question: null, options: null, detail }], reused: [], filled: [] });

async function upload(page, file) {
  const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), inPageClickText(page, 'Upload new', { within: DIALOG })]);
  await fc.setFiles(file);
  await sleep(4000);
}

async function applyOne(page, job, ctx) {
  const id = job.id.replace(/^hs:/, '');
  const a = ctx.profile.answers;
  if (a.workAuthorized === null || a.needsSponsorship === null) return need('manual', 'Answer the work authorization questions in Setup first.');
  const info = await jobInfo(page, id);
  if (info.applied) return { status: 'applied', needs: [], reused: [], filled: [] };
  const dlg = await openApplyDialog(page);
  if (!dlg) return need('portal_error', "Handshake didn't open its quick-apply window. Open the job and apply yourself.");
  const kind = classify(dlg);
  if (kind === 'quick-questions') return need('manual', 'This one has extra questions. Open it on Handshake and answer them yourself.');
  const path = require('path');
  if (kind === 'quick-transcript' && !(ctx.files?.transcript && dlg.includes(path.basename(ctx.files.transcript)))) {
    if (!ctx.files?.transcript) return need('manual', 'This one asks for a transcript. Add one in Setup → Extra files, then try again.');
    await upload(page, ctx.files.transcript);
  }
  if (!dlg.includes(path.basename(ctx.files.resume))) await upload(page, ctx.files.resume);
  if (!(await setWorkAuth(page, a))) return need('manual', 'Handshake asked a question Apply Kit can\'t answer for you. Open this job on Handshake and apply yourself.');
  for (let i = 0; i < 10; i++) { if (!(await page.evaluate(() => /Converting/.test(document.body.innerText)))) break; await sleep(1000); }
  await inPageClickText(page, '^Submit Application$', { within: DIALOG, allowSubmit: true }); // the user confirmed this list
  await sleep(3500);
  const ok = await page.evaluate(() => [...document.querySelectorAll('button')].some(b => b.innerText.trim() === 'Withdraw application'));
  return ok ? { status: 'applied', needs: [], reused: [], filled: ['resume'] } : need('portal_error', "We couldn't confirm Handshake got this one. Open the job and check.");
}

// The yes/no answer for one Handshake work-authorization question, or null (we then don't submit).
// "Authorized to work WITHOUT sponsorship" is checked before plain "sponsor" (Codex audit 2026-11-27:
// it used to get the sponsorship answer, i.e. the opposite). Negated or unusual wording is left to the user.
function handshakeAuthAnswer(q, a) {
  const known = v => (v === true || v === false ? v : null);
  if (/\bnot\b|n't\b|\bunable\b|\bwilling\b|\bexpir|\brestrict/i.test(q)) return null;
  if (/\bvisa\b/i.test(q) && !/sponsor/i.test(q)) return null; // visa type/status: ask; "visa sponsorship" is the sponsorship answer
  if (/(authori[sz]ed|eligible|legally|permitted)\b.*\bwithout\b.*sponsor/i.test(q)) {
    if (known(a.workAuthorized) === null || known(a.needsSponsorship) === null) return null;
    return a.workAuthorized && !a.needsSponsorship;
  }
  if (/without\b.*sponsor/i.test(q)) return null; // other "without sponsorship" wording: not something Setup asked
  if (/sponsor/i.test(q)) return known(a.needsSponsorship);
  if (/authori[sz]ed|eligible to work|legally/i.test(q)) return known(a.workAuthorized);
  return null;
}

// Answer the dialog's yes/no groups by their QUESTION (not position) from setup answers, then verify each one.
// Returns false if any group is about something else or didn't end up checked as intended: then we don't submit.
async function setWorkAuth(page, a) {
  const groups = await page.locator(DIALOG).filter({ hasText: 'Apply to' }).locator('[role="radiogroup"]').all();
  for (const g of groups) {
    const q = await g.evaluate(el => {
      const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
      return (el.getAttribute('aria-label') || ids.map(i => document.getElementById(i)?.innerText || '').join(' ') || el.previousElementSibling?.innerText || el.parentElement?.innerText || '').trim();
    });
    const yes = handshakeAuthAnswer(q, a);
    if (yes === null || yes === undefined) return false;
    let target = null;
    for (const r of await g.locator('input[type=radio]').all()) {
      const label = (await r.evaluate(e => (e.labels[0]?.innerText || e.closest('label')?.innerText || '').trim())).toLowerCase();
      if (yes ? label.startsWith('yes') : label.startsWith('no')) { target = r; break; }
    }
    if (!target) return false;
    await target.check({ force: true });
    if (!(await target.isChecked())) return false;
  }
  return true;
}

// Only the "Apply to these N" handler (src/main/ipc.js) calls this, and only it sets the confirmed flag.
async function handshakeApplyBatch(page, jobs, ctx, { confirmed = false } = {}) {
  if (confirmed !== true) throw new Error('Handshake apply needs the user to confirm the list');
  const out = [];
  for (const job of jobs) {
    try { out.push({ id: job.id, ...(await applyOne(page, job, ctx)) }); }
    catch (e) { out.push({ id: job.id, ...need('portal_error', 'Something went wrong on Handshake: ' + String(e.message).split('\n')[0]) }); }
  }
  return out;
}

// Follow "Apply externally" to the company's own application page. Returns { applyUrl, ats } or null.
async function resolveExternal(page, job) {
  const id = job.id.replace(/^hs:/, '');
  await jobInfo(page, id);
  // Listen only for a popup opened by THIS page (another tab opening at the same time must not be mistaken for it).
  const [pop] = await Promise.all([page.waitForEvent('popup', { timeout: 15000 }).catch(() => null), inPageClickText(page, 'Apply externally').catch(() => null)]);
  let p = pop;
  if (!p) { // "continue to external site" or "Step 1: Review Employer Instructions" dialogs
    const step = await page.evaluate(() => [...document.querySelectorAll('[role="dialog"]')].map(d => d.innerText).join(' ')).catch(() => '');
    if (/Submit Documents/i.test(step)) return null; // 2-step that sends documents through Handshake: user does it
    const [p2] = await Promise.all([page.waitForEvent('popup', { timeout: 10000 }).catch(() => null), inPageClickText(page, 'continue|Step 2|apply|career', { within: DIALOG }).catch(() => null)]);
    p = p2;
  }
  let url = /joinhandshake/.test(page.url()) ? '' : page.url();
  if (p) { await p.waitForLoadState('domcontentloaded').catch(() => {}); await sleep(2500); url = p.url(); await p.close().catch(() => {}); }
  return url ? { applyUrl: url, ats: atsOf(url) } : null;
}

// Engine adapter for jobs found on Handshake that apply elsewhere (ats 'other').
function externalAdapter(adapters, resolver = resolveExternal) {
  return {
    async fill(page, job, ctx) {
      if (job.source !== 'handshake') return need('unsupported', "Apply Kit can't fill this kind of application site. Open it and apply yourself.");
      const r = await resolver(page, job).catch(() => null);
      if (!r) return need('unsupported', 'This Handshake job is applied to somewhere Apply Kit can\'t fill. Open it and apply yourself.');
      ctx.updateJob?.(job.id, r);
      const next = ["greenhouse", "lever", "workday"].includes(r.ats) ? adapters[r.ats] : null; // never back into itself
      if (!next) return need('unsupported', `This job applies on the company's own site (${new URL(r.applyUrl).host}). Open it and apply yourself.`);
      return next.fill(page, { ...job, ...r }, { ...ctx, navigate: true });
    },
  };
}

// Engine adapter for quick-apply jobs picked in "Fill these": they go through the confirmed batch instead.
const quickAdapter = { fill: async () => need('unsupported', 'Use the "Handshake quick apply" box on the Jobs page for this one.') };

module.exports = { handshakeApplyBatch, resolveExternal, externalAdapter, quickAdapter, setWorkAuth, handshakeAuthAnswer };
