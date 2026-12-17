import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { promisify } from 'node:util';
import sharp from 'sharp';
import {
  DEFAULT_ROOT_DIR,
  loadConfig,
  saveConfig,
  updateConfig,
} from '../src/config.mjs';
import {
  detectJpegProgressive,
  inspectImage,
  normalizeForTv,
  sanitizeFilename,
} from '../src/images.mjs';
import { createServer } from '../src/server.mjs';
import { buildInitScript } from '../src/tv-client.mjs';

const execFileAsync = promisify(execFile);
const WALLPAPER1_PATH = path.join(DEFAULT_ROOT_DIR, 'test', 'fixtures', 'Wallpaper1.jpg');

async function sha256File(filePath) {
  const bytes = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

describe('LG Injector image inspection and normalization', () => {
  it('detects the Wallpaper1.jpg fixture as 3840x2160 progressive JPEG needing conversion', async () => {
    const info = await inspectImage(WALLPAPER1_PATH);
    assert.equal(info.filename, 'Wallpaper1.jpg');
    assert.equal(info.width, 3840);
    assert.equal(info.height, 2160);
    assert.equal(info.format, 'jpeg');
    assert.equal(info.isProgressive, true);
    assert.equal(info.needsConversion, true);
  });

  it('normalizes Wallpaper1.jpg to 3840x2160 baseline JPEG without modifying original', async () => {
    const tmpCache = await fs.mkdtemp(path.join(os.tmpdir(), 'lginjector-cache-'));
    const beforeHash = await sha256File(WALLPAPER1_PATH);
    try {
      const result = await normalizeForTv(WALLPAPER1_PATH, 'cover', tmpCache);
      assert.equal(result.width, 3840);
      assert.equal(result.height, 2160);
      assert.equal(result.format, 'jpeg');
      assert.equal(result.isProgressive, false);
      assert.equal(result.cached, false);

      const meta = await sharp(result.path).metadata();
      assert.equal(meta.width, 3840);
      assert.equal(meta.height, 2160);
      assert.equal(meta.format, 'jpeg');
      assert.equal(await detectJpegProgressive(result.path), false);

      const second = await normalizeForTv(WALLPAPER1_PATH, 'cover', tmpCache);
      assert.equal(second.cached, true);
      assert.equal(second.path, result.path);

      const afterHash = await sha256File(WALLPAPER1_PATH);
      assert.equal(afterHash, beforeHash);
    } finally {
      await fs.rm(tmpCache, { recursive: true, force: true });
    }
  });

  it('rejects unsafe filenames and unsupported extensions', () => {
    assert.equal(sanitizeFilename('sample_01.jpg'), 'sample_01.jpg');
    assert.throws(() => sanitizeFilename('../evil.jpg'));
    assert.throws(() => sanitizeFilename('sub/evil.jpg'));
    assert.throws(() => sanitizeFilename('sub\\evil.jpg'));
    assert.throws(() => sanitizeFilename('evil\0.jpg'));
    assert.throws(() => sanitizeFilename('notes.txt'));
  });
});

describe('LG Injector webOS init script', () => {
  it('builds a non-destructive idempotent POSIX /bin/sh boot script passing sh -n', async () => {
    const script = buildInitScript();
    assert.ok(script.startsWith('#!/bin/sh\n'));
    assert.ok(!script.includes('\r\n'), 'init script must use LF line endings');
    assert.ok(script.includes('[ -f /media/developer/lginjector/enabled ] || exit 0'));
    assert.ok(script.includes('grep -q'));
    assert.ok(script.includes('/proc/mounts'));
    assert.ok(script.includes('--now'));
    assert.ok(script.includes('mount --bind'));
    assert.ok(script.includes('exit 0'));

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lginjector-sh-'));
    const scriptPath = path.join(tmpDir, '30-lginjector');
    try {
      await fs.writeFile(scriptPath, script, 'utf8');
      await execFileAsync('sh', ['-n', scriptPath]);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('LG Injector config persistence', () => {
  it('never writes SSH password to config.json and validates fields', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'lginjector-cfg-'));
    try {
      await saveConfig(
        {
          tv: {
            host: '192.168.178.32',
            port: 22,
            username: 'root',
            authMode: 'password',
            password: 'super-secret-password',
            themes: ['spring', 'artgallery'],
          },
          wallpapers: [{ filename: 'Wallpaper1.jpg', enabled: true, fit: 'contain' }],
        },
        tmpRoot,
        { strict: true },
      );

      const diskText = await fs.readFile(path.join(tmpRoot, 'config.json'), 'utf8');
      const diskJson = JSON.parse(diskText);
      assert.ok(!diskText.includes('super-secret-password'), 'password value must never be persisted');
      assert.ok(!diskText.includes('"password":'), 'password key must never be persisted');
      assert.equal(Object.hasOwn(diskJson.tv, 'password'), false);

      const loaded = await loadConfig(tmpRoot);
      assert.equal(loaded.tv.authMode, 'password');
      assert.deepEqual(loaded.tv.themes, ['spring', 'artgallery']);
      assert.equal(loaded.wallpapers[0].fit, 'contain');

      await assert.rejects(
        () => updateConfig({ tv: { port: 99999 } }, tmpRoot),
        /port/i,
      );
      await assert.rejects(
        () => updateConfig({ tv: { themes: ['invalid_theme'] } }, tmpRoot),
        /Invalid theme/i,
      );
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('LG Injector HTTP API', () => {
  it('serves wallpapers, thumbnails, config updates without password leak, and upload/delete lifecycle', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'lginjector-srv-'));
    const tmpWallpapers = path.join(tmpRoot, 'Wallpapers');
    await fs.mkdir(tmpWallpapers, { recursive: true });
    // Symlink Wallpaper1.jpg read-only into temp root so tests never mutate the real repo state.
    await fs.symlink(WALLPAPER1_PATH, path.join(tmpWallpapers, 'Wallpaper1.jpg'));

    const app = createServer({ rootDir: tmpRoot, port: 0 });
    const { url } = await app.start();

    try {
      const wpRes = await fetch(`${url}/api/wallpapers`);
      assert.equal(wpRes.status, 200);
      const wpBody = await wpRes.json();
      assert.equal(wpBody.wallpapers.length, 1);
      assert.equal(wpBody.wallpapers[0].filename, 'Wallpaper1.jpg');
      assert.equal(wpBody.wallpapers[0].isProgressive, true);
      assert.equal(wpBody.wallpapers[0].needsConversion, true);

      const thumbRes = await fetch(`${url}/api/wallpapers/Wallpaper1.jpg/thumb`);
      assert.equal(thumbRes.status, 200);
      assert.equal(thumbRes.headers.get('content-type'), 'image/jpeg');
      const thumbBuf = Buffer.from(await thumbRes.arrayBuffer());
      const thumbMeta = await sharp(thumbBuf).metadata();
      assert.equal(thumbMeta.width, 480);
      assert.equal(thumbMeta.height, 270);
      assert.equal(thumbMeta.format, 'jpeg');

      const cfgRes = await fetch(`${url}/api/config`);
      assert.equal(cfgRes.status, 200);
      const cfgBody = await cfgRes.json();
      assert.equal(cfgBody.tv.host, '192.168.178.32');
      assert.equal(cfgBody.hasSessionPassword, false);

      const putCfgRes = await fetch(`${url}/api/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tv: {
            host: '192.168.178.44',
            authMode: 'password',
            password: 'ephemeral-only-password',
            themes: ['spring', 'artphotos'],
          },
        }),
      });
      assert.equal(putCfgRes.status, 200);
      const putCfgBody = await putCfgRes.json();
      assert.equal(putCfgBody.tv.host, '192.168.178.44');
      assert.equal(putCfgBody.hasSessionPassword, true);
      assert.equal(putCfgBody.tv.password, undefined);

      const rawConfigDisk = await fs.readFile(path.join(tmpRoot, 'config.json'), 'utf8');
      assert.ok(!rawConfigDisk.includes('ephemeral-only-password'));

      // Upload a small generated PNG via JSON base64, then delete it cleanly.
      const tinyPng = await sharp({
        create: { width: 64, height: 36, channels: 3, background: { r: 20, g: 120, b: 220 } },
      })
        .png()
        .toBuffer();

      const uploadRes = await fetch(`${url}/api/wallpapers/upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: 'temp_upload_test.png',
          dataBase64: tinyPng.toString('base64'),
        }),
      });
      assert.equal(uploadRes.status, 201);
      const uploadBody = await uploadRes.json();
      assert.equal(uploadBody.ok, true);
      assert.equal(uploadBody.wallpaper.filename, 'temp_upload_test.png');
      assert.equal(uploadBody.wallpaper.needsConversion, true);

      const listAfterUpload = await (await fetch(`${url}/api/wallpapers`)).json();
      assert.equal(listAfterUpload.wallpapers.length, 2);

      // Also verify binary upload with X-Filename header.
      const binUploadRes = await fetch(`${url}/api/wallpapers/upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Filename': 'temp_bin_test.png',
        },
        body: tinyPng,
      });
      assert.equal(binUploadRes.status, 201);

      // Delete both temporary test uploads.
      const del1 = await fetch(`${url}/api/wallpapers/temp_upload_test.png`, { method: 'DELETE' });
      assert.equal(del1.status, 200);
      const del2 = await fetch(`${url}/api/wallpapers/temp_bin_test.png`, { method: 'DELETE' });
      assert.equal(del2.status, 200);

      const listAfterDelete = await (await fetch(`${url}/api/wallpapers`)).json();
      assert.equal(listAfterDelete.wallpapers.length, 1);
      assert.equal(listAfterDelete.wallpapers[0].filename, 'Wallpaper1.jpg');
    } finally {
      await app.close();
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
