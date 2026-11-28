// Settings: background filling, editing the setup, updates. Moved out of History so people can find it (2026-11-26).
window.Screens = window.Screens || {};
window.Screens.settings = (() => {
  const { h, clear, busy, toast } = UI;

  async function render(root, api, ctx) {
    const version = await api.app.version();
    clear(root).append(
      h('h1', 'Settings'), h('p.sub', 'How Apply Kit works for you.'),
      h('div.card',
        h('h2', { style: 'margin-top:0' }, 'Filling'),
        h('label', h('input', { type: 'checkbox', checked: ctx.profile.mode.background, onchange: async e => { await api.settings.setBackground(e.target.checked); ctx.profile.mode.background = e.target.checked; } }),
          ' Fill applications in the background (the browser stays minimized)'),
        h('p.small.muted', { style: 'margin:6px 0 0' }, 'Either way, nothing is ever submitted. You check each application and click Submit yourself.'),
        h('label', { style: 'display:block;margin-top:14px' }, h('input', { type: 'checkbox', checked: ctx.profile.mode.notify !== false, onchange: async e => { await api.settings.setNotify(e.target.checked); ctx.profile.mode.notify = e.target.checked; } }),
          ' Ping me (taskbar flash + notification) when an application needs me or is ready to submit')),
      h('div.card',
        h('h2', { style: 'margin-top:0' }, 'Your setup'),
        h('p.muted', { style: 'margin-top:0' }, 'Your resume, answers, files and job-site password.'),
        h('button.btn', { onclick: () => ctx.go('setup') }, 'Edit my setup')),
      h('div.card',
        h('h2', { style: 'margin-top:0' }, 'Updates'),
        h('p.muted', { style: 'margin-top:0' }, `You have version ${version}.`),
        h('button.btn', { onclick: e => busy(e.target, async () => { const r = await api.app.checkUpdates(); toast(r.failed ? 'Couldn\'t check for updates. Check your internet and try again.' : r.upToDate ? 'You have the latest version.' : `Version ${r.version} is available.`, r.failed ? 'bad' : 'info'); if (r.url) api.shell.openExternal(r.url); }) }, 'Check for updates')));
  }

  return { render };
})();
