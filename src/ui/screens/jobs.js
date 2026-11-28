// Jobs: refresh, filtered + sorted list, pick and fill. Handshake 1-click jobs get their own confirm-then-apply box.
window.Screens = window.Screens || {};
window.Screens.jobs = (() => {
  const { h, clear, when, ago, busy, badgeClass, toast } = UI;
  let api, root, ctx, jobs = [], picked = new Set(), hsPicked = new Set(), lastRefresh = null, offer = false;

  // Jobs that are filling or done filling live on Review; this list is only the ones not started yet (2026-11-26).
  // The Review count comes from all jobs (like Review itself), not the search-filtered list.
  const REVIEW = new Set(['queued', 'filling', 'ready', 'needs_you', 'error']);
  let inReview = 0, reviewBox = null;
  const countReview = async () => { inReview = (await api.jobs.all()).filter(j => REVIEW.has(j.status)).length; };
  async function load() { jobs = (await api.jobs.list()).filter(j => j.status === 'new'); await countReview(); draw(); }
  function drawReviewBox() {
    if (!reviewBox) return;
    clear(reviewBox).append(inReview ? h('div.banner.info', h('div.grow', `${inReview} job${inReview === 1 ? ' is' : 's are'} being filled or waiting for you on Review.`), h('button.btn', { onclick: () => ctx.go('review') }, 'Go to Review')) : null);
  }
  // "auto-fill" is on almost every row, so it says nothing: show only the tags that are exceptions.
  const tags = j => (j.badges || []).filter(b => b !== 'auto-fill');

  function row(j) {
    const d = UI.days(j.deadline);
    return h('tr',
      h('td', h('input', { type: 'checkbox', checked: picked.has(j.id), onchange: e => { e.target.checked ? picked.add(j.id) : picked.delete(j.id); drawActions(); } })),
      h('td', h('button.star', { class: j.dream ? 'on' : '', title: 'Dream company', onclick: async () => { await api.jobs.toggleDream(j.company); load(); } }, '★')),
      h('td', h('strong', j.company), h('div.small.muted', j.title)),
      h('td.small', j.location || '—'),
      h('td.small.nowrap', { class: d !== null && d <= 3 ? 'due-soon' : '' }, j.deadline ? when(j.deadline) : h('span.muted', '—')),
      h('td.small.muted.nowrap', ago(j.postedAt)),
      h('td', h('div.chips', tags(j).map(b => h('span.badge', { class: badgeClass(b) }, b)))),
      h('td', h('div.row', { style: 'gap:2px;flex-wrap:nowrap' },
        h('button.btn.link', { onclick: () => api.shell.openExternal(j.url) }, 'Open'),
        h('button.btn.link', { onclick: async () => { await api.jobs.skip(j.id); load(); } }, 'Skip'))));
  }

  let actions;
  function drawActions() {
    const mode = ctx.profile.mode.background ? 'background' : 'watch';
    clear(actions).append(
      h('button.btn', { onclick: () => { jobs.filter(j => !isQuick(j) && j.ats !== 'other').forEach(j => picked.add(j.id)); draw(); } }, 'Select all that match'),
      picked.size ? h('button.btn.link', { onclick: () => { picked.clear(); draw(); } }, 'Clear') : null,
      h('div.grow'),
      h('label.small', { title: ctx.profile.mode.offeredBackground || ctx.profile.mode.background ? '' : 'Available after a few clean fills in watch mode' },
        h('input', { type: 'checkbox', checked: ctx.profile.mode.background, disabled: !(ctx.profile.mode.offeredBackground || ctx.profile.mode.background),
          onchange: async e => { await api.settings.setBackground(e.target.checked); ctx.profile.mode.background = e.target.checked; drawActions(); } }),
        ' Fill in the background'),
      h('button.btn.primary.big', { disabled: !picked.size, onclick: async e => {
        const { open = 0, max = 5 } = (await api.fill.limit()) || {};
        await busy(e.target, () => api.fill.start([...picked], mode));
        const now = Math.max(0, Math.min(picked.size, max - open)); // the rest wait on Review until tabs free up
        const later = picked.size > now ? ` The other ${picked.size - now} wait on Review — Apply Kit keeps at most ${max} open at a time.` : '';
        toast(mode === 'watch' ? `Filling ${now} in a browser window you can watch. Nothing gets submitted — you'll click Submit yourself on the Review page.${later}` : `Filling ${now} in the background. Check Review when they're done.${later}`, 'info');
        picked.clear(); load();
      } }, `Fill these (${picked.size})`));
  }

  const isQuick = j => j.ats === 'handshake' && /^quick-(resume|transcript)$/.test(j.quick || '');

  function handshakeBox() {
    const quick = jobs.filter(isQuick);
    if (!quick.length) return null;
    if (!hsPicked.size && !handshakeBox.touched) quick.forEach(j => hsPicked.add(j.id));
    const dlg = h('dialog');
    const confirm = () => {
      // The dialog owns its own list: only jobs shown here AND still checked here are sent.
      const list = quick.filter(j => hsPicked.has(j.id));
      const chosen = new Set(list.map(j => j.id));
      const title = h('h2', { style: 'margin-top:0' });
      const go = h('button.btn.primary', {}, 'Yes, apply');
      const sync = () => { title.textContent = `Apply to these ${chosen.size} now?`; go.disabled = !chosen.size; };
      clear(dlg).append(title,
        h('p', 'These go out right away with your resume and work-authorization answers. Uncheck any you don\'t want.'),
        h('div', list.map(j => h('label', { style: 'display:block;padding:4px 0' }, h('input', { type: 'checkbox', checked: true, onchange: e => { e.target.checked ? chosen.add(j.id) : chosen.delete(j.id); sync(); } }), ` ${j.company} — ${j.title}`))),
        h('div.row', { style: 'justify-content:flex-end;margin-top:16px' },
          h('button.btn', { onclick: () => dlg.close() }, 'Cancel'), go));
      sync();
      go.addEventListener('click', async e => {
            if (!chosen.size) return;
            const ids = [...chosen];
            let res;
            try { res = await busy(e.target, () => api.handshake.apply(ids)); }
            catch (err) { // some may have gone through before the error: show the real list, don't offer a blind retry
              dlg.close(); hsPicked.clear(); load();
              toast('Something went wrong during Handshake apply. Check Review and History to see which ones went through. (' + (err && err.message || err) + ')', 'bad');
              return;
            }
            dlg.close();
            const done = res.filter(r => r.status === 'applied').length;
            toast(`Applied to ${done} on Handshake.${res.length - done ? ` ${res.length - done} need you (they had extra questions).` : ''}`, 'ok');
            hsPicked.clear(); load();
      });
      dlg.showModal();
    };
    return h('div.card',
      h('div.row', h('div.grow', h('strong', `Handshake quick apply (${quick.length})`), h('div.small.muted', 'Only need your resume and work authorization. One click sends the ones you check.')),
        h('button.btn.primary', { onclick: confirm, disabled: !quick.length }, `Apply to these ${hsPicked.size || quick.length}`)),
      h('div', { style: 'margin-top:10px' }, quick.map(j => h('label', { style: 'display:flex;gap:8px;padding:5px 0;border-top:1px solid var(--line)' },
        h('input', { type: 'checkbox', checked: hsPicked.has(j.id), onchange: e => { handshakeBox.touched = true; e.target.checked ? hsPicked.add(j.id) : hsPicked.delete(j.id); } }),
        h('span.grow', h('strong', j.company), ' — ', j.title), h('span.small', { class: UI.days(j.deadline) <= 3 ? 'due-soon' : 'muted' }, j.deadline ? 'due ' + when(j.deadline) : '')))),
      dlg);
  }

  function draw() {
    const others = jobs.filter(j => !isQuick(j));
    const refreshBtn = h('button.btn', { onclick: e => busy(e.target, refresh) }, 'Refresh jobs');
    clear(root).append(
      h('div.row', h('div.grow', h('h1', 'Jobs'), h('p.sub', { style: 'margin:0' }, `${jobs.length} open postings that match your setup.` + (lastRefresh ? ` Updated ${lastRefresh}.` : ''))), refreshBtn),
      h('div', { id: 'refresh-msg', style: 'margin-top:16px' }),
      (reviewBox = h('div')),
      addCompany(),
      offer ? h('div.banner.ok', h('div.grow', h('strong', 'The last 3 filled cleanly. '), 'Want Apply Kit to fill batches in the background while you do other things? It still never submits — you check each one.'),
        h('button.btn.primary', { onclick: async () => { await api.settings.setBackground(true); ctx.profile.mode.background = true; ctx.profile.mode.offeredBackground = true; offer = false; draw(); } }, 'Yes'),
        h('button.btn', { onclick: () => { offer = false; draw(); } }, 'Not now')) : null,
      handshakeBox(),
      (actions = h('div.row', { style: 'margin:16px 0' })),
      others.length
        ? h('div.table-wrap', h('table', h('thead', h('tr', h('th', ''), h('th', ''), h('th', 'Company & role'), h('th', 'Location'), h('th', 'Deadline'), h('th', 'Posted'), h('th', ''), h('th', ''))), h('tbody', others.map(row))))
        : jobs.length ? null : h('div.empty.card', 'No jobs yet. Click "Refresh jobs" to look for postings that match your setup.'));
    drawActions(); drawReviewBox();
  }

  // A company we don't search yet: the user pastes its careers link once.
  function addCompany() {
    const out = h('div.small', { style: 'margin-top:6px' });
    const input = h('input', { type: 'text', placeholder: 'Paste a company careers link (Greenhouse, Lever or Workday)', style: 'flex:1;min-width:260px' });
    const add = async () => {
      const r = await api.boards.add(input.value);
      clear(out).append(r.ok
        ? `${r.already ? 'Already searching' : 'Added'} ${r.company}${r.count !== null && r.count !== undefined ? ` (${r.count} openings right now)` : ''}. Its jobs show up on your next refresh.`
        : r.message);
      if (r.ok) input.value = '';
    };
    return h('details', { style: 'margin-top:12px' }, h('summary', 'Missing a company? Add it'),
      h('div.row', { style: 'margin-top:8px;gap:8px' }, input, h('button.btn', { onclick: e => busy(e.target, add) }, 'Add')), out);
  }

  async function refresh() {
    const r = await api.jobs.refresh();
    lastRefresh = 'just now';
    await load();
    const msg = root.querySelector('#refresh-msg');
    const scope = r.searched ? ` Searched ${r.searched} of ${r.companies} company job boards${r.companies > r.searched ? ' (the rest get their turn on later refreshes)' : ''}.` : '';
    clear(msg).append(h('div.banner.info', h('div', `Found ${r.added} new job${r.added === 1 ? '' : 's'}.${scope}`,
      r.failed.length ? h('details', { style: 'display:inline;margin-left:6px' }, h('summary', `${r.failed.length} job board${r.failed.length === 1 ? '' : 's'} didn't respond`), h('div.small', r.failed.map(f => f.company).join(', '), ' — they\'ll be tried again next refresh.')) : null)));
    if (r.handshake === 'needs-login') msg.append(h('div.banner.warn', h('div.grow', 'Sign in to Handshake to see Handshake jobs too.'), h('button.btn', { onclick: () => api.handshake.signIn() }, 'Sign in to Handshake')));
  }

  return {
    async render(el, theApi, theCtx) { root = el; api = theApi; ctx = theCtx; await load(); },
    // Statuses change while filling: keep the Review banner current without redrawing the list (picks, typed links stay).
    async onJob() { if (!root?.isConnected) return; await countReview(); drawReviewBox(); },
    offerBackground() { offer = true; if (root?.isConnected) draw(); },
  };
})();
