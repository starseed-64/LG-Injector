import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { applyThemePatches, crc32, importThemeZip, listThemes, readZip, validateTheme } from '../src/themes.mjs';

const baseTheme = () => ({
  format: 1,
  id: 'test-theme',
  name: 'Test Theme',
  version: '1.0.0',
  target: { app: 'com.webos.app.home' },
  patches: [{ file: 'AppInitializer/GlobalStyle.qml', find: '"#cf0652"', replace: '"#ffffff"', count: 2 }],
});

function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name);
    const body = zlib.deflateRawSync(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, body);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('validateTheme accepts a well-formed theme', () => {
  assert.equal(validateTheme(baseTheme()).id, 'test-theme');
});

test('validateTheme rejects unsafe paths, other apps and empty patches', () => {
  assert.throws(() => validateTheme({ ...baseTheme(), patches: [{ ...baseTheme().patches[0], file: '../../etc/passwd.qml' }] }), /unsafe/);
  assert.throws(() => validateTheme({ ...baseTheme(), target: { app: 'com.webos.app.settings' } }), /only com.webos.app.home/);
  assert.throws(() => validateTheme({ ...baseTheme(), patches: [] }), /no patches/);
  assert.throws(() => validateTheme({ ...baseTheme(), format: 2 }), /format/);
});

test('applyThemePatches replaces every anchor and leaves other files alone', () => {
  const sources = new Map([
    ['AppInitializer/GlobalStyle.qml', 'focused: "#cf0652"\nfocusColor: "#cf0652"\n'],
    ['main.qml', 'untouched'],
  ]);
  const out = applyThemePatches(sources, baseTheme());
  assert.equal(out.get('AppInitializer/GlobalStyle.qml'), 'focused: "#ffffff"\nfocusColor: "#ffffff"\n');
  assert.equal(out.get('main.qml'), 'untouched');
});

test('applyThemePatches refuses firmware whose anchors moved', () => {
  const sources = new Map([['AppInitializer/GlobalStyle.qml', 'focused: "#cf0652"\n']]);
  assert.throws(() => applyThemePatches(sources, baseTheme()), (err) => err.statusCode === 409 && /expected 2 match\(es\).*found 1/.test(err.message));
});

test('importThemeZip unpacks a multi-theme pack into Themes/', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lgi-themes-'));
  const second = { ...baseTheme(), id: 'second-theme', name: 'Second' };
  const pack = zip([
    { name: 'LG-Themes/test-theme/theme.json', data: Buffer.from(JSON.stringify(baseTheme())) },
    { name: 'LG-Themes/test-theme/preview.jpg', data: Buffer.from('jpg') },
    { name: 'LG-Themes/second-theme/theme.json', data: Buffer.from(JSON.stringify(second)) },
  ]);
  assert.equal(readZip(pack).length, 3);
  const imported = await importThemeZip(pack, dir);
  assert.deepEqual(imported.map((t) => t.id).sort(), ['second-theme', 'test-theme']);
  const listed = await listThemes(dir);
  assert.deepEqual(listed.map((t) => [t.id, t.hasPreview]), [['second-theme', false], ['test-theme', false]]);
  await fs.rm(dir, { recursive: true, force: true });
});

test('importThemeZip rejects a zip without theme.json', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lgi-themes-'));
  await assert.rejects(importThemeZip(zip([{ name: 'readme.txt', data: Buffer.from('hi') }]), dir), /No theme.json/);
  await fs.rm(dir, { recursive: true, force: true });
});
