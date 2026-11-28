// Everything the screens can ask the app to do. createApi(deps) is plain JS (testable without Electron);
// registerHandlers wires it to ipcMain. Errors reach the UI as one plain-English line.
const fs = require('fs');
const path = require('path');
const { validateProfile } = require('../core/profile');
const { parseLocation } = require('../core/location');
const { mergeJobs, visibleJobs, badgesFor, boardKeyOf } = require('../core/joblist');
const discover = require('../sources/discover');
const { matchesSearch } = require('../sources/match');

const CHANNELS = ['profile.get', 'profile.problems', 'profile.save', 'profile.parseResume', 'profile.pickFile', 'location.parse',
  'password.set', 'password.has', 'password.clear', 'jobs.all', 'jobs.list', 'jobs.refresh', 'boards.add', 'jobs.skip', 'jobs.restore', 'jobs.toggleDream',
  'fill.start', 'fill.stop', 'fill.running', 'fill.focus', 'fill.answer', 'fill.refill', 'fill.limit', 'handshake.signIn', 'handshake.apply',
  'settings.setBackground', 'settings.setNotify', 'app.version', 'app.checkUpdates', 'shell.openExternal', 'shell.openScreenshot',
  'feedback.options', 'feedback.open'];

const HANDSHAKE_LOGIN = 'https://app.joinhandshake.com/login';
// A visible tab (un-minimizes the browser if a background refresh started it). Older engine stubs lack openPage.
const watchPage = engine => (engine.openPage ? engine.openPage('watch') : engine.browser.newPage());

