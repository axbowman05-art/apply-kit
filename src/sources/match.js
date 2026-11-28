const fields = require('../../data/fields.json');

function keywordsFor(search) {
  const packKeywords = fields[search.fieldPack]?.keywords ?? [];
  const keywords = [...packKeywords, ...(search.keywords ?? [])];
  return [...new Set(keywords.map(keyword => keyword.toLowerCase()))];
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

  const inField = keywordsFor(search).some(keyword => {
    if (!keyword) return false;
    const escaped = keyword.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
    const pattern = new RegExp('(?<![a-z0-9])' + escaped + '(?![a-z0-9])', 'i');
    return pattern.test(title) || pattern.test(team);
  });
  return inField ? { ok: true, why: 'match' } : { ok: false, why: 'not in your field' };
}

module.exports = { keywordsFor, matchesSearch };
