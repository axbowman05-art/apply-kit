const { SubmitBlocked, safeClick } = require('../../guard');
const { fillIfEmpty, sleep } = require('../common');
const {
  fields, formField, fieldLabel, readField, dropdownOptions, pickDropdown, exact, choices, checkChoice, questionNeed,
} = require('./helpers');

async function disclosures(page, c, ctx) {
  // Race can be asked separately under tenant-specific IDs (OCC 2026-10-10).
  // Military can also be asked by label with numbered choices (Cardinal Health 2026-10-21).
  for (const field of await fields(page).all()) {
    let label = '';
    try {
      label = await fieldLabel(field);
      if (await readField(field)) continue;
      const required = label.includes('*');
      const question = label.replace(/\*/g, '').trim();
      if (await field.locator('button[aria-haspopup]').count()) {
        const options = await dropdownOptions(page, field);
        const military = /member of the military|served in the (us )?armed forces/i.test(question);
        const answer = c.answer(military ? question + ' (Veteran status)' : question, { kind: 'dropdown', options, required });
        if (answer && await pickDropdown(page, field, exact(answer))) c.filled.push(question);
        else if (answer && required) questionNeed(c, question, options);
      } else if (/race|ethnicit/i.test(question) && !/hispanic|latino/i.test(question)) {
        const boxes = await choices(field, 'checkbox');
        if (!boxes.length) continue;
        const options = boxes.map(b => b.text);
        const answer = c.answer(question, { kind: 'multiselect', options, required });
        if (answer) {
          await boxes.find(b => b.text === answer).input.check({ force: true });
          c.filled.push(question);
        }
      }
    } catch (err) {
      if (err instanceof SubmitBlocked) throw err;
      ctx.log?.('Workday disclosure field error: ' + err.message.split('\n')[0]);
      if (label.includes('*')) questionNeed(c, label);
    }
  }

  const terms = formField(page, 'acceptTermsAndAgreements').locator('input[type=checkbox]').first();
  if (await terms.count() && !(await terms.isChecked())) {
    if (ctx.profile.answers.acceptStandardConsent) {
      await terms.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await terms.check({ force: true });
      c.filled.push('Terms and conditions checkbox');
    } else {
      c.need({ kind: 'manual', question: 'Terms and conditions checkbox', options: null, detail: 'This site asks you to accept its terms. Check the box yourself if you agree.' });
    }
  }
}

async function selfIdentify(page, c, ctx) {
  const { firstName, lastName } = ctx.profile.person;
  if (await fillIfEmpty(formField(page, 'name').locator('input'), [firstName, lastName].filter(Boolean).join(' '))) c.filled.push('Name');

  // Signed date: Workday spin boxes don't commit typed digits; open the calendar and select today.
  const date = formField(page, 'dateSignedOn');
  const month = date.locator('[data-automation-id="dateSectionMonth-input"]').first();
  if (await month.count() && !(await month.inputValue())) {
    await safeClick(date.locator('[data-automation-id="dateIcon"]'));
    await sleep(1200);
    await safeClick(page.locator('[data-automation-id="datePickerSelectedToday"]:visible, button[aria-current="date"]:visible'));
    await sleep(800);
    c.filled.push('Date signed');
  }

  const disability = formField(page, 'disabilityStatus');
  const radios = await choices(disability, 'radio');
  if (radios.length && !(await readField(disability))) {
    const answer = c.answer('Disability status', { kind: 'radio', options: radios.map(r => r.text), required: true });
    if (answer) {
      await checkChoice(page, radios.find(r => r.text === answer));
      c.filled.push('Disability status');
    }
  }
}

module.exports = { disclosures, selfIdentify };
