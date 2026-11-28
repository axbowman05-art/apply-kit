// Tiny DOM helpers shared by the screens (no framework).
window.UI = (() => {
  // h('div.card', {onclick}, child, 'text', [children])
  function h(tag, attrs, ...kids) {
    const [name, ...classes] = tag.split('.');
    const el = document.createElement(name || 'div');
    if (classes.length) el.className = classes.join(' ');
    if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className += ' ' + v;
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  }
  // clear(el).append(...) empties el, then appends kids (arrays flattened; null/false skipped — native append would print them).
  const add = (el, kids) => { for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid)); return el; };
  const clear = el => { while (el.firstChild) el.firstChild.remove(); return { append: (...kids) => add(el, kids), el }; };
  const days = iso => (iso ? Math.ceil((new Date(iso) - Date.now()) / 86400000) : null);
  function when(iso) {
    const d = days(iso);
    if (d === null) return '';
    if (d < 0) return 'passed';
    if (d === 0) return 'today';
    if (d === 1) return 'tomorrow';
    if (d <= 30) return `in ${d} days`;
    return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  function ago(iso) {
    if (!iso) return '';
    const d = -days(iso);
    return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  async function busy(btn, fn) {
    const old = btn.textContent; btn.disabled = true; btn.textContent = ''; btn.append(h('span.spinner'), ' Working…');
    try { return await fn(); } finally { btn.disabled = false; btn.textContent = old; }
  }
  const badgeClass = b => ({ '1-click': 'b1', 'auto-fill': 'b2', 'has essay': 'b3', 'needs account': 'b3', 'open yourself': 'b4' }[b] || 'b4');
  function toast(msg, kind = 'info') {
    const t = h(`div.banner.${kind}`, { style: 'position:fixed;right:24px;bottom:24px;max-width:420px;box-shadow:0 6px 24px rgba(0,0,0,.15);z-index:9' }, msg);
    document.body.append(t); setTimeout(() => t.remove(), 5000);
  }
  return { h, clear, when, ago, days, busy, badgeClass, toast };
})();
