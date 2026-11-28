const test = require('node:test');
const assert = require('node:assert');
const { resolve, saveAnswer, isSensitive } = require('../../src/core/answers');
const { norm } = require('../../src/core/norm');
const { sampleProfile } = require('../helpers/sample-profile');

const P = sampleProfile(); // gpa 3.62, authorized, no sponsorship, felony null, worked at Wegmans
const YN = ['Yes', 'No'];
const dd = (options, extra = {}) => ({ kind: 'dropdown', options, required: true, ...extra });
const txt = (extra = {}) => ({ kind: 'text', options: null, required: true, ...extra });

test('norm lowercases, strips * and punctuation except /, collapses spaces', () => {
  assert.strictEqual(norm('  Are you a U.S. Citizen?* '), 'are you a us citizen');
  assert.strictEqual(norm('Male/Female  (optional)'), 'male/female optional');
});

test('work authorization -> Yes', () => {
  assert.deepStrictEqual(resolve('Are you legally authorized to work in the US?*', dd(YN), P, {}), { answer: 'Yes', source: 'rule', need: null });
});

test('sponsorship -> No', () => {
  const r = resolve('Will you now or in the future require sponsorship for employment visa status?', dd(YN), P, {});
  assert.strictEqual(r.answer, 'No');
});

test('yes/no picks the full option text', () => {
  const r = resolve('Are you legally authorized to work in the United States?', dd(['Yes, I am authorized', 'No, I am not']), P, {});
  assert.strictEqual(r.answer, 'Yes, I am authorized');
});

test('GPA range dropdown picks the range containing the GPA', () => {
  assert.strictEqual(resolve('What is your current GPA?', dd(['3.0-3.49', '3.5-3.99', '4.0']), P, {}).answer, '3.5-3.99');
});

test('GPA single values never round up', () => {
  const p = sampleProfile(); p.education[0].gpa = '3.67'; // would round to 3.7
  assert.strictEqual(resolve('Cumulative GPA', dd(['3.5', '3.6', '3.7']), p, {}).answer, '3.6');
});

test('GPA text gets the exact GPA', () => {
  assert.strictEqual(resolve('GPA', txt(), P, {}).answer, '3.62');
});

test('blank GPA becomes a question Need, never a guess', () => {
  const p = sampleProfile(); p.education[0].gpa = '';
  const r = resolve('What is your current GPA?', dd(['3.0-3.49', '3.5-3.99']), p, {});
  assert.strictEqual(r.answer, null);
  assert.strictEqual(r.need.kind, 'question');
  assert.deepStrictEqual(r.need.options, ['3.0-3.49', '3.5-3.99']);
});

test('felony: null asks, false answers No', () => {
  assert.strictEqual(resolve('Have you ever been convicted of a felony?', dd(YN), P, {}).need.kind, 'question');
  const p = sampleProfile(); p.answers.felony = false;
  assert.strictEqual(resolve('Have you ever been convicted of a felony?', dd(YN), p, {}).answer, 'No');
});

test('previous employment comes from work history', () => {
  assert.strictEqual(resolve('Have you previously worked for Wegmans?', dd(YN, { company: 'Wegmans' }), P, {}).need.kind, 'question');
  assert.strictEqual(resolve('Have you previously worked for Boeing?', dd(YN, { company: 'Boeing' }), P, {}).answer, 'No');
  assert.strictEqual(resolve('Have you ever been employed by The Boeing Company or its subsidiaries?', dd(YN, { company: 'The Boeing Company' }), P, {}).answer, 'No');
});

test('saved dropdown answer is reused when the option exists', () => {
  const saved = { 'are you a us citizen': { kind: 'dropdown', value: 'Yes', question: 'Are you a U.S. citizen?' } };
  assert.deepStrictEqual(resolve('Are you a U.S. citizen?', dd(YN), P, saved), { answer: 'Yes', source: 'saved', need: null });
});

test('saved dropdown answer is NOT reused against different options', () => {
  const saved = { 'are you a us citizen': { kind: 'dropdown', value: 'Yes', question: 'Are you a U.S. citizen?' } };
  const r = resolve('Are you a U.S. citizen?', dd(['U.S. Citizen', 'Permanent Resident']), P, saved);
  assert.strictEqual(r.answer, null);
  assert.strictEqual(r.need.kind, 'question');
});

