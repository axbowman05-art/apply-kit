const { safeClick } = require('../../guard');
const { finish, screenshot, sleep } = require('../common');

const emailVerification = /verify your email|verification (code|email)|check your email/i;
const emailCodeNeed = {
  kind: 'email_code', detail: 'Verify your email in the browser window, then press Keep going in Apply Kit.',
};
const accountField = (page, id) => page.locator('input[data-automation-id="' + id + '"]:visible').first();
const accountButton = (page, id, name) => page.locator('[data-automation-id="' + id + '"]:visible')
  .or(page.getByRole('button', { name, exact: true })).first();

async function account(page, c, ctx, job, { justCreated = false } = {}) {
  const body = () => page.locator('body').innerText();
  const outcome = async need => {
    c.need(need);
    return finish(c, { screenshot: await screenshot(page, ctx, job) });
  };
  if (emailVerification.test(await body())) return outcome(emailCodeNeed);
  const secret = ctx.profile.password.mode === 'saved' ? await ctx.password?.() : null;
  if (!secret) {
    return outcome({
      kind: 'login',
      detail: 'Sign in or create an account on this site in the browser window, then press Keep going in Apply Kit.',
    });
  }

  // Only ever type the saved password into a real Workday page (https + Workday domain), judged by the
  // page actually open, not the job link: a redirect to another site must never receive it.
  const liveHost = () => {
    let live;
    try { live = new URL(page.url()); } catch { return null; }
    const h = live.hostname.toLowerCase().replace(/\.$/, '');
    return live.protocol === 'https:' && /(^|\.)(myworkdayjobs|myworkdaysite|workday)\.com$/.test(h) ? h : null;
  };
  const offWorkday = () => outcome({ kind: 'login', detail: "This sign-in page isn't on Workday's own site, so Apply Kit won't type your saved password. Sign in yourself in the browser window, then press Keep going." });
  const host = liveHost();
  if (!host) return offWorkday();
  const known = justCreated || (ctx.accounts || []).includes(host);
  const verify = accountField(page, 'verifyPassword');
  const switchTo = async name => {
    await safeClick(page.getByRole('link', { name, exact: true }).or(page.getByRole('button', { name, exact: true })));
  };
  // Some tenants show the Sign In and Create Account forms side by side (Target, Northrop 2026-11-25):
  // the first email/password on the page belonged to the wrong form. Work inside the form of the button we need.
  const submitId = known ? 'signInSubmitButton' : 'createAccountSubmitButton';
  const submitName = known ? 'Sign In' : 'Create Account';
  const byId = page.locator('[data-automation-id="' + submitId + '"]:visible');
  if (!(await byId.count())) {
    if (known && await verify.count()) await switchTo('Sign In');
    if (!known && !(await verify.count())) await switchTo('Create Account');
  }
  const submit = (await byId.count()) ? byId.first() : accountButton(page, submitId, submitName);
  await submit.waitFor({ timeout: 6000 });
  const form = submit.locator('xpath=ancestor::*[.//input[@data-automation-id="email"]][1]');
  const scope = (await form.count()) ? form : page;
  const field = id => scope.locator('input[data-automation-id="' + id + '"]:visible').first();
  if (known) await field('verifyPassword').waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {});
  else await field('verifyPassword').waitFor({ timeout: 6000 }).catch(() => {});
  // The password goes only into a form that is clearly the one we want: one email, one password, and a
  // Verify field only when creating. A wrapper around both forms (or none) means: let the user sign in.
  const n = id => scope.locator('input[data-automation-id="' + id + '"]:visible').count();
  if (scope === page || await n('email') !== 1 || await n('password') !== 1 || await n('verifyPassword') !== (known ? 0 : 1)) {
    return outcome({ kind: 'login', detail: (known ? 'Sign in' : 'Create your account') + " in the browser window (Apply Kit couldn't tell which form on this page to use), then press Keep going." });
  }
  await field('email').fill(ctx.profile.person.email);
  if (liveHost() !== host) return offWorkday(); // checked again right before the password is typed
  await field('password').fill(secret);
  if (!known) {
    if (liveHost() !== host) return offWorkday();
    await field('verifyPassword').fill(secret);
    const terms = accountField(page, 'createAccountCheckbox');
    if (await terms.count() && !(await terms.isChecked())) await terms.check({ force: true });
  }
  await safeClick(submit);

  await sleep(3000);
  // Record the host only once Workday accepted the new account (an error = password policy, email taken...),
  // otherwise every later fill on this company would try to sign in to an account that doesn't exist.
  const rejected = await page.locator('[data-automation-id="errorMessage"]:visible').count().catch(() => 0);
  if (!known && rejected) {
    return outcome({ kind: 'login', detail: "Workday didn't accept the new account (the message is on the page). Fix it or sign in yourself in the browser window, then press Keep going." });
  }
  if (known && rejected) {
    return outcome({ kind: 'login', detail: "Workday didn't accept the sign-in. If you already had an account on this site with a different password, sign in yourself in the browser window, then press Keep going." });
  }
  if (!known) await ctx.addAccount(host);
  if (emailVerification.test(await body())) return outcome(emailCodeNeed);
  return known ? 'signed-in' : 'created';
}

module.exports = { account, emailVerification, emailCodeNeed };
