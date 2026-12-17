import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

export const APP_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,127}$/;
const REQUIRED_APPINFO_FIELDS = ['id', 'version', 'type', 'title', 'main'];
const SKIP_NAMES = new Set(['.DS_Store', 'Thumbs.db', '.git', 'node_modules']);

export function sanitizeAppFilename(name) {
  const base = path.basename(String(name || '')).replace(/[^\w.\- ]+/g, '_').trim();
  if (!base || base.startsWith('.')) {
    const err = new Error('Invalid app filename.');
    err.statusCode = 400;
    throw err;
  }
  return base;
}

export function validateAppInfo(info) {
  const problems = [];
  if (!info || typeof info !== 'object') return ['appinfo.json is not a JSON object'];
  for (const field of REQUIRED_APPINFO_FIELDS) {
    if (typeof info[field] !== 'string' || !info[field].trim()) {
      problems.push(`appinfo.json is missing "${field}"`);
    }
  }
  if (typeof info.id === 'string' && !APP_ID_PATTERN.test(info.id)) {
    problems.push(`app id "${info.id}" must be lowercase letters, digits, dots, dashes or underscores`);
  }
  if (typeof info.version === 'string' && !/^\d+\.\d+\.\d+$/.test(info.version)) {
    problems.push(`version "${info.version}" must look like 1.0.0`);
  }
  return problems;
}

// ---- minimal ustar / ar writers (no native dependencies) -------------------

