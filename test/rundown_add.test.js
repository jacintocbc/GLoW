const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

test('adding a rundown item saves valid JSON and reports replacement failures', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'glow-add-test-'));
  const project = path.join(root, 'project');
  const data = path.join(project, 'data');
  const profile = path.join(project, 'profile.json');
  const rundown = path.join(data, 'lineup.json');
  const loggerPath = require.resolve('../utils/logger.js');
  const noop = () => {};
  require.cache[loggerPath] = {
    id: loggerPath,
    filename: loggerPath,
    loaded: true,
    exports: { debug: noop, verbose: noop, warn: noop, error: noop, info: noop }
  };
  global.config = { general: { dataroot: root } };
  global.rundownData = {};

  const router = require('../routes/routes-application.js');
  const route = router.stack.find(layer =>
    layer.route && layer.route.path === '/gc/:foldername/:filename/'
  ).route;
  const handler = route.stack[route.stack.length - 1].handle;
  const request = {
    body: {
      command: 'addItemToRundown',
      foldername: 'project',
      listname: 'lineup',
      datafile: rundown,
      templateindex: 0
    }
  };
  const response = () => ({
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    send(body) { this.body = body; return this; },
    redirect(url) { this.redirectedTo = url; }
  });
  const rename = fs.rename;
  try {
    await fs.mkdir(project);
    await fs.mkdir(data);
    await fs.writeFile(profile, JSON.stringify({ templates: [{ description: 'Test item' }] }));
    await fs.writeFile(rundown, JSON.stringify({ templates: [] }));

    const success = response();
    await handler(request, success);
    assert.equal(success.redirectedTo, '/gc/project/lineup');
    const saved = await fs.readFile(rundown, 'utf8');
    assert.equal(JSON.parse(saved).templates[0].description, 'Test item');

    fs.rename = async () => { throw new Error('simulated replacement failure'); };
    const failure = response();
    await handler(request, failure);
    assert.equal(failure.statusCode, 500);
    assert.equal(await fs.readFile(rundown, 'utf8'), saved);
    assert.deepEqual(await fs.readdir(data), ['lineup.json']);
  } finally {
    fs.rename = rename;
    await fs.unlink(profile);
    await fs.unlink(rundown);
    await fs.rmdir(data);
    await fs.rmdir(project);
    await fs.rmdir(root);
  }
});
