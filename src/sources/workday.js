const { getJson, SourceError } = require('./http');

const PAGE = 20, MAX = 200;

// "Posted Today" / "Posted Yesterday" / "Posted 12 Days Ago" / "Posted 30+ Days Ago" -> ISO date (approximate).
function postedToIso(text, now) {
  if (!text) return null;
  let days = null;
  if (/today/i.test(text)) days = 0;
  else if (/yesterday/i.test(text)) days = 1;
  else { const m = text.match(/(\d+)\+?\s*days?/i); if (m) days = +m[1]; }
  if (days === null) return null;
  return new Date(now.getTime() - days * 86400000).toISOString();
}

// Public Workday career-site search: POST https://{host}/wday/cxs/{tenant}/{site}/jobs
async function fetchWorkday(board, { searchText = '', now = new Date(), ...opts } = {}) {
  const url = `https://${board.host}/wday/cxs/${board.tenant}/${board.site}/jobs`;
  const out = []; let total = 0;
  for (let offset = 0; offset < MAX; offset += PAGE) {
    const data = await getJson(url, { ...opts, method: 'POST', body: { appliedFacets: {}, limit: PAGE, offset, searchText } });
    if (!Array.isArray(data.jobPostings)) throw new SourceError('bad-shape', board.tenant);
    const rows = data.jobPostings;
    for (const j of rows) out.push({
      id: `wd:${board.tenant}:${j.externalPath}`,
      source: 'workday',
      ats: 'workday',
      company: board.company,
      title: (j.title || '').trim(),
      location: j.locationsText || '',
      url: `https://${board.host}/${board.site}${j.externalPath}`,
      applyUrl: `https://${board.host}/${board.site}${j.externalPath}`,
      postedAt: postedToIso(j.postedOn, now),
      deadline: null,
      team: '',
      remote: /remote/i.test(j.remoteType || '') || undefined,
    });
    if (offset === 0) total = data.total || 0; // Workday only reports total on the first page
    if (!rows.length || offset + PAGE >= total) break;
  }
  if (total > out.length) out.partial = true; // hit the page cap: don't use this scan to close missing jobs
  return out;
}

module.exports = { fetchWorkday, postedToIso };
