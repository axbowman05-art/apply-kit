// Review: "Ready to submit" (you click Submit in the browser) and "Needs you" (answer, we remember, it resumes).
window.Screens = window.Screens || {};
window.Screens.review = (() => {
  const { h, clear, busy, toast } = UI;
  let api, root, dirty = false; // dirty: the user has typed/picked an answer not saved yet
  const COPY_FIELDS = p => [['Name', `${p.person.firstName} ${p.person.lastName}`], ['Email', p.person.email], ['Phone', p.person.phone],
    ['School', p.education[0].school], ['Major', p.education[0].major], ['GPA', p.education[0].gpa], ['Graduation', `${p.education[0].gradMonth}/${p.education[0].gradYear}`], ['LinkedIn', p.person.linkedin]];

  function readyCard(j) {
    return h('div.card',
      h('div.row', h('div.grow', h('strong', j.company), h('div.muted', j.title)),
        j.tabOpen === false
          ? h('button.btn', { onclick: e => busy(e.target, () => api.fill.refill(j.id)) }, 'Refill')
          : h('button.btn.primary', { onclick: () => api.fill.focus(j.id) }, 'Open to submit')),
      h('p.small.muted', { style: 'margin:8px 0 0' }, j.tabOpen === false
        ? 'The browser was closed since this was filled. Click Refill to fill it again (saved answers make it quick).'
        : 'Check the page, then click Submit yourself. We\'ll notice and mark it applied.'),
      j.reused?.length ? h('details', { style: 'margin-top:8px' }, h('summary.small', `We reused ${j.reused.length} saved answer${j.reused.length === 1 ? '' : 's'}`),
        h('ul.small', j.reused.map(r => h('li', `${r.question} → `, h('strong', r.value))))) : null,
      j.screenshot ? h('img.thumb', { src: 'file:///' + j.screenshot.replace(/\\/g, '/'), style: 'margin-top:10px', onclick: () => api.shell.openScreenshot(j.screenshot) }) : null);
  }

  function needsCard(j, profile) {
    const answers = new Map();
    const manual = j.needs.filter(n => !['question', 'essay'].includes(n.kind));
    const inputs = j.needs.filter(n => ['question', 'essay'].includes(n.kind)).map(n => {
      const key = n.question;
      let control;
      if (n.options?.length) control = h('div.choice', n.options.map(o => h('label', h('input', { type: 'radio', name: j.id + key, onchange: () => { dirty = true; answers.set(key, { question: key, kind: 'dropdown', value: o, options: n.options }); } }), o)));
      else if (n.kind === 'essay') control = h('textarea', { oninput: e => { dirty = true; answers.set(key, { question: key, kind: 'essay', value: e.target.value }); } });
      else control = h('input', { type: 'text', oninput: e => { dirty = true; answers.set(key, { question: key, kind: 'text', value: e.target.value }); } });
      return h('div.need', h('div', h('strong', key)), control, h('div.why', n.kind === 'essay' ? 'Written answer — used for this application only.' : 'We\'ll remember this answer for the same question on other applications.'));
    });
    const unsupported = manual.some(n => n.kind === 'unsupported');
    return h('div.card',
      h('div.row', h('div.grow', h('strong', j.company), h('div.muted', j.title)), h('button.btn', { onclick: () => api.fill.focus(j.id).then(ok => ok || api.shell.openExternal(j.url)) }, 'Open it')),
      manual.map(n => h('div.need', h('div', h('strong', { captcha: 'Prove-you\'re-human check', email_code: 'Email verification code', login: 'Sign in needed', sensitive: 'Private info requested', redirect: 'Sent to another site', portal_error: 'The site got stuck', unsupported: 'Apply on the company\'s site', handshake_login: 'Sign in to Handshake', manual: 'Finish this one yourself' }[n.kind] || 'Needs you')),
        h('div.why', n.detail))),
      inputs,
      unsupported ? h('details', { style: 'margin-top:10px' }, h('summary', 'Copy-paste your standard answers'), COPY_FIELDS(profile).map(([k, v]) => h('div.copyrow', h('span', h('span.muted', k + ': '), v || '—'),
        v ? h('button.btn.link', { onclick: () => { navigator.clipboard.writeText(v); toast(`Copied ${k}`, 'ok'); } }, 'Copy') : null))) : null,
      h('div.row', { style: 'justify-content:flex-end;margin-top:12px' },
        h('button.btn', { onclick: async () => { await api.jobs.skip(j.id); draw(); } }, 'Skip this job'),
        h('button.btn.primary', { onclick: async e => {
          const missing = inputs.length && answers.size < j.needs.filter(n => n.kind === 'question').length;
          if (missing) { toast('Answer each question above first.', 'warn'); return; }
          const r = await busy(e.target, () => api.fill.answer(j.id, [...answers.values()]));
          toast(r.status === 'ready' ? `${j.company} is ready to submit.` : `${j.company} still needs something — see below.`, r.status === 'ready' ? 'ok' : 'warn');
          draw();
        } }, inputs.length ? 'Save answers and keep going' : 'I did it, keep going')));
  }

  async function draw() {
    dirty = false;
    const [jobs, profile, running, limit] = await Promise.all([api.jobs.all(), api.profile.get(), api.fill.running(), api.fill.limit()]);
    const ready = jobs.filter(j => j.status === 'ready'), needs = jobs.filter(j => j.status === 'needs_you' || j.status === 'error');
    const filling = jobs.filter(j => j.status === 'filling' || (running && j.status === 'queued'));
    const waiting = running ? [] : jobs.filter(j => j.status === 'queued'); // left over after "Stop after this one"
    const plural = n => `${n} application${n === 1 ? '' : 's'}`;
    clear(root).append(
      h('h1', 'Review'), h('p.sub', 'Nothing is sent until you click Submit yourself.'),
      filling.length ? h('div.banner.info', h('span.spinner'), ` Filling ${plural(filling.length)}…`, h('div.grow'), h('button.btn', { onclick: () => api.fill.stop() }, 'Stop after this one')) : null,
      // At most limit.max applications sit open at once (a big "Select all" used to crash computers, 2026-11-27).
      waiting.length ? h('div.banner.info', h('div.grow', ` ${plural(waiting.length)} still waiting to be filled.`,
          limit?.full ? h('div.small', `Apply Kit keeps at most ${limit.max} applications open at a time so your computer doesn't slow down. Submit or close some below, then fill the next ones.`) : null),
        h('button.btn', { onclick: () => api.fill.start(waiting.map(j => j.id), profile.mode.background ? 'background' : 'watch') }, limit?.full ? 'Fill the next ones' : 'Fill them now')) : null,
      h('h2', `Ready to submit (${ready.length})`), ready.length ? ready.map(readyCard) : h('p.muted', 'Nothing waiting. Pick jobs on the Jobs page and click "Fill these".'),
      h('h2', `Needs you (${needs.length})`), needs.length ? needs.map(j => needsCard(j, profile)) : h('p.muted', 'Nothing needs you right now.'));
  }

  return {
    async render(el, theApi) { root = el; api = theApi; await draw(); },
    onJob() { if (root?.isConnected && !dirty) draw(); }, // never wipe answers being typed
  };
})();
