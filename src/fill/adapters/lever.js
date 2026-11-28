// Lever application filler (jobs.lever.co/<company>/<id>/apply). Stops before "Submit application".
// Lever pages always carry an invisible hCaptcha; only a visible challenge becomes a Need.
const path = require('path');
const { sleep, outcomeCollector, fillIfEmpty, visibleCaptcha, screenshot, finish, safeClick, pickSchool, onHost, redirectNeed } = require('./common');

const CLOSED = /no longer (accepting|available|open)|posting (has been )?(closed|filled)|couldn['’]t find|page (was )?not found|404/i;
const STANDARD = /^(resume|name|email|phone|org|location|selectedLocation|pronouns|urls\[.*\]|consent\[.*\]|accountId|linkedInData|origin|referer|timezone|socialReferralKey|socialSource|resumeStorageId|h-captcha-response|g-recaptcha-response|source)$/;

const applyUrl = job => job.applyUrl || `${job.url.replace(/\/$/, '')}/apply`;

async function uploadResume(page, c, file) {
  const name = path.basename(file);
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.setInputFiles('input[name="resume"]', file).catch(() => {});
    for (let t = 0; t < 20; t++) {
      await sleep(500);
      // File name is shown upper-cased by CSS; "has-file" on the upload button is the reliable signal.
      const st = await page.evaluate(n => ({
        attached: !!document.querySelector('.visible-resume-upload.has-file') || (document.querySelector('.filename')?.innerText || '').toLowerCase() === n.toLowerCase(),
        working: getComputedStyle(document.querySelector('.resume-upload-working') || document.body).display !== 'none' && !!document.querySelector('.resume-upload-working'),
        failed: getComputedStyle(document.querySelector('.resume-upload-failure') || document.createElement('i')).display === 'block' && !document.querySelector('.visible-resume-upload.has-file'),
      }), name);
      if (st.attached && !st.working) { c.filled.push('resume'); return; } // wait for "Analyzing resume..." so its prefill can't overwrite our answers
      if (st.failed) break;
    }
    await sleep(1500);
  }
  c.need({ kind: 'portal_error', question: 'resume', options: null, detail: "The resume upload didn't go through. Attach your resume yourself on the page." });
}

async function location(page, c, p) {
  const input = page.locator('input[name="location"]');
  if (!(await input.count()) || (await input.inputValue()).trim() || !p.person.city) return;
  await input.fill(`${p.person.city}, ${p.person.state}`.replace(/, $/, ''));
  await sleep(1500);
  const opt = page.locator('.dropdown-results .dropdown-location, .dropdown-results div[class*="location"]').filter({ hasText: p.person.city }).first();
  if (await opt.count()) await safeClick(opt).catch(() => {});
  c.filled.push('location');
}

// Read every question block (custom cards + EEO) into a plain description.
const readQuestions = page => page.evaluate(std => {
  const out = [];
  const re = new RegExp(std);
  for (const q of document.querySelectorAll('.application-question')) {
    const label = (q.querySelector('.application-label .text') || q.querySelector('.application-label'))?.innerText.replace(/✱/g, '*').replace(/\s+/g, ' ').trim() || '';
    const els = [...q.querySelectorAll('input, select, textarea')].filter(e => e.name && !re.test(e.name) && e.type !== 'hidden' && e.type !== 'file');
    if (!label || !els.length) continue;
    const required = /\*\s*$/.test(label) || els.some(e => e.required);
    const first = els[0];
    const optText = e => (e.closest('label')?.innerText || e.value || '').replace(/\s+/g, ' ').trim();
    if (first.tagName === 'SELECT') out.push({ type: 'select', name: first.name, label, required, options: [...first.options].filter(o => o.value).map(o => o.textContent.trim()), value: first.value });
    else if (first.type === 'radio') out.push({ type: 'radio', name: first.name, label, required, options: els.map(optText), value: els.find(e => e.checked) ? optText(els.find(e => e.checked)) : '' });
    else if (first.type === 'checkbox') out.push({ type: 'checkbox', name: first.name, label, required, options: els.map(optText), value: els.filter(e => e.checked).map(optText).join(' | ') });
    else out.push({ type: first.tagName === 'TEXTAREA' ? 'textarea' : 'text', name: first.name, label, required, options: null, value: first.value });
  }
  return out;
}, STANDARD.source);

