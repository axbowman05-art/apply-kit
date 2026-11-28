// App shell: hash router + live counts. Screens live in screens/*.js and register on window.Screens.
(async () => {
  const api = window.api;
  const main = document.getElementById('main');
  let current = null;

  async function show(name) {
    const profile = await api.profile.get();
    const setupDone = (await api.profile.problems()).length === 0;
    if (!setupDone && !['setup', 'guide', 'feedback'].includes(name)) name = 'setup'; // the guide and feedback work before setup
    document.querySelectorAll('nav a').forEach(a => a.classList.toggle('active', a.dataset.screen === name));
    current = name;
    // Fresh container per visit: a screen's late async redraws land in its own (detached) container,
    // never on top of the screen the user moved to.
    const mount = UI.h('div');
    UI.clear(main).append(mount);
    try { await window.Screens[name].render(mount, api, { profile, go }); }
    catch (e) { mount.append(UI.h('div.banner.bad', 'Something went wrong showing this page: ' + (e.message || e))); }
    refreshCounts();
  }
  const go = name => { if (location.hash === '#' + name) show(name); else location.hash = name; };

  async function refreshCounts() {
    const jobs = await api.jobs.all();
    const ready = jobs.filter(j => j.status === 'ready').length, needs = jobs.filter(j => j.status === 'needs_you').length;
    const el = document.getElementById('count-review');
    el.hidden = !(ready + needs);
    el.textContent = needs ? `${needs} need you` : `${ready} ready`;
    el.classList.toggle('warn', !!needs);
  }

  api.on('job', () => { refreshCounts(); window.Screens[current]?.onJob?.(); });
  api.on('run-done', () => { refreshCounts(); window.Screens[current]?.onJob?.(); }); // spinner off when a batch ends
  api.on('tabs-full', () => window.Screens[current]?.onJob?.()); // Review shows "Fill the next ones"
  api.on('offer-background', () => window.Screens.jobs.offerBackground?.());
  api.on('error', e => UI.toast(e.message, 'bad'));
  api.on('goto', name => go(name)); // a clicked notification
  api.on('update', u => UI.toast(`Apply Kit ${u.version} is available. ${u.url ? 'Open Settings → Check for updates to download it.' : 'It will install when you restart.'}`, 'info'));
  window.addEventListener('hashchange', () => show(location.hash.slice(1) || 'jobs'));
  document.getElementById('version').textContent = 'v' + (await api.app.version());
  show(location.hash.slice(1) || 'jobs');
})();
