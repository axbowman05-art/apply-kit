// Notices when the USER has submitted an application (they click Submit; we watch for the receipt page).
// Strict on purpose: a false "applied" would hide an unsent application. Generic copy like
// "Thank you for your interest" appears on forms BEFORE submitting, so it doesn't count.
const DONE_TEXT = /application (has been |was )?(successfully )?(submitted|received)|thank you for (applying|your application|submitting)|we have received your application|your application is complete/i;
const DONE_PATH = /\/(confirmation|thank[-_]?you|thanks|submitted|application[-_]complete)(\/|$)|\/userHome(\/|$)/i;

async function isConfirmed(page) {
  try {
    let path = '';
    try { path = new URL(page.url()).pathname; } catch {}
    if (DONE_PATH.test(path)) return true;
    const text = await page.evaluate(() => document.body ? document.body.innerText.slice(0, 5000) : '');
    return DONE_TEXT.test(text);
  } catch { return false; } // page closed or navigating
}

// requireChange: the page must NOT look confirmed when watching starts (the engine starts on the filled form).
async function watchForConfirmation(page, { timeoutMs = 30 * 60000, intervalMs = 1000, shouldStop = () => false, requireChange = false } = {}) {
  const end = Date.now() + timeoutMs;
  let armed = !requireChange || !(await isConfirmed(page));
  while (Date.now() < end && !shouldStop()) {
    if (page.isClosed && page.isClosed()) return false;
    const done = await isConfirmed(page);
    if (done && armed) return true;
    if (!done) armed = true;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  return false;
}

module.exports = { watchForConfirmation, isConfirmed };
