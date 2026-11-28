// Fetch every relevant job board in parallel. A board that fails is reported, never fatal.
const { fetchGreenhouse } = require('./greenhouse');
const { fetchLever } = require('./lever');
const { fetchWorkday } = require('./workday');

const FETCHERS = { greenhouse: fetchGreenhouse, lever: fetchLever, workday: fetchWorkday };
const keyOf = b => (b.ats === 'greenhouse' ? `gh:${b.slug}` : b.ats === 'lever' ? `lv:${b.slug}` : `wd:${b.tenant}`);

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

// picked: the boards were already chosen for this search (discover.pickBoards), so search all of them.
async function refreshSources(boards, search, { fetchImpl, concurrency = 6, picked = false } = {}) {
  const mine = search.fieldPack && !picked ? boards.filter(b => (b.fields || []).includes(search.fieldPack)) : boards;
  const raw = [], failed = [], okBoards = new Set();
  const opts = { searchText: search.jobType === 'internship' ? 'intern' : '' };
  if (fetchImpl) opts.fetchImpl = fetchImpl;
  await pool(mine, concurrency, async b => {
    try {
      const jobs = await FETCHERS[b.ats](b, opts);
      raw.push(...jobs);
      if (!jobs.partial) okBoards.add(keyOf(b));
    } catch (e) {
      failed.push({ company: b.company, reason: e.reason || 'error' });
    }
  });
  return { raw, failed, okBoards };
}

// One board, fetched once: used to check a careers link the user pasted before saving it.
async function checkBoard(board, opts = {}) {
  const jobs = await FETCHERS[board.ats](board, opts);
  let name = null;
  if (board.ats === 'greenhouse') { // Greenhouse knows the company's real name
    try { name = (await require('./http').getJson(`https://boards-api.greenhouse.io/v1/boards/${board.slug}`, opts)).name || null; } catch {}
  }
  return { count: jobs.length, name };
}

module.exports = { refreshSources, keyOf, checkBoard };
