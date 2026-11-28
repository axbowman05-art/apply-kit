// Finding companies without a hand-kept list. Four places teach Apply Kit new job boards:
//   1. the bundled data/boards.json (the starting set),
//   2. the community internship list on GitHub (SimplifyJobs, updated daily): its postings are shown
//      directly, and every apply link in it names a company board we can search for any major,
//   3. apply links Apply Kit has seen (e.g. a Handshake job that applies on Workday),
//   4. a careers link the user pastes.
// Learned boards live in the user's own "boards" store. Each refresh searches the important boards
// plus a rotating batch of the rest, so refresh time stays bounded while every board gets its turn.
const { getJson, iso } = require('./http');
const { keyOf } = require('./index');

const RAW = repo => `https://raw.githubusercontent.com/SimplifyJobs/${repo}/dev/.github/scripts/listings.json`;
const DAY = 86400000;
const HIT_DAYS = 120; // a board that had a matching posting this recently is searched every refresh...
const HIT_MAX = 250; // ...up to this many (most recent hits first), so refresh time stays bounded
const MIN_LISTINGS = 100; // a community list shorter than this is treated as broken (never closes anything)
const ROTATION = 200; // other boards searched per refresh, least recently checked first

// Which community list fits this search. The internship repo is renamed each year (Summer2026 -> Summer2027,
// GitHub redirects the old name), so try the search's own year first and fall back to the known name.
function communityUrls(search = {}) {
  if (search.jobType === 'full-time') return [RAW('New-Grad-Positions')];
  const year = (String(search.term || '').match(/20\d\d/) || [])[0];
  return [...new Set([year && RAW(`Summer${year}-Internships`), RAW('Summer2027-Internships')].filter(Boolean))];
}

async function fetchCommunity(search, opts = {}) {
  let last;
  for (const url of communityUrls(search)) {
    try {
      const data = await getJson(url, { timeoutMs: 90000, ...opts });
      if (Array.isArray(data)) return data;
    } catch (e) { last = e; }
  }
  throw last || new Error('no community list');
}

// Links from the community list open in the user's browser: plain public https only.
function safeLink(u) {
  try {
    const x = new URL(String(u));
    return x.protocol === 'https:' && !x.username && !x.password && !x.port && x.hostname.includes('.')
      && !/^[\d.]+$/.test(x.hostname) && !x.hostname.startsWith('[') && !/(^|\.)localhost$/.test(x.hostname);
  } catch { return false; }
}

const pretty = s => String(s || '').replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).trim();

// An apply/careers link -> { board, jobId } for the job systems Apply Kit can search, else null.
// jobId uses the same id format as the board fetchers, so the same posting found both ways is one job.
function boardFromUrl(u, company = '') {
  let x;
  try { x = new URL(String(u || '').trim()); } catch { return null; }
  if (x.protocol !== 'https:') return null;
  const host = x.hostname.toLowerCase().replace(/\.$/, '');
  const parts = x.pathname.split('/').filter(Boolean);
  if (/^(boards|job-boards)\.greenhouse\.io$/.test(host)) {
    const slug = (parts[0] === 'embed' ? x.searchParams.get('for') : parts[0]) || '';
    if (!/^[a-z0-9_-]+$/i.test(slug)) return null;
    const s = slug.toLowerCase();
    const jid = [(x.pathname.match(/\/jobs\/(\d+)\/?$/) || [])[1], x.searchParams.get('token'), x.searchParams.get('gh_jid')].find(v => /^\d+$/.test(v || ''));
    return { board: { company: company || pretty(s), ats: 'greenhouse', slug: s }, jobId: jid ? `gh:${s}:${jid}` : null };
  }
  if (host === 'jobs.lever.co') {
    const slug = (parts[0] || '').toLowerCase();
    if (!/^[a-z0-9_.-]+$/.test(slug)) return null;
    return { board: { company: company || pretty(slug), ats: 'lever', slug }, jobId: parts[1] && /^[0-9a-f-]{20,}$/i.test(parts[1]) ? `lv:${slug}:${parts[1]}` : null };
  }
  const wd = host.match(/^([a-z0-9-]+)\.wd\d+\.myworkdayjobs\.com$/);
  if (wd) {
    const rest = /^[a-z]{2}-[A-Z]{2}$/.test(parts[0] || '') ? parts.slice(1) : parts; // drop a locale like en-US
    const site = rest[0];
    if (!site || !/^[A-Za-z0-9_-]+$/.test(site) || site === 'job' || site === 'wday') return null;
    const tenant = wd[1];
    const j = rest.indexOf('job');
    return { board: { company: company || pretty(tenant), ats: 'workday', host, tenant, site },
      jobId: j > 0 ? `wd:${tenant}:/${rest.slice(j).join('/')}` : null };
  }
  return null;
}

