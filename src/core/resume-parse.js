// Resume PDF -> text lines -> draft profile fields.
// Conservative on purpose: any field we aren't sure of is left '' for the user to fill in
// on the "Check what I pulled" screen. Never guess.
const fs = require('fs');
const { pathToFileURL } = require('url');

let pdfjsP;
const pdfjs = () => (pdfjsP ||= import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href));

// Group text items into lines by their y position (top to bottom), then x (left to right).
async function pdfToLines(pdfPath) {
  const { getDocument } = await pdfjs();
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(pdfPath)), useSystemFonts: true, verbosity: 0 }).promise;
  const lines = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { items } = await page.getTextContent();
    const rows = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5];
      let row = rows.find(r => Math.abs(r.y - y) < 3);
      if (!row) rows.push(row = { y, parts: [] });
      row.parts.push({ x, s: it.str, w: it.width || 0 });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.parts.sort((a, b) => a.x - b.x);
      let text = '', end = null;
      for (const p of r.parts) {
        if (end !== null && p.x - end > 1.5 && !text.endsWith(' ') && !p.s.startsWith(' ')) text += ' ';
        text += p.s; end = p.x + p.w;
      }
      const t = text.replace(/\s+/g, ' ').trim();
      if (t) lines.push(t);
    }
  }
  await doc.destroy();
  return lines;
}

// ---------- text -> draft profile ----------
const MON = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DATE = `(?:(?:${MON})\\.?\\s+\\d{4}|\\d{1,2}\\/\\d{4})`;
const RANGE = new RegExp(`(${DATE})\\s*[–—-]+\\s*(present|current|now|${DATE})`, 'i');
const BULLET = /^[•●▪◦‣∙*·-]\s*/;
const HEADER = /^(education|(?:work |professional |relevant |employment )?experience|employment(?: history)?|work history|skills(?:\s*(?:&|and)\s*(?:certifications|interests|abilities))?|technical skills|projects|leadership(?: experience)?|activities|college activit(?:y|ies)|extracurricular(?:s| activities)?|certifications|honors(?:\s*(?:&|and)\s*awards)?|awards|involvement|volunteer(?:ing| experience)?)\s*:?$/i;
const WORK_SECTIONS = /experience|employment|work history/i;
const STATE_TAIL = /,\s*([A-Z]{2})$/;

let CITIES;
const cities = () => { if (CITIES === undefined) { try { CITIES = require('../../data/us-geo.json').cities || {}; } catch { CITIES = {}; } } return CITIES; };

const monthNum = s => {
  const m = String(s).toLowerCase().match(/^([a-z]{3})/);
  if (m) { const i = MONTHS.indexOf(m[1]); return i >= 0 ? String(i + 1).padStart(2, '0') : ''; }
  const n = String(s).match(/^(\d{1,2})\//);
  return n ? n[1].padStart(2, '0') : '';
};
const yearOf = s => (String(s).match(/(\d{4})/) || [])[1] || '';
const titleCase = w => (w === w.toUpperCase() && w.length > 1 ? w[0] + w.slice(1).toLowerCase() : w);

// "Some Company Name City, ST" -> { rest: 'Some Company Name', city, state }. Multi-word cities only when known.
function splitCityState(text) {
  const t = text.trim(), m = t.match(STATE_TAIL);
  if (!m) return { rest: t, city: '', state: '' };
  const before = t.slice(0, m.index).trim().replace(/[—–|,-]\s*$/, '').trim();
  const words = before.split(/\s+/);
  for (let n = Math.min(3, words.length - 1); n >= 1; n--) {
    const city = words.slice(-n).join(' ');
    if (n > 1 && cities()[city.toLowerCase()] !== m[1]) continue;
    return { rest: words.slice(0, -n).join(' ').replace(/[—–|,-]\s*$/, '').trim(), city, state: m[1] };
  }
  return { rest: '', city: before, state: m[1] };
}

function sections(lines) {
  const out = { _top: [] }; let cur = '_top';
  for (const l of lines) {
    if (HEADER.test(l)) { cur = l.replace(/:$/, '').toLowerCase(); out[cur] = out[cur] || []; continue; }
    out[cur].push(l);
  }
  return out;
}
const sectionLines = (S, re) => Object.keys(S).filter(k => k !== '_top' && re.test(k)).flatMap(k => S[k]);

function parsePerson(lines) {
  const p = { firstName: '', lastName: '', email: '', phone: '', street: '', city: '', state: '', zip: '', linkedin: '' };
  const top = lines.slice(0, 6);
  const nameLine = top.slice(0, 3).find(l => /^[A-Za-z][A-Za-z.'-]*(\s+[A-Za-z][A-Za-z.'-]*){1,3}$/.test(l) && !HEADER.test(l));
  if (nameLine) {
    const w = nameLine.split(/\s+/).map(titleCase);
    p.firstName = w[0]; p.lastName = w[w.length - 1];
  }
  const text = top.join(' | ');
  p.email = (text.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/) || [''])[0];
  const ph = text.match(/\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}/);
  if (ph) p.phone = ph[0].replace(/\D/g, '');
  const li = text.match(/linkedin\.com\/in\/[\w-]+/i);
  if (li) p.linkedin = 'https://' + li[0];
  for (const l of top) {
    for (const part of l.split(/\s*[|•·]\s*/)) {
      const m = part.trim().match(/^([A-Z][A-Za-z.]*(?:\s[A-Z][A-Za-z.]*){0,2}),\s*([A-Z]{2})$/);
      if (m) { p.city = m[1]; p.state = m[2]; break; }
    }
    if (p.city) break;
  }
  return p;
}