test('saved answer is NOT reused under different question text', () => {
  const saved = { 'are you a us citizen': { kind: 'text', value: 'Yes', question: 'Are you a U.S. citizen?' } };
  const r = resolve('Are you a U.S. citizen or national?', txt(), P, saved);
  assert.strictEqual(r.source, null);
  assert.strictEqual(r.need.kind, 'question');
});

test('saved answer is NOT reused for a different kind of field', () => {
  const saved = { 'preferred start date': { kind: 'text', value: 'May 2027', question: 'Preferred start date' } };
  assert.strictEqual(resolve('Preferred start date', dd(['May 2027', 'June 2027']), P, saved).source !== 'saved', true);
});

test('saved answers win over rules (the user corrected us)', () => {
  const saved = { [norm('Are you willing to relocate?')]: { kind: 'dropdown', value: 'No', question: 'Are you willing to relocate?' } };
  assert.strictEqual(resolve('Are you willing to relocate?', dd(YN), P, saved).answer, 'No');
});

test('sensitive fields are never answered', () => {
  for (const q of ['Social Security Number', 'SSN (last 4)', 'Bank routing number', 'Credit card number']) {
    const r = resolve(q, txt(), P, { [norm(q)]: { kind: 'text', value: '123' } });
    assert.strictEqual(r.answer, null, q);
    assert.strictEqual(r.need.kind, 'sensitive', q);
  }
  assert.ok(isSensitive('Your SSN'));
  assert.ok(!isSensitive('Are you able to pass a background check?'));
});

test('essays become essay Needs', () => {
  assert.strictEqual(resolve('Why do you want to work at Boeing?', txt({ textarea: true }), P, {}).need.kind, 'essay');
  assert.strictEqual(resolve('Describe a project you are proud of (250 words)', txt(), P, {}).need.kind, 'essay');
  assert.strictEqual(resolve('Cover Letter', txt(), P, {}).need.kind, 'essay');
});

test('EEO decline picks the decline option', () => {
  assert.strictEqual(resolve('Gender', dd(['Male', 'Female', 'I do not wish to answer']), P, {}).answer, 'I do not wish to answer');
  assert.strictEqual(resolve('Race/Ethnicity', dd(['White', 'Asian', 'Decline to self-identify']), P, {}).answer, 'Decline to self-identify');
});

test('EEO explicit answer is matched against options', () => {
  assert.strictEqual(resolve('Veteran Status', dd(['I am a protected veteran', 'I am not a protected veteran', 'I prefer not to answer']), P, {}).answer, 'I am not a protected veteran');
});

test('how-heard tiers: Handshake before job board before Indeed', () => {
  assert.strictEqual(resolve('How did you hear about this position?', dd(['Indeed', 'Job Board', 'Handshake']), P, {}).answer, 'Handshake');
  assert.strictEqual(resolve('How did you hear about us?', dd(['Indeed', 'Job Board', 'Referral']), P, {}).answer, 'Job Board');
});

test('how-heard uses the user setup answer first', () => {
  const p = sampleProfile(); p.answers.howHeard = 'LinkedIn';
  assert.strictEqual(resolve('How did you hear about us?', dd(['Handshake', 'LinkedIn']), p, {}).answer, 'LinkedIn');
});

test('class standing, graduation date, highest education', () => {
  assert.strictEqual(resolve('What is your current class standing?', dd(['Freshman', 'Sophomore', 'Junior', 'Senior']), P, {}).answer, 'Junior');
  assert.strictEqual(resolve('Expected graduation date', dd(['December 2027', 'May 2028', 'December 2028']), P, {}).answer, 'May 2028');
  assert.strictEqual(resolve('Anticipated graduation year', dd(['2027', '2028', '2029']), P, {}).answer, '2028');
  assert.strictEqual(resolve('What is the highest level of education you have completed?', dd(['High School', 'Some College', "Bachelor's Degree"]), P, {}).answer, 'Some College');
});

test('contact text fields come from the profile', () => {
  assert.strictEqual(resolve('LinkedIn Profile', txt({ required: false }), P, {}).answer, 'https://linkedin.com/in/jordan-rivera');
  assert.strictEqual(resolve('Phone', txt(), P, {}).answer, '8145550123');
  assert.strictEqual(resolve('Email Address', txt(), P, {}).answer, 'jordan.rivera@example.edu');
  assert.strictEqual(resolve('First Name', txt(), P, {}).answer, 'Jordan');
});