const SCHOOL_Q = /which school|what school|university|college/i;

async function fill(page, job, ctx) {
  const c = outcomeCollector(ctx);
  const p = ctx.profile;
  if (ctx.navigate !== false) {
    await page.goto(applyUrl(job), { waitUntil: 'domcontentloaded' });
    await page.locator('input[name="name"]').first().waitFor({ timeout: 15000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  }
  if (!onHost(page, ['lever.co'])) return { status: 'needs_you', needs: [redirectNeed(page)], reused: [], filled: [] }; // never type profile data into another site
  if (!(await page.locator('input[name="name"]').count())) {
    const body = await page.evaluate(() => document.body ? document.body.innerText.slice(0, 3000) : '');
    if (CLOSED.test(body)) return { status: 'closed', needs: [], reused: [], filled: [] };
    return { status: 'needs_you', needs: [{ kind: 'portal_error', detail: "We couldn't find the application form on this page. Open it and apply yourself." }], reused: [], filled: [], screenshot: await screenshot(page, ctx, job) };
  }

  if (ctx.files?.resume && await page.locator('input[name="resume"]').count()) await uploadResume(page, c, ctx.files.resume);
  const current = p.work.find(w => w.current) || p.work[0];
  for (const [sel, v] of [['input[name="name"]', `${p.person.firstName} ${p.person.lastName}`.trim()], ['input[name="email"]', p.person.email],
    ['input[name="phone"]', p.person.phone], ['input[name="org"]', current?.company], ['input[name="urls[LinkedIn]"]', p.person.linkedin]])
    if (await fillIfEmpty(page.locator(sel), v)) c.filled.push(sel.match(/name="([^"]+)"/)[1]);
  await location(page, c, p).catch(e => ctx.log?.('location: ' + e.message.split('\n')[0]));

  for (const q of await readQuestions(page)) {
    try {
      if (q.value) continue; // already answered (Lever may prefill from the resume)
      let ans;
      if (q.type === 'select' && SCHOOL_Q.test(q.label) && q.options.length > 50) {
        ans = q.options.find(o => o.toLowerCase() === (p.education[0].school || '').toLowerCase()) || pickSchool(q.options, p.education[0].school);
        if (!ans && q.required) c.need({ kind: 'manual', question: q.label, options: null, detail: "Pick your school from the list on the page (we couldn't match it exactly)." });
      } else {
        const kind = q.type === 'select' ? 'dropdown' : q.type === 'checkbox' ? 'multiselect' : q.type === 'textarea' ? 'text' : q.type;
        ans = c.answer(q.label, { kind, options: q.options, required: q.required, company: job.company, textarea: q.type === 'textarea' });
      }
      if (!ans) continue;
      const sel = `[name="${q.name.replace(/"/g, '\\"')}"]`;
      if (q.type === 'select') await page.selectOption(sel, { label: ans }, { force: true });
      else if (q.type === 'radio' || q.type === 'checkbox') {
        const box = page.locator(sel).filter({ has: page.locator('xpath=.') }).locator(`xpath=self::*[normalize-space(ancestor::label[1])="${ans.replace(/"/g, '')}" or @value="${ans.replace(/"/g, '')}"]`).first();
        if (!(await box.count())) { // answer known but the box isn't findable: never leave a required one silently blank
          if (q.required) c.need({ kind: 'manual', question: q.label, options: null, detail: `Choose "${ans}" for this question on the page.` });
          continue;
        }
        await box.check({ force: true });
      } else await page.locator(sel).first().fill(ans);
      c.filled.push(q.label.slice(0, 60));
    } catch (e) {
      ctx.log?.(`question "${q.label.slice(0, 50)}": ${e.message.split('\n')[0]}`);
      if (q.required) c.need({ kind: 'question', question: q.label, options: q.options && q.options.length <= 50 ? q.options : null, detail: "We couldn't fill this one. Answer it on the page." });
    }
  }

  if (await visibleCaptcha(page)) c.need({ kind: 'captcha', question: null, options: null, detail: 'This site shows a "prove you are human" check. Open it and complete it yourself.' });
  const out = finish(c);
  if (out.status === 'needs_you') out.screenshot = await screenshot(page, ctx, job);
  return out;
}

module.exports = { fill, applyUrl };
