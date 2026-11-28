const { safeClick, SubmitBlocked } = require('../../guard');
const { fillIfEmpty, sleep } = require('../common');
const { resolve } = require('../../../core/answers');
const { states } = require('../../../../data/us-geo.json');
const {
  formField, fieldLabel, readField, dropdownOptions, pickDropdown, pickPrompt, exact, choices, checkChoice, questionNeed,
} = require('./helpers');

async function myInformation(page, c, ctx, job) {
  const field = key => formField(page, key);
  // Each part of the page is filled on its own: a part that breaks becomes a "finish this yourself" item
  // and the rest still gets filled (Northrop Grumman 2026-11-25: a stuck source dropdown left address,
  // postal code and phone type empty).
  const part = async (name, fn) => {
    try { await fn(); }
    catch (err) {
      if (err instanceof SubmitBlocked) throw err;
      ctx.log?.(`Workday My Information: ${name} failed: ${String(err.message).split('\n')[0]}`);
      await page.keyboard.press('Escape').catch(() => {});
      c.need({ kind: 'manual', question: name, detail: `Fill "${name}" on this page yourself, then press Keep going.` });
    }
  };
  const dropdown = async (key, re) => {
    if (!(await field(key).count())) return false;
    const current = await readField(field(key));
    if (current && re.test(current.value)) return false;
    const picked = await pickDropdown(page, field(key), re);
    if (picked) c.filled.push(key);
    return Boolean(picked);
  };

  await part('Country', async () => { if (await dropdown('country', /^United States of America$/i)) await sleep(2000); });

  const source = field('source');
  if (await source.count()) await part('How did you hear about us?', async () => {
    // Setup left blank: drop a campus/career-fair source that autofill or a draft pre-selected (Guardian
    // 2026-10-09); the app can't know it's true. A source the user chose in Setup is kept.
    const auto = !ctx.profile.answers.howHeard;
    const notAGuess = o => auto && /campus|career fair|universit|college|school/i.test(o);
    const chips = source.locator('[data-automation-id="selectedItem"]');
    for (let index = await chips.count() - 1; index >= 0; index--) {
      const chip = chips.nth(index);
      if (!notAGuess(await chip.innerText())) continue;
      const remove = chip.locator('[data-automation-id="DELETE_charm"], button');
      if (await remove.count()) {
        await safeClick(remove);
        await sleep(500);
      }
    }
    const label = (await fieldLabel(source)) || 'How did you hear about us?';
    const question = label.replace(/\*/g, '').trim();
    const meta = { kind: 'dropdown', required: label.includes('*'), company: job.company };
    const eligible = options => options.filter(o => !notAGuess(o));
    const button = source.locator('button[aria-haspopup]');
    const input = source.locator('input:visible').first();
    if (!(await chips.count())) {
      let picked;
      if (await button.count()) {
        const current = await readField(source);
        if (!current || notAGuess(current.value)) {
          const options = eligible(await dropdownOptions(page, source));
          const answer = c.answer(question, { ...meta, options });
          if (answer) picked = await pickDropdown(page, source, exact(answer));
          if (answer && !picked && meta.required) questionNeed(c, question, options);
        }
      } else if (await input.count()) {
        // Resolve source preferences one tier at a time (3M otherwise got Indeed
        // before Job Board, 2026-10-21). Search for Handshake first when no source is specified.
        const preferred = ctx.profile.answers.howHeard || 'Handshake';
        let seen = [];
        const choose = options => {
          seen = eligible(options);
          // Resolve candidates during polling without recording tentative outcomes.
          return resolve(question, { ...meta, options: seen }, ctx.profile, ctx.saved).answer;
        };
        picked = await pickPrompt(page, input, preferred, options => choose(options.filter(o => exact(preferred).test(o))));
        if (!picked) picked = await pickPrompt(page, input, '', choose);
        c.answer(question, { ...meta, options: picked ? [picked] : seen });
      }
      if (picked) c.filled.push(question);
    }
  });

  // The source multiselect can stay open and cover the page (PwC, PNC 2026-10-11).
  if (await page.locator('[data-automation-id="activeListContainer"]:visible').count()) {
    await page.keyboard.press('Escape');
    const heading = page.locator('h2:visible').first();
    if (await heading.count()) {
      try { await safeClick(heading); }
      catch (err) { if (err instanceof SubmitBlocked) throw err; }
    }
    await sleep(500);
  }

  await part('Have you previously worked here?', async () => {
  const previous = field('candidateIsPreviousWorker');
  const radios = await choices(previous, 'radio');
  if (radios.length && !(await readField(previous))) {
    const options = radios.map(r => r.text);
    const question = 'Have you previously worked for ' + job.company + '?';
    const answer = c.answer(question, { kind: 'radio', options, required: true, company: job.company });
    if (answer) {
      await checkChoice(page, radios.find(r => r.text === answer));
      c.filled.push(question);
    }
  }
  });

  const { person } = ctx.profile;
  const LABELS = { addressLine1: 'Address Line 1', city: 'City', postalCode: 'Postal Code', phoneNumber: 'Phone Number' };
  for (const [key, value] of Object.entries({
    addressLine1: person.street, city: person.city, postalCode: person.zip, phoneNumber: person.phone,
  })) {
    await part(LABELS[key], async () => {
      const input = field(key).locator('input:visible').first();
      if (!String(value ?? '').trim() || !(await input.count())) return;
      await input.fill(String(value));
      c.filled.push(key);
    });
  }
  await part('First Name', async () => { if (await fillIfEmpty(field('legalNameSection_firstName').locator('input:visible'), person.firstName)) c.filled.push('First name'); });
  await part('Last Name', async () => { if (await fillIfEmpty(field('legalNameSection_lastName').locator('input:visible'), person.lastName)) c.filled.push('Last name'); });
  const state = states[person.state?.toUpperCase()] || person.state;
  if (state) await part('State', () => dropdown('countryRegion', exact(state)));
  // Mobile/cell first; some sites only offer Home / Personal / Work (Northrop Grumman 2026-11-25).
  await part('Phone Device Type', async () => {
    if (!(await field('phoneType').count())) return;
    const current = await readField(field('phoneType'));
    if (current && /mobile|cell|personal/i.test(current.value)) return; // already a fine answer: never swap it
    if (!(await dropdown('phoneType', /mobile|cell/i))) await dropdown('phoneType', /^personal/i);
  });
}

module.exports = { myInformation };
