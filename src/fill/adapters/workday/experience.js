const { safeClick, SubmitBlocked } = require('../../guard');
const { fillIfEmpty, sleep } = require('../common');
const { norm } = require('../../../core/norm');
const { pickDropdown, pickPrompt, typeDate, exact } = require('./helpers');

const headings = 'h2,h3,h4,[role="heading"]';
const visibleHeadings = 'h2:visible,h3:visible,h4:visible,[role="heading"]:visible';
const addButtons = 'button[data-automation-id="add-button"]';
const selectedItems = '[data-automation-id="selectedItem"]';
const fieldOf = input => input.locator('xpath=ancestor::*[starts-with(@data-automation-id,"formField")][1]');
// Workday rejects "linkedin.com/in/x" without "www." ("Invalid LinkedIn URL", GlobalFoundries 2026-11-27).
const linkedinUrl = u => {
  const m = String(u || '').trim().match(/^(?:https?:\/\/)?(?:[\w-]+\.)?linkedin\.com(\/(?:in|pub)\/[^?#\s]+?)\/?(?:[?#].*)?$/i);
  return m ? 'https://www.linkedin.com' + m[1] : String(u || '').trim();
};
// "Acme, Inc." and "Acme Inc" are the same employer.
const companyKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(the|inc|llc|corp|corporation|company|co|ltd)\b/g, ' ').replace(/\s+/g, ' ').trim();
const byId = (page, id) => page.locator('[id=' + JSON.stringify(id) + ']');
const prefixes = (page, kind) => page.locator('[id^="' + kind + '-"]:visible').evaluateAll(elements =>
  [...new Set(elements.map(e => e.id).filter(id => id.includes('--')).map(id => id.split('--')[0]))]);

// Click the Add button inside the section whose heading matches (Work Experience / Education).
// Returns false (and clicks nothing) when no such section exists on this tenant.
async function addAfter(page, name) {
  const heading = page.locator(visibleHeadings).filter({ hasText: name }).first();
  if (!(await heading.count())) return false;
  const index = await heading.evaluate((head, { addButtons, headings }) => {
    let section = head.parentElement;
    while (section && !section.querySelector(addButtons)) section = section.parentElement;
    if (!section) return -1;
    const following = el => head.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING;
    const button = [...section.querySelectorAll(addButtons)].find(b => b.offsetParent && following(b));
    if (!button) return -1;
    const interveningHeading = [...section.querySelectorAll(headings)].some(h =>
      h.offsetParent && following(h) && (h.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      /^(work experience|education|skills|certifications|languages|websites|resume)/i.test(h.innerText.trim()));
    return interveningHeading ? -1 : [...document.querySelectorAll(addButtons)].indexOf(button);
  }, { addButtons, headings });
  if (index < 0) return false;
  await safeClick(page.locator(addButtons).nth(index));
  await sleep(1500);
  return true;
}

async function entries(page, kind, name, wanted) {
  let ids = await prefixes(page, kind);
  for (let attempt = 0; ids.length < wanted && attempt < wanted; attempt++) {
    if (!(await addAfter(page, name))) break;
    ids = await prefixes(page, kind);
  }
  return ids;
}

async function dateIfEmpty(page, id, digits) {
  const input = byId(page, id);
  if (digits && await input.count() && !(await input.inputValue())) return typeDate(page, id, digits);
  return false;
}

const monthYear = (month, year) => month && year ? String(month).padStart(2, '0') + year : '';

// Names for the school. match: names that identify it (official name, the user's other names like
// "Penn State Behrend", and the campus part of "University - Campus" like "Behrend College").
// search: those plus the parent university, which is only a search term: as a match it would pick
// the main campus, a different school.
function schoolNames(education = {}) {
  const clean = list => [...new Set(list.map(x => x.trim()).filter(Boolean))]; // one-word names ("MIT") are fine
  const official = String(education.school || '').trim();
  const others = String(education.otherNames || '').split(/[,;\n]/);
  const pieces = official.split(/\s+[-–—]\s+|,\s*/).map(x => x.replace(/^the\s+/i, '').trim()).filter(Boolean);
  const campus = pieces.length > 1 ? pieces.slice(1) : [];
  const match = clean([official, ...others, ...campus]);
  return { match, search: clean([...match, ...pieces]), parent: campus.length ? pieces[0] : null, campus };
}

// A school option for any of these names: an exact name first; then, per name, the one option containing all
// its words. Two such options ("Penn State Behrend" in "... Behrend College" and "... Behrend Online") is
// ambiguous: ask the user rather than guess. Only when no option contains the name is a close score used.
// names: a list, or schoolNames() output (then the parent university is never picked, and a close-score
// pick must mention the campus). Two option rows with the same label are ambiguous too.
function schoolMatchAny(options, names) {
  const n0 = Array.isArray(names) ? { match: names, parent: null, campus: [] } : names;
  const words = value => norm(value).split(' ').filter(w => w.length > 1 && w !== 'the');
  const once = options.filter(o => options.filter(x => norm(x) === norm(o)).length === 1);
  const eligible = n0.parent ? once.filter(o => norm(o) !== norm(n0.parent)) : once;
  for (const n of n0.match) { const same = eligible.find(o => norm(o) === norm(n)); if (same) return same; }
  const campusWords = new Set(n0.campus.flatMap(words));
  const mentionsCampus = o => !campusWords.size || words(o).some(w => campusWords.has(w));
  for (const n of n0.match) {
    const want = words(n);
    if (want.length < 2) continue;
    const hits = eligible.filter(o => { const have = new Set(words(o)); return want.every(w => have.has(w)); });
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) continue;
    const close = schoolMatch(eligible.filter(mentionsCampus), n);
    if (close) return close;
  }
  return null;
}

function schoolMatch(options, school) {
  const target = norm(school);
  if (!target) return null;
  const same = options.find(o => norm(o) === target);
  if (same) return same;
  const words = value => new Set(norm(value).split(' ').filter(w => w.length > 1));
  const wanted = words(school);
  if (wanted.size < 2) return null;
  const scores = [...new Set(options)].map(option => {
    const candidate = words(option);
    const overlap = [...candidate].filter(w => wanted.has(w)).length;
    return { option, score: overlap / new Set([...wanted, ...candidate]).size };
  }).sort((a, b) => b.score - a.score);
  if (scores[0]?.score >= 0.75 && (!scores[1] || scores[0].score - scores[1].score >= 0.2)) return scores[0].option;
  return null;
}

async function fillWork(page, prefix, work) {
  const input = key => byId(page, prefix + '--' + key);
  for (const [key, value] of Object.entries({
    jobTitle: work.title, companyName: work.company, location: [work.city, work.state].filter(Boolean).join(' '),
    roleDescription: work.bullets?.join('\n'),
  })) {
    const field = input(key);
    if (value && await field.count()) await field.fill(value);
  }
  const current = input('currentlyWorkHere');
  if (await current.count()) {
    if (work.current) await current.check({ force: true });
    else await current.uncheck({ force: true });
  }
  await dateIfEmpty(page, prefix + '--startDate-dateSectionMonth-input', monthYear(work.startMonth, work.startYear));
  if (!work.current) await dateIfEmpty(page, prefix + '--endDate-dateSectionMonth-input', monthYear(work.endMonth, work.endYear));
}

async function fillEducation(page, c, prefix, education) {
  const input = key => byId(page, prefix + '--' + key);
  const school = await input('school').count() ? input('school') : input('schoolName');
  if (await school.count()) {
    if (await school.getAttribute('placeholder') === 'Search') {
      if (!(await fieldOf(school).locator(selectedItems).count())) {
        // A broad search can lazy-load only the first campuses, so try specific names first
        // (Workday lists "Penn State Erie, The Behrend College", not the official name, live 2026-11-25).
        const names = schoolNames(education);
        const match = options => schoolMatchAny(options, names);
        let picked = null;
        for (const query of names.search) { picked = await pickPrompt(page, school, query, match); if (picked) break; }
        if (picked) c.filled.push('School');
        else c.need({ kind: 'manual', question: 'School', options: null, detail: "Pick your school in Workday's School search on the page (we couldn't match it). Tip: add the name Workday uses under 'Other names for your school' in Setup." });
      }
    } else if (await fillIfEmpty(school, education.school)) c.filled.push('School');
  }

  const degree = input('degree');
  if (education.degree && await degree.count()) {
    const current = (await degree.innerText()).trim();
    const bachelor = /^(?:bachelor|b\.?[as]\.?(?:c)?(?:\b|$)|ba\/bs)/i;
    // The resume parser can pick a wrong degree (NYP set "BSL", 2026-10-18).
    // Prefer exact BS first when appropriate (NYP and GlobalFoundries list broader options first).
    // SJI offers BA/BS (2026-10-18).
    const isBachelor = /^bachelor/i.test(education.degree);
    const expected = exact(education.degree);
    if (!current || /^select one$/i.test(current) || (isBachelor && !bachelor.test(current))) {
      const field = fieldOf(degree);
      const science = /^bachelor of science/i.test(education.degree);
      const direct = science ? /^(B\.?S\.?(\s*-\s*Bachelor of Science)?|Bachelor of Science)$/i : expected;
      const picked = await pickDropdown(page, field, direct) || (isBachelor && await pickDropdown(page, field, bachelor));
      if (picked) c.filled.push('Degree');
    }
  }

  const major = input('fieldOfStudy');
  if (education.major && await major.count() && !(await fieldOf(major).locator(selectedItems).count())) {
    // Life Fitness uses the " - General" suffix for some fields of study.
    if (await major.getAttribute('placeholder') === 'Search') {
      // A multi-select: the second major (optional in Setup) is added after the first.
      const names = [education.major, education.major2].map(x => String(x || '').trim()).filter(Boolean);
      const pickMajor = name => pickPrompt(page, major, name, new RegExp(exact(name).source.slice(0, -1) + '(\\s*-\\s*General)?$', 'i'));
      const chips = fieldOf(major).locator(selectedItems);
      if (await pickMajor(names[0])) {
        c.filled.push('Field of study');
        if (names[1] && await pickMajor(names[1])) {
          // A single-select field replaces the first major: put the first one back.
          if (await chips.count() < 2) {
            await pickMajor(names[0]);
            const now = (await chips.allInnerTexts()).join(' ');
            if (!new RegExp(exact(names[0]).source.slice(1, -1), 'i').test(now)) {
              c.filled.splice(c.filled.indexOf('Field of study'), 1);
              c.need({ kind: 'manual', question: 'Field of study', detail: 'Set "Field of study" to ' + names[0] + ' on this page yourself, then press Keep going.' });
            }
          } else c.filled.push('Second field of study');
        }
      }
    } else if (await fillIfEmpty(major, String(education.major).trim())) c.filled.push('Field of study');
  }
  if (String(education.gpa ?? '').trim() && await fillIfEmpty(input('gradeAverage'), education.gpa)) c.filled.push('GPA');
  await dateIfEmpty(page, prefix + '--firstYearAttended-dateSectionYear-input', education.startYear);
  await dateIfEmpty(page, prefix + '--lastYearAttended-dateSectionYear-input', education.gradYear);
}

async function myExperience(page, c, ctx, job) {
  const work = ctx.profile.work.slice(0, 5);
  const workHeading = /^work experience/i;
  const workIds = await entries(page, 'workExperience', workHeading, work.length);
  // Adapts to the tenant: some applications omit Work Experience entirely (the resume covers it).
  if (workIds.length || await page.locator(visibleHeadings).filter({ hasText: workHeading }).count()) {
    if (workIds.length < work.length) {
      c.need({ kind: 'portal_error', detail: 'Open My Experience and add the missing work entries.' });
      return;
    }
    // Each profile job goes into the entry that already has its company, else an empty entry, else a new one.
    // Never into an entry holding a different company: Workday pre-fills entries from the resume and can
    // reorder them between runs, and filling by position wrote one job into two entries with another job's
    // dates (GlobalFoundries live run 2026-11-27).
    // Rows are tracked by their Workday id (stable even when Add inserts a row elsewhere).
    const read = async (id, key) => ((await byId(page, id + '--' + key).inputValue().catch(() => '')) || '').trim();
    const rowsNow = async ids => { const r = []; for (const id of ids) r.push({ id, company: companyKey(await read(id, 'companyName')), title: (await read(id, 'jobTitle')).toLowerCase() }); return r; };
    let rows = await rowsNow(workIds);
    const claimed = new Set();
    const free = r => !claimed.has(r.id);
    for (const item of work) {
      const company = companyKey(item.company), title = String(item.title || '').trim().toLowerCase();
      // Same company: the row with the same title, else one with no title yet. Two roles at one employer
      // with different titles are never swapped.
      let row = rows.find(r => free(r) && company && r.company === company && r.title === title)
        || rows.find(r => free(r) && company && r.company === company && !r.title)
        || rows.find(r => free(r) && !r.company);
      if (!row && await addAfter(page, workHeading)) {
        const before = new Set(rows.map(r => r.id));
        rows = await rowsNow(await prefixes(page, 'workExperience'));
        row = rows.find(r => free(r) && !before.has(r.id) && !r.company) || rows.find(r => free(r) && !r.company);
      }
      if (!row) { c.need({ kind: 'portal_error', detail: `Open My Experience and add your ${item.company} job.` }); continue; }
      claimed.add(row.id);
      await fillWork(page, row.id, item);
      c.filled.push(item.title);
    }
  }

  const education = ctx.profile.education[0];
  if (education && (education.school || education.degree || education.major || education.gradYear)) {
    const [id] = await entries(page, 'education', /^education/i, 1);
    if (!id) {
      c.need({ kind: 'portal_error', detail: 'Open My Experience and add your education entry.' });
      return;
    }
    await fillEducation(page, c, id, education);
  }

  const skills = page.locator('input[id$="--skills"]:visible, [data-automation-id="formField-skills"] input:visible').first();
  if (await skills.count()) {
    const have = new Set((await fieldOf(skills).locator(selectedItems).allInnerTexts()).map(s =>
      s.replace(/\s*\(suggested\)\s*$/i, '').trim().toLowerCase())); // Mosaic tags parser picks "Accounting (Suggested)"
    for (const skill of ctx.profile.skills) {
      if (have.has(skill.toLowerCase())) continue;
      try {
        const picked = await pickPrompt(page, skills, skill, exact(skill));
        if (picked) {
          have.add(skill.toLowerCase());
          c.filled.push(picked);
        }
      } catch (err) {
        if (err instanceof SubmitBlocked) throw err;
        ctx.log?.('Workday skill error: ' + err.message.split('\n')[0]);
      }
    }
  }

  const linkedin = page.locator('[id$="linkedInAccount"]:visible').first();
  if (ctx.profile.person.linkedin && await linkedin.count()) {
    await linkedin.fill(linkedinUrl(ctx.profile.person.linkedin));
    c.filled.push('LinkedIn');
  }
  // No cover letter: a letter is written for one company (a KPMG letter went to Northrop, 2026-11-25).
}

module.exports = { schoolNames, schoolMatchAny, myExperience, linkedinUrl };
