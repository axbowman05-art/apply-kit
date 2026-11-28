// When the UI is opened in a plain browser (no Electron), install a fake window.api with sample data
// so the screens can be designed and checked without the real app. Ignored inside Apply Kit.
if (!window.api) (() => {
  const listeners = {};
  const emit = (t, d) => (listeners[t] || []).forEach(f => f(d));
  const iso = d => new Date(Date.now() + d * 86400000).toISOString();
  const profile = {
    version: 1,
    person: { firstName: 'Jordan', lastName: 'Rivera', email: 'jordan.rivera@example.edu', phone: '8145550123', street: '', city: 'Erie', state: 'PA', zip: '', linkedin: '' },
    education: [{ school: 'Pennsylvania State University, The Behrend College', degree: 'Bachelor of Science', major: 'Mechanical Engineering', minor: '', gpa: '', startMonth: '08', startYear: '2024', gradMonth: '05', gradYear: '2028' }],
    work: [{ title: 'Shift Lead', company: 'Panera Bread', city: 'Erie', state: 'PA', startMonth: '09', startYear: '2023', endMonth: '', endYear: '', current: true, bullets: ['Trained 6 new team members'] }],
    skills: ['SolidWorks', 'MATLAB'],
    search: { fieldText: 'Mechanical Engineering', fieldPack: 'mechanical-engineering', keywords: [], jobType: 'internship', term: 'Summer 2027', classStanding: 'junior', gradYear: '2028' },
    location: { text: 'East Coast, remote ok', filter: { anywhere: false, remote: true, include: { states: ['PA', 'NY'], cities: [] }, exclude: { states: [] } } },
    companies: { dream: ['Pacific Fusion'], avoid: [] },
    answers: { workAuthorized: true, needsSponsorship: false, willingToRelocate: true, startDate: '2027-05-17', howHeard: '', over18: true, backgroundCheckOk: true, drugTestOk: true, driversLicense: true, felony: null, acceptStandardConsent: true },
    eeo: { gender: 'decline', hispanic: 'decline', race: 'decline', veteran: 'decline', disability: 'decline' },
    files: { resume: 'resume.pdf', transcript: '', references: '', coverLetters: [] },
    password: { mode: 'ask' }, mode: { cleanWatchRuns: 0, background: false, offeredBackground: false },
  };
  const J = (id, company, title, o = {}) => ({ id, company, title, location: 'Long Beach, CA', ats: 'greenhouse', source: 'greenhouse', status: 'new', postedAt: iso(-5), deadline: null, needs: [], reused: [], history: [], url: 'https://example.com', badges: ['auto-fill'], dream: false, ...o });
  let jobs = [
    J('gh:pf:1', 'Pacific Fusion', 'Summer 2027 Mechanical Engineering Internship', { dream: true, location: 'San Leandro, CA' }),
    J('hs:1', 'Lord Corporation', 'Manufacturing Engineering Intern', { ats: 'handshake', source: 'handshake', quick: 'quick-resume', badges: ['1-click'], deadline: iso(3), location: 'Erie, PA' }),
    J('hs:2', 'Erie Insurance', 'Facilities Engineering Intern', { ats: 'handshake', source: 'handshake', quick: 'quick-resume', badges: ['1-click'], deadline: iso(9), location: 'Erie, PA' }),
    J('wd:3m:1', '3M', 'Internship - 2027 Undergraduate Process Engineer Intern', { ats: 'workday', badges: ['auto-fill', 'needs account'], deadline: iso(12), location: 'Maplewood, MN' }),
    J('gh:rl:1', 'Rocket Lab', 'Additive Manufacturing Intern Summer 2027', { badges: ['auto-fill', 'has essay'] }),
    J('lv:zoox:1', 'Zoox', 'Mechanical Design Intern', { ats: 'lever', location: 'Foster City, CA', postedAt: iso(-1) }),
    J('gh:as:1', 'Astranis', 'Mechanical Engineering Intern', { status: 'ready', reused: [{ question: 'Are you willing to work onsite?', value: 'Yes' }], location: 'San Francisco, CA' }),
    J('gh:rl:2', 'Rocket Lab', 'Propulsion Intern', { status: 'needs_you', needs: [
      { kind: 'question', question: 'Are you willing to work onsite?*', options: ['Yes', 'No'], detail: "We don't know your answer to this question yet." },
      { kind: 'essay', question: 'What is the most impressive thing you have ever accomplished?*', detail: 'This needs a written answer from you.' },
      { kind: 'captcha', detail: 'This site shows a "prove you are human" check. Open it and complete it yourself.' }] }),
    J('wd:x:2', 'Boeing', 'Mechanical Engineering Intern', { status: 'applied', ats: 'workday', history: [{ at: iso(-2), status: 'applied' }] }),
    J('gh:x:3', 'Joby', 'Structures Intern', { status: 'skipped' }),
  ];
  const ok = v => new Promise(r => setTimeout(() => r(v), 150));
  window.api = {
    on: (t, f) => (listeners[t] ||= []).push(f),
    app: { version: () => ok('0.1.0 (preview)'), checkUpdates: () => ok({ upToDate: true }) },
    profile: {
      get: () => ok(JSON.parse(JSON.stringify(profile))),
      problems: () => ok([]),
      save: p => { Object.assign(profile, p); return ok({ ok: true, problems: [] }); },
      parseResume: () => ok({ person: profile.person, education: profile.education, work: profile.work, skills: profile.skills, file: 'resume.pdf' }),
      pickFile: kind => ok(kind + '.pdf'),
    },
    location: { parse: text => ok({ filter: { anywhere: /anywhere/i.test(text), remote: /remote/i.test(text), include: { states: /east/i.test(text) ? ['ME', 'NH', 'MA', 'NY', 'NJ', 'PA'] : [], cities: [] }, exclude: { states: /texas/i.test(text) ? ['TX'] : [] } }, unknown: [] }) },
    boards: { add: url => ok(/greenhouse|lever|workday/.test(url) ? { ok: true, company: 'Example Co', count: 12, already: false } : { ok: false, message: "Apply Kit can only search Greenhouse, Lever and Workday job boards." }) },
    password: { set: () => ok(true), has: () => ok(false), clear: () => ok(true) },
    jobs: {
      all: () => ok(jobs),
      list: () => ok(jobs.filter(j => !['applied', 'skipped', 'closed'].includes(j.status))),
      refresh: () => ok({ added: 4, failed: [{ company: 'Example Co', reason: 'timeout' }], handshake: 'needs-login', searched: 340, companies: 1750, community: 'ok' }),
      skip: id => { jobs.find(j => j.id === id).status = 'skipped'; return ok(true); },
      restore: id => { jobs.find(j => j.id === id).status = 'new'; return ok(true); },
      toggleDream: company => { const i = profile.companies.dream.indexOf(company); i < 0 ? profile.companies.dream.push(company) : profile.companies.dream.splice(i, 1); jobs.filter(j => j.company === company).forEach(j => (j.dream = !j.dream)); return ok(true); },
    },
    fill: {
      start: (ids, mode) => { ids.forEach(id => { const j = jobs.find(x => x.id === id); j.status = 'queued'; emit('job', j); }); setTimeout(() => { ids.forEach(id => { const j = jobs.find(x => x.id === id); j.status = 'ready'; emit('job', j); }); emit('offer-background', {}); }, 1500); return ok(true); },
      stop: () => ok(true), running: () => ok(false), limit: () => ok({ open: 0, max: 5, full: false }), focus: () => ok(true), refill: () => ok(true),
      answer: (id, answers) => { const j = jobs.find(x => x.id === id); j.status = 'ready'; j.needs = []; emit('job', j); return ok({ status: 'ready' }); },
    },
    handshake: { signIn: () => ok(true), apply: ids => { ids.forEach(id => { jobs.find(j => j.id === id).status = 'applied'; }); return ok(ids.map(id => ({ id, status: 'applied' }))); } },
    settings: { setBackground: v => { profile.mode.background = v; return ok(true); }, setNotify: v => { profile.mode.notify = v; return ok(true); } },
    feedback: { options: () => ok({ github: true, email: true }), open: () => ok(true) },
    shell: { openExternal: () => ok(true), openScreenshot: () => ok(true) },
  };
})();
