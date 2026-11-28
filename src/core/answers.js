// The answer brain shared by every portal filler.
// resolve(question, meta, profile, saved) -> { answer, source, need }
//   answer: exact option text (dropdown/radio) or text; null when we don't know.
//   need:   a Need when the question is required and we can't answer it honestly.
// Order: sensitive -> saved answer (exact question + offered option) -> profile rules -> essay -> Need.
// Never invents: every rule answer comes from the user's own profile/setup answers.
const { norm } = require('./norm');

const OPTION_KINDS = new Set(['dropdown', 'radio', 'multiselect']);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const SENSITIVE = /social security|\bssn\b|\bbank\b|routing|account number|credit card|card number|payment|tax id|\bitin\b/i;
const isSensitive = label => SENSITIVE.test(label || '');

const DETAIL = {
  question: "We don't know your answer to this question yet.",
  essay: 'This needs a written answer from you.',
  sensitive: 'This asks for private info (like an SSN or bank details). Apply Kit never fills these in.',
};
const needOf = (kind, question, options) => ({ kind, question, options: options || null, detail: DETAIL[kind] });

// ---- option helpers ----
const pick = (options, re) => (options || []).find(o => re.test(String(o).trim())) || null;
const yes = options => pick(options, /^yes\b/i);
const no = options => pick(options, /^no\b/i);
const DECLINE = /decline|prefer not|do not wish|don'?t wish|choose not|not to (answer|disclose|self)|rather not/i;

function yesNo(value, meta) {
  if (value === null || value === undefined) return null;
  if (!OPTION_KINDS.has(meta.kind)) return value ? 'Yes' : 'No';
  return value ? yes(meta.options) : no(meta.options);
}

