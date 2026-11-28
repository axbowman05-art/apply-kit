// The Submit guard. Every click an adapter makes goes through safeClick / inPageClick,
// which refuse anything that looks like a final Submit unless allowSubmit is passed.
// Only the Handshake "Apply to these N" flow (the user's own confirmed click) passes allowSubmit.

class SubmitBlocked extends Error {
  constructor(text) { super(`Blocked a click on "${text}": Apply Kit never submits for you.`); this.name = 'SubmitBlocked'; }
}

// Final-step buttons. "Apply" alone is NOT here: on posting pages it only starts an application.
const SUBMIT_TEXT = /^\s*(submit( (my |your |the )?application)?|submit and finish|send( (my|your))? application|finish( application)?|complete( (my|your))? application)\s*$/i;
const SUBMIT_TYPE_TEXT = /\b(apply|submit|send|finish|complete)\b/i; // for <button type=submit>/<input type=submit>

const describeEl = el => ({
  text: (el.innerText || el.value || '').replace(/\s+/g, ' ').trim(),
  aria: (el.getAttribute('aria-label') || '').trim(),
  type: (el.getAttribute('type') || '').toLowerCase(),
  tag: el.tagName,
  inForm: !!el.closest('form'),
});

function isSubmit({ text, aria, type, tag, inForm }) {
  if (SUBMIT_TEXT.test(text) || SUBMIT_TEXT.test(aria)) return true;
  const submitType = type === 'submit' || (tag === 'BUTTON' && type === '' && inForm); // a default-type button only submits inside a form
  return submitType && (SUBMIT_TYPE_TEXT.test(text) || SUBMIT_TYPE_TEXT.test(aria));
}

// scroll: false keeps the caller's scroll position (Workday dropdowns are scrolled near the top first).
async function safeClick(locator, { allowSubmit = false, timeout = 4000, scroll = true } = {}) {
  // One element, checked once and used for every event: re-resolving the locator could reach a different
  // element (even a Submit button) after the first event changed the page.
  const el = await locator.first().elementHandle({ timeout });
  const info = await el.evaluate(describeEl);
  if (!allowSubmit && isSubmit(info)) throw new SubmitBlocked(info.text || info.aria);
  if (scroll) await el.evaluate(e => e.scrollIntoView({ block: 'center' })).catch(() => {}); // sticky footers cover low fields (failure log)
  try { await el.click({ timeout }); return; }
  catch (e) { // why the real click failed (covered, not visible, detached...): needed to debug live sites
    const why = String(e && e.message).split('\n').filter(l => /intercepts|not visible|detached|not stable|outside|waiting for/i.test(l)).slice(-2).join(' | ');
    console.log(`[click] "${(info.text || info.aria).slice(0, 40)}" fell back to events: ${why || String(e && e.message).split('\n')[0]}`);
  }
  // Workday covers each dropdown option with its own layer, so Playwright's click waits ("not stable" /
  // "intercepts pointer events") and synthetic events don't pick it (live 2026-11-25). Click where a person
  // would, but only if what is under the pointer is this element, part of it, or part of the same open list,
  // and is not a Submit button.
  if (await pointerClick(locator, el)) return;
  // Fallback: deliver the events to THIS element only. No forced click (it lands on whatever covers the
  // element, maybe a Submit button) and no Enter key (it can submit a form). Codex review 2026-11-24.
  // Workday picks a dropdown option on mousedown and removes the list: once the element is gone, the
  // click has done its job (waiting on it hung 30 s per field, First PREMIER / Northrop 2026-11-25).
  for (const type of ['mousedown', 'mouseup', 'click']) {
    if (!(await el.evaluate(e => e.isConnected).catch(() => false))) return;
    await el.dispatchEvent(type);
  }
}

