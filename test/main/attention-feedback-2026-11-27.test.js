// Pings when an application needs the person or is ready, and the Feedback tab's GitHub/email links (2026-11-27).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAttention } = require('../../src/main/attention');
const { createApi, CHANNELS } = require('../../src/main/ipc');
const { createStore } = require('../../src/core/store');
const { sampleProfile } = require('../helpers/sample-profile');

const wait = ms => new Promise(r => setTimeout(r, ms));
const rig = (over = {}) => {
  const out = { flashes: 0, notes: [] };
  const a = createAttention({ delayMs: 20, isFocused: () => false, flash: () => out.flashes++, notify: n => out.notes.push(n), ...over });
  return { a, out };
};

test('one ping when a job starts needing you, with what it needs', async () => {
  const { a, out } = rig();
  a.onJob({ id: '1', company: 'Zoox', status: 'filling' });
  a.onJob({ id: '1', company: 'Zoox', status: 'needs_you', needs: [{ kind: 'login', detail: 'Sign in on this site.' }] });
  a.onJob({ id: '1', company: 'Zoox', status: 'needs_you', needs: [] }); // same state again: no second ping
  await wait(60);
  assert.strictEqual(out.flashes, 1);
  assert.deepStrictEqual(out.notes.map(n => [n.title, n.body, n.status]), [['Zoox needs you', 'Sign in on this site.', 'needs_you']]);
});

test('changes close together become one ping that counts them', async () => {
  const { a, out } = rig();
  a.onJob({ id: '1', company: 'Zoox', status: 'ready' });
  a.onJob({ id: '2', company: 'Neuralink', status: 'needs_you' });
  a.onJob({ id: '3', company: 'Reach Labs', status: 'ready' });
  await wait(60);
  assert.strictEqual(out.notes.length, 1);
  assert.strictEqual(out.notes[0].title, '1 need you, 2 ready to submit');
  assert.strictEqual(out.notes[0].body, 'Zoox, Neuralink, Reach Labs');
});

test('no ping while Apply Kit is in front, when turned off, or for other statuses', async () => {
  for (const over of [{ isFocused: () => true }, { enabled: () => false }]) {
    const { a, out } = rig(over);
    a.onJob({ id: '1', company: 'Zoox', status: 'ready' });
    await wait(60);
    assert.strictEqual(out.notes.length + out.flashes, 0);
  }
  const { a, out } = rig();
  a.onJob({ id: '1', company: 'Zoox', status: 'filling' });
  a.onJob({ id: '1', company: 'Zoox', status: 'applied' });
  await wait(60);
  assert.strictEqual(out.notes.length, 0);
});

const api = feedback => {
  const opened = [];
  const store = createStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ak fb ')));
  store.write('profile', sampleProfile());
  const engine = { openTabs: () => [] };
  return { opened, store, api: createApi({ store, engine, feedback, platform: 'Windows', app: { version: () => '0.1.0' }, shell: { openExternal: u => opened.push(u) } }) };
};

test('feedback opens only the configured GitHub issues page or email, with the version added', async () => {
  const { api: a, opened } = api({ issuesUrl: 'https://github.com/o/apply-kit/issues/new', email: 'kit@example.com' });
  assert.deepStrictEqual(await a['feedback.options'](), { github: true, email: true });
  assert.strictEqual(await a['feedback.open']('github', { topic: 'A wrong answer was filled in', site: 'Zoox', text: 'GPA was wrong' }), true);
  assert.strictEqual(await a['feedback.open']('email', { topic: 'Something else', text: 'hi' }), true);
  assert.ok(opened[0].startsWith('https://github.com/o/apply-kit/issues/new?title='));
  assert.match(decodeURIComponent(opened[0]), /Apply Kit 0\.1\.0 on Windows[\s\S]*GPA was wrong/);
  assert.ok(opened[1].startsWith('mailto:kit@example.com?subject='));
  assert.strictEqual(await a['feedback.open']('https://evil.example', { text: 'x' }), false);
});

test('without an email set, only GitHub is offered', async () => {
  const { api: a, opened } = api({ issuesUrl: 'https://github.com/o/apply-kit/issues/new', email: '' });
  assert.deepStrictEqual(await a['feedback.options'](), { github: true, email: false });
  assert.strictEqual(await a['feedback.open']('email', { text: 'x' }), false);
  assert.strictEqual(opened.length, 0);
});

test('a long email is trimmed so the mailto link still opens on Windows', async () => {
  const { api: a, opened } = api({ email: 'kit@example.com' });
  await a['feedback.open']('email', { text: 'x'.repeat(10000) });
  assert.ok(decodeURIComponent(opened[0]).length < 2000);
});

test('the new actions are registered', () => {
  for (const ch of ['feedback.options', 'feedback.open', 'settings.setNotify']) assert.ok(CHANNELS.includes(ch), ch);
});
