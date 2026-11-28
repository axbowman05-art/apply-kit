const { safeClick, SubmitBlocked } = require('../../guard');
const { outcomeCollector, finish, screenshot, sleep, visibleCaptcha, onHost, redirectNeed } = require('../common');
const WORKDAY_HOSTS = ['myworkdayjobs.com', 'myworkdaysite.com', 'workday.com'];
const { account, emailVerification, emailCodeNeed } = require('./account');
const { myInformation } = require('./info');
const { myExperience } = require('./experience');
const { questions } = require('./questions');
const { disclosures, selfIdentify } = require('./disclosures');
const H = require('./helpers');

const CLOSED = /doesn['’]t exist|no longer (available|accepting|open)|not available|page you are looking for/i;
const ACCOUNT = /create account|sign in/i;
const UPLOAD = /autofill with resume/i;
const STUCK = "This page didn't move forward. Open it, fix the highlighted field, and click Save and Continue.";
const UNKNOWN = "Open this page in the browser and continue the application from there.";
const CAPTCHA = { kind: 'captcha', detail: 'Complete the human verification check in the browser window.' };

const action = (page, name) => page.getByRole('button', { name }).or(page.getByRole('link', { name }));
const bodyText = page => page.locator('body').innerText();
const passwordField = page => page.locator('input[data-automation-id="password"]:visible');
const selectFiles = page => page.locator('[data-automation-id="select-files"]:visible');

async function prepare(page, job, ctx) {
  // Use the posting's own Apply -> Autofill with Resume buttons (constructed URLs 404 on some tenants).
  if (ctx.navigate !== false) {
    const url = new URL(job.applyUrl || job.url);
    url.pathname = url.pathname.replace(/\/apply.*$/i, '');
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  }
  // Workday renders the posting late (spinner for several seconds on 3M, 2026-11-24): wait for something actionable.
  await page.locator('[data-automation-id="adventureButton"], [data-automation-id="progressBarActiveStep"], [data-automation-id="autofillWithResume"], ' +
    '[data-automation-id="password"], [data-automation-id="select-files"], a:has-text("Continue Application"), button:has-text("Continue Application")')
    .first().waitFor({ timeout: 20000 }).catch(() => {});
  await sleep(1000);
  if (/review/i.test(await H.step(page))) return;
  const cookies = page.getByRole('button', { name: /accept cookies|accept all/i });
  if (await cookies.count()) await safeClick(cookies);
}

async function upload(page, resume) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 8000 }),
    safeClick(selectFiles(page)),
  ]);
  await chooser.setFiles(resume);
  await page.getByText('Successfully Uploaded').first().waitFor({ timeout: 30000 });
}

