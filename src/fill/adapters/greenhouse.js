// Greenhouse application filler (job-boards.greenhouse.io form). Ported from job-search/scripts/gh-fill.js,
// with every answer coming from the user's profile via resolve(). Stops with Submit unclicked.
const { sleep, outcomeCollector, fillIfEmpty, visibleCaptcha, screenshot, finish, safeClick, pickSchool, onHost, redirectNeed } = require('./common');
const geo = require('../../../data/us-geo.json');
const { norm } = require('../../core/norm');

const CLOSED = /no longer (accepting|available|open)|job (is )?not found|position has been filled|page you are looking for/i;
const STANDARD = new Set(['first_name', 'last_name', 'preferred_name', 'email', 'phone', 'country', 'candidate-location',
  'gender', 'hispanic_ethnicity', 'race', 'veteran_status', 'disability_status']);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

async function upload(page, c, id, file, label) {
  const name = require('path').basename(file);
  const group = page.locator(`[aria-labelledby="upload-label-${id}"]`);
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.setInputFiles(`input#${id}[type=file]`, file).catch(() => {});
    for (let t = 0; t < 6; t++) {
      await sleep(500);
      const text = (await group.count()) ? await group.innerText().catch(() => '') : await page.evaluate(() => document.body.innerText);
      if (text.includes(name)) { c.filled.push(label); return true; }
    }
    await sleep(1500);
  }
  c.need({ kind: 'portal_error', question: label, options: null, detail: `The ${label} upload didn't go through. Attach your ${label} yourself on the page.` });
  return false;
}

// Greenhouse's school search finds nothing for "X University, The Y College" (2026-11-24): try shorter forms too.
function schoolQueries(school) {
  const s = String(school || '').trim();
  const head = s.split(/\s*[,–—-]\s*/)[0].trim();
  const words = head.split(/\s+/);
  return [...new Set([s, head, words.length > 2 ? words.slice(0, 2).join(' ') : head].filter(Boolean))];
}

// A location option must name the profile's city AND its state (code or full name).
function pickLocation(options, city, state) {
  if (!city || !state) return null;
  const name = (geo.states[state.toUpperCase()] || '').toLowerCase();
  const code = new RegExp(`(^|[^A-Za-z])${state.toUpperCase()}([^A-Za-z]|$)`);
  return options.find(o => o.toLowerCase().startsWith(city.toLowerCase()) && (code.test(o) || (name && o.toLowerCase().includes(name)))) || null;
}

function applyUrl(job) {
  if (!job.id.startsWith('gh:')) return job.applyUrl; // found elsewhere (e.g. a Handshake external link)
  const [, slug, id] = job.id.split(':');
  return `https://job-boards.greenhouse.io/${slug}/jobs/${id}`;
}

const labelOf = (page, id) => page.evaluate(id => {
  const el = document.getElementById(id);
  const byAria = el && el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby').split(' ')[0]);
  const lab = byAria || document.getElementById(id + '-label') || document.querySelector(`label[for="${CSS.escape(id)}"]`);
  return (lab ? lab.innerText : (el && el.getAttribute('description')) || '').replace(/\s+/g, ' ').trim();
}, id);

// react-select: open, optionally type, read the options, pick the answer (or leave it).
async function comboOptions(page, input, typed) {
  await safeClick(input).catch(() => {});
  // Clear first: after a search with no results, typing a new one doesn't refresh the list (live, 2026-11-24).
  if (typed) { await input.fill('').catch(() => {}); await sleep(300); await input.fill(typed).catch(() => {}); await sleep(1500); } else await sleep(350);
  const opts = (await page.locator('.select__menu [role="option"]:visible').allInnerTexts().catch(() => []))
    .map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return [...new Set(opts)];
}
async function comboPick(page, answer) {
  const opt = page.locator('.select__menu [role="option"]:visible').filter({ hasText: answer });
  const n = await opt.count();
  for (let i = 0; i < n; i++) if ((await opt.nth(i).innerText()).replace(/\s+/g, ' ').trim() === answer) { await safeClick(opt.nth(i)); return true; }
  return false;
}
const comboClose = page => page.keyboard.press('Escape').catch(() => {});
const comboHasValue = input => input.evaluate(el => !!el.closest('.select__control')?.querySelector('.select__single-value, .select__multi-value')).catch(() => false);

