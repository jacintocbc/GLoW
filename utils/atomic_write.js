const fs = require('fs').promises;
const path = require('path');

async function atomicWrite(filepath, contents) {
  const directory = await fs.mkdtemp(path.join(path.dirname(path.resolve(filepath)), '.glow-rundown-'));
  const temporaryFile = path.join(directory, 'rundown.tmp');

  try {
    let mode;
    try {
      mode = (await fs.stat(filepath)).mode;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }

    await fs.writeFile(temporaryFile, contents, { encoding: 'utf8', mode });
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.rename(temporaryFile, filepath);
        break;
      } catch (error) {
        if (process.platform !== 'win32' ||
            !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 10) {
          throw error;
        }
        await new Promise(resolve => setTimeout(resolve, Math.min(10 * (attempt + 1), 100)));
      }
    }
  } finally {
    try {
      await fs.unlink(temporaryFile);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    } finally {
      await fs.rmdir(directory);
    }
  }
}

module.exports = atomicWrite;
