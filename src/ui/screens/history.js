// History: what you've applied to, skipped, and closed. (Settings moved to their own screen 2026-11-26.)
window.Screens = window.Screens || {};
window.Screens.history = (() => {
  const { h, clear, ago } = UI;
  let api, root, ctx;
  const lastAt = (j, s) => [...(j.history || [])].reverse().find(x => x.status === s)?.at;

  async function draw() {
    const jobs = await api.jobs.all();
    const group = s => jobs.filter(j => j.status === s).sort((a, b) => (lastAt(b, s) || '').localeCompare(lastAt(a, s) || ''));
    const table = (list, extra) => list.length ? h('div.table-wrap', h('table', h('tbody', list.map(j => h('tr',
      h('td', h('strong', j.company), h('div.small.muted', j.title)), h('td.small.muted.when', ago(lastAt(j, j.status))), h('td.when', extra ? extra(j) : null)))))) : h('p.muted', 'None yet.');
    const applied = group('applied');
    clear(root).append(
      h('h1', 'History'), h('p.sub', `You've applied to ${applied.length} job${applied.length === 1 ? '' : 's'} with Apply Kit.`),
      h('h2', `Applied (${applied.length})`), table(applied),
      h('h2', 'Skipped'), table(group('skipped'), j => h('button.btn.link', { onclick: async () => { await api.jobs.restore(j.id); draw(); } }, 'Restore')),
      h('h2', 'Closed'), table(group('closed')));
  }

  return { async render(el, theApi, theCtx) { root = el; api = theApi; ctx = theCtx; await draw(); } };
})();
