const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const { fileIn } = require('../../src/main/ipc');

const dir = path.join(os.tmpdir(), 'ak files');

test('backslash and absolute paths stay inside the files folder', () => {
  assert.strictEqual(fileIn(dir, '..\\..\\secrets.txt'), path.join(dir, 'secrets.txt'));
  assert.strictEqual(fileIn(dir, 'C:\\Windows\\system.ini'), path.join(dir, 'system.ini'));
  assert.strictEqual(fileIn(dir, '/etc/passwd'), path.join(dir, 'passwd'));
  assert.strictEqual(fileIn(dir, '..'), null);
});