// Answer one combobox. pickFn(options) -> exact option text or null. Unanswered + required -> Need.
// typed may be a list of search texts tried in order (school names).
// The user's Review answer for this label wins over pickFn (else the same Need comes back on every refill).
// saved: ctx.saved. Searches try the saved answer's text first.
async function combo(page, c, input, label, required, pickFn, typed, saved = {}) {
  if (await comboHasValue(input)) return;
  const mine = saved[norm(label)];
  const mineText = mine && mine.value != null ? String(mine.value) : '';
  // With a saved answer, only that exact option counts: never let the profile guess override the user's pick.
  // Exact text first; a loose (norm) match only when it's the only one ("C" vs "C++" both norm to "c").
  const savedOpt = o => o.find(x => x.trim() === mineText.trim()) || (l => (l.length === 1 ? l[0] : null))(o.filter(x => norm(x) === norm(mineText)));
  const pickAns = o => (mineText ? savedOpt(o) : pickFn(o));
  const queries = typed === undefined ? [undefined] : [...new Set([mineText, ...[].concat(typed)].filter(Boolean))];
  let options = [];
  for (const q of queries) {
    options = await comboOptions(page, input, q);
    const ans = pickAns(options);
    if (ans && await comboPick(page, ans)) { c.filled.push(label.slice(0, 60)); return; }
    if (options.length) break; // the search found choices but none fit: ask the user with these
  }
  await comboClose(page);
  if (!required) return;
  if (options.length) c.need({ kind: 'question', question: label, options, detail: "We don't know your answer to this question yet." });
  else c.need({ kind: 'manual', question: label, options: null, detail: `Pick "${label}" from the list on the page (its search found nothing for us).` });
}