// Community postings for this search, in the same shape as the board fetchers' rows.
// The caller still runs matchesSearch on them (field keywords, class level).
function communityJobs(listings, search = {}) {
  if (!Array.isArray(listings)) return [];
  const want = String(search.term || '').toLowerCase();
  const out = [];
  for (const x of listings) {
    if (!x || !x.active || x.is_visible === false || !x.id || typeof x.title !== 'string' || !safeLink(x.url)) continue;
    const list = v => (Array.isArray(v) ? v.filter(t => typeof t === 'string') : []);
    const terms = list(x.terms).filter(t => /20\d\d/.test(t)).map(t => t.toLowerCase());
    if (search.jobType !== 'full-time' && want && terms.length && !terms.includes(want)) continue;
    const parsed = boardFromUrl(x.url, x.company_name);
    out.push({
      id: parsed?.jobId || `sj:${x.id}`,
      source: 'community',
      ats: parsed?.jobId ? parsed.board.ats : 'other',
      company: String(x.company_name || '').trim(),
      title: String(x.title).trim(),
      location: list(x.locations).join('; '),
      url: x.url,
      // Lever's posting page has no form; the filler needs the /apply page.
      applyUrl: parsed?.jobId && parsed.board.ats === 'lever' ? `https://jobs.lever.co/${parsed.board.slug}/${parsed.jobId.split(':')[2]}/apply` : x.url,
      postedAt: x.date_posted ? iso(x.date_posted * 1000) : null,
      deadline: null,
      team: '', // the list's category ("Hardware") would match field keywords on every posting in it
      remote: list(x.locations).some(l => /remote/i.test(l)) || undefined,
    });
  }
  return out;
}

// Every distinct board named by the community list (active or not: a company that posted once posts again).
function boardsFromListings(listings) {
  const out = new Map();
  for (const x of listings || []) {
    const p = x && boardFromUrl(x.url, x.company_name);
    if (p && !out.has(keyOf(p.board))) out.set(keyOf(p.board), p.board);
  }
  return [...out.values()];
}

// The user's learned-board state: { learned: [board + from], seen: { key: { checked, hit } }, communityAt }.
const emptyState = () => ({ learned: [], seen: {}, communityAt: null });

function learn(state, boards, from) {
  const s = { ...emptyState(), ...state, learned: [...(state?.learned || [])] };
  const byKey = new Map(s.learned.map((b, i) => [keyOf(b), i]));
  let added = 0;
  for (const b of boards) {
    const k = keyOf(b), f = b.from || from;
    const i = byKey.get(k);
    if (i === undefined) { byKey.set(k, s.learned.length); s.learned.push({ ...b, from: f }); added++; }
    else if (f === 'you') s.learned[i] = { ...s.learned[i], from: 'you' }; // the user asked for it: always searched
  }
  return { state: s, added };
}

// Which boards this refresh searches: the user's-field bundled boards, boards the user added, boards that
// recently had a matching posting, then the least recently checked of the rest.
function pickBoards({ bundled = [], state, search = {}, now = new Date(), rotation = ROTATION }) {
  const s = { ...emptyState(), ...state };
  const all = new Map();
  for (const b of bundled) all.set(keyOf(b), b);
  for (const b of s.learned) if (!all.has(keyOf(b))) all.set(keyOf(b), b);
  const pinned = new Set(s.learned.filter(b => b.from === 'you').map(keyOf)); // also covers a pasted link to a bundled board
  const always = [], hits = [], rest = [];
  const hitAt = b => new Date(s.seen[keyOf(b)]?.hit || 0).getTime();
  for (const [k, b] of all) {
    const mineBundled = b.fields && (!search.fieldPack || b.fields.includes(search.fieldPack));
    if (mineBundled || pinned.has(k)) always.push(b);
    else if (now - hitAt(b) < HIT_DAYS * DAY) hits.push(b);
    else rest.push(b);
  }
  hits.sort((a, b) => hitAt(b) - hitAt(a));
  rest.push(...hits.splice(HIT_MAX)); // older hits beyond the cap wait their turn with everyone else
  const checked = b => { const c = s.seen[keyOf(b)]?.checked; return c ? new Date(c).getTime() : 0; };
  rest.sort((a, b) => checked(a) - checked(b));
  return { boards: [...always, ...hits, ...rest.slice(0, rotation)], total: all.size };
}

// Record what this refresh searched and where matching postings came from.
function recordRefresh(state, { searched = [], hitKeys = [], now = new Date() }) {
  const s = { ...emptyState(), ...state, seen: { ...(state?.seen || {}) } };
  const at = now.toISOString();
  for (const b of searched) { const k = keyOf(b); s.seen[k] = { ...s.seen[k], checked: at }; }
  for (const k of hitKeys) s.seen[k] = { ...s.seen[k], hit: at };
  return s;
}

// Refresh worked from a copy read before its network calls; fold its results into the latest saved state
// so a link the user added meanwhile (or another refresh) isn't lost. Newest timestamps win.
function mergeState(latest, ours) {
  const s = learn(latest || emptyState(), ours?.learned || [], 'seen').state;
  const newer = (a, b) => (!a ? b : !b ? a : a > b ? a : b);
  const seen = { ...s.seen };
  for (const [k, v] of Object.entries(ours?.seen || {})) {
    const m = { checked: newer(seen[k]?.checked, v.checked), hit: newer(seen[k]?.hit, v.hit) };
    for (const f of ['checked', 'hit']) if (!m[f]) delete m[f];
    seen[k] = m;
  }
  return { ...s, seen, communityAt: newer(s.communityAt, ours?.communityAt) || null };
}

module.exports = { mergeState, safeLink, MIN_LISTINGS, fetchCommunity, communityUrls, communityJobs, boardFromUrl, boardsFromListings, learn, pickBoards, recordRefresh, emptyState, ROTATION };
