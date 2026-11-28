// Discovery spike / board-list maintenance.
//   node scripts/spike-discovery.js <fieldPack> [candidates.json] [--write]
// Fetches every board, counts postings that match a Summer 2027 internship search for the field,
// lists failures. With --write, saves the boards that responded into data/boards.json
// (merging with boards already there).
const fs = require('fs');
const path = require('path');
const { fetchGreenhouse } = require('../src/sources/greenhouse');
const { fetchLever } = require('../src/sources/lever');
const { fetchWorkday } = require('../src/sources/workday');
const { matchesSearch } = require('../src/sources/match');

const FETCH = { greenhouse: fetchGreenhouse, lever: fetchLever, workday: fetchWorkday };
const BOARDS = path.join(__dirname, '..', 'data', 'boards.json');
const [fieldPack = 'mechanical-engineering', candFile] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const write = process.argv.includes('--write');
const search = { jobType: 'internship', term: 'Summer 2027', classStanding: 'junior', fieldPack, keywords: [] };

async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

(async () => {
  const boards = JSON.parse(fs.readFileSync(candFile || BOARDS, 'utf8')).filter(b => !candFile || !b.fields || b.fields.includes(fieldPack));
  const results = await pool(boards, 6, async b => {
    try {
      const jobs = await FETCH[b.ats](b, { searchText: 'intern' });
      const matched = jobs.filter(j => matchesSearch(j, search).ok);
      return { b, total: jobs.length, matched };
    } catch (e) { return { b, error: e.reason || e.message }; }
  });
  let total = 0; const companies = new Set();
  for (const r of results) {
    if (r.error) continue;
    console.log(`${r.b.company} | ${r.b.ats} | ${r.total} | ${r.matched.length}`);
    for (const j of r.matched) console.log(`    - ${j.title} (${j.location})`);
    total += r.matched.length; if (r.matched.length) companies.add(r.b.company);
  }
  const failed = results.filter(r => r.error);
  console.log(`\nFAILED (${failed.length}): ` + failed.map(r => `${r.b.company}/${r.b.ats}:${r.error}`).join(', '));
  console.log(`\nTOTAL matched ${fieldPack} Summer 2027 internships: ${total} across ${companies.size} companies (${results.length - failed.length} boards responded)`);
  if (write) {
    const existing = fs.existsSync(BOARDS) ? JSON.parse(fs.readFileSync(BOARDS, 'utf8')) : [];
    const key = b => `${b.ats}:${b.slug || b.host + '/' + b.site}`;
    const map = new Map(existing.map(b => [key(b), b]));
    for (const r of results) if (!r.error) {
      const k = key(r.b); const prev = map.get(k);
      const fields = [...new Set([...(prev?.fields || []), ...(r.b.fields || [fieldPack])])];
      map.set(k, { ...r.b, fields });
    }
    fs.writeFileSync(BOARDS, JSON.stringify([...map.values()].sort((a, b) => a.company.localeCompare(b.company)), null, 1));
    console.log(`wrote ${map.size} boards to data/boards.json`);
  }
})();
