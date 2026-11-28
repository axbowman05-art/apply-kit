const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pdfToLines } = require('../../src/core/resume-parse');

test('pdfToLines reads a resume PDF into ordered lines', async () => {
  const lines = await pdfToLines(path.join(__dirname, '..', 'fixtures', 'resumes', 'sample.pdf'));
  assert.ok(lines.length >= 10, `got ${lines.length} lines`);
  assert.strictEqual(lines[0], 'JORDAN RIVERA');
  assert.ok(lines.some(l => /GPA: 3\.42/.test(l)));
  assert.ok(lines.findIndex(l => l === 'EDUCATION') < lines.findIndex(l => l === 'EXPERIENCE'));
});

test('pdfToLines works with a path containing spaces', async () => {
  const fs = require('fs'); const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ak resume '));
  const p = path.join(dir, 'My Resume.pdf');
  fs.copyFileSync(path.join(__dirname, '..', 'fixtures', 'resumes', 'sample.pdf'), p);
  assert.strictEqual((await pdfToLines(p))[0], 'JORDAN RIVERA');
});
