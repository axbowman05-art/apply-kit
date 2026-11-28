// Job list: merge fresh postings into the saved list, then filter + sort what the user sees.
const { matchesSearch } = require('../sources/match');
const { jobStates, locationOk } = require('./location');
const { norm } = require('./norm');

const HIDDEN = new Set(['applied', 'skipped', 'closed']);
const STICKY = new Set(['applied', 'skipped', 'queued', 'filling', 'ready', 'needs_you']); // never auto-closed

// 'gh:acme:123' -> 'gh:acme', 'wd:3m:/job/...' -> 'wd:3m', 'hs:123' -> 'hs'
const boardKeyOf = id => (id.startsWith('hs:') ? 'hs' : id.split(':').slice(0, 2).join(':'));

const loose = s => norm(s).replace(/\b(the|inc|llc|corp|corporation|company|co|ltd|group|holdings)\b/g, '').replace(/\s+/g, ' ').trim();
const companyIn = (company, list) => { const c = loose(company); return !!c && (list || []).some(x => { const y = loose(x); return y && (c.includes(y) || y.includes(c)); }); };

function fromRaw(r, now) {
  const loc = jobStates(r.location || '');
  return {
    id: r.id, source: r.source, ats: r.ats, company: r.company, title: r.title, location: r.location || '',
    states: loc.states, remote: !!(loc.remote || r.remote), foreign: !!loc.foreign,
    url: r.url, applyUrl: r.applyUrl || r.url, postedAt: r.postedAt || null, deadline: r.deadline || null, team: r.team || '',
    quick: r.quick || null, status: 'new', needs: [], reused: [], hasEssay: false,
    history: [{ at: now.toISOString(), status: 'new', note: 'Found' }],
  };
}

// okBoards: board keys (boardKeyOf) that loaded this refresh. Jobs from those boards that vanished are closed.
function mergeJobs(existing, raw, profile, now = new Date(), okBoards = new Set()) {
  const byId = new Map(existing.map(j => [j.id, j]));
  const seen = new Set();
  for (const r of raw) {
    seen.add(r.id);
    const fresh = fromRaw(r, now);
    const old = byId.get(r.id);
    if (!old) { byId.set(r.id, fresh); continue; }
    const { status, needs, reused, hasEssay, history, ...listing } = fresh;
    Object.assign(old, listing, { applyUrl: old.applyUrl && old.ats !== fresh.ats ? old.applyUrl : listing.applyUrl, ats: old.ats === 'other' || old.source === 'handshake' ? old.ats : listing.ats });
    if (old.status === 'closed') { old.status = 'new'; old.history.push({ at: now.toISOString(), status: 'new', note: 'Posted again' }); }
  }
  for (const j of byId.values()) {
    if (seen.has(j.id) || STICKY.has(j.status) || j.status === 'closed') continue;
    if (okBoards.has(boardKeyOf(j.id))) { j.status = 'closed'; j.history.push({ at: now.toISOString(), status: 'closed', note: 'No longer listed for your search' }); }
  }
  return [...byId.values()];
}

const ease = j => (j.ats === 'handshake' && /^quick-(resume|transcript)$/.test(j.quick || '') ? 0 : j.hasEssay ? 2 : j.ats === 'other' ? 3 : 1);
const time = s => (s ? new Date(s).getTime() : NaN);

function visibleJobs(jobs, profile) {
  const filter = profile.location?.filter || { anywhere: true, remote: true, include: { states: [], cities: [] }, exclude: { states: [] } };
  const shown = jobs.filter(j => !HIDDEN.has(j.status)
    && matchesSearch(j, profile.search).ok
    && locationOk(filter, { states: j.states || [], remote: j.remote, foreign: j.foreign })
    && !companyIn(j.company, profile.companies.avoid));
  // Same posting on Handshake and a direct board: keep the direct one (it can be filled directly).
  // Same = same title, same employer (loose name, one contains the other), and overlapping/unknown states.
  const direct = shown.filter(j => j.source !== 'handshake');
  const sameAs = (h, d) => norm(h.title) === norm(d.title) && companyIn(h.company, [d.company])
    && (!h.states?.length || !d.states?.length || h.states.some(s => d.states.includes(s)));
  const out = shown.filter(j => j.source !== 'handshake' || !direct.some(d => sameAs(j, d))).map(j => ({ ...j, dream: companyIn(j.company, profile.companies.dream) }));
  return out.sort((a, b) =>
    (b.dream - a.dream)
    || ((isNaN(time(a.deadline)) ? Infinity : time(a.deadline)) - (isNaN(time(b.deadline)) ? Infinity : time(b.deadline)))
    || (ease(a) - ease(b))
    || ((time(b.postedAt) || 0) - (time(a.postedAt) || 0)));
}

function badgesFor(job, accounts = []) {
  if (job.ats === 'handshake' && /^quick-(resume|transcript)$/.test(job.quick || '')) return ['1-click'];
  if (job.ats === 'other' || job.ats === 'handshake') return ['open yourself'];
  const b = ['auto-fill'];
  if (job.hasEssay) b.push('has essay');
  if (job.ats === 'workday') { try { if (!accounts.includes(new URL(job.url).host)) b.push('needs account'); } catch {} }
  return b;
}

module.exports = { mergeJobs, visibleJobs, badgesFor, boardKeyOf, companyIn };
