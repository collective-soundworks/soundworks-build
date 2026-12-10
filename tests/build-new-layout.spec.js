import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import path from 'node:path';
import fs from 'node:fs';
import { execSync, fork } from 'node:child_process';
import { promisify } from 'node:util';

import { delay } from '@ircam/sc-utils';
import { assert } from 'chai';
import klawSync from 'klaw-sync';
import puppeteer from 'puppeteer';
import kill from 'tree-kill';

const asyncKill = promisify(kill);

const CI = process.argv.includes('--ci');

if (CI) {
  console.log('>>>>>>>>>>>>> RUNNING IN CI <<<<<<<<<<<<<<<<<<');
}

describe('# Build new layout', () => {
  const appDirname = path.join(process.cwd(), 'tests', 'test-new-layout');
  const srcDirname = path.join(appDirname, 'src');
  const destDirname = path.join(appDirname, '.build');
  const browserClient = 'player';
  const nodeClient = 'thing';

  before(async function() {
    // clean build directory
    fs.rmSync(destDirname, { recursive: true, force: true });

    if (!fs.existsSync(path.join(appDirname, 'node_modules'))) {
      console.log('install dependencies');
      execSync('npm install', { cwd: appDirname, stdio: 'inherit' });
      await delay(1000);
    }

    execSync('npm run build', { cwd: appDirname, stdio: 'inherit' });
    await delay(500);
  }, { timeout: 30000 });

  after(function() {
    // no need to clean on CI + it crashes for some reason on windows
    if (!CI) {
      fs.rmSync(path.join(appDirname, 'node_modules'), {
        recursive: true,
        force: true,
      });
    }
  }, { timeout: 10000 });

  let proc = null;
  beforeEach(() => proc = new Set());
  afterEach(async () => {
    for (let p of proc) {
      await asyncKill(p.pid);
    }
  });

  it(`should test against local copy of @soundworks/build`, () => {
    const buildDirname = path.join(appDirname, 'node_modules', '@soundworks', 'build');
    const stats = fs.lstatSync(buildDirname);
    assert.isTrue(stats.isSymbolicLink(), '@soundworks/build is not local copy');
  });

  it('should transpile  or copy all files in `src`', { timeout: 10000 }, async function() {
    assert.isTrue(fs.existsSync(destDirname));

    const srcFiles = klawSync(srcDirname);

    srcFiles.forEach(srcFilename => {
      const destFilename = srcFilename.path.replace(srcDirname, destDirname);
      assert.isTrue(fs.existsSync(destFilename), `File "${path.relative(appDirname, destFilename)}" not found`);
    });
  });

  it('should properly bundle browser client files: `src/clients/${name}.js` -> `.build/public/${name}.js`', () => {
    const browserBundlePathname = path.join(destDirname, 'public', `${browserClient}.js`);
    assert.isTrue(fs.existsSync(browserBundlePathname), `File "${path.relative(appDirname, browserBundlePathname)}" not found`);
  });

  const timeoutDuration = CI ? 30 * 1000 : 10 * 1000;

  it(`browser clients should launch properly`, { timeout: timeoutDuration }, function() {
    return new Promise(async resolve => {
      // prepare puppeteer
      const browser = await puppeteer.launch({
        headless: true,
        ignoreDefaultArgs: ["--disable-extensions"],
        args: ["--no-sandbox", '--use-fake-ui-for-media-stream'],
      });
      const page = await browser.newPage();

      const serverFilename = path.join(destDirname, 'server.js');
      const serverProc = fork(serverFilename, [], {
        cwd: appDirname,
        stdio: 'inherit',
      });
      proc.add(serverProc);

      serverProc.on('message', async msg => {
        console.log('> In test:', msg);

        if (msg === 'browser ack received') {
          clearTimeout(timeout);
          await asyncKill(serverProc.pid);
          await browser.close();
          resolve();
        }
      });

      await delay(CI ? 10000 : 1000);
      await page.goto('http://127.0.0.1:8000');

      const timeout = setTimeout(async () => {
        await browser.close();
        assert.fail('No ack received after', timeoutDuration, 's');
      }, timeoutDuration);
    });
  });

  it(`node clients should launch properly`, { timeout: 10000 }, function() {
    return new Promise(async resolve => {
      // run the server
      const serverFilename = path.join(destDirname, 'server.js');
      const serverProc = fork(serverFilename, [], {
        cwd: appDirname,
        stdio: 'inherit',
      });
      proc.add(serverProc);

      serverProc.on('message', async msg => {
        console.log('> In test:', msg);

        if (msg === 'node ack received') {
          clearTimeout(timeout);
          resolve();
        }
      });

      await delay(CI ? 5000 : 1000);
      const clientFilename = path.join(destDirname, 'clients', `${nodeClient}.js`);
      const clientProc = fork(clientFilename, [], {
        cwd: appDirname,
        stdio: 'inherit',
      });
      proc.add(clientProc);

      const timeout = setTimeout(() => {
        assert.fail('No ack received after 5s');
      }, 5000);
    });
  });
});
