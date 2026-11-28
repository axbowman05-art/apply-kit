// The user's profile: everything setup collects. Shape is documented in the plan ("Data shapes").

function defaultProfile() {
  return {
    version: 1,
    person: { firstName: '', lastName: '', email: '', personalEmail: '', phone: '', street: '', city: '', state: '', zip: '', linkedin: '' },
    education: [{ school: '', degree: '', major: '', major2: '', minor: '', gpa: '', startMonth: '', startYear: '', gradMonth: '', gradYear: '' }],
    work: [],
    skills: [],
    search: { fieldText: '', fieldPack: null, keywords: [], jobType: 'internship', term: 'Summer 2027', classStanding: '', gradYear: '' },
    location: { text: '', filter: { anywhere: true, remote: false, include: { states: [], cities: [] }, exclude: { states: [] } } },
    companies: { dream: [], avoid: [] },
    answers: {
      workAuthorized: null, needsSponsorship: null, citizenship: '', willingToRelocate: null, startDate: '', howHeard: '', over18: null,
      backgroundCheckOk: null, drugTestOk: null, driversLicense: null, felony: null, acceptStandardConsent: false,
    },
    eeo: { gender: 'decline', hispanic: 'decline', race: 'decline', veteran: 'decline', disability: 'decline' },
    files: { resume: '', transcript: '', references: '', coverLetters: [] },
    password: { mode: 'ask' },
    mode: { cleanWatchRuns: 0, background: false, offeredBackground: false }, // mode.notify: missing = on
  };
}

// Plain-English list of what's still missing before autofill can run.
function validateProfile(p) {
  const out = [];
  const e = (p.education && p.education[0]) || {};
  if (!p.person.firstName.trim() || !p.person.lastName.trim()) out.push('Add your first and last name');
  if (!p.person.email.trim()) out.push('Add your email');
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.person.email.trim())) out.push('Check your email address');
  if (!p.person.phone.trim()) out.push('Add your phone number');
  if (!p.files.resume) out.push('Upload your resume');
  if (!(e.school || '').trim()) out.push('Add your school');
  if (!(e.major || '').trim()) out.push('Add your major');
  if (!(e.gradYear || '').trim()) out.push('Add your graduation year');
  if (!p.search.fieldPack && !p.search.keywords.length) out.push('Tell us what field you want to work in');
  if (!p.search.classStanding) out.push('Pick your class standing');
  if (p.answers.workAuthorized === null) out.push('Answer whether you are authorized to work in the US');
  if (p.answers.needsSponsorship === null) out.push('Answer whether you will need visa sponsorship');
  return out;
}

const isSetupComplete = p => validateProfile(p).length === 0;

module.exports = { defaultProfile, validateProfile, isSetupComplete };