test('start date text uses the setup start date', () => {
  assert.strictEqual(resolve('When are you available to start?', txt(), P, {}).answer, '05/17/2027');
});

test('optional unknown questions are left blank without a Need', () => {
  assert.deepStrictEqual(resolve('Favorite color', txt({ required: false }), P, {}), { answer: null, source: null, need: null });
});

test('required unknown question becomes a Need with its options', () => {
  const r = resolve('Which shift do you prefer?', dd(['Day', 'Night']), P, {});
  assert.deepStrictEqual(r.need, { kind: 'question', question: 'Which shift do you prefer?', options: ['Day', 'Night'], detail: 'We don\'t know your answer to this question yet.' });
});

test('yes/no rule with no yes/no option becomes a Need', () => {
  const r = resolve('Are you authorized to work in the US?', dd(['U.S. Citizen', 'Green Card Holder', 'Visa']), P, {});
  assert.strictEqual(r.need.kind, 'question');
});

test('saveAnswer stores by normalized question with today\'s date', () => {
  const s = saveAnswer({}, 'Which shift do you prefer?*', { kind: 'dropdown', value: 'Day', options: ['Day', 'Night'] });
  const a = s['which shift do you prefer'];
  assert.strictEqual(a.value, 'Day');
  assert.strictEqual(a.question, 'Which shift do you prefer?*');
  assert.deepStrictEqual(a.options, ['Day', 'Night']);
  assert.match(a.learned, /^\d{4}-\d{2}-\d{2}$/);
  assert.strictEqual(resolve('Which shift do you prefer?', dd(['Day', 'Night']), P, s).answer, 'Day');
});

test('"currently employed?" without naming this company is not answered from work history', () => {
  assert.strictEqual(resolve('Are you currently employed?', dd(YN, { company: 'Boeing' }), P, {}).need.kind, 'question');
  assert.strictEqual(resolve('Have you ever completed an internship?', dd(YN, { company: 'Boeing' }), P, {}).need.kind, 'question');
  assert.strictEqual(resolve('Have you ever worked for us before?', dd(YN, { company: 'Boeing' }), P, {}).answer, 'No');
});

// ---- Codex phase-1 review fixes ----
test('compound "authorized without sponsorship" needs both facts', () => {
  assert.strictEqual(resolve('Are you authorized to work in the United States without sponsorship?', dd(YN), P, {}).answer, 'Yes');
  const p = sampleProfile(); p.answers.needsSponsorship = true;
  assert.strictEqual(resolve('Are you authorized to work in the United States without sponsorship?', dd(YN), p, {}).answer, 'No');
  const q = sampleProfile(); q.answers.needsSponsorship = null;
  assert.strictEqual(resolve('Are you legally authorized to work in the US without the need for sponsorship?', dd(YN), q, {}).need.kind, 'question');
});

test('willing to take a background check is not the same as being able to pass one', () => {
  assert.strictEqual(resolve('Are you willing to undergo a background check?', dd(YN), P, {}).answer, 'Yes');
  assert.strictEqual(resolve('Can you pass a background check?', dd(YN), P, {}).need.kind, 'question');
  assert.strictEqual(resolve('Would you be able to pass a pre-employment drug screen?', dd(YN), P, {}).need.kind, 'question');
});

test('narrative textareas are essays even when they mention a rule topic', () => {
  assert.strictEqual(resolve('Please explain your willingness to relocate', txt({ textarea: true }), P, {}).need.kind, 'essay');
});

test('GPA options with upper-bound wording', () => {
  assert.strictEqual(resolve('GPA', dd(['3.5 or lower', 'Above 3.5']), P, {}).answer, 'Above 3.5');
  const p = sampleProfile(); p.education[0].gpa = '3.2';
  assert.strictEqual(resolve('GPA', dd(['3.5 or lower', 'Above 3.5']), p, {}).answer, '3.5 or lower');
  assert.strictEqual(resolve('GPA', dd(['Below 3.0', '3.0 or higher']), p, {}).answer, '3.0 or higher');
});