async function fill(page, job, ctx) {
  const c = outcomeCollector(ctx);
  const p = ctx.profile, e = p.education[0] || {};
  if (ctx.navigate !== false) {
    await page.goto(applyUrl(job), { waitUntil: 'domcontentloaded' });
    // Some companies send their Greenhouse page to their own careers site (Zipline 2026-11-25); Greenhouse's
    // embed link always serves the application form itself.
    const settle = async () => {
      await page.locator('#first_name').first().waitFor({ timeout: 15000 }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {}); // upload code loads late
    };
    await settle();
    if (job.id.startsWith('gh:') && !onHost(page, ['greenhouse.io'])) { // checked after the waits: some redirects come late
      const [, slug, id] = job.id.split(':');
      await page.goto(`https://job-boards.greenhouse.io/embed/job_app?for=${encodeURIComponent(slug)}&token=${encodeURIComponent(id)}`, { waitUntil: 'domcontentloaded' });
      await settle();
    }
  }
  if (!onHost(page, ['greenhouse.io'])) return { status: 'needs_you', needs: [redirectNeed(page)], reused: [], filled: [] }; // never type profile data into another site
  const body = await page.evaluate(() => document.body ? document.body.innerText.slice(0, 3000) : '');
  if (!(await page.locator('#first_name').count())) {
    if (CLOSED.test(body)) return { status: 'closed', needs: [], reused: [], filled: [] };
    return { status: 'needs_you', needs: [{ kind: 'portal_error', detail: "We couldn't find the application form on this page. Open it and apply yourself." }], reused: [], filled: [], screenshot: await screenshot(page, ctx, job) };
  }

  // Files: set on the hidden input, then confirm the file name shows up (the page's upload code
  // errors if it isn't loaded yet, 2026-11-24). Retry once; otherwise the user attaches it.
  if (ctx.files?.resume && await page.locator('input#resume[type=file]').count()) await upload(page, c, 'resume', ctx.files.resume, 'resume');
  // Cover letters are written for one company, so none is attached; a required one is the user's job.
  const coverGroup = page.locator('[aria-labelledby="upload-label-cover_letter"]');
  const coverDone = () => coverGroup.first().evaluate(g => !!(g.querySelector('input[type=file]')?.files?.length
    || g.querySelector('textarea')?.value || /\.(pdf|docx?|txt|rtf)\b/i.test(g.innerText))).catch(() => false);
  if (await coverGroup.count() && await coverGroup.first().getAttribute('aria-required') === 'true' && !(await coverDone())) {
    c.need({ kind: 'manual', question: 'Cover letter', detail: 'This application requires a cover letter. Attach one written for ' + job.company + ' in the browser window, then press Keep going.' });
  }

  // Contact
  for (const [id, v] of [['first_name', p.person.firstName], ['last_name', p.person.lastName], ['email', p.person.email], ['phone', p.person.phone]])
    if (await fillIfEmpty(page.locator('#' + id), v)) c.filled.push(id);

  const comboS = (input, label, required, pickFn, typed) => combo(page, c, input, label, required, pickFn, typed, ctx.saved || {});
  const field = async (id, fn) => { try { await fn(); } catch (err) { ctx.log?.(`field ${id}: ${err.message.split('\n')[0]}`); } }; // one bad field never stops the page (failure log)
  const req = id => page.locator('#' + CSS_ID(id)).first().getAttribute('aria-required').then(v => v === 'true').catch(() => false);

  if (await page.locator('#country').count()) await field('country', async () =>
    comboS(page.locator('#country'), 'Country', await req('country'), o => o.find(x => /^United States/.test(x)) || null, 'United States'));
  if (await page.locator('#candidate-location').count() && p.person.city) await field('location', async () =>
    comboS(page.locator('#candidate-location'), 'Location (City)', await req('candidate-location'),
      o => pickLocation(o, p.person.city, p.person.state), p.person.city));

  // Education block
  if (await page.locator('#school--0').count()) {
    const schoolPick = o => o.find(x => norm(x) === norm(e.school)) || pickSchool(o, e.school);
    await field('school', async () => comboS(page.locator('#school--0'), 'School', await req('school--0'), schoolPick, schoolQueries(e.school)));
    await field('degree', async () => comboS(page.locator('#degree--0'), 'Degree', await req('degree--0'), o => (/^bachelor/i.test(e.degree) ? o.find(x => /^bachelor/i.test(x)) : o.find(x => norm(x) === norm(e.degree))) || null));
    await field('discipline', async () => comboS(page.locator('#discipline--0'), 'Discipline', await req('discipline--0'), o => o.find(x => norm(x) === norm(e.major)) || null, e.major));
    for (const [k, mon, yr] of [['start', e.startMonth, e.startYear], ['end', e.gradMonth, e.gradYear]]) {
      if (await page.locator(`#${k}-month--0`).count()) await field(k + '-month', async () => comboS(page.locator(`#${k}-month--0`), `${k} month`, await req(`${k}-month--0`), o => (mon ? o.find(x => x === MONTHS[+mon - 1]) : null) || null));
      // Profile year, else the year the user typed in Review for this same label; a year already on the page is left alone.
      const yearInput = page.locator(`#${k}-year--0`);
      const yearLabel = `${k === 'start' ? 'Start' : 'End'} year (education)`;
      const savedYear = String(ctx.saved?.[norm(yearLabel)]?.value || '').trim();
      const year = yr || (/^(19|20)\d{2}$/.test(savedYear) ? savedYear : '');
      const hasYear = !!(await yearInput.first().inputValue().catch(() => '')).trim();
      if (!hasYear && await fillIfEmpty(yearInput, year)) c.filled.push(k + ' year');
      else if (!hasYear && await yearInput.count() && await req(`${k}-year--0`)) c.need({ kind: 'question', question: yearLabel, options: null, detail: "We don't know your answer to this question yet." });
    }
  }

  // Everything else: custom questions + EEO, by label
  const ids = await page.evaluate(std => [...document.querySelectorAll('input, textarea')]
    .filter(el => el.id && !std.includes(el.id) && !/^(iti-|g-recaptcha|resume|cover_letter|school--|degree--|discipline--|start-|end-)/.test(el.id)
      && !['hidden', 'file', 'checkbox', 'radio', 'submit'].includes(el.type))
    .map(el => ({ id: el.id, combo: el.getAttribute('role') === 'combobox', textarea: el.tagName === 'TEXTAREA', required: el.getAttribute('aria-required') === 'true' || el.required })), [...STANDARD].filter(s => !/^(gender|hispanic_ethnicity|race|veteran_status|disability_status)$/.test(s)));
  for (const f of ids) {
    await field(f.id, async () => {
      const label = await labelOf(page, f.id);
      if (!label) return;
      const required = f.required || /\*\s*$/.test(label);
      const input = page.locator('#' + CSS_ID(f.id));
      if (f.combo) {
        if (await comboHasValue(input)) return;
        const options = await comboOptions(page, input);
        const ans = c.answer(label, { kind: 'dropdown', options, required, company: job.company });
        if (ans && await comboPick(page, ans)) { c.filled.push(label.slice(0, 60)); return; }
        await comboClose(page);
        if (ans && required) c.need({ kind: 'question', question: label, options, detail: "We couldn't pick this answer on the page." });
      } else {
        if ((await input.inputValue().catch(() => '')).trim()) return;
        const ans = c.answer(label, { kind: 'text', textarea: f.textarea, required, company: job.company });
        if (ans) { await input.fill(ans); c.filled.push(label.slice(0, 60)); }
      }
    });
  }

  // Checkbox groups (e.g. "check all that apply"): only from a saved answer, else a Need when required
  const groups = await page.evaluate(() => {
    const by = {};
    for (const cb of document.querySelectorAll('input[type=checkbox][name^="question_"]')) {
      const g = (by[cb.name] ||= { name: cb.name, required: false, label: '', options: [] });
      g.required ||= cb.required;
      g.label ||= (document.getElementById(cb.name + '-label')?.innerText || cb.closest('fieldset')?.querySelector('legend')?.innerText || cb.getAttribute('description') || '').replace(/\s+/g, ' ').trim();
      g.options.push({ id: cb.id, text: (cb.labels[0]?.innerText || cb.closest('label,div')?.innerText || '').trim(), checked: cb.checked });
    }
    return Object.values(by);
  });
  for (const g of groups) {
    if (g.options.some(o => o.checked)) continue;
    const ans = c.answer(g.label, { kind: 'multiselect', options: g.options.map(o => o.text), required: g.required, company: job.company });
    const hit = ans && g.options.find(o => o.text === ans);
    if (hit) { await page.locator('#' + CSS_ID(hit.id)).check({ force: true }); c.filled.push(g.label.slice(0, 60)); }
  }

  // EEO (standard ids)
  for (const id of ['gender', 'hispanic_ethnicity', 'race', 'veteran_status', 'disability_status']) {
    if (!(await page.locator('#' + id).count())) continue;
    await field(id, async () => {
      const input = page.locator('#' + id);
      if (await comboHasValue(input)) return;
      const label = (await labelOf(page, id)) || id;
      const options = await comboOptions(page, input);
      const ans = c.answer(label, { kind: 'dropdown', options, required: await req(id) });
      if (!(ans && await comboPick(page, ans))) await comboClose(page);
    });
  }

  // Data-processing consent checkboxes: only with the user's setup consent
  for (const cb of await page.locator('input[type=checkbox][id^="gdpr_"], input[type=checkbox][name*="consent" i]').all()) {
    if (await cb.isChecked().catch(() => true)) continue;
    if (p.answers.acceptStandardConsent) { await cb.check({ force: true }).catch(() => {}); c.filled.push('privacy consent'); }
    else c.need({ kind: 'manual', question: 'Privacy / data consent checkbox', options: null, detail: 'This site asks you to accept its privacy terms. Check the box yourself if you agree.' });
  }

  if (await visibleCaptcha(page)) c.need({ kind: 'captcha', question: null, options: null, detail: 'This site shows a "prove you are human" check. Open it and complete it yourself.' });
  const out = finish(c);
  if (out.status === 'needs_you') out.screenshot = await screenshot(page, ctx, job);
  return out;
}

const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CSS_ID = id => String(id).replace(/([^\w-])/g, '\\$1').replace(/^(\d)/, '\\3$1 ');

module.exports = { fill, applyUrl, pickSchool, pickLocation, schoolQueries };