function createApi(d) {
  const { store, engine } = d;
  const profile = () => store.read('profile', null) || require('../core/profile').defaultProfile();
  const jobsDoc = () => store.read('jobs', { jobs: [], accounts: [], lastRefresh: null });
  const decorate = (jobs, J) => { const open = new Set(engine.openTabs()); return jobs.map(j => ({ ...j, badges: badgesFor(j, J.accounts), tabOpen: open.has(j.id) })); };
  const setStatus = (id, status, note) => { const J = jobsDoc(); const j = J.jobs.find(x => x.id === id); if (!j) return false; j.status = status; (j.history ||= []).push({ at: new Date().toISOString(), status, note }); store.write('jobs', J); return true; };

  // Copy a file the user picked into Apply Kit's own folder (files/<kind>/), keeping its own name: recruiters
  // see the uploaded file name, and "resume.pdf" looked generic (2026-11-25). Returns the stored name.
  function copyIn(src, kind) {
    const dir = path.join(d.filesDir, kind);
    fs.mkdirSync(dir, { recursive: true });
    const name = safeName(src, kind);
    fs.copyFileSync(src, path.join(dir, name)); // copy first: a failed copy keeps the old file
    for (const old of fs.readdirSync(dir)) if (old !== name) fs.rmSync(path.join(dir, old), { force: true }); // one file per kind
    return name;
  }

  return {
    'profile.get': async () => profile(),
    'profile.problems': async () => validateProfile(profile()),
    'profile.save': async p => { store.write('profile', p); const problems = validateProfile(p); return { ok: !problems.length, problems }; },
    'profile.parseResume': async () => {
      const src = await d.dialog.pick({ title: 'Choose your resume (PDF)', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (!src) return null;
      const file = copyIn(src, 'resume');
      const parsed = await d.parseResumeFile(path.join(d.filesDir, 'resume', file)).catch(() => ({ person: {}, education: [{}], work: [], skills: [] }));
      return { ...parsed, file };
    },
    'profile.pickFile': async kind => {
      const src = await d.dialog.pick({ title: 'Choose a file', filters: [{ name: 'Documents', extensions: ['pdf', 'doc', 'docx'] }] });
      return src ? copyIn(src, { transcript: 'transcript', references: 'references', coverLetter: 'cover-letter' }[kind] || 'other') : null;
    },
    'location.parse': async text => parseLocation(text || ''),

    'password.set': async pw => { d.secrets.setPassword(pw); const p = profile(); p.password.mode = 'saved'; store.write('profile', p); return true; },
    'password.has': async () => !!d.secrets.getPassword(),
    'password.clear': async () => { d.secrets.clear(); return true; },

    'jobs.all': async () => { const J = jobsDoc(); return decorate(J.jobs, J); },
    'jobs.list': async () => { const J = jobsDoc(); return decorate(visibleJobs(J.jobs, profile()), J); },
    'jobs.refresh': async () => {
      const p = profile(), J = jobsDoc();
      const before = new Set(J.jobs.map(j => j.id));
      // Learn boards from apply links already seen (e.g. a Handshake job that turned out to apply on Workday).
      let boardState = discover.learn(store.read('boards', discover.emptyState()),
        J.jobs.map(j => discover.boardFromUrl(j.applyUrl, j.company)?.board).filter(Boolean), 'seen').state;
      // Boards are picked from what we already know while the community list downloads at the same time;
      // boards it teaches us join the rotation from the next refresh. Offline or moved list: known boards still work.
      const { boards, total } = discover.pickBoards({ bundled: d.boards, state: boardState, search: p.search });
      const communityP = d.fetchCommunity ? Promise.resolve().then(() => d.fetchCommunity(p.search)).catch(() => null) : null;
      const { raw, failed: allFailed, okBoards } = await d.refreshSources(boards, p.search, { picked: true });
      const listings = communityP ? await communityP : null;
      let community = null;
      if (Array.isArray(listings) && listings.length >= discover.MIN_LISTINGS) { // a tiny/garbled list is ignored, never trusted to close jobs
        community = discover.communityJobs(listings, p.search);
        boardState = discover.learn(boardState, discover.boardsFromListings(listings), 'community').state;
        boardState.communityAt = new Date().toISOString();
      }
      // Rotating community boards (dead links are common) fail quietly; everything else is reported.
      const quiet = new Set(boards.filter(b => !b.fields && b.from !== 'you').map(b => b.company));
      const failed = allFailed.filter(f => !quiet.has(f.company));
      if (community) {
        const direct = new Set(raw.map(r => r.id)); // the company's own board is authoritative for the same posting
        raw.push(...community.filter(r => !direct.has(r.id)));
        // The list loaded: its postings that are gone (or no longer fit) close like a board's would.
        for (const j of J.jobs) if (j.id.startsWith('sj:')) okBoards.add(boardKeyOf(j.id));
      }
      let handshake = 'skipped';
      try {
        if (await engine.ensureBrowser('background')) {
          const page = await engine.browser.newPage();
          try {
            const hs = await d.scanHandshake(page, p.search, { known: before });
            handshake = hs.needLogin ? 'needs-login' : 'ok';
            raw.push(...hs.raw);
            // Handshake scans skip known ids, so they never close Handshake jobs.
          } finally { await page.close().catch(() => {}); }
        }
      } catch { handshake = 'skipped'; }
      // Boards list every opening (Anduril alone has 2,600+): keep only postings that match this search.
      const wanted = raw.filter(r => matchesSearch(r, p.search).ok);
      const hitKeys = [...new Set(wanted.map(r => boardKeyOf(r.id)).filter(k => /^(gh|lv|wd):/.test(k)))];
      store.write('boards', discover.mergeState(store.read('boards', discover.emptyState()), discover.recordRefresh(boardState, { searched: boards, hitKeys })));
      // Re-read now: fills/submits may have changed jobs while we were fetching. Merge into the fresh copy.
      const fresh = jobsDoc();
      const known = new Set(fresh.jobs.map(j => j.id));
      fresh.jobs = mergeJobs(fresh.jobs, wanted, p, new Date(), okBoards);
      fresh.lastRefresh = new Date().toISOString();
      store.write('jobs', fresh);
      return { added: fresh.jobs.filter(j => !known.has(j.id)).length, failed, handshake,
        searched: boards.length, companies: total, community: !d.fetchCommunity ? 'off' : community ? 'ok' : 'failed' };
    },
    // The user pasted a company's careers link: check it loads, then search it on every refresh.
    'boards.add': async url => {
      const parsed = discover.boardFromUrl(url);
      if (!parsed) return { ok: false, message: "Apply Kit can only search Greenhouse, Lever and Workday job boards. Look for greenhouse.io, jobs.lever.co or myworkdayjobs.com in the link." };
      let board = parsed.board, count = null;
      if (d.checkBoard) {
        try { const r = await d.checkBoard(board); count = r.count; if (r.name) board = { ...board, company: r.name }; }
        catch { return { ok: false, message: "Apply Kit couldn't load that company's job list. Check the link and try again." }; }
      }
      const r = discover.learn(store.read('boards', discover.emptyState()), [board], 'you');
      store.write('boards', r.state);
      return { ok: true, company: board.company, count, already: !r.added };
    },
    'jobs.skip': async id => { engine.closeTab?.(id); return setStatus(id, 'skipped', 'You skipped it'); }, // frees a tab slot
    'jobs.restore': async id => setStatus(id, 'new', 'Restored'),
    'jobs.toggleDream': async company => {
      const p = profile();
      const i = p.companies.dream.findIndex(c => c.toLowerCase() === String(company).toLowerCase());
      if (i >= 0) p.companies.dream.splice(i, 1); else p.companies.dream.push(company);
      store.write('profile', p);
      return true;
    },

    'fill.start': async (ids, mode = 'watch') => { engine.run(ids, { mode }).catch(e => d.emit?.('error', { message: 'Filling stopped: ' + e.message })); return true; },
    'fill.stop': async () => { engine.stop(); return true; },
    'fill.running': async () => !!engine.running,
    'fill.limit': async () => engine.limit(),
    'fill.focus': async id => engine.focus(id),
    'fill.answer': async (id, answers) => engine.answerNeeds(id, answers, { mode: profile().mode.background ? 'background' : 'watch' }),
    'fill.refill': async id => engine.refill(id, { mode: profile().mode.background ? 'background' : 'watch' }),

    'handshake.signIn': async () => {
      if (!(await engine.ensureBrowser('watch'))) return false;
      const page = await watchPage(engine);
      await page.goto(HANDSHAKE_LOGIN);
      return true;
    },
    // The user checked this list and clicked "Apply to these N": the one place a submit is allowed.
    'handshake.apply': async ids => {
      const J = jobsDoc();
      // Only jobs that are still quick-apply eligible and not already applied/skipped/closed.
      const jobs = J.jobs.filter(j => ids.includes(j.id) && j.ats === 'handshake' && /^quick-(resume|transcript)$/.test(j.quick || '')
        && !['applied', 'skipped', 'closed'].includes(j.status));
      if (!jobs.length || !(await engine.ensureBrowser('watch'))) return [];
      const page = await watchPage(engine);
      try {
        const results = await d.handshakeApplyBatch(page, jobs, d.ctxFor(jobs[0], { mode: 'watch' }), { confirmed: true });
        for (const r of results) {
          if (r.status === 'applied') engine.markApplied(r.id, 'Handshake quick apply');
          else engine._internal.update(r.id, { status: 'needs_you', needs: r.needs }, r.needs.map(n => n.detail).join('; '));
        }
        return results.map(r => ({ id: r.id, status: r.status }));
      } finally { await page.close().catch(() => {}); }
    },

    'settings.setBackground': async on => { const p = profile(); p.mode.background = !!on; if (on) p.mode.offeredBackground = true; store.write('profile', p); return true; },
    'settings.setNotify': async on => { const p = profile(); p.mode.notify = !!on; store.write('profile', p); return true; },
    'app.version': async () => d.app.version(),
    // Feedback goes only to the maker's GitHub issues page or email (set in main.js), never a URL from the page.
    'feedback.options': async () => ({ github: !!d.feedback?.issuesUrl, email: !!d.feedback?.email }),
    'feedback.open': async (via, { topic = '', site = '', text = '' } = {}) => {
      const f = d.feedback || {};
      const clip = (s, n) => Array.from(String(s || '').trim()).slice(0, n).join(''); // whole characters: a split emoji breaks the link
      const subject = `${clip(topic, 60) || 'Feedback'}${clip(site, 60) ? ': ' + clip(site, 60) : ''}`;
      const body = n => [`Apply Kit ${d.app.version()} on ${d.platform || process.platform}`, `Topic: ${clip(topic, 60)}`,
        `Company or site: ${clip(site, 100) || '-'}`, '', clip(text, n)].join('\n');
      const open = async url => { try { await d.shell.openExternal(url); return true; } catch { return false; } };
      if (via === 'github' && f.issuesUrl) return open(`${f.issuesUrl}?title=${encodeURIComponent(subject)}&body=${encodeURIComponent(body(5000))}`);
      if (via === 'email' && f.email) {
        // mailto links over ~2,000 characters fail on Windows: shorten the message until the whole link fits.
        const mail = n => `mailto:${f.email}?subject=${encodeURIComponent('Apply Kit feedback: ' + subject)}&body=${encodeURIComponent(body(n))}`;
        let n = 1400;
        while (n > 0 && mail(n).length > 1900) n -= 100;
        return open(mail(Math.max(n, 0)));
      }
      return false;
    },
    'app.checkUpdates': async () => d.updater.check(),
    'shell.openExternal': async url => { if (/^https:\/\//i.test(url)) d.shell.openExternal(url); return true; },
    'shell.openScreenshot': async file => {
      if (!file || !d.shotsDir) return false;
      const rel = path.relative(path.resolve(d.shotsDir), path.resolve(file));
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !/\.png$/i.test(rel)) return false; // must be a PNG inside the screenshot folder
      d.shell.openPath(path.resolve(file));
      return true;
    },
  };
}

// The picked file's own name, made safe for any OS; falls back to "<kind>.pdf".
function safeName(src, kind) {
  const ext = path.extname(src).toLowerCase() || '.pdf';
  const stem = path.basename(String(src).replace(/\\/g, '/'), path.extname(src)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 100);
  return (stem || kind) + ext;
}

// Stored file for a kind: files/<kind>/<name>, or the older flat files/<name>.
function storedFile(dir, kind, name) {
  const isFile = f => { try { return fs.statSync(f).isFile(); } catch { return false; } };
  const inKind = fileIn(path.join(dir, kind), name);
  return inKind && isFile(inKind) ? inKind : fileIn(dir, name);
}

// A stored file name -> path inside Apply Kit's files folder. Only the base name is used, so a name
// saved by the renderer can never point somewhere else on the computer.
function fileIn(dir, name) {
  const base = path.basename(String(name || '').replace(/\\/g, '/')).replace(/^\.+/, ''); // no hidden/dot names
  return base ? path.join(dir, base) : null;
}

function registerHandlers(ipcMain, api) {
  for (const ch of CHANNELS) {
    ipcMain.handle(ch, async (event, ...args) => {
      try { return await api[ch](...args); }
      catch (e) { throw new Error(String((e && e.message) || e).split('\n')[0]); }
    });
  }
}

module.exports = { createApi, registerHandlers, CHANNELS, fileIn, storedFile, safeName };
