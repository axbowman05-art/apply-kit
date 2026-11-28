const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { parseResume } = require('../../src/core/resume-parse');

const FX = path.join(__dirname, '..', 'fixtures', 'resumes');
const lines = f => fs.readFileSync(path.join(FX, f), 'utf8').split(/\r?\n/).filter(Boolean);

test('ME sample: contact, education, work, skills', () => {
  const r = parseResume(lines('me-sample.txt'));
  assert.deepStrictEqual(r.person, { firstName: 'Jordan', lastName: 'Rivera', email: 'jordan.rivera@example.edu', phone: '8145550123', street: '', city: 'Erie', state: 'PA', zip: '', linkedin: 'https://linkedin.com/in/jordan-rivera' });
  const e = r.education[0];
  assert.strictEqual(e.school, 'Pennsylvania State University, The Behrend College');
  assert.strictEqual(e.degree, 'Bachelor of Science');
  assert.strictEqual(e.major, 'Mechanical Engineering');
  assert.strictEqual(e.minor, 'Mathematics');
  assert.strictEqual(e.gpa, '3.42');
  assert.strictEqual(e.gradMonth, '05');
  assert.strictEqual(e.gradYear, '2028');
  assert.strictEqual(r.work.length, 2);
  assert.deepStrictEqual(r.work[0], { title: 'Manufacturing Engineering Intern', company: 'Lord Corporation', city: 'Erie', state: 'PA', startMonth: '06', startYear: '2025', endMonth: '08', endYear: '2025', current: false,
    bullets: ['Designed a fixture in SolidWorks that cut setup time by 20%', 'Ran time studies on two assembly lines'] });
  assert.strictEqual(r.work[1].current, true);
  assert.strictEqual(r.work[1].endYear, '');
  assert.strictEqual(r.work[1].company, 'Panera Bread');
  assert.deepStrictEqual(r.skills, ['SolidWorks', 'MATLAB', 'AutoCAD', 'GD&T', '3D Printing', 'Microsoft Excel']);
});

test('a resume with no GPA leaves gpa blank', () => {
  const r = parseResume(lines('me-sample.txt').filter(l => !/GPA/.test(l)));
  assert.strictEqual(r.education[0].gpa, '');
});

test('two-column jumble never throws and never guesses', () => {
  const r = parseResume(lines('two-column.txt'));
  assert.strictEqual(r.person.email, 'jordan.rivera@example.edu');
  assert.strictEqual(r.person.firstName, 'Jordan');
  const expected = { school: 'Pennsylvania State University, The Behrend College', degree: 'Bachelor of Science', major: 'Mechanical Engineering', minor: '', gpa: '3.42', startMonth: '', startYear: '', gradMonth: '05', gradYear: '2028' };
  for (const [k, v] of Object.entries(r.education[0])) assert.ok(v === '' || v === expected[k], `${k}: got "${v}"`);
});

test('empty input gives an empty draft', () => {
  const r = parseResume([]);
  assert.strictEqual(r.person.firstName, '');
  assert.deepStrictEqual(r.work, []);
  assert.strictEqual(r.education[0].school, '');
});

// A real resume with a company-line-then-title-line layout. It stays private (test/fixtures/resumes/private/
// is gitignored); its expected values live next to it in owner.expected.json.
const OWNER = path.join(FX, 'private', 'owner.expected.json');
test('private resume fixture: company-line-then-title-line layout', { skip: !fs.existsSync(OWNER) }, () => {
  const exp = JSON.parse(fs.readFileSync(OWNER, 'utf8'));
  const r = parseResume(lines('private/' + exp.file));
  const get = k => k.split('.').reduce((o, part) => (o == null ? o : o[part]), r);
  for (const [k, v] of Object.entries(exp.equal)) assert.strictEqual(get(k), v, k);
  for (const [k, v] of Object.entries(exp.match)) assert.match(get(k), new RegExp(v), k);
  for (const s of exp.skillsInclude) assert.ok(r.skills.includes(s), s);
  assert.ok(!r.skills.some(s => new RegExp(exp.skillsExclude).test(s)));
});

test('degree major does not run onto the next line', () => {
  const r = parseResume(['Jane Doe', 'jane@x.edu', 'EDUCATION', 'State University', 'Bachelor of Science', 'Expected May 2027']);
  assert.strictEqual(r.education[0].major, '');
  assert.strictEqual(r.education[0].degree, 'Bachelor of Science');
  assert.strictEqual(r.education[0].gradYear, '2027');
});

test('a date-only line does not turn the line above into an employer', () => {
  const r = parseResume(['Jane Doe', 'jane@x.edu', 'EXPERIENCE', 'Mechanical Engineering Intern', 'May 2025 – August 2025', '• Built things']);
  assert.strictEqual(r.work.length, 1);
  assert.strictEqual(r.work[0].company, '');
  assert.strictEqual(r.work[0].startYear, '2025');
});

test('a three-decimal GPA is kept whole, not truncated', () => {
  const r = parseResume(['Jane Doe', 'jane@x.edu', 'EDUCATION', 'State University', 'GPA: 3.875/4.0']);
  assert.strictEqual(r.education[0].gpa, '3.875');
});