test('a configured how-heard answer is never replaced by a different source', () => {
  const p = sampleProfile(); p.answers.howHeard = 'Employee referral';
  const r = resolve('How did you hear about us?', dd(['Handshake', 'Job Board']), p, {});
  assert.strictEqual(r.answer, null);
  assert.strictEqual(r.need.kind, 'question');
});

test('optional essays are left blank, not flagged', () => {
  assert.deepStrictEqual(resolve("Anything else you'd like to share?", txt({ required: false, textarea: true }), P, {}), { answer: null, source: null, need: null });
});

test('attestation statements follow the standard-consent setup answer', () => {
  const q = 'I confirm that the information I have shared in this application and resume is accurate and current. I understand that the organization may verify this information and conduct a background check as part of the hiring process.*';
  assert.strictEqual(resolve(q, dd(['I confirm', 'I do not confirm']), P, {}).answer, 'I confirm');
  const p = sampleProfile(); p.answers.acceptStandardConsent = false;
  assert.strictEqual(resolve(q, dd(['I confirm', 'I do not confirm']), p, {}).need.kind, 'question');
});

test('proof of employment eligibility follows work authorization', () => {
  assert.strictEqual(resolve('Can you provide proof of employment eligibility upon hire?*', dd(YN), P, {}).answer, 'Yes');
});

test('master/doctorate questions never get the undergrad answer', () => {
  const opts = ['Not Applicable', '3.0-3.49', '3.5-3.99'];
  assert.strictEqual(resolve('Masters GPA: Please convert your GPA to a 4.0 scale. Select "Not Applicable" if you do not have a Masters GPA*', dd(opts), P, {}).answer, 'Not Applicable');
  assert.strictEqual(resolve("Select your anticipated master's degree graduation date*", dd(['Not Applicable', '05/2028']), P, {}).answer, 'Not Applicable');
  assert.strictEqual(resolve('Doctorate GPA*', dd(['3.5-3.99', '4.0']), P, {}).need.kind, 'question');
  assert.strictEqual(resolve('Undergrad GPA: Please convert your GPA to a 4.0 scale. *', dd(opts), P, {}).answer, '3.5-3.99');
});

test('graduation dates offered as MM/YYYY', () => {
  assert.strictEqual(resolve("Select your anticipated bachelor's degree graduation date*", dd(['04/2028', '05/2028', '06/2028']), P, {}).answer, '05/2028');
});

test('"when are you able to join" uses the start date', () => {
  assert.strictEqual(resolve('When are you able to join Astranis as an intern? (12 week minimum)*', txt(), P, {}).answer, '05/17/2027');
});

test('"Other: ..." follow-up boxes are not filled with a guessed source', () => {
  assert.strictEqual(resolve('Other: How did you hear about this opportunity?', txt({ required: false }), P, {}).answer, null);
  assert.strictEqual(resolve('How did you hear about us?', txt({ required: false }), P, {}).answer, null);
  const p = sampleProfile(); p.answers.howHeard = 'Career fair';
  assert.strictEqual(resolve('How did you hear about us?', txt(), p, {}).answer, 'Career fair');
});

test('graduation text asking for the month name gets "May 2028"', () => {
  assert.strictEqual(resolve('When are you graduating? Please list the full month and year (e.g. December 2025).', txt(), P, {}).answer, 'May 2028');
  assert.strictEqual(resolve('Graduation date', txt(), P, {}).answer, '05/2028');
});

test('a short-answer textarea is still answered from the profile', () => {
  assert.strictEqual(resolve('What is the earliest start date for the internship that would work for you? *', txt({ textarea: true }), P, {}).answer, '05/17/2027');
  assert.strictEqual(resolve('Tell us about a project you led', txt({ textarea: true }), P, {}).need.kind, 'essay');
  assert.strictEqual(resolve('Are you able to commute to our office?', txt({ textarea: true }), P, {}).need.kind, 'essay');
});

// ---- final review ----
test('a saved answer that is not among the new options asks the user instead of falling back to rules', () => {
  const saved = { [norm('Are you legally authorized to work in the US?')]: { kind: 'dropdown', value: 'Yes, without restriction', question: 'x' } };
  const r = resolve('Are you legally authorized to work in the US?', dd(YN), P, saved);
  assert.strictEqual(r.answer, null);
  assert.strictEqual(r.need.kind, 'question');
});
