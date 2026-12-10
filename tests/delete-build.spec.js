import { describe, it, before, after } from 'node:test';
import path from 'node:path';
import fs from 'node:fs';
import { execSync } from 'node:child_process';

import { delay } from '@ircam/sc-utils';
import { assert } from 'chai';

const appDirname = path.join(process.cwd(), 'tests', 'test-app');

describe('# Delete build', () => {
  before(async function() {
    if (!fs.existsSync(path.join(appDirname, 'node_modules'))) {
      console.log('install dependencies');
      execSync('npm install', { cwd: appDirname, stdio: 'inherit' });
      await delay(1000);
    }
  }, { timeout: 30000 });

  after(function() {
    fs.rmSync(path.join(appDirname, 'node_modules'), {
      recursive: true,
      force: true,
    });
  }, { timeout: 10000 });

  it('should test against local copy of @soundworks/build', () => {
    const buildDirname = path.join(appDirname, 'node_modules', '@soundworks', 'build');
    const stats = fs.lstatSync(buildDirname);
    assert.isTrue(stats.isSymbolicLink(), '@soundworks/build is not local copy');
  });

  it('should properly clean .build directory', { timeout: 10000 }, async function() {
    const buildDirname = path.join(appDirname, '.build');

    execSync('npm run build', { cwd: appDirname, stdio: 'inherit' });
    await delay(500);

    assert.isTrue(fs.existsSync(buildDirname));

    execSync('npm run clean', { cwd: appDirname, stdio: 'inherit' });
    await delay(500);

    assert.isFalse(fs.existsSync(buildDirname));
  });
});
