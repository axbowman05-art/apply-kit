const { SubmitBlocked } = require('../../guard');
const { isSensitive } = require('../../../core/answers');
const {
  fields, fieldLabel, fieldKey, readField, dropdownOptions, pickDropdown, typeDate,
  exact, choices, checkChoice, questionNeed,
} = require('./helpers');

const monthInput = '[data-automation-id="dateSectionMonth-input"]';
const textInput = 'input[type=text]:visible, input:not([type]):visible, input[type=number]:visible, textarea:visible';

async function questions(page, c, ctx, job) {
  for (const field of await fields(page).all()) {
    let label = '';
    let options = null;
    // One bad field (hidden conditional, or nth index shifted after a dropdown
    // re-rendered the page) used to leave the whole page unanswered (ABB, 3M 2026-10-21).
    try {
      label = await fieldLabel(field);
      if (!label || await readField(field)) continue; // already answered (draft or autofill)
      const required = label.includes('*');
      const key = await fieldKey(field);
      const answer = (kind, extra = {}) => c.answer(key, { kind, options, required, company: job.company, ...extra });
      let filled = false;
      const radios = await choices(field, 'radio');
      const date = field.locator(monthInput).first();
      const input = field.locator(textInput).first();
      if (await field.locator('button[aria-haspopup]').count()) {
        options = await dropdownOptions(page, field);
        const ans = answer('dropdown');
        if (!ans) continue;
        filled = Boolean(await pickDropdown(page, field, exact(ans)));
      } else if (radios.length) {
        options = radios.map(r => r.text);
        const ans = answer('radio');
        if (!ans) continue;
        await checkChoice(page, radios.find(r => r.text === ans));
        filled = true;
      } else if (await date.count()) {
        const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ctx.profile.answers.startDate);
        if (isSensitive(key)) answer('date');
        else if (/start|available/i.test(label) && parts) {
          filled = await typeDate(page, await date.getAttribute('id'), parts[2] + parts[3] + parts[1]);
        }
      } else if (await input.count() && !(await input.inputValue())) {
        const textarea = await input.evaluate(el => el.tagName === 'TEXTAREA');
        const ans = answer('text', { textarea });
        if (!ans) continue;
        await input.fill(ans);
        filled = true;
      } else if (await input.count()) {
        continue;
      }
      if (filled) c.filled.push(key);
      else if (required && !c.needs.some(n => n.question === key)) questionNeed(c, label, options);
    } catch (err) {
      if (err instanceof SubmitBlocked) throw err;
      ctx.log?.('Workday field error (' + label.slice(0, 60) + '): ' + err.message.split('\n')[0]);
      if (label.includes('*')) questionNeed(c, label, options);
    }
  }
}

module.exports = { questions };
