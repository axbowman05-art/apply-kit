// Small JSON fetch helper: every failure becomes a SourceError with a short reason,
// so one broken job board never takes down a refresh.
class SourceError extends Error {
  constructor(reason, detail = '', board = null) {
    super(`${reason}${detail ? ': ' + detail : ''}`);
    this.name = 'SourceError';
    this.reason = reason;
    this.board = board;
  }
}

// Minimal fetch on Node's https/http modules. Node's built-in fetch (undici) sends sec-fetch-* headers,
// and Workday career sites answer it with 429 while answering plain https requests normally (2026-11-24).
function nodeFetch(url, { method = 'GET', headers = {}, body, signal } = {}) {
  const lib = url.startsWith('https:') ? require('https') : require('http');
  return new Promise((resolve, reject) => {
    const h = { 'User-Agent': 'Mozilla/5.0 (ApplyKit)', ...headers };
    if (body !== undefined) h['Content-Length'] = Buffer.byteLength(body);
    const req = lib.request(url, { method, headers: h }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        let next;
        try { next = new URL(res.headers.location, url).toString(); } catch (e) { return reject(e); }
        return resolve(nodeFetch(next, { headers, signal }));
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); resolve({ ok: res.statusCode < 300, status: res.statusCode, text: async () => text }); });
      res.on('error', reject);
    });
    req.on('error', reject);
    if (signal) signal.addEventListener('abort', () => req.destroy(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    req.end(body);
  });
}

async function getJson(url, { method = 'GET', body, timeoutMs = 15000, fetchImpl = nodeFetch } = {}) {
  const ctl = new AbortController();
  let timer;
  const timeout = new Promise((_, rej) => { timer = setTimeout(() => { ctl.abort(); rej(new SourceError('timeout', url)); }, timeoutMs); });
  try {
    const init = { method, signal: ctl.signal, headers: { Accept: 'application/json' } };
    if (body !== undefined) { init.body = JSON.stringify(body); init.headers['Content-Type'] = 'application/json'; }
    const res = await Promise.race([fetchImpl(url, init), timeout]);
    if (!res.ok) throw new SourceError(`http-${res.status}`, url);
    const text = await Promise.race([res.text(), timeout]);
    try { return JSON.parse(text); } catch { throw new SourceError('not-json', url); }
  } catch (e) {
    if (e instanceof SourceError) throw e;
    if (e.name === 'AbortError') throw new SourceError('timeout', url);
    throw new SourceError('network', e.message);
  } finally {
    clearTimeout(timer);
  }
}

const iso = v => { if (v === null || v === undefined || v === '') return null; const d = new Date(v); return isNaN(d) ? null : d.toISOString(); };

module.exports = { getJson, nodeFetch, SourceError, iso };
