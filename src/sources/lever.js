const { getJson, iso, SourceError } = require('./http');

// Public Lever postings API: https://api.lever.co/v0/postings/{slug}?mode=json
async function fetchLever(board, opts = {}) {
  const data = await getJson(`https://api.lever.co/v0/postings/${board.slug}?mode=json`, { timeoutMs: 45000, ...opts });
  if (!Array.isArray(data)) throw new SourceError('bad-shape', board.slug);
  return data.map(j => ({
    id: `lv:${board.slug}:${j.id}`,
    source: 'lever',
    ats: 'lever',
    company: board.company,
    title: (j.text || '').trim(),
    location: j.categories?.location || '',
    url: j.hostedUrl,
    applyUrl: j.applyUrl || (j.hostedUrl ? j.hostedUrl + '/apply' : ''),
    postedAt: iso(j.createdAt),
    deadline: null,
    team: [j.categories?.team, j.categories?.department].filter(Boolean).join(' '),
    remote: j.workplaceType === 'remote' || undefined,
  }));
}

module.exports = { fetchLever };
