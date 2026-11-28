const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../../src/core/store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ak store '));

test('write then read round-trips', () => {
  const s = createStore(tmp());
  s.write('profile', { a: 1, nested: { b: 'x' } });
  assert.deepStrictEqual(s.read('profile', null), { a: 1, nested: { b: 'x' } });
});

test('missing file returns the fallback', () => {
  const s = createStore(tmp());
  assert.deepStrictEqual(s.read('jobs', { jobs: [] }), { jobs: [] });
});

test('write is atomic: no .tmp file is left behind', () => {
  const dir = tmp(); const s = createStore(dir);
  s.write('jobs', { jobs: [1] });
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['jobs.json']);
});

test('corrupt file returns fallback and is kept aside', () => {
  const dir = tmp(); const s = createStore(dir);
  fs.writeFileSync(path.join(dir, 'answers.json'), '{"broken": ');
  assert.deepStrictEqual(s.read('answers', {}), {});
  const names = fs.readdirSync(dir);
  assert.ok(names.some(n => n.startsWith('answers.corrupt-') && n.endsWith('.json')), names.join(','));
  assert.ok(!names.includes('answers.json'));
});

test('path(name) points inside the store folder', () => {
  const dir = tmp(); const s = createStore(dir);
  assert.strictEqual(s.path('profile'), path.join(dir, 'profile.json'));
});

test('creates the folder if missing', () => {
  const dir = path.join(tmp(), 'deeper', 'folder');
  createStore(dir).write('x', { y: 1 });
  assert.ok(fs.existsSync(path.join(dir, 'x.json')));
});
