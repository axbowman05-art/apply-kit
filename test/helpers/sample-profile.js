// A filled-in profile for tests (a made-up mechanical engineering student).
const { defaultProfile } = require('../../src/core/profile');

function sampleProfile() {
  const p = defaultProfile();
  p.person = { firstName: 'Jordan', lastName: 'Rivera', email: 'jordan.rivera@example.edu', phone: '8145550123', street: '12 College Ave', city: 'Erie', state: 'PA', zip: '16563', linkedin: 'https://linkedin.com/in/jordan-rivera' };
  p.education = [{ school: 'Pennsylvania State University', degree: 'Bachelor of Science', major: 'Mechanical Engineering', minor: '', gpa: '3.62', startMonth: '08', startYear: '2024', gradMonth: '05', gradYear: '2028' }];
  p.work = [
    { title: 'Cashier', company: 'Wegmans', city: 'Erie', state: 'PA', startMonth: '06', startYear: '2023', endMonth: '08', endYear: '2024', current: false, bullets: ['Helped customers'] },
  ];
  p.skills = ['SolidWorks', 'MATLAB'];
  p.search = { fieldText: 'Mechanical Engineering', fieldPack: 'mechanical-engineering', keywords: [], jobType: 'internship', term: 'Summer 2027', classStanding: 'junior', gradYear: '2028' };
  p.answers = { workAuthorized: true, needsSponsorship: false, willingToRelocate: true, startDate: '2027-05-17', howHeard: '', over18: true, backgroundCheckOk: true, drugTestOk: true, driversLicense: true, felony: null, acceptStandardConsent: true };
  p.eeo = { gender: 'decline', hispanic: 'decline', race: 'decline', veteran: 'I am not a protected veteran', disability: 'decline' };
  p.files = { resume: 'resume.pdf', transcript: '', references: '', coverLetters: [] };
  return p;
}

module.exports = { sampleProfile };
