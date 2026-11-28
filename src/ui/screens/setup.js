// Setup wizard: 8 steps, saved as you go. Everything here becomes the profile used for autofill.
window.Screens = window.Screens || {};
window.Screens.setup = (() => {
  const { h, clear, busy, toast } = UI;
  const STEPS = ['Your resume', 'What you want', 'Class year', 'Where', 'Companies', 'Standard answers', 'Extra files', 'Job site password'];
  const MONTHS = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  // This year and the next two, plus whatever is already saved (so an old setup still shows its year).
  const yearChoices = saved => { const y = new Date().getFullYear(); return [...new Set([y, y + 1, y + 2, +saved].filter(Boolean))].sort().map(String); };
  const FIELDS = [['mechanical-engineering', 'Mechanical Engineering'], ['accounting-finance', 'Accounting & Finance'], ['', 'Something else (I\'ll type keywords)']];
  const PACK_KEYWORDS = { 'mechanical-engineering': 'mechanical, manufacturing, design engineer, thermal, propulsion, structures', 'accounting-finance': 'accounting, audit, tax, finance' };
  let step = 0, p = null, api = null, root = null, ctx = null, pendingLoc = null, pwChoice = null;
  let autosave = () => {}; // set per visit in render(el...)

  // ---------- small field builders bound to the draft profile ----------
  const get = path => path.split('.').reduce((o, k) => (o == null ? o : o[k]), p);
  const set = (path, v) => { const ks = path.split('.'); const last = ks.pop(); ks.reduce((o, k) => o[k], p)[last] = v; };
  function text(label, path, opts = {}) {
    const v = get(path) ?? '';
    const input = h('input', { type: opts.type || 'text', value: v, placeholder: opts.placeholder || '', class: opts.flagBlank && !v ? 'blank' : '',
      oninput: e => { set(path, e.target.value); e.target.classList.toggle('blank', !!opts.flagBlank && !e.target.value); } });
    return h('label.field', h('span', label, opts.hint ? h('em', ' — ' + opts.hint) : null), input);
  }
  function select(label, path, options, opts = {}) {
    const v = get(path) ?? '';
    const sel = h('select', { class: opts.flagBlank && !v ? 'blank' : '', onchange: e => { set(path, e.target.value); opts.onchange?.(e.target.value); } },
      options.map(([val, txt]) => h('option', { value: val, selected: String(val) === String(v) || null }, txt)));
    return h('label.field', h('span', label), sel);
  }
  function yesNo(label, path, opts = {}) {
    const v = get(path);
    const choices = [[true, 'Yes'], [false, 'No'], ...(opts.ask ? [[null, 'Ask me each time']] : [])];
    const name = 'yn-' + path;
    return h('div.field', { style: 'margin-bottom:16px' }, h('div', { style: 'font-weight:600;margin-bottom:6px' }, label, opts.hint ? h('span.muted', { style: 'font-weight:400' }, ' — ' + opts.hint) : null),
      h('div.choice', choices.map(([val, txt]) => h('label', h('input', { type: 'radio', name, checked: v === val, onchange: () => set(path, val) }), txt))));
  }
  const monthOpts = MONTHS.map((m, i) => [i ? String(i).padStart(2, '0') : '', m || '—']);
  const blankNote = () => h('p.small.muted', 'Fields with an orange outline were blank in your resume (or we weren\'t sure). Fill them in if they apply to you.');

  // ---------- steps ----------
  const steps = [
    // 1. Resume + check what I pulled
    () => {
      const up = h('button.btn.primary', { onclick: e => busy(e.target, async () => {
        try {
          const r = await api.profile.parseResume();
          if (!r) return;
          for (const k of ['person', 'skills']) if (r[k]) p[k] = Array.isArray(r[k]) ? r[k] : { ...p[k], ...Object.fromEntries(Object.entries(r[k]).filter(([, v]) => v)) };
          if (r.education?.[0]) p.education[0] = { ...p.education[0], ...Object.fromEntries(Object.entries(r.education[0]).filter(([, v]) => v)) };
          if (r.work?.length) p.work = r.work;
          p.files.resume = r.file;
          render();
        } catch (err) { toast(err.message, 'bad'); }
      }) }, p.files.resume ? 'Upload a different resume' : 'Upload your resume (PDF)');
      const work = h('div', p.work.map((w, i) => h('div.card', { style: 'padding:16px' },
        h('div.row', h('strong.grow', `Job ${i + 1}`), h('button.btn.link', { onclick: () => { p.work.splice(i, 1); render(); } }, 'Remove')),
        h('div.grid2', text('Job title', `work.${i}.title`, { flagBlank: true }), text('Company', `work.${i}.company`, { flagBlank: true })),
        h('div.grid2', text('City', `work.${i}.city`), text('State (2 letters)', `work.${i}.state`)),
        h('div.grid3', select('Start month', `work.${i}.startMonth`, monthOpts, { flagBlank: true }), text('Start year', `work.${i}.startYear`, { flagBlank: true }),
          h('label.field', h('span', 'Still working here?'), h('div.choice', h('label', h('input', { type: 'checkbox', checked: w.current, onchange: e => { w.current = e.target.checked; render(); } }), 'Yes')))),
        w.current ? null : h('div.grid3', select('End month', `work.${i}.endMonth`, monthOpts), text('End year', `work.${i}.endYear`), h('div')),
        h('label.field', h('span', 'What you did (one per line)'), h('textarea', { value: (w.bullets || []).join('\n'), oninput: e => { w.bullets = e.target.value.split('\n').filter(Boolean); } })),
      )));
      return [
        h('p', 'Upload your resume and we\'ll pull out the details. Then check them — what you fix here is what goes into every application.'),
        h('div.row', up, p.files.resume ? h('span', { style: 'color:var(--ok, #15803d);font-weight:600' }, '✓ Added: ' + p.files.resume) : null),
        h('h2', 'Check what I pulled'), blankNote(),
        h('div.grid2', text('First name', 'person.firstName', { flagBlank: true }), text('Last name', 'person.lastName', { flagBlank: true })),
        h('div.grid2', text('Email', 'person.email', { type: 'email', flagBlank: true }), text('Phone', 'person.phone', { type: 'tel', flagBlank: true })),
        text('Personal email', 'person.personalEmail', { type: 'email', hint: 'optional: a non-school address, for applications that ask for one' }),
        h('div.grid3', text('Street address', 'person.street', { hint: 'some sites require it' }), text('City', 'person.city', { flagBlank: true }), h('div.grid2', text('State', 'person.state', { flagBlank: true }), text('ZIP', 'person.zip'))),
        text('LinkedIn URL', 'person.linkedin', { placeholder: 'https://linkedin.com/in/…' }),
        h('h2', 'Education'),
        text('School', 'education.0.school', { flagBlank: true }),
        text('Other names for your school', 'education.0.otherNames', { hint: 'optional, separated by commas: the names application sites use', placeholder: 'e.g. Penn State Behrend, Penn State Erie' }),
        h('div.grid3', text('Degree', 'education.0.degree', { flagBlank: true, placeholder: 'Bachelor of Science' }), text('Major', 'education.0.major', { flagBlank: true }), text('Minor', 'education.0.minor')),
        text('Second major', 'education.0.major2', { hint: 'optional' }),
        h('div.grid3', text('GPA', 'education.0.gpa', { hint: 'leave blank if you\'d rather not share', placeholder: '3.42' }),
          select('Graduation month', 'education.0.gradMonth', monthOpts, { flagBlank: true }), text('Graduation year', 'education.0.gradYear', { flagBlank: true })),
        h('div.grid3', select('Started (month)', 'education.0.startMonth', monthOpts), text('Started (year)', 'education.0.startYear'), h('div')),
        h('h2', 'Work experience'), work,
        h('button.btn', { onclick: () => { p.work.push({ title: '', company: '', city: '', state: '', startMonth: '', startYear: '', endMonth: '', endYear: '', current: false, bullets: [] }); render(); } }, '+ Add a job'),
        h('h2', 'Skills'),
        h('label.field', h('span', 'Skills', h('em', ' — separated by commas')), h('input', { type: 'text', value: p.skills.join(', '), oninput: e => { p.skills = e.target.value.split(',').map(s => s.trim()).filter(Boolean); } })),
      ];
    },
    // 2. What you want
    () => {
      const thisYear = new Date().getFullYear();
      if (+String(p.search.term).split(' ')[1] < thisYear) p.search.term = `${String(p.search.term).split(' ')[0] || 'Summer'} ${thisYear}`; // a past term (e.g. an old default) moves to this year
      const [season, year] = (p.search.term || 'Summer 2027').split(' ');
      return [
        select('What field do you want to work in?', 'search.fieldPack', FIELDS, { onchange: v => { p.search.fieldText = (FIELDS.find(f => f[0] === v) || [])[1] || ''; render(); } }),
        p.search.fieldPack ? h('p.small.muted', `We'll look for postings mentioning things like: ${PACK_KEYWORDS[p.search.fieldPack]}.`) : null,
        h('label.field', h('span', p.search.fieldPack ? 'Extra keywords' : 'Keywords for your field', h('em', ' — separated by commas, e.g. robotics, CAD, HVAC')),
          h('input', { type: 'text', value: p.search.keywords.join(', '), oninput: e => { p.search.keywords = e.target.value.split(',').map(s => s.trim()).filter(Boolean); } })),
        h('div.field', h('div', { style: 'font-weight:600;margin-bottom:6px' }, 'What kind of job?'), h('div.choice',
          [['internship', 'Internship or co-op'], ['full-time', 'Full-time job']].map(([v, t]) => h('label', h('input', { type: 'radio', name: 'jt', checked: p.search.jobType === v, onchange: () => { p.search.jobType = v; } }), t)))),
        h('div.grid2',
          h('label.field', h('span', 'Season'), h('select', { onchange: e => { p.search.term = `${e.target.value} ${p.search.term.split(' ')[1]}`; } }, ['Summer', 'Fall', 'Spring', 'Winter'].map(s => h('option', { selected: s === season || null }, s)))),
          h('label.field', h('span', 'Year'), h('select', { onchange: e => { p.search.term = `${p.search.term.split(' ')[0]} ${e.target.value}`; } }, yearChoices(year).map(y => h('option', { selected: y === year || null }, y))))),
      ];
    },
    // 3. Class year
    () => [
      h('div.field', h('div', { style: 'font-weight:600;margin-bottom:6px' }, 'Your class standing right now'), h('div.choice',
        [['freshman', 'Freshman'], ['sophomore', 'Sophomore'], ['junior', 'Junior'], ['senior', 'Senior'], ['graduate', 'Grad student']].map(([v, t]) =>
          h('label', h('input', { type: 'radio', name: 'cs', checked: p.search.classStanding === v, onchange: () => { p.search.classStanding = v; } }), t)))),
      h('p.muted', `Graduation: ${MONTHS[+p.education[0].gradMonth] || ''} ${p.education[0].gradYear || '(set this on step 1)'}`),
    ],
    // 4. Where
    () => {
      const preview = h('div');
      const area = h('textarea', { placeholder: 'e.g. East Coast, near Pittsburgh, remote OK, anywhere but Texas', value: p.location.text });
      let t, doneLoc = null;
      async function update() {
        const r = await api.location.parse(area.value);
        p.location = { text: area.value, filter: r.filter };
        drawPreview(r.unknown);
      }
      function drawPreview(unknown = []) {
        const f = p.location.filter;
        const chip = (txt, onx, cls = '') => h('span.chip' + cls, txt, h('button', { title: 'Remove', onclick: onx }, '×'));
        clear(preview).append(
          h('h2', 'Here\'s how we read that'),
          f.anywhere ? h('p', 'Anywhere in the US') : null,
          h('div.chips', f.include.states.map(s => chip(s, () => { f.include.states = f.include.states.filter(x => x !== s); drawPreview(unknown); })),
            f.include.cities.map(c => chip(`near ${c.city}, ${c.state}`, () => { f.include.cities = f.include.cities.filter(x => x !== c); drawPreview(unknown); })),
            f.remote ? chip('Remote OK', () => { f.remote = false; drawPreview(unknown); }) : null),
          f.exclude.states.length ? h('div', { style: 'margin-top:8px' }, h('span.muted', 'Never show: '), h('span.chips', f.exclude.states.map(s => chip(s, () => { f.exclude.states = f.exclude.states.filter(x => x !== s); drawPreview(unknown); }, '.ex')))) : null,
          unknown.length ? h('div.banner.warn', { style: 'margin-top:12px' }, `We couldn't read: ${unknown.join(', ')}. Add those states with the picker below instead.`) : null,
          h('div.row', { style: 'margin-top:12px' }, h('select', { id: 'addstate' }, h('option', { value: '' }, 'Add a state…'),
            'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ').map(s => h('option', { value: s }, s))),
            h('button.btn', { onclick: () => { const s = preview.querySelector('#addstate').value; if (s && !f.include.states.includes(s)) { f.include.states.push(s); f.anywhere = false; drawPreview(unknown); } } }, 'Add'),
            h('label', h('input', { type: 'checkbox', checked: f.remote, onchange: e => { f.remote = e.target.checked; } }), ' Remote jobs are OK'),
            // One click for "anywhere in the US" (a friend typed "everything" and got almost nothing, 2026-11-27).
            h('label', h('input', { type: 'checkbox', checked: f.anywhere, onchange: e => {
              f.anywhere = e.target.checked;
              if (f.anywhere) { f.include.states = []; f.include.cities = []; area.value = 'Anywhere in the US'; p.location.text = area.value; }
              else if (area.value === 'Anywhere in the US') { area.value = ''; p.location.text = ''; } // don't leave text saying the opposite
              drawPreview(f.anywhere ? [] : unknown);
            } }), ' Anywhere in the US')),
          h('p.small.muted', 'Jobs with unclear locations (like "Multiple locations") are always shown so you don\'t miss them.'));
      }
      // Parse only after an edit; Save/Next wait for the latest parse (pendingLoc) so nothing typed is lost.
      // One promise per burst of typing: a keystroke restarts the timer but keeps the promise Save is already
      // waiting on, so it always settles (it used to be replaced and never resolve, hanging Save/Next). 2026-11-26
      area.addEventListener('input', () => {
        clearTimeout(t);
        if (!doneLoc) pendingLoc = new Promise(res => { doneLoc = res; });
        t = setTimeout(async () => { try { await update(); } finally { const r = doneLoc; doneLoc = null; r?.(); } }, 400);
      });
      setTimeout(() => drawPreview(), 0); // show the saved filter, including chips the user adjusted
      return [h('label.field', h('span', 'Where do you want to work? Say it however you like.'), area), preview];
    },
    // 5. Companies
    () => {
      const list = (key, title, hint, cls) => {
        const input = h('input', { type: 'text', placeholder: 'Type a company and press Enter' });
        const chips = h('div.chips', { style: 'margin-top:8px' });
        const draw = () => clear(chips).append(...p.companies[key].map(c => h('span.chip' + cls, c, h('button', { onclick: () => { p.companies[key] = p.companies[key].filter(x => x !== c); draw(); } }, '×'))));
        input.addEventListener('keydown', e => { if (e.key === 'Enter' && input.value.trim()) { p.companies[key].push(input.value.trim()); input.value = ''; draw(); } });
        draw();
        return h('div.card', h('strong', title), h('p.small.muted', hint), input, chips);
      };
      return [list('dream', '⭐ Dream companies', 'Always shown at the top of your list.', ''), list('avoid', '🚫 Companies to avoid', 'Never shown.', '.ex')];
    },
    // 6. Standard answers
    () => {
      const eeo = (label, path, opts) => select(label, path, [['decline', 'Prefer not to say'], ...opts.map(o => [o, o])]);
      return [
        h('p', 'Answer these once and we\'ll reuse them on every application. Anything not covered here gets asked in "Needs you".'),
        h('div.card', h('h2', { style: 'margin-top:0' }, 'Work eligibility'),
          yesNo('Are you legally authorized to work in the US?', 'answers.workAuthorized'),
          yesNo('Will you now or in the future need visa sponsorship?', 'answers.needsSponsorship'),
          select('US citizenship status (used for "Are you a US citizen or permanent resident?")', 'answers.citizenship',
            [['', 'Ask me each time'], ['citizen', 'US citizen'], ['permanent_resident', 'Permanent resident (green card)'], ['other', 'Other']]),
          yesNo('Are you willing to relocate for the job?', 'answers.willingToRelocate'),
          text('Earliest start date', 'answers.startDate', { type: 'date' }),
          select('How did you usually hear about jobs? (used for "How did you hear about us?")', 'answers.howHeard',
            [['', 'Let Apply Kit choose (Handshake, then job board, then online)'], ['Handshake', 'Handshake'], ['Career fair', 'Career fair'], ['LinkedIn', 'LinkedIn'], ['Indeed', 'Indeed'], ['Company website', 'Company website'], ['Referral', 'Referral']])),
        h('div.card', h('h2', { style: 'margin-top:0' }, 'Common screening questions'),
          yesNo('Are you 18 or older?', 'answers.over18'),
          yesNo('Have you ever been convicted of a felony?', 'answers.felony', { ask: true, hint: 'choose "Ask me each time" if you\'d rather answer per application' }),
          yesNo('Are you willing to take a background check?', 'answers.backgroundCheckOk'),
          yesNo('Are you willing to take a drug test?', 'answers.drugTestOk'),
          yesNo('Do you have a valid driver\'s license?', 'answers.driversLicense'),
          h('label', { style: 'display:flex;gap:8px;align-items:flex-start' }, h('input', { type: 'checkbox', checked: p.answers.acceptStandardConsent, onchange: e => { p.answers.acceptStandardConsent = e.target.checked; } }),
            h('span', h('strong', 'OK to tick standard privacy and "I confirm my info is accurate" boxes for me'), h('br'), h('span.small.muted', 'If unchecked, those boxes go to "Needs you" so you can tick them yourself.')))),
        h('div.card', h('h2', { style: 'margin-top:0' }, 'Optional demographic questions'), h('p.small.muted', 'Employers ask these for government reporting. They are optional and don\'t affect your application.'),
          h('div.grid2', eeo('Gender', 'eeo.gender', ['Male', 'Female', 'Non-binary']), eeo('Hispanic or Latino?', 'eeo.hispanic', ['Yes', 'No'])),
          eeo('Race', 'eeo.race', ['White', 'Black or African American', 'Asian', 'American Indian or Alaska Native', 'Native Hawaiian or Other Pacific Islander', 'Two or More Races']),
          h('div.grid2', eeo('Veteran status', 'eeo.veteran', ['I am not a protected veteran', 'I identify as one or more of the classifications of protected veteran']),
            eeo('Disability', 'eeo.disability', ['No, I do not have a disability', 'Yes, I have a disability (or previously had a disability)']))),
      ];
    },
    // 7. Extra files
    () => {
      const row = (kind, label, path) => h('div.row.card', { style: 'padding:14px' },
        h('div.grow', h('strong', label), get(path) ? h('div.small', { style: 'color:var(--ok, #15803d);font-weight:600' }, '✓ Added: ' + get(path)) : h('div.small.muted', 'Not added')),
        h('button.btn', { onclick: e => busy(e.target, async () => { const f = await api.profile.pickFile(kind); if (f) { set(path, f); render(); } }) }, get(path) ? 'Replace file' : 'Choose file'));
      return [h('p', 'All optional. Some applications ask for these.'),
        row('transcript', 'Unofficial transcript', 'files.transcript'), row('references', 'References', 'files.references'),
        h('div.card', { style: 'padding:14px' }, h('strong', 'Cover letters'),
          h('div.small.muted', 'Apply Kit never attaches a cover letter, because a good one is written for each company. When an application requires one, it shows up in "Needs you" so you can attach a letter written for that company.'))];
    },
    // 8. Password
    () => {
      const msg = h('div');
      const choice = pwChoice || p.password.mode;
      const pw = h('input', { type: 'password', placeholder: 'New password for job sites' }), pw2 = h('input', { type: 'password', placeholder: 'Type it again' });
      const strength = h('div.small.muted', 'Use 10+ characters with a number and a symbol — many job sites require it.');
      pw.addEventListener('input', () => { const v = pw.value; const ok = v.length >= 10 && /\d/.test(v) && /[^A-Za-z0-9]/.test(v) && /[A-Z]/.test(v) && /[a-z]/.test(v); strength.textContent = ok ? '✓ Strong enough for most job sites' : 'Use 10+ characters with upper and lower case, a number and a symbol.'; });
      const saveBtn = h('button.btn.primary', { onclick: e => busy(e.target, async () => {
        if (!pw.value || pw.value !== pw2.value) { clear(msg).append(h('div.banner.bad', 'The two passwords don\'t match.')); return; }
        try { await api.password.set(pw.value); p.password.mode = 'saved'; pw.value = pw2.value = ''; strength.textContent = ''; clear(status); clear(hint); clear(msg).append(h('div.banner.ok', 'Saved. It\'s stored only on this computer, encrypted.')); }
        catch (err) { p.password.mode = 'ask'; pwChoice = 'ask'; toast(err.message, 'bad'); render(); }
      }) }, 'Save password');
      // Show whether a password is already stored: the inputs are always blank, so without this it looks forgotten.
      const status = h('div');
      const hint = h('div', choice === 'saved' && p.password.mode !== 'saved' ? h('p.small.muted', 'Type your password twice and click Save password. Until then, Apply Kit will ask you to sign in yourself.') : null);
      if (choice === 'saved') api.password.has().then(has => {
        if (!status.isConnected) return; // the choice changed (re-rendered) while we were asking
        status.append(has
          ? h('div.banner.ok', '✓ Your job-site password is saved on this computer. You don\'t need to type it again. To change it, type a new one below.')
          : h('div.banner.bad', 'No password is saved yet. Type one twice below and click Save password.'));
        if (has) { p.password.mode = 'saved'; clear(hint); } // a stored password + this choice = saved mode
      }).catch(() => {});
      // Ask mode keeps nothing on disk: remove a password left from an older version or an earlier choice.
      if (choice === 'ask' && p.password.mode === 'ask') api.password.has().then(has => has && api.password.clear()).catch(() => {});
      return [
        h('p', 'Many companies (Workday sites) make you create an account to apply. Apply Kit can do that for you with one password you choose.'),
        h('div.choice', { style: 'margin-bottom:16px' },
          h('label', h('input', { type: 'radio', name: 'pm', checked: choice === 'saved', onchange: () => { pwChoice = 'saved'; render(); } }), 'Save one password for job sites'),
          h('label', h('input', { type: 'radio', name: 'pm', checked: choice === 'ask', onchange: async () => {
            try { await api.password.clear(); } catch { toast('Couldn\'t remove the saved password. Try again.', 'bad'); render(); return; }
            pwChoice = 'ask'; p.password.mode = 'ask'; render();
          } }), 'Ask me each time')),
        choice === 'ask' ? h('p.small.muted', 'No password is stored. Choosing this removes any password you saved before.') : null,
        hint,
        choice === 'saved'
          ? h('div.card', status, h('div.grid2', pw, pw2), strength, h('div', { style: 'margin-top:12px' }, saveBtn), msg, h('p.small.muted', 'Stored only on this computer, encrypted by your operating system. Apply Kit never sends it anywhere except the job site you\'re signing in to.'))
          : h('p.muted', 'When a site needs a login, the application goes to "Needs you" and you sign in yourself in the browser window.'),
      ];
    },
  ];

  async function save() {
    if (pendingLoc) { await pendingLoc; pendingLoc = null; }
    const r = await api.profile.save(p);
    return r;
  }

  function render() {
    autosave(); // re-renders follow async changes too (a picked file, a parsed resume)
    clear(root).append(
      h('h1', 'Setup'), h('p.sub', `Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`),
      // Clickable step bar: jump straight to a step after setup (saves first, like Next/Back). 2026-11-26
      h('div.steps', STEPS.map((name, i) => h('button', { type: 'button', title: name, class: (i <= step ? 'done' : '') + (i === step ? ' here' : ''),
        onclick: async () => { if (i === step) return; await save(); step = i; render(); root.scrollIntoView(); } }, h('span', name)))),
      h('div.card', ...steps[step]()),
      h('div.wizard-nav',
        h('div.row', step ? h('button.btn', { onclick: async () => { await save(); step--; render(); } }, '← Back') : null,
          h('button.btn.link', { onclick: async e => { await busy(e.target, save); toast('Saved. Come back any time.', 'ok'); } }, 'Save & finish later')),
        step < STEPS.length - 1
          ? h('button.btn.primary.big', { onclick: async () => { await save(); step++; render(); root.scrollIntoView(); } }, 'Next →')
          : h('button.btn.primary.big', { onclick: async e => {
            const r = await busy(e.target, save);
            if (r.ok) { toast('Setup complete!', 'ok'); ctx.go('jobs'); }
            else { const box = h('div.banner.warn', h('div', h('strong', 'A few things are still missing:'), h('ul', r.problems.map(x => h('li', x))))); root.append(box); box.scrollIntoView(); }
          } }, 'Finish setup')));
  }

  return {
    async render(el, theApi, theCtx) {
      root = el; api = theApi; ctx = theCtx; p = await api.profile.get();
      // Save as you go: leaving Setup from the sidebar used to drop the current step's edits (2026-11-25).
      // Each visit saves its own profile object, so a late timer can't write a newer visit's copy.
      const mine = p;
      let timer = null;
      const soon = () => {
        clearTimeout(timer);
        timer = setTimeout(() => (p === mine ? save() : api.profile.save(mine)).catch(() => {}), 500); // still saves if the user just clicked away
      };
      autosave = soon;
      for (const type of ['input', 'change', 'click', 'keyup']) root.addEventListener(type, soon);
      render();
    },
  };
})();