async function fill(page, job, ctx) {
  const c = outcomeCollector(ctx);
  const done = async extra => finish(c, { screenshot: await screenshot(page, ctx, job), ...extra });
  const portalError = async detail => {
    c.need({ kind: 'portal_error', detail });
    if (ctx.log) ctx.log(await H.pageDiag(page).catch(() => 'Workday field diagnostics unavailable'));
    return done();
  };
  const checkInterruption = async () => {
    if (emailVerification.test(await bodyText(page))) c.need(emailCodeNeed);
    else if (await visibleCaptcha(page) ||
      await page.locator('iframe[title*="recaptcha" i]:visible, input[data-automation-id*="captcha" i]:visible').count()) c.need(CAPTCHA);
    else return false;
    return true;
  };
  const errorText = async () => (await H.errors(page)).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ');
  const stopForValidation = async () => {
    const error = await errorText();
    return error ? portalError(error) : null;
  };
  const apply = page.locator('[data-automation-id="adventureButton"]:visible').or(action(page, /^Apply$/i));
  const autofill = page.locator('[data-automation-id="autofillWithResume"]:visible').or(action(page, UPLOAD));
  const draft = action(page, /^Continue Application$/i);
  let started = false;
  let accountStep = null; // 'created' allows one follow-up sign-in; after a sign-in, Sign In again means it failed
  let uploaded = false;

  try {
    await prepare(page, job, ctx);
    // Never click Back: Workday deletes experience entries on back-navigation.
    for (let visit = 0; visit < 25; visit++) {
      // Checked on every page: never type profile data or upload files anywhere but Workday itself.
      if (!onHost(page, WORKDAY_HOSTS)) {
        if (await passwordField(page).count()) c.need({ kind: 'login', detail: "This sign-in page isn't on Workday's own site, so Apply Kit won't type your saved password. Sign in yourself in the browser window, then press Keep going." });
        else c.need(redirectNeed(page));
        return done();
      }
      const step = await H.step(page);
      if (/review/i.test(step)) return done();
      if (await checkInterruption()) return done();

      if (ACCOUNT.test(step) || await passwordField(page).count() || (!step && ACCOUNT.test(await page.title()))) {
        if (accountStep === 'signed-in') return (await stopForValidation()) || portalError(STUCK);
        // Some tenants (Target 2026-11-25) send a brand-new account to Sign In: sign in with it once.
        const result = await account(page, c, ctx, job, { justCreated: accountStep === 'created' });
        if (result !== 'created' && result !== 'signed-in') return result;
        accountStep = accountStep === 'created' ? 'signed-in' : result;
        continue;
      }

      if (UPLOAD.test(step) || (!step && await selectFiles(page).count())) {
        if (uploaded) return portalError(STUCK);
        if (!ctx.files?.resume) return portalError('Attach your resume on this page, then click Save and Continue.');
        await upload(page, ctx.files.resume);
        c.filled.push('resume');
        uploaded = true;
      } else if (/my information/i.test(step)) {
        await myInformation(page, c, ctx, job);
      } else if (/my experience/i.test(step)) {
        await myExperience(page, c, ctx, job);
      } else if (/application questions|questionnaire/i.test(step)) {
        await questions(page, c, ctx, job);
      } else if (/voluntary disclosures/i.test(step)) {
        await disclosures(page, c, ctx);
      } else if (/self[ -]identify/i.test(step)) {
        await selfIdentify(page, c, ctx);
      } else if (!step && !started) {
        // Existing drafts show Continue Application instead of Apply (Life Fitness 2026-10-10).
        if (await draft.count()) {
          started = true;
          await safeClick(draft);
          await sleep(4000);
          continue;
        }
        if (await apply.count() || await autofill.count()) {
          started = true;
          // Posting pages with only Apply still open the Autofill with Resume choice (CLA 2026-10-10).
          if (!(await autofill.count())) {
            await safeClick(apply);
            await sleep(2500);
            await autofill.or(passwordField(page)).first().waitFor({ timeout: 4000 }).catch(() => {});
          }
          if (await autofill.count()) {
            await safeClick(autofill);
            await sleep(3500);
          }
          continue;
        }
        // A job description can contain "not available"; only detect closure with no Apply or draft action.
        if (CLOSED.test(await bodyText(page))) return finish(c, { status: 'closed' });
        return portalError(UNKNOWN);
      } else {
        return portalError(UNKNOWN);
      }

      if (c.needs.length || await checkInterruption()) return done();
      await H.next(page);
      const validation = await stopForValidation();
      if (validation) return validation;
      if ((await H.step(page)) === step) {
        // The progress label can lag the page (PwC, PNC 2026-10-11).
        await sleep(3000);
        if ((await H.step(page)) === step && !(uploaded && !step && !(await selectFiles(page).count()))) {
          if (await checkInterruption()) return done();
          return (await stopForValidation()) || portalError(STUCK);
        }
      }
    }
    return portalError('Open the application in the browser and continue to Review.');
  } catch (err) {
    if (err instanceof SubmitBlocked) return done();
    ctx.log?.('Workday page error: ' + err.message.split('\n')[0]);
    return portalError('Finish this page in the browser, then press Keep going in Apply Kit.');
  }
}

module.exports = { fill };
