const { getJson, iso, SourceError } = require('./http');

// Public Greenhouse job board API: https://boards-api.greenhouse.io/v1/boards/{slug}/jobs
async function fetchGreenhouse(board, opts = {}) {
  const data = await getJson(`https://boards-api.greenhouse.io/v1/boards/${board.slug}/jobs?content=false`, { timeoutMs: 45000, ...opts });
  if (!Array.isArray(data.jobs)) throw new SourceError('bad-shape', board.slug);
  return data.jobs.map(j => ({
    id: `gh:${board.slug}:${j.id}`,
    source: 'greenhouse',
    ats: 'greenhouse',
    company: board.company,
    title: (j.title || '').trim(),
    location: j.location?.name || '',
    url: j.absolute_url,
    applyUrl: j.absolute_url,
    postedAt: iso(j.first_published || j.updated_at),
    deadline: iso(j.application_deadline),
    team: (j.metadata || []).filter(m => /discipline|department|team|function/i.test(m.name)).map(m => [].concat(m.value).join(' ')).join(' '),
  }));
}

module.exports = { fetchGreenhouse };
