const { safeClick, SubmitBlocked } = require('../../guard');
const { sleep } = require('../common');

const formField = (page, key) => page.locator('[data-automation-id="formField-' + key + '"]');
const fields = page => page.locator('[data-automation-id^="formField-"]:visible');
const fieldLabel = field => field.evaluate(el =>
  (el.querySelector('label,legend')?.innerText || '').replace(/\s+/g, ' ').trim());
const exact = value => new RegExp('^' + String(value).replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&') + '$', 'i');
const closePrompt = page => page.keyboard.press('Escape').catch(() => {});
const step = page => page.evaluate(() =>
  document.querySelector('[data-automation-id="progressBarActiveStep"]')?.innerText.replace(/\n/g, ' ').trim() || '');
const errors = page => page.locator('[data-automation-id="errorMessage"]:visible').allInnerTexts();

async function next(page, { settleMs = 4500 } = {}) {
  const footer = page.locator('[data-automation-id="pageFooterNextButton"]:visible');
  const fallback = page.getByRole('button', { name: /^(save and continue|next|continue)$/i });
  const button = footer.or(fallback);
  if (/review/i.test(await step(page))) throw new SubmitBlocked('Workday Review');
  await button.first().waitFor({ timeout: 9000 });
  if (/review/i.test(await step(page))) throw new SubmitBlocked('Workday Review');
  // Positive check: only a button that says Save and Continue / Next / Continue moves forward.
  // (On Review the same footer button becomes Submit; never trust the step label alone.)
  const target = (await footer.count()) ? footer.first() : fallback.first();
  const label = ((await target.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  if (!/^(save and continue|next|continue)$/i.test(label)) throw new SubmitBlocked(label || 'unknown footer button');
  await safeClick(target);
  await sleep(settleMs);
}

// Workday closes a list a moment after Escape and keeps aria-expanded="true" meanwhile. Reopening right
// away skipped the click, then the list finished closing under the option click (Target questions, live
// 2026-11-25: "Which type of role" / "open to relocation" never filled). Wait for the close to finish.
async function settleClosed(button) {
  for (let i = 0; i < 14; i++) {
    if (await button.getAttribute('aria-expanded', { timeout: 500 }).catch(() => null) !== 'true') return true;
    await sleep(150);
  }
  return false;
}

// safeClick centers controls before clicking: sticky footers cover low fields.
async function openDropdown(page, field) {
  const button = field.locator('button[aria-haspopup]').first();
  if (!(await button.count())) return null;
  if (await button.getAttribute('aria-expanded') === 'true') await settleClosed(button);
  // Put the field near the top so the list opens below it, clear of the sticky Save and Continue footer.
  await button.evaluate(e => { e.scrollIntoView({ block: 'start' }); window.scrollBy(0, -120); }).catch(() => {});
  if (await button.getAttribute('aria-expanded') !== 'true') await safeClick(button, { scroll: false });
  // Read only the open listbox: page-wide options also matched other fields' chips
  // ("Handshake", "+1") and State came back NOMATCH (Life Fitness 2026-10-10).
  const listId = await button.getAttribute('aria-controls');
  const list = listId
    ? page.locator('[role="listbox"][id=' + JSON.stringify(listId) + ']:visible')
    : page.locator('[role="listbox"]:visible').last();
  const options = list.locator('[role="option"]:visible');
  await options.first().waitFor({ timeout: 1500 }).catch(() => {});
  return options;
}

async function dropdownOptions(page, field) {
  try {
    const options = await openDropdown(page, field);
    return options ? (await options.allInnerTexts()).map(t => t.trim()).filter(Boolean) : [];
  } finally {
    await closePrompt(page);
    await settleClosed(field.locator('button[aria-haspopup]').first());
  }
}

async function pickDropdown(page, field, optRe) {
  let picked = null;
  try {
    const options = await openDropdown(page, field);
    if (!options) return null;
    const texts = (await options.allInnerTexts()).map(t => t.trim());
    const index = texts.findIndex(t => optRe.test(t));
    if (index === -1) return null;
    await safeClick(options.nth(index));
    await sleep(400);
    // Only report a pick the field actually shows (a click that didn't take must become a question, not a silent blank).
    const now = await field.locator('button[aria-haspopup]').first().innerText().catch(() => '');
    const flat = t => String(t).replace(/\s+/g, ' ').trim();
    if (flat(now) !== flat(texts[index])) return null;
    picked = texts[index];
    return picked;
  } finally {
    if (picked === null) { await closePrompt(page); await settleClosed(field.locator('button[aria-haspopup]').first()); }
  }
}

async function focusControl(input) {
  try { await safeClick(input, { timeout: 3000 }); }
  catch (err) {
    if (err instanceof SubmitBlocked) throw err;
    await input.focus();
  }
}

// A function matcher can choose a confident result from the entire visible option set.
async function pickPrompt(page, input, query, matcher) {
  const options = page.locator('[data-automation-id="promptOption"]:visible');
  const chips = input.locator('xpath=ancestor::*[starts-with(@data-automation-id,"formField")][1]')
    .locator('[data-automation-id="selectedItem"]');
  const match = async () => {
    const texts = (await options.allInnerTexts()).map(t => t.trim());
    const value = typeof matcher === 'function' ? matcher(texts) : texts.find(t => matcher.test(t));
    return value ? { value, option: options.nth(texts.indexOf(value)) } : null;
  };

  try {
    // After one pick, the open popup/chip can cover the input and a normal click
    // times out (CLA/OCC skills 2026-10-10).
    await focusControl(input);
    await input.fill(query);
    if (query) await input.press('Enter');
    // Wait for the filtered list: fixed delays returned the unfiltered alphabetical list.
    // Wait for a matching option ("includes" fired early on "Accounting and Finance").
    let hit;
    for (let attempt = 0; attempt < (query ? 14 : 3); attempt++) {
      await sleep(500);
      hit = await match();
      if (hit && (query || attempt === 2)) break;
    }
    let picked = null;
    for (let depth = 0; depth < 2; depth++) {
      hit ||= await match();
      // Long lists are virtualized: exact "Finance" sat below 8 fuzzy matches
      // (Invesco 2026-10-16). Scroll to load more.
      for (let scroll = 0; !hit && scroll < 10 && await options.count(); scroll++) {
        await options.last().scrollIntoViewIfNeeded().catch(() => {});
        await options.last().hover().catch(() => {});
        await page.mouse.wheel(0, 300);
        await sleep(400);
        hit = await match();
      }
      if (!hit) return null;
      const before = await chips.count();
      await safeClick(hit.option);
      picked = hit.value;
      await sleep(1200);
      if (await chips.count() > before || !(await options.count())) break;
      hit = null;
    }
    return picked;
  } finally {
    // Close the prompt or the next dropdown reads this list (Degree got "Astronomy").
    await closePrompt(page);
    await sleep(300);
  }
}

async function typeDate(page, id, digits) {
  if (!id || !digits) return false;
  const input = page.locator('[id=' + JSON.stringify(id) + ']');
  if (!(await input.count())) return false;
  await focusControl(input); // centered: sticky footer covered low date fields (Life Fitness 2026-10-10)
  await input.pressSequentially(digits, { delay: 60 });
  return true;
}

// Key = question label; short generic labels ("From", "To", "Upload a file")
// get the nearest question/heading above them as context.
async function fieldKey(field) {
  return field.evaluate(el => {
    const lab = (el.querySelector('label,legend')?.innerText || '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
    if (lab.length >= 15) return lab;
    let ctx = '', n = el;
    while (n && !ctx) {
      let p = n.previousElementSibling;
      while (p && !ctx) {
        const t = (p.querySelector?.('legend,label,h2,h3,h4,[data-automation-id="richText"]') || p).innerText?.replace(/\s+/g, ' ').trim();
        if (t && t.length >= 15) ctx = t.slice(0, 120);
        p = p.previousElementSibling;
      }
      n = n.parentElement;
      if (!n || n.matches('form,body')) break;
    }
    return (ctx ? ctx + ' > ' : '') + lab;
  });
}

async function readField(field) { // current answer of a Workday form field, or null if empty
  const btn = field.locator('button[aria-haspopup]');
  if (await btn.count()) {
    const v = (await btn.first().innerText()).trim();
    return v && v !== 'Select One' ? { kind: 'dropdown', value: v } : null;
  }
  const chips = await field.locator('[data-automation-id="selectedItem"]').allInnerTexts();
  if (chips.length) return { kind: 'multiselect', value: chips.join(' | ') };
  for (const r of await field.locator('input[type=radio]').all()) {
    if (await r.isChecked()) return { kind: 'radio', value: (await r.evaluate(e => e.labels[0]?.innerText || '')).trim() };
  }
  const m = field.locator('[data-automation-id="dateSectionMonth-input"]');
  const y = field.locator('[data-automation-id="dateSectionYear-input"]');
  const d = field.locator('[data-automation-id="dateSectionDay-input"]');
  if (await y.count()) {
    const mm = (await m.count()) ? await m.first().inputValue() : '';
    const dd = (await d.count()) ? await d.first().inputValue() : '';
    const yy = await y.first().inputValue();
    return yy ? { kind: 'date', value: [mm, dd, yy].filter(Boolean).join('/'), digits: (mm ? mm.padStart(2, '0') : '') + (dd ? dd.padStart(2, '0') : '') + yy } : null;
  }
  const files = await field.evaluate(el => [...el.querySelectorAll('[data-automation-id="file-upload-item-name"], [data-automation-id*="fileName"], [data-automation-id="file-upload-successful"]')].map(x => x.innerText.trim()).filter(Boolean));
  if (files.length) return { kind: 'file', value: files[0] };
  const cb = field.locator('input[type=checkbox]');
  if (await cb.count()) return (await cb.first().isChecked()) ? { kind: 'checkbox', value: 'true' } : null;
  const txt = field.locator('input[type=text], textarea');
  if (await txt.count()) {
    const v = await txt.first().inputValue();
    return v ? { kind: 'text', value: v } : null;
  }
  return null;
}

async function pageDiag(page) {
  return page.evaluate(() => {
    const fields = [...document.querySelectorAll('[data-automation-id^="formField-"]')].filter(e => e.offsetParent)
      .map(e => e.getAttribute('data-automation-id').slice(10) + (e.querySelector('button[aria-haspopup]') ? '[dd]' : e.querySelector('input[placeholder="Search"]') ? '[search]' : ''));
    return 'FIELDS: ' + fields.join(' ');
  });
}

async function choices(field, type) {
  return Promise.all((await field.locator('input[type=' + type + ']').all()).map(async input => ({
    input,
    text: (await input.evaluate(el => el.labels[0]?.innerText || '')).trim(),
  })));
}

async function checkChoice(page, choice) {
  if (await choice.input.isChecked()) return;
  const id = await choice.input.getAttribute('id');
  const label = id && page.locator('label[for=' + JSON.stringify(id) + ']:visible');
  if (label && await label.count()) {
    try {
      await safeClick(label);
      if (await choice.input.isChecked()) return;
    } catch (err) {
      if (err instanceof SubmitBlocked) throw err;
    }
  }
  await choice.input.check({ force: true });
}

const questionNeed = (c, question, options = null) => c.need({
  kind: 'question', question, options, detail: "We couldn't fill this answer on the page.",
});

module.exports = {
  step, errors, next, pickDropdown, dropdownOptions, pickPrompt, typeDate, readField, fieldKey, pageDiag,
  formField, fields, fieldLabel, exact, choices, checkChoice, questionNeed,
};