// GPA options: ranges ("3.5-3.99"), lower bounds ("3.5+", "Above 3.5", "3.0 or higher", bare "3.6"),
// upper bounds ("Below 3.0", "3.5 or lower"). Never rounds up. Unclear wording is skipped.
function gpaAnswer(gpaText, meta) {
  const g = parseFloat(gpaText);
  if (!gpaText || isNaN(g)) return null;
  if (!OPTION_KINDS.has(meta.kind)) return gpaText;
  let lower = null, lowerN = -1, upper = null, upperN = Infinity;
  for (const o of meta.options || []) {
    const s = String(o);
    const nums = (s.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(n => n <= 5);
    if (nums.length >= 2) { if (g >= nums[0] && g <= nums[1]) return o; continue; }
    if (nums.length !== 1) continue;
    const n = nums[0];
    if (/below|under|less than|<|or (lower|less|below)/i.test(s)) {
      const fits = /or (lower|less|below)|<=|≤/i.test(s) ? g <= n : g < n;
      if (fits && n < upperN) { upper = o; upperN = n; }
    } else if (/above|over|greater|more than|>/i.test(s)) {
      if (g > n && n > lowerN) { lower = o; lowerN = n; }
    } else if (n <= g && n > lowerN) { lower = o; lowerN = n; } // bare value, "3.5+", "3.0 or higher"
  }
  return lower || upper;
}

function graduationAnswer(e, meta) {
  if (!e.gradYear) return null;
  const month = e.gradMonth ? MONTHS[+e.gradMonth - 1] : '';
  if (!OPTION_KINDS.has(meta.kind)) {
    if (month && /month and year|full month|e\.g\.?,?\s*[A-Z][a-z]+ \d{4}/i.test(meta.question || '')) return `${month} ${e.gradYear}`;
    return e.gradMonth ? `${e.gradMonth}/${e.gradYear}` : e.gradYear;
  }
  if (month) { const m = (meta.options || []).find(o => new RegExp(month.slice(0, 3), 'i').test(o) && o.includes(e.gradYear)); if (m) return m; }
  if (e.gradMonth) { const m = (meta.options || []).find(o => new RegExp(`^0?${+e.gradMonth}/(\\d{1,2}/)?${e.gradYear}$`).test(String(o).trim())); if (m) return m; }
  return (meta.options || []).find(o => String(o).trim() === e.gradYear) || null;
}

function eeoAnswer(value, meta) {
  if (!value) return null;
  if (value === 'decline') return pick(meta.options, DECLINE);
  return (meta.options || []).find(o => norm(o) === norm(value)) || (meta.options || []).find(o => norm(o).startsWith(norm(value))) || null;
}

// Blank in Setup: Handshake, then a job board, then any online site. Never campus or career fair: the app
// can't know that's true (owner's call, 2026-11-27).
const HOW_HEARD_TIERS = [/handshake/i, /job board/i, /indeed|linkedin|glassdoor|ziprecruiter|simplify/i, /online|internet|web|company website|careers? (site|page)/i];
const NOT_A_GUESS = /campus|career fair|universit|college|school/i; // "Campus Job Board", "Online Career Fair" too
function howHeardAnswer(p, meta) {
  if (!OPTION_KINDS.has(meta.kind)) return p.answers.howHeard || null;
  if (p.answers.howHeard) return (meta.options || []).find(o => norm(o) === norm(p.answers.howHeard)) || null; // never swap in a different source
  const options = (meta.options || []).filter(o => !NOT_A_GUESS.test(o));
  for (const re of HOW_HEARD_TIERS) { const m = pick(options, re); if (m) return m; } // one tier at a time (failure log 2026-10-21)
  return null;
}

const looseCompany = s => norm(s).replace(/\b(the|inc|llc|corp|corporation|company|co|ltd|group|holdings)\b/g, '').replace(/\s+/g, ' ').trim();
function workedThere(p, company) {
  const c = looseCompany(company);
  if (!c) return null;
  return p.work.some(w => { const x = looseCompany(w.company); return x && (x.includes(c) || c.includes(x)); });
}

const thisYear = () => new Date().getFullYear();
const isoToUs = d => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[2]}/${m[3]}/${m[1]}` : ''; };

// [label regex, answer(profile, meta) -> string|null|undefined]. undefined = rule doesn't apply, keep looking.
const RULES = [
  [/relative|family member|spouse|related to/i, () => null], // about other people: always ask
  [/^\s*(other\b|if (other|yes|so|applicable)\b|please specify)/i, () => null], // follow-up boxes for an option we didn't pick
  // Master's/doctorate GPA or dates: "Not Applicable" when the user has no such degree; never the undergrad answer.
  [/\b(master'?s?|doctora\w*|ph\.?\s?d|mba)\b.*\b(gpa|graduat\w*|degree|date)|\b(gpa|graduat\w*)\b.*\b(master'?s?|doctora\w*|ph\.?\s?d|mba)\b/i,
    (p, m) => (p.education.some(e => /^(master|doctor|ph)/i.test(e.degree || '')) ? null : pick(m.options, /not applicable|^n\/?a\b|does not apply|i do not have|^none\b/i))],
  // "I confirm/certify/acknowledge..." statements: only with the user's setup consent.
  [/^\s*i (confirm|certify|attest|acknowledge|agree|understand)\b|\bby (checking|selecting|submitting)\b.*\b(agree|acknowledge|certify)/i,
    (p, m) => {
      if (!p.answers.acceptStandardConsent) return null;
      if (!OPTION_KINDS.has(m.kind)) return null;
      return pick(m.options, /^(yes|i (confirm|agree|acknowledge|certify|attest|understand)|agree|acknowledged?|confirm(ed)?|accept)\b/i);
    }],
  // Citizenship (Setup "US citizenship status"). Checked before the work-authorization rules.
  [/\b(f-?1|cpt|h-?1b?|student visa)\b|optional practical training|\bopt\b.*\b(visa|ead|stem|practical)\b/i, (p, m) => {
    if (!['citizen', 'permanent_resident'].includes(p.answers.citizenship)) return null;
    // Only "is your CURRENT eligibility based on a visa" questions; visa history ("have you ever held F-1") asks.
    if (!/\b(current(ly)?|based on|if your|are you (now )?(on|in|using))\b/i.test(m.question) || /\b(ever|previously|past|history)\b/i.test(m.question)) return null;
    return pick(m.options, /not applicable|^n\/?a\b|does not apply/i) || null; // only a clear "doesn't apply to me" option
  }],
  [/\b(u\.?s\.?|united states|american) (citizen|national)|\bcitizen(ship)?\b.*\b(u\.?s\.?|united states)\b/i, (p, m) => {
    const c = p.answers.citizenship;
    if (!c || c === 'other') return null;
    // Only a plain yes/no about the statuses Setup knows; qualified or negated prompts ask.
    if (!OPTION_KINDS.has(m.kind) || !(m.options || []).some(o => /^yes\b/i.test(o))) return null;
    if (/\bby birth\b|naturali[sz]|\bdual\b|other countr|\bnot\b|n't\b|\bever\b/i.test(m.question)) return null;
    const listsGreenCard = /permanent resident|green card|lawful permanent/i.test(m.question);
    if (c === 'citizen') return yesNo(true, m);
    return listsGreenCard ? yesNo(true, m) : yesNo(false, m); // permanent resident: yes only when the question includes them
  }],
  [/proof of (employment )?eligibility|employment eligibility verification|i-9/i, (p, m) => yesNo(p.answers.workAuthorized, m)],
  // Setup asks if you're WILLING to take a check/test, not whether you'd pass: those always ask.
  [/concerns?\b.*(pass|check|test|screen)|(pass|check|test|screen).*\bconcerns?\b|\b(pass|clear)\b.*\b(background|drug)|\b(background|drug)\b.*\b(pass|clear)\b/i, () => null],
  [/(authori[sz]ed|eligible|legally|permitted)\b.*\bwithout\b.*sponsor|without\b.*sponsor.*\b(authori[sz]ed|eligible|legal)/i,
    (p, m) => (p.answers.workAuthorized === null || p.answers.needsSponsorship === null ? null : yesNo(p.answers.workAuthorized && !p.answers.needsSponsorship, m))],
  [/sponsor/i, (p, m) => yesNo(p.answers.needsSponsorship, m)],
  // Expiry/renewal/restrictions/visa type aren't covered by "authorized to work": ask.
  [/\b(authori[sz]ation|authori[sz]ed|eligibility|status)\b.*\b(expir\w*|renew\w*|restrict\w*|end date|type)\b|\bvisa\b/i, () => null],
  [/authori[sz]ed|eligible to work|legally (able|permitted|allowed|eligible)|right to work|(lawful |legal )?authori[sz]ation to work|work authori[sz]ation/i, (p, m) => yesNo(p.answers.workAuthorized, m)],
  // "Are you UNDER 18?" is the opposite question (Codex audit 2026-11-27); other wording around 18 asks.
  // Only a direct "are you under 18" about the applicant; "supervised employees under 18" or negations ask.
  [/\b(under|younger than|less than|below)\b.{0,20}\b18\b/i, (p, m) => {
    const q = m.question || '';
    if (!/^\s*(are|is) (you|the applicant)\b.{0,15}\b(under|younger than|less than|below)\b.{0,20}\b18\b/i.test(q) || /\bnot\b|n't\b/i.test(q)) return null;
    return typeof p.answers.over18 === 'boolean' ? yesNo(!p.answers.over18, m) : null;
  }],
  [/18 years|age of 18|at least 18\b(?!\s*months)/i, (p, m) => (/\bnot\b|n't\b|\bmonths?\b/i.test(m.question || '') ? null : yesNo(p.answers.over18, m))],
  [/relocat/i, (p, m) => yesNo(p.answers.willingToRelocate, m)],
  [/felony|convicted|conviction/i, (p, m) => yesNo(p.answers.felony, m)],
  [/drug (test|screen)/i, (p, m) => yesNo(p.answers.drugTestOk, m)],
  [/background (check|screen|investigation)/i, (p, m) => yesNo(p.answers.backgroundCheckOk, m)],
  [/driver'?s?'? licen[cs]e/i, (p, m) => yesNo(p.answers.driversLicense, m)],
  [/did you graduate|have you graduated/i, (p, m) => yesNo(+p.education[0].gradYear > thisYear() ? false : null, m)],
  [/(currently )?(pursuing|enrolled)\b.*\b(degree|college|university)|are you (a )?(current(ly)? )?(an? )?(enrolled )?(college |university )?student/i,
    (p, m) => yesNo(p.education[0].school && +p.education[0].gradYear >= thisYear() ? true : null, m)],
  [/(previously|ever|currently|formerly)\b.*\b(work|employ|intern)|worked (for|at)|employed (by|with|at)|former employee/i,
    (p, m) => {
      // Only when the question is about THIS company ("for us", or names it). "Are you currently employed?" is not.
      const c = looseCompany(m.company);
      const aboutThem = /\b(us|our (company|organization|firm)|this (company|organization|firm|employer))\b/i.test(m.question) || (c && c.split(' ').some(w => w.length > 2 && norm(m.question).includes(w)));
      if (!aboutThem) return null;
      const w = workedThere(p, m.company); return w === false ? yesNo(false, m) : null;
    }],
  // "Is your overall GPA a 3.00 or above?" with Yes/No (HCVT 2026-11-25).
  [/\b(gpa|grade point)\b.*\b\d\.\d+\s*(or (above|higher|greater|better)|\+)|\b(at least|minimum( of)?)\s*(a )?\d\.\d+\s*(gpa|grade point)/i, (p, m) => {
    if (/\bnot\b|n't\b/i.test(m.question)) return undefined; // negated: ask
    const cut = m.question.match(/(\d\.\d+)\s*(?:or (?:above|higher|greater|better)|\+)/i) || m.question.match(/(?:at least|minimum(?: of)?)\s*(?:a )?(\d\.\d+)/i);
    const g = parseFloat(p.education[0].gpa), n = parseFloat(cut && cut[1]);
    if (!OPTION_KINDS.has(m.kind) || !(m.options || []).some(o => /^yes\b/i.test(o)) || isNaN(g) || isNaN(n)) return undefined;
    return yesNo(g >= n, m);
  }],
  [/\bgpa\b|grade point/i, (p, m) => gpaAnswer(p.education[0].gpa, m)],
  [/class standing|year in school|grade level|academic (year|standing|level)|classification|current year of study/i,
    (p, m) => { const s = p.search.classStanding; if (!s) return null; return OPTION_KINDS.has(m.kind) ? pick(m.options, new RegExp(`\\b${s}\\b`, 'i')) : s[0].toUpperCase() + s.slice(1); }],
  [/highest (level of )?(education|degree)/i, (p, m) => (+p.education[0].gradYear >= thisYear() ? (OPTION_KINDS.has(m.kind) ? pick(m.options, /some college|currently (enrolled|pursuing)|in progress/i) : 'Some College') : null)],
  [/graduat/i, (p, m) => graduationAnswer(p.education[0], m)],
  [/start date|available to start|availability date|date available|when can you start|earliest start|when (are you able|can you|could you) (to )?(join|start|begin)/i, (p, m) => (OPTION_KINDS.has(m.kind) ? null : isoToUs(p.answers.startDate) || null)],
  [/hear about|how did you (find|learn)|referral source|source of (this|application)/i, (p, m) => howHeardAnswer(p, m)],
  [/hispanic|latin[oa]/i, (p, m) => eeoAnswer(p.eeo.hispanic, m)],
  [/\brace\b|ethnicit/i, (p, m) => eeoAnswer(p.eeo.race, m)],
  [/\bgender\b|\bsex\b/i, (p, m) => eeoAnswer(p.eeo.gender, m)],
  [/veteran/i, (p, m) => eeoAnswer(p.eeo.veteran, m)],
  [/disabilit/i, (p, m) => eeoAnswer(p.eeo.disability, m)],
];

// Plain text fields straight from the profile (only for kind 'text').
// Anchored to the whole (cleaned) label: only labels that ARE the applicant's own contact field.
// "excellence", "What type of phone do you use?" and "Supervisor phone number" all go to Review instead.
const TEXT_FIELDS = [
  [/^(your )?linkedin( profile)?( url| link| address)?$/i, p => p.person.linkedin],
  [/^(legal |preferred )?first name|given name/i, p => p.person.firstName],
  [/^(legal )?last name|surname|family name/i, p => p.person.lastName],
  [/^(full |legal )?name$/i, p => `${p.person.firstName} ${p.person.lastName}`.trim()],
  [/^(your |primary |preferred )?e-?mail( address)?$/i, p => p.person.email],
  [/^(your |primary |preferred |personal |best )?(mobile |cell |home )?(phone|mobile|cell)( phone)?( number| no\.?| #)?$/i, p => p.person.phone],
  [/^city$/i, p => p.person.city],
  [/^state( or province)?$/i, p => p.person.state],
  [/^(zip|postal)( ?\/ ?(zip|postal))?( code)?$/i, p => p.person.zip],
  [/^(street )?address( line 1)?$/i, p => p.person.street],
  [/^(school|university|college)( name)?$/i, p => p.education[0].school],
  [/^(what (is|are) your )?(majors|major\(s\))\??$/i, p => [p.education[0].major, p.education[0].major2].map(x => String(x || '').trim()).filter(Boolean).join(', ')],
  [/^(what is your )?(major|field of study|area of study|discipline)\??$/i, p => p.education[0].major],
  // A second address only when Setup has one that differs from the main email; "personal email" may use a
  // main email that is clearly not a school one.
  [/^(what is your )?(permanent|non-?school|alternate|secondary|other) e-?mail( address)?\b/i, p => {
    const x = String(p.person.personalEmail || '').trim();
    return x && x.toLowerCase() !== String(p.person.email || '').trim().toLowerCase() ? x : null;
  }],
  [/^(your |what is your )?(personal|home) e-?mail( address)?\??$/i, p => {
    const x = String(p.person.personalEmail || '').trim(), main = String(p.person.email || '').trim();
    return x || (main && !/\.(edu|ac\.[a-z]{2,3}|edu\.[a-z]{2,3})$/i.test(main) ? main : null);
  }],
  [/^(what is your )?(second|secondary|double|2nd) major\??$/i, p => p.education[0].major2],
  // Question-style labels (HCVT on Lever, 2026-11-25).
  [/^(what is your )?(legal )?(first and last|full|legal) name\??$/i, p => `${p.person.firstName} ${p.person.lastName}`.trim()],
  [/^(what is your )?(permanent|home|mailing) (home )?address\??(\s+please\b.*)?$/i, p => {
    const { street, city, state, zip } = p.person;
    return street && city && state && zip ? `${street}, ${city}, ${state} ${zip}` : null;
  }],
];

const ESSAY = /\bwhy\b|describe|tell us|explain|cover letter|\d+\s*words|essay|what interests you|share (a|an|your)/i;

// Only exact placeholder wording: "Select One", "Select...", "Please select", "-- Select --". A real choice
// such as "Choose" or a "--"-prefixed label is never touched.
const PLACEHOLDER = /^(-+\s*)?(select( one| an option)?|please select( one)?)(\s*-+)?(\.\.\.|…)?$/i;
const CHOICE_KINDS = new Set(['dropdown', 'radio', 'multiselect', 'checkbox']);
function resolve(question, meta = {}, profile, saved = {}) {
  const q = String(question || '');
  const m = { kind: 'text', options: null, required: false, ...meta, question: q };
  // "Select One" is a dropdown's empty placeholder, not an answer: offered in Review it got saved and reused,
  // leaving every later dropdown unanswered (GlobalFoundries live run 2026-11-27).
  if (Array.isArray(m.options)) m.options = m.options.filter(o => !PLACEHOLDER.test(String(o).trim()));
  const result = (answer, source) => ({ answer, source, need: null });
  const unknown = kind => ({ answer: null, source: null, need: m.required || kind === 'sensitive' ? needOf(kind, q, m.options) : null });

  // In an employment-history question the company's own name doesn't make it private
  // ("Have you previously worked for First PREMIER Bank?"). Every other question is checked as written.
  const history = /previously (worked|been employed)|former (employee|worker)|(worked|been employed) (for|at|by|with)|employed (by|with)|current or former/i;
  const name = String(m.company || '').trim();
  const checked = name && history.test(q) ? q.replace(new RegExp(name.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&'), 'gi'), ' ') : q;
  if (isSensitive(checked)) return unknown('sensitive');

  const s = saved[norm(q)];
  if (s && s.value !== undefined && s.value !== null) {
    const sameKind = OPTION_KINDS.has(s.kind) === OPTION_KINDS.has(m.kind);
    if (sameKind && OPTION_KINDS.has(m.kind)) {
      const opt = (m.options || []).find(o => norm(o) === norm(s.value));
      if (opt) return result(opt, 'saved');
      return unknown('question'); // saved answer exists but isn't offered here: ask, never fall back to rules
    } else if (sameKind) return result(String(s.value), 'saved');
  }

  // Written-answer prompts are essays even if they mention a rule topic ("explain your willingness to relocate")
  // or a contact word ("tell us about your LinkedIn activity"), so this check runs first.
  // (A textarea alone isn't enough: Lever uses textareas for short answers like "earliest start date".)
  if (m.kind === 'text' && /\b(explain|describe|tell us|why)\b|\d+\s*words/i.test(q)) return unknown('essay');

  // Contact fields: the label minus a trailing "*" or "(optional)" must match a pattern exactly.
  const bare = q.trim().replace(/\s*\((optional|required)\)\s*$/i, '').replace(/\s*\*+\s*$/, '').replace(/\s*:$/, '').trim();
  if (m.kind === 'text') for (const [re, get] of TEXT_FIELDS) if (re.test(bare)) { const v = String(get(profile) || '').trim(); if (v) return result(v, 'profile'); }

  for (const [re, answer] of RULES) {
    if (!re.test(q)) continue;
    const a = answer(profile, m);
    if (a === undefined) continue;
    return a ? result(a, 'rule') : unknown('question');
  }

  if (m.kind === 'text' && (m.textarea || ESSAY.test(q))) return unknown('essay');
  return unknown('question');
}

function saveAnswer(saved, question, { kind, value, options }) {
  if (CHOICE_KINDS.has(kind)) { // typed answers are saved as written
    if (PLACEHOLDER.test(String(value || '').trim())) return saved; // a placeholder is not an answer
    if (Array.isArray(options)) options = options.filter(o => !PLACEHOLDER.test(String(o).trim()));
  }
  return { ...saved, [norm(question)]: { kind, value, question, options: options || null, learned: new Date().toISOString().slice(0, 10) } };
}

module.exports = { resolve, saveAnswer, isSensitive, norm };