function tarHeader({ name, size, mode, type, mtime }) {
  const header = Buffer.alloc(512, 0);
  let nameField = name;
  let prefix = '';
  if (Buffer.byteLength(name) > 100) {
    const idx = name.lastIndexOf('/', 155);
    if (idx > 0 && Buffer.byteLength(name.slice(idx + 1)) <= 100) {
      prefix = name.slice(0, idx);
      nameField = name.slice(idx + 1);
    } else {
      throw new Error(`Path too long for tar archive: ${name}`);
    }
  }
  header.write(nameField, 0, 100, 'utf8');
  header.write(`${mode.toString(8).padStart(7, '0')}\0`, 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header.write(`${Math.floor(mtime).toString(8).padStart(11, '0')}\0`, 136, 12, 'ascii');
  header.write('        ', 148, 8, 'ascii');
  header.write(type, 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  header.write('root', 265, 32, 'ascii');
  header.write('root', 297, 32, 'ascii');
  header.write(prefix, 345, 155, 'utf8');
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return header;
}

export function createTarGz(entries) {
  const blocks = [];
  const mtime = Date.now() / 1000;
  for (const entry of entries) {
    if (entry.type === 'dir') {
      blocks.push(tarHeader({ name: `${entry.name.replace(/\/$/, '')}/`, size: 0, mode: 0o755, type: '5', mtime }));
      continue;
    }
    const data = entry.data;
    blocks.push(tarHeader({ name: entry.name, size: data.length, mode: entry.mode ?? 0o644, type: '0', mtime }));
    blocks.push(data);
    const pad = (512 - (data.length % 512)) % 512;
    if (pad) blocks.push(Buffer.alloc(pad, 0));
  }
  blocks.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(blocks));
}

export function createAr(members) {
  const parts = [Buffer.from('!<arch>\n', 'ascii')];
  const mtime = Math.floor(Date.now() / 1000);
  for (const { name, data } of members) {
    const header = Buffer.alloc(60, 0x20);
    header.write(name, 0, 16, 'ascii');
    header.write(String(mtime), 16, 12, 'ascii');
    header.write('0', 28, 6, 'ascii');
    header.write('0', 34, 6, 'ascii');
    header.write('100644', 40, 8, 'ascii');
    header.write(String(data.length), 48, 10, 'ascii');
    header.write('`\n', 58, 2, 'ascii');
    parts.push(header, data);
    if (data.length % 2 === 1) parts.push(Buffer.from('\n', 'ascii'));
  }
  return Buffer.concat(parts);
}

async function collectFolder(rootDir, relDir = '') {
  const absDir = path.join(rootDir, relDir);
  const dirents = await fs.readdir(absDir, { withFileTypes: true });
  const files = [];
  for (const dirent of dirents.sort((a, b) => a.name.localeCompare(b.name))) {
    if (SKIP_NAMES.has(dirent.name)) continue;
    const rel = path.posix.join(relDir.split(path.sep).join('/'), dirent.name);
    if (dirent.isDirectory()) {
      files.push({ type: 'dir', rel });
      files.push(...(await collectFolder(rootDir, rel)));
    } else if (dirent.isFile()) {
      const stat = await fs.stat(path.join(rootDir, rel));
      files.push({ type: 'file', rel, mode: stat.mode & 0o111 ? 0o755 : 0o644 });
    }
  }
  return files;
}

export async function readAppInfo(folder) {
  const raw = await fs.readFile(path.join(folder, 'appinfo.json'), 'utf8');
  return JSON.parse(raw);
}

export async function buildIpkFromFolder(folder, cacheDir) {
  const info = await readAppInfo(folder);
  const problems = validateAppInfo(info);
  if (problems.length > 0) {
    const err = new Error(problems.join('; '));
    err.statusCode = 400;
    throw err;
  }

  const files = await collectFolder(folder);
  const base = `usr/palm/applications/${info.id}`;
  const dataEntries = [];
  for (const part of ['usr', 'usr/palm', 'usr/palm/applications', base]) {
    dataEntries.push({ type: 'dir', name: part });
  }
  let installedSize = 0;
  for (const file of files) {
    if (file.type === 'dir') {
      dataEntries.push({ type: 'dir', name: `${base}/${file.rel}` });
    } else {
      const data = await fs.readFile(path.join(folder, file.rel));
      installedSize += data.length;
      dataEntries.push({ type: 'file', name: `${base}/${file.rel}`, data, mode: file.mode });
    }
  }

  const control = [
    `Package: ${info.id}`,
    `Version: ${info.version}`,
    'Section: misc',
    'Priority: optional',
    'Architecture: all',
    `Installed-Size: ${Math.ceil(installedSize / 1024)}`,
    'Maintainer: LG Injector <noreply@example.com>',
    `Description: ${String(info.title).replace(/[\r\n]+/g, ' ')}`,
    'webOS-Package-Format-Version: 2',
    'webOS-Packager-Version: 1.0.0',
    '',
  ].join('\n');

  const ipk = createAr([
    { name: 'debian-binary', data: Buffer.from('2.0\n', 'ascii') },
    {
      name: 'control.tar.gz',
      data: createTarGz([{ type: 'file', name: './control', data: Buffer.from(control, 'utf8') }]),
    },
    { name: 'data.tar.gz', data: createTarGz(dataEntries.map((e) => ({ ...e, name: `./${e.name}` }))) },
  ]);

  await fs.mkdir(cacheDir, { recursive: true });
  const outPath = path.join(cacheDir, `${info.id}_${info.version}_all.ipk`);
  await fs.writeFile(outPath, ipk);
  return {
    id: info.id,
    version: info.version,
    title: info.title,
    path: outPath,
    sha256: crypto.createHash('sha256').update(ipk).digest('hex'),
    size: ipk.length,
  };
}

// ---- local app library -----------------------------------------------------

function parseIpkControl(buffer) {
  // Walk the ar archive for control.tar.gz and read Package/Version from its tar header body.
  if (buffer.subarray(0, 8).toString('ascii') !== '!<arch>\n') return null;
  let offset = 8;
  while (offset + 60 <= buffer.length) {
    const name = buffer.subarray(offset, offset + 16).toString('ascii').trim().replace(/\/$/, '');
    const size = Number.parseInt(buffer.subarray(offset + 48, offset + 58).toString('ascii').trim(), 10);
    const dataStart = offset + 60;
    if (name === 'control.tar.gz' || name === 'control.tar') {
      try {
        let tar = buffer.subarray(dataStart, dataStart + size);
        if (name.endsWith('.gz')) tar = zlib.gunzipSync(tar);
        let pos = 0;
        while (pos + 512 <= tar.length) {
          const fileName = tar.subarray(pos, pos + 100).toString('utf8').replace(/\0.*$/, '');
          if (!fileName) break;
          const fileSize = Number.parseInt(tar.subarray(pos + 124, pos + 135).toString('ascii'), 8) || 0;
          if (/(^|\/)control$/.test(fileName)) {
            const text = tar.subarray(pos + 512, pos + 512 + fileSize).toString('utf8');
            const field = (key) => new RegExp(`^${key}:\\s*(.+)$`, 'mi').exec(text)?.[1]?.trim();
            return { id: field('Package'), version: field('Version'), title: field('Description') };
          }
          pos += 512 + Math.ceil(fileSize / 512) * 512;
        }
      } catch {
        return null;
      }
    }
    offset = dataStart + size + (size % 2);
  }
  return null;
}

export async function listLocalApps(appsDir) {
  await fs.mkdir(appsDir, { recursive: true });
  const dirents = await fs.readdir(appsDir, { withFileTypes: true });
  const apps = [];
  for (const dirent of dirents.sort((a, b) => a.name.localeCompare(b.name))) {
    if (SKIP_NAMES.has(dirent.name) || dirent.name.startsWith('.')) continue;
    const full = path.join(appsDir, dirent.name);
    if (dirent.isDirectory()) {
      try {
        const info = await readAppInfo(full);
        const problems = validateAppInfo(info);
        apps.push({
          source: dirent.name,
          kind: 'folder',
          id: info.id || null,
          title: info.title || dirent.name,
          version: info.version || null,
          type: info.type || null,
          valid: problems.length === 0,
          problems,
        });
      } catch (err) {
        apps.push({
          source: dirent.name,
          kind: 'folder',
          id: null,
          title: dirent.name,
          version: null,
          type: null,
          valid: false,
          problems: [`Cannot read appinfo.json: ${err.message}`],
        });
      }
    } else if (dirent.isFile() && dirent.name.toLowerCase().endsWith('.ipk')) {
      const bytes = await fs.readFile(full);
      const control = parseIpkControl(bytes);
      apps.push({
        source: dirent.name,
        kind: 'ipk',
        id: control?.id || null,
        title: control?.title || dirent.name,
        version: control?.version || null,
        type: null,
        valid: Boolean(control?.id),
        problems: control?.id ? [] : ['Could not read package metadata from .ipk'],
      });
    }
  }
  return apps;
}

export async function resolveAppPackage(appsDir, source, cacheDir) {
  const safe = sanitizeAppFilename(source);
  const full = path.join(appsDir, safe);
  const stat = await fs.stat(full).catch(() => null);
  if (!stat) {
    const err = new Error(`App "${safe}" not found in Apps/.`);
    err.statusCode = 404;
    throw err;
  }
  if (stat.isDirectory()) return buildIpkFromFolder(full, cacheDir);

  const bytes = await fs.readFile(full);
  const control = parseIpkControl(bytes);
  if (!control?.id) {
    const err = new Error(`${safe} is not a valid webOS .ipk.`);
    err.statusCode = 400;
    throw err;
  }
  return {
    id: control.id,
    version: control.version,
    title: control.title,
    path: full,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    size: bytes.length,
  };
}