async function pointerClick(locator, el) {
  // Point and checks in one step inside the page: Workday options can report no size of their own
  // ("not visible") while their text has one, and keep moving ("not stable") while the list positions itself.
  const point = await el.evaluate((e, { textRe, typeRe }) => {
    const list = n => n.closest('[role="listbox"],[data-automation-id="activeListContainer"],[data-automation-id="promptOption"],[role="option"]');
    if (window !== window.top) return null; // mouse coordinates are main-frame ones (Codex review)
    if (!list(e)) return null; // only for options in an open list (Workday's covered options), never general buttons
    e.scrollIntoView({ block: 'nearest' });
    const r = [e, ...e.querySelectorAll('*')].map(n => n.getBoundingClientRect()).find(b => b.width >= 1 && b.height >= 1);
    if (!r) return null;
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null;
    const hit = document.elementFromPoint(x, y);
    if (!hit) return null;
    const same = hit === e || e.contains(hit) || (hit.contains(e) && hit !== document.body && hit !== document.documentElement)
      || list(e) === list(hit) || list(e).contains(hit) || (list(hit) && list(hit).contains(e));
    if (!same) return null;
    const T = new RegExp(textRe, 'i'), Y = new RegExp(typeRe, 'i');
    for (const n of [hit, hit.closest('button,a,[role="button"],input')].filter(Boolean)) {
      const text = (n.innerText || n.value || '').replace(/\s+/g, ' ').trim(), aria = (n.getAttribute('aria-label') || '').trim();
      const type = (n.getAttribute('type') || '').toLowerCase();
      const submitType = type === 'submit' || (n.tagName === 'BUTTON' && type === '' && !!n.closest('form'));
      if (T.test(text) || T.test(aria) || (submitType && (Y.test(text) || Y.test(aria)))) return null;
    }
    return { x, y };
  }, { textRe: SUBMIT_TEXT.source, typeRe: SUBMIT_TYPE_TEXT.source }).catch(() => null);
  if (!point) return false;
  await locator.page().mouse.click(point.x, point.y);
  return true;
}

// Same check, done inside the page (for dialogs where locators are awkward).
async function inPageClick(page, selector, { allowSubmit = false } = {}) {
  const r = await page.evaluate(({ selector, allowSubmit, textRe, typeRe }) => {
    const el = document.querySelector(selector);
    if (!el) return { state: 'missing' };
    const info = { text: (el.innerText || el.value || '').replace(/\s+/g, ' ').trim(), aria: (el.getAttribute('aria-label') || '').trim(), type: (el.getAttribute('type') || '').toLowerCase(), tag: el.tagName, inForm: !!el.closest('form') };
    const T = new RegExp(textRe, 'i'), Y = new RegExp(typeRe, 'i');
    const submitType = info.type === 'submit' || (info.tag === 'BUTTON' && info.type === '' && info.inForm);
    const blocked = T.test(info.text) || T.test(info.aria) || (submitType && (Y.test(info.text) || Y.test(info.aria)));
    if (blocked && !allowSubmit) return { state: 'blocked', text: info.text || info.aria };
    el.scrollIntoView({ block: 'center' });
    el.click();
    return { state: 'ok' };
  }, { selector, allowSubmit, textRe: SUBMIT_TEXT.source, typeRe: SUBMIT_TYPE_TEXT.source });
  if (r.state === 'missing') throw new Error(`Button not found: ${selector}`);
  if (r.state === 'blocked') throw new SubmitBlocked(r.text);
}

// Click the first visible button/link whose text matches textRe (optionally inside `within`), same submit rule.
async function inPageClickText(page, textRe, { within = null, allowSubmit = false } = {}) {
  const r = await page.evaluate(({ textRe, within, allowSubmit, subRe, typeRe }) => {
    const roots = within ? [...document.querySelectorAll(within)] : [document];
    const want = new RegExp(textRe, 'i');
    let el = null;
    for (const root of roots) {
      el = [...root.querySelectorAll('button, a, [role="button"]')].find(b => want.test((b.innerText || b.getAttribute('aria-label') || '').trim()) && (b.offsetParent || b.getClientRects().length));
      if (el) break;
    }
    if (!el) return { state: 'missing' };
    const text = (el.innerText || el.value || '').replace(/\s+/g, ' ').trim(), aria = (el.getAttribute('aria-label') || '').trim();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const submitType = type === 'submit' || (el.tagName === 'BUTTON' && type === '' && !!el.closest('form'));
    const T = new RegExp(subRe, 'i'), Y = new RegExp(typeRe, 'i');
    if ((T.test(text) || T.test(aria) || (submitType && (Y.test(text) || Y.test(aria)))) && !allowSubmit) return { state: 'blocked', text: text || aria };
    el.scrollIntoView({ block: 'center' });
    el.click();
    return { state: 'ok' };
  }, { textRe, within, allowSubmit, subRe: SUBMIT_TEXT.source, typeRe: SUBMIT_TYPE_TEXT.source });
  if (r.state === 'missing') throw new Error(`Button not found: /${textRe}/`);
  if (r.state === 'blocked') throw new SubmitBlocked(r.text);
}

module.exports = { safeClick, inPageClick, inPageClickText, isSubmit, SubmitBlocked };