function parseEducation(S) {
  const e = { school: '', degree: '', major: '', minor: '', gpa: '', startMonth: '', startYear: '', gradMonth: '', gradYear: '' };
  const L = sectionLines(S, /education/i);
  if (!L.length) return e;
  const schoolLine = L.find(l => /universit|college|institute/i.test(l));
  if (schoolLine) {
    const s = schoolLine.split(/\s+[—|]\s+/)[0].trim();
    e.school = (splitCityState(s).rest || s).replace(/\s+(Graduation|Expected).*$/i, '').trim();
  }
  // One line at a time: a major never runs onto the next line ("Bachelor of Science" / "Expected May 2027").
  for (const line of L) {
    const deg = line.match(/\b(Bachelor|Master|Associate)(?:'?s)? +of +(Science|Arts|Engineering|Business Administration|Fine Arts)(?: +in +([A-Z][A-Za-z&]*(?: +(?:[A-Z][A-Za-z&]*|and|&))*))?/);
    if (!deg) continue;
    e.degree = `${deg[1]} of ${deg[2]}`;
    e.major = (deg[3] || '').replace(/ +(GPA|Minor|Dean|Expected|Graduation)\b.*$/, '').trim();
    break;
  }
  const minor = L.join(' ').match(/Minor in ([A-Z][A-Za-z&]*(?:\s+[A-Z][A-Za-z&]*)*)/);
  if (minor) e.minor = minor[1].replace(/\s+(Expected|GPA|Graduation)\b.*$/, '').trim();
  const gpa = L.join(' ').match(/GPA[:\s]*([0-4]\.\d+)/i);
  if (gpa) e.gpa = gpa[1];
  const g = L.join(' ').match(new RegExp(`(?:graduat\\w*|expected|anticipated)[:\\s]*(${DATE})`, 'i'));
  if (g) { e.gradMonth = monthNum(g[1]); e.gradYear = yearOf(g[1]); }
  return e;
}

function newJob(r) {
  const current = /present|current|now/i.test(r[2]);
  return { title: '', company: '', city: '', state: '', startMonth: monthNum(r[1]), startYear: yearOf(r[1]),
    endMonth: current ? '' : monthNum(r[2]), endYear: current ? '' : yearOf(r[2]), current, bullets: [] };
}

// Two layouts: "Title, Company — City, ST — dates" on one line, or
// "Company City, ST" on one line followed by "Title dates".
function parseWork(S) {
  const L = sectionLines(S, WORK_SECTIONS);
  const jobs = [];
  let cur = null, glyph = false, pending = null; // pending = a non-bullet line that may be the next job's company line
  for (const line of L) {
    const r = line.match(RANGE);
    if (r) {
      const head = line.slice(0, r.index).replace(/[\s—–|,-]+$/, '').trim();
      const job = newJob(r);
      const parts = head.split(/\s+[—|]\s+/);
      if (parts.length > 1 || (head.includes(',') && !STATE_TAIL.test(head))) {
        const [tc, loc = ''] = parts;
        const c = tc.indexOf(',');
        job.title = (c > 0 ? tc.slice(0, c) : tc).trim();
        job.company = c > 0 ? tc.slice(c + 1).trim() : '';
        const cs = splitCityState(loc); job.city = cs.city; job.state = cs.state;
      } else if (!head) {
        // Date on its own line: the line above could be a title or an employer. Don't guess; drop it from the previous job's bullets.
        if (pending && pending.addedTo) pending.addedTo.bullets.pop();
      } else {
        job.title = head;
        if (pending) {
          const cs = splitCityState(pending.text); job.company = cs.rest; job.city = cs.city; job.state = cs.state;
          if (pending.addedTo) pending.addedTo.bullets.pop();
        }
      }
      jobs.push(job); cur = job; glyph = false; pending = null;
      continue;
    }
    const isBullet = BULLET.test(line);
    const text = line.replace(BULLET, '').trim();
    pending = null;
    if (isBullet) { if (cur) { cur.bullets.push(text); glyph = true; } continue; }
    if (STATE_TAIL.test(line)) { pending = { text: line, addedTo: null }; continue; }
    if (cur && glyph && cur.bullets.length) { cur.bullets[cur.bullets.length - 1] += ' ' + text; continue; } // wrapped bullet
    if (cur) { cur.bullets.push(text); pending = { text: line, addedTo: cur }; } else pending = { text: line, addedTo: null };
  }
  return jobs;
}

function parseSkills(S) {
  const out = [];
  for (const l of sectionLines(S, /skills/i)) {
    if (/^certifications?\b/i.test(l) || BULLET.test(l)) break;
    const body = l.replace(/^[A-Za-z &]{2,30}:\s*/, '');
    for (const s of body.split(/\s*[,;|]\s*/)) if (s.trim()) out.push(s.trim());
  }
  return [...new Set(out)];
}

function parseResume(lines) {
  const clean = (lines || []).map(l => String(l).replace(/\s+/g, ' ').trim()).filter(Boolean);
  const S = sections(clean);
  return { person: parsePerson(clean), education: [parseEducation(S)], work: parseWork(S), skills: parseSkills(S) };
}

module.exports = { pdfToLines, parseResume, splitCityState };
