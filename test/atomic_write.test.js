const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const atomicWrite = require('../utils/atomic_write.js');

test('readers always see complete JSON during repeated rundown saves', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'glow-atomic-test-'));
  const file = path.join(directory, 'rundown.json');
  try {
    await atomicWrite(file, JSON.stringify({ version: 0, items: [] }));
    let writing = true;
    const saves = (async () => {
      try {
        for (let version = 1; version <= 50; version++) {
          await atomicWrite(file, JSON.stringify({ version, items: ['x'.repeat(100000)] }));
        }
      } finally {
        writing = false;
      }
    })().then(() => null, error => error);

    let reads = 0;
    try {
      do {
        const data = JSON.parse(await fs.readFile(file, 'utf8'));
        assert.equal(typeof data.version, 'number');
        assert.ok(Array.isArray(data.items));
        reads++;
      } while (writing);
    } finally {
      const error = await saves;
      if (error) throw error;
    }
    assert.ok(reads > 1);
    assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).version, 50);
    assert.deepEqual(await fs.readdir(directory), ['rundown.json']);
  } finally {
    await fs.unlink(file);
    await fs.rmdir(directory);
  }
});

test('temporarily locked files are retried on Windows', { skip: process.platform !== 'win32' }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'glow-atomic-test-'));
  const file = path.join(directory, 'rundown.json');
  const rename = fs.rename;
  let attempts = 0;
  try {
    await fs.writeFile(file, '{"version":0}');
    fs.rename = async (...args) => {
      attempts++;
      if (attempts <= 2) {
        const error = new Error('simulated lock');
        error.code = 'EPERM';
        throw error;
      }
      return rename(...args);
    };
    await atomicWrite(file, '{"version":1}');
    assert.equal(attempts, 3);
    assert.equal(await fs.readFile(file, 'utf8'), '{"version":1}');
  } finally {
    fs.rename = rename;
    await fs.unlink(file);
    await fs.rmdir(directory);
  }
});

test('a failed replacement keeps the original file and removes temporary files', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'glow-atomic-test-'));
  const file = path.join(directory, 'rundown.json');
  const rename = fs.rename;
  try {
    await fs.writeFile(file, '{"original":true}');
    fs.rename = async () => { throw new Error('simulated replacement failure'); };
    await assert.rejects(atomicWrite(file, '{"original":false}'), /simulated replacement failure/);
    assert.equal(await fs.readFile(file, 'utf8'), '{"original":true}');
    assert.deepEqual(await fs.readdir(directory), ['rundown.json']);
  } finally {
    fs.rename = rename;
    await fs.unlink(file);
    await fs.rmdir(directory);
  }
});
