const fields = require('../../data/fields.json');

function keywordsFor(search) {
  const packKeywords = fields[search.fieldPack]?.keywords ?? [];
  const keywords = [...packKeywords, ...(search.keywords ?? [])];
  return [...new Set(keywords.map(keyword => keyword.toLowerCase()))];
}

// Whole-word, case-insensitive: "ic" matches "IC Design", not "Electric"; "mechanical" matches "Electro-Mechanical".
function has(keyword, text) {
  if (!keyword || !text) return false;
  const escaped = keyword.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  return new RegExp('(?<![a-z0-9])' + escaped + '(?![a-z0-9])', 'i').test(text);
}

function seasonsIn(text) {
  return (text.toLowerCase().match(/\b(?:summer|fall|autumn|spring|winter)\b/g) ?? [])
    .map(season => season === 'autumn' ? 'fall' : season);
}

function matchesSearch({ title = '', team = '' }, search) {
  const internship = /\bintern(ship)?s?\b|\bco-?op\b/i.test(title);
  if (search.jobType === 'internship' && !internship) {
    return { ok: false, why: 'not an internship' };
  }
  if (search.jobType === 'full-time' && internship) {
    return { ok: false, why: 'not full-time' };
  }
  if (search.classStanding !== 'graduate' &&
      /\b(ph\.?d|doctoral|master'?s|mba|graduate student)\b/i.test(title)) {
    return { ok: false, why: 'graduate level' };
  }

  const term = search.term ?? '';
  const [season] = seasonsIn(term);
  const year = term.match(/\b20\d{2}\b/)?.[0];
  // Reject only when the title names seasons/years and none is the wanted one ("Summer/Fall 2027" is fine).
  const titleSeasons = seasonsIn(title);
  if (season && titleSeasons.length && !titleSeasons.includes(season)) {
    return { ok: false, why: 'wrong season' };
  }
  const titleYears = title.match(/\b20\d{2}\b/g) ?? [];
  if (year && titleYears.length && !titleYears.includes(year)) {
    return { ok: false, why: 'wrong year' };
  }

  // The user's own keywords always win. Field-pack keywords are broad ("manufacturing", "test engineer"), so a
  // title naming another field (software, analog, FPGA, data...) is dropped unless it also says e.g. "mechanical".
  // Live 2026-11-27: the ME pack matched ~190 postings, nearly all chip/EE/software roles.
  const pack = fields[search.fieldPack] || {};
  const own = (search.keywords ?? []).map(k => k.toLowerCase());
  if (own.some(k => has(k, title) || has(k, team))) return { ok: true, why: 'match' };
  const inField = keywordsFor({ fieldPack: search.fieldPack }).some(k => has(k, title) || has(k, team));
  if (!inField) return { ok: false, why: 'not in your field' };
  if ((pack.exclude || []).some(k => has(k, title)) && !(pack.always || []).some(k => has(k, title))) return { ok: false, why: 'other field' };
  return { ok: true, why: 'match' };
}

module.exports = { keywordsFor, matchesSearch };
