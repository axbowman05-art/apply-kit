// Gets the person's attention when an application needs them or is ready to submit, so a filled form isn't
// left sitting until the site signs them out. Plain JS (testable): main.js supplies flash/notify/isFocused.
// Changes that land close together are combined into one ping ("2 need you, 1 ready to submit").
const WAITING = new Set(['needs_you', 'ready']);

function createAttention({ notify, flash, isFocused, enabled = () => true, delayMs = 1500 }) {
  const last = new Map(); // job id -> last status seen, so one state change pings once
  let pending = [], timer = null;

  function flush() {
    timer = null;
    const items = pending; pending = [];
    if (!items.length || !enabled() || isFocused()) return; // looking at Apply Kit already: the Review count says it
    flash();
    const needs = items.filter(j => j.status === 'needs_you'), ready = items.filter(j => j.status === 'ready');
    let title, body;
    if (items.length === 1) {
      const j = items[0], n = (j.needs || [])[0];
      title = j.status === 'needs_you' ? `${j.company} needs you` : `${j.company} is ready to submit`;
      body = j.status === 'needs_you'
        ? String((n && (n.detail || n.question)) || 'Open Review to see what it needs.').slice(0, 140)
        : 'Check it and click Submit before the page times out.';
    } else {
      title = [needs.length && `${needs.length} need you`, ready.length && `${ready.length} ready to submit`].filter(Boolean).join(', ');
      const names = items.map(j => j.company);
      body = names.slice(0, 4).join(', ') + (names.length > 4 ? ` and ${names.length - 4} more` : '');
    }
    // One job: the click can go straight to it. Several: the click opens Review, which lists them all.
    notify({ title, body, jobId: items.length === 1 ? items[0].id : null, status: items.length === 1 ? items[0].status : 'several' });
  }

  return {
    onJob(j) {
      if (!j || !j.id) return;
      const prev = last.get(j.id);
      last.set(j.id, j.status);
      // Submitted, skipped or refilling before the ping went out: drop it, so no stale ping.
      if (!WAITING.has(j.status)) { pending = pending.filter(x => x.id !== j.id); return; }
      if (prev === j.status) return; // same waiting state again: one ping is enough
      pending = pending.filter(x => x.id !== j.id);
      pending.push(j);
      clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
  };
}

module.exports = { createAttention };
