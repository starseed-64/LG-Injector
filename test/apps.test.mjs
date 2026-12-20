import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, it } from 'node:test';
import { buildIpkFromFolder, listLocalApps, resolveAppPackage, validateAppInfo } from '../src/apps.mjs';
import { DEFAULT_ROOT_DIR } from '../src/config.mjs';
import { createServer } from '../src/server.mjs';

const SAMPLE = path.join(DEFAULT_ROOT_DIR, 'Apps', 'hello-lg-injector');

function readAr(buf) {
  assert.equal(buf.subarray(0, 8).toString(), '!<arch>\n');
  const members = {};
  let off = 8;
  while (off + 60 <= buf.length) {
    const name = buf.subarray(off, off + 16).toString().trim().replace(/\/$/, '');
    const size = Number(buf.subarray(off + 48, off + 58).toString().trim());
    members[name] = buf.subarray(off + 60, off + 60 + size);
    off += 60 + size + (size % 2);
  }
  return members;
}

function tarNames(gz) {
  const tar = zlib.gunzipSync(gz);
  const names = [];
  let pos = 0;
  while (pos + 512 <= tar.length && tar[pos] !== 0) {
    const name = tar.subarray(pos, pos + 100).toString().replace(/\0.*$/, '');
    const prefix = tar.subarray(pos + 345, pos + 500).toString().replace(/\0.*$/, '');
    names.push(prefix ? `${prefix}/${name}` : name);
    const size = parseInt(tar.subarray(pos + 124, pos + 135).toString(), 8);
    pos += 512 + Math.ceil(size / 512) * 512;
  }
  return names;
}

describe('custom app packaging', () => {
  it('rejects invalid appinfo', () => {
    assert.ok(validateAppInfo({ id: 'Bad ID', version: '1', type: 'web', title: 't', main: 'index.html' }).length >= 2);
    assert.deepEqual(
      validateAppInfo({ id: 'com.x.app', version: '1.0.0', type: 'web', title: 't', main: 'index.html' }),
      [],
    );
  });

  it('builds a valid webOS ipk from the sample folder', async () => {
    const cache = await fs.mkdtemp(path.join(os.tmpdir(), 'lgi-ipk-'));
    const pkg = await buildIpkFromFolder(SAMPLE, cache);
    assert.equal(pkg.id, 'com.starseed.hello-lg-injector');
    const members = readAr(await fs.readFile(pkg.path));
    assert.equal(members['debian-binary'].toString(), '2.0\n');
    assert.deepEqual(tarNames(members['control.tar.gz']), ['./control']);
    const names = tarNames(members['data.tar.gz']);
    assert.ok(names.includes('./usr/palm/applications/com.starseed.hello-lg-injector/appinfo.json'));
    assert.ok(names.includes('./usr/palm/applications/com.starseed.hello-lg-injector/index.html'));
    assert.ok(names.includes('./usr/palm/applications/com.starseed.hello-lg-injector/icon.png'));
  });

  it('lists folders and ipks and round-trips ipk metadata', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lgi-apps-'));
    const apps = path.join(root, 'Apps');
    await fs.cp(SAMPLE, path.join(apps, 'hello'), { recursive: true });
    const built = await buildIpkFromFolder(SAMPLE, path.join(root, 'cache'));
    await fs.copyFile(built.path, path.join(apps, 'copy.ipk'));
    const list = await listLocalApps(apps);
    assert.equal(list.length, 2);
    assert.ok(list.every((a) => a.valid && a.id === 'com.starseed.hello-lg-injector'));
    const resolved = await resolveAppPackage(apps, 'copy.ipk', path.join(root, 'cache'));
    assert.equal(resolved.version, '1.0.1');
    await assert.rejects(() => resolveAppPackage(apps, '../etc/passwd', root));
  });
});

describe('apps HTTP API', () => {
  it('installs through the tv client with a built ipk', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lgi-appsrv-'));
    await fs.cp(SAMPLE, path.join(root, 'Apps', 'hello'), { recursive: true });
    await fs.cp(path.join(DEFAULT_ROOT_DIR, 'public'), path.join(root, 'public'), { recursive: true });
    const calls = [];
    const tvClient = {
      installApp: async (_cfg, _pw, pkg) => {
        calls.push(['install', pkg.id, (await fs.stat(pkg.path)).size > 0]);
        return { ok: true, id: pkg.id, log: [] };
      },
      launchApp: async (_cfg, _pw, id) => {
        calls.push(['launch', id]);
        return { ok: true };
      },
      listInstalledApps: async () => ({ ok: true, apps: [] }),
    };
    const app = createServer({ rootDir: root, port: 0, tvClient });
    const { url } = await app.start();
    try {
      const list = await (await fetch(`${url}/api/apps`)).json();
      assert.equal(list.apps[0].source, 'hello');
      const res = await fetch(`${url}/api/tv/apps/install`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'hello', launch: true }),
      });
      assert.equal(res.status, 200);
      assert.deepEqual(calls, [
        ['install', 'com.starseed.hello-lg-injector', true],
        ['launch', 'com.starseed.hello-lg-injector'],
      ]);
      const bad = await fetch(`${url}/api/tv/apps/install`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'nope' }),
      });
      assert.equal(bad.status, 404);
    } finally {
      await app.close();
    }
  });
});
