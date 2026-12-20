import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Client } from 'ssh2';
import { expandHomePath, VALID_THEMES } from './config.mjs';

const execFileAsync = promisify(execFile);

export const REMOTE_BASE_DIR = '/media/developer/lginjector';
export const REMOTE_WALLPAPERS_DIR = `${REMOTE_BASE_DIR}/wallpapers`;
export const REMOTE_MOUNTS_DIR = `${REMOTE_BASE_DIR}/mounts`;
export const REMOTE_ENABLED_FLAG = `${REMOTE_BASE_DIR}/enabled`;
export const REMOTE_MANIFEST_PATH = `${REMOTE_BASE_DIR}/manifest.json`;
export const REMOTE_INIT_SCRIPT_PATH = '/var/lib/webosbrew/init.d/30-lginjector';
export const IGALLERY_DATA_ROOT = '/mnt/lg/appstore/preload/igallery/files/data';
// The stock Art Gallery theme also plays six paintings straight from the app's read-only assets.
export const IGALLERY_APP_ART_DIR = '/usr/palm/applications/com.webos.app.igallery/assets/artgallery1';
export const APP_ART_MOUNT_NAME = 'app-artgallery1';

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

export function buildInitScript() {
  const lines = [
    '#!/bin/sh',
    `BASE="${REMOTE_BASE_DIR}"`,
    `TARGET_ROOT="${IGALLERY_DATA_ROOT}"`,
    '',
    '[ -f /media/developer/lginjector/enabled ] || exit 0',
    '',
    'dst_for() {',
    '  case "$1" in',
    `    ${APP_ART_MOUNT_NAME}) echo "${IGALLERY_APP_ART_DIR}" ;;`,
    '    *) echo "$TARGET_ROOT/$1" ;;',
    '  esac',
    '}',
    '',
    'unmount_target() {',
    '  dst="$1"',
    '  tries=0',
    '  while grep -q " $dst " /proc/mounts && [ "$tries" -lt 10 ]; do',
    '    umount "$dst" 2>/dev/null || umount -l "$dst" 2>/dev/null || break',
    '    tries=$((tries + 1))',
    '  done',
    '}',
    '',
    'if [ "$1" = "--now" ]; then',
    '  if [ ! -d "$TARGET_ROOT" ]; then',
    '    echo "error:igallery data root missing: $TARGET_ROOT" >&2',
    '    exit 1',
    '  fi',
    '  rc=0',
    '  for src in "$BASE/mounts/"*; do',
    '    [ -d "$src" ] || continue',
    '    theme="$(basename "$src")"',
    '    dst="$(dst_for "$theme")"',
    '    [ -d "$dst" ] || continue',
    '    unmount_target "$dst"',
    '    if mount --bind "$src" "$dst" 2>/dev/null || mount -o bind "$src" "$dst" 2>/dev/null; then',
    '      echo "mounted:$theme"',
    '    else',
    '      echo "failed:$theme" >&2',
    '      rc=1',
    '    fi',
    '  done',
    '  exit "$rc"',
    'fi',
    '',
    '(',
    '  i=0',
    '  while [ ! -d "$TARGET_ROOT" ] && [ "$i" -lt 45 ]; do',
    '    sleep 1',
    '    i=$((i + 1))',
    '  done',
    '  [ -d "$TARGET_ROOT" ] || exit 0',
    '  [ -f /media/developer/lginjector/enabled ] || exit 0',
    '  for src in "$BASE/mounts/"*; do',
    '    [ -d "$src" ] || continue',
    '    theme="$(basename "$src")"',
    '    dst="$(dst_for "$theme")"',
    '    [ -d "$dst" ] || continue',
    '    if ! grep -q " $dst " /proc/mounts; then',
    '      mount --bind "$src" "$dst" 2>/dev/null || mount -o bind "$src" "$dst" 2>/dev/null',
    '    fi',
    '  done',
    ') >/dev/null 2>&1 &',
    '',
    'exit 0',
    '',
  ];
  return lines.join('\n');
}

function classifyConnectionError(err) {
  const code = err?.code || '';
  const level = err?.level || '';
  const msg = String(err?.message || '');

  if (
    code === 'NO_PRIVATE_KEY' ||
    code === 'NO_PASSWORD' ||
    level === 'client-authentication' ||
    /authentication|privateKey|passphrase|permission denied/i.test(msg)
  ) {
    return 'auth_failed';
  }
  return 'unreachable';
}

async function connectSsh(tvConfig, password = '') {
  const host = tvConfig?.host;
  const port = Number(tvConfig?.port) || 22;
  const username = tvConfig?.username || 'root';
  const authMode = tvConfig?.authMode || 'key';

  if (!host) {
    const err = new Error('TV host is not configured.');
    err.code = 'INVALID_HOST';
    throw err;
  }

  const connectOpts = {
    host,
    port,
    username,
    readyTimeout: 10000,
    tryKeyboard: true,
  };

  if (authMode === 'password') {
    if (!password) {
      const err = new Error('SSH password is required when authMode is "password".');
      err.code = 'NO_PASSWORD';
      throw err;
    }
    connectOpts.password = password;
  } else {
    const keyPath = expandHomePath(tvConfig?.privateKeyPath || '');
    if (!keyPath) {
      const err = new Error('No SSH private key path configured. Use Authorize Key or select a key.');
      err.code = 'NO_PRIVATE_KEY';
      throw err;
    }
    try {
      connectOpts.privateKey = await fs.readFile(keyPath);
    } catch (readErr) {
      const err = new Error(`Unable to read SSH private key at ${keyPath}: ${readErr.message}`);
      err.code = 'NO_PRIVATE_KEY';
      throw err;
    }
    if (password) {
      connectOpts.passphrase = password;
    }
  }

  return new Promise((resolve, reject) => {
    const conn = new Client();
    let settled = false;

    const finish = (err, client) => {
      if (settled) return;
      settled = true;
      if (err) {
        try {
          conn.end();
        } catch {
          // ignore
        }
        reject(err);
      } else {
        resolve(client);
      }
    };

    conn.on('keyboard-interactive', (_name, _instructions, _lang, prompts, respond) => {
      if (authMode === 'password' && password) {
        respond(prompts.map(() => password));
      } else {
        respond([]);
      }
    });

    conn.once('ready', () => finish(null, conn));
    conn.once('error', (err) => finish(err));
    conn.once('close', () => {
      if (!settled) {
        finish(new Error(`SSH connection to ${host}:${port} closed before ready.`));
      }
    });

    conn.connect(connectOpts);
  });
}

function execSsh(conn, command, stdinBuffer = null) {
  return new Promise((resolve, reject) => {
    if (process.env.LGI_TRACE) console.error('[exec]', command.slice(0, 160).replace(/\n/g, ' | '));
    conn.exec(command, (err, stream) => {
      if (err) return reject(err);
      let stdout = '';
      let stderr = '';

      stream.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
      });
      stream.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
      });
      stream.once('close', (code) => {
        resolve({ code: code ?? 0, stdout, stderr });
      });
      stream.once('error', (streamErr) => reject(streamErr));

      if (stdinBuffer !== null) {
        stream.end(stdinBuffer);
      }
    });
  });
}

function openSftp(conn) {
  return new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) reject(err);
      else resolve(sftp);
    });
  });
}

function sftpFastPut(sftp, localPath, remotePath) {
  return new Promise((resolve, reject) => {
    sftp.fastPut(localPath, remotePath, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function sftpWriteBuffer(sftp, remotePath, buffer) {
  return new Promise((resolve, reject) => {
    const stream = sftp.createWriteStream(remotePath);
    stream.once('error', reject);
    stream.once('close', () => resolve());
    stream.end(buffer);
  });
}

function sftpRename(sftp, oldPath, newPath) {
  return new Promise((resolve, reject) => {
    sftp.rename(oldPath, newPath, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

async function uploadFileAtomic(conn, sftp, localPath, remotePath) {
  const tmpRemote = `${remotePath}.tmp`;
  if (sftp) {
    try {
      await sftpFastPut(sftp, localPath, tmpRemote);
      // SFTP v3 rename fails on some servers when target exists; fall back to mv -f over SSH.
      try {
        await sftpRename(sftp, tmpRemote, remotePath);
      } catch {
        const mvRes = await execSsh(conn, `mv -f ${shellQuote(tmpRemote)} ${shellQuote(remotePath)}`);
        if (mvRes.code !== 0) {
          throw new Error(mvRes.stderr.trim() || `Failed to rename ${tmpRemote}`);
        }
      }
      return;
    } catch (err) {
      await execSsh(conn, `rm -f ${shellQuote(tmpRemote)}`).catch(() => {});
      throw err;
    }
  }

  // Fallback for Dropbear builds without sftp-server.
  const bytes = await fs.readFile(localPath);
  const res = await execSsh(
    conn,
    `cat > ${shellQuote(tmpRemote)} && mv -f ${shellQuote(tmpRemote)} ${shellQuote(remotePath)}`,
    bytes,
  );
  if (res.code !== 0) {
    await execSsh(conn, `rm -f ${shellQuote(tmpRemote)}`).catch(() => {});
    throw new Error(`Failed uploading ${remotePath}: ${res.stderr.trim() || `exit ${res.code}`}`);
  }
}

async function uploadTextAtomic(conn, sftp, content, remotePath, mode = null) {
  const tmpRemote = `${remotePath}.tmp`;
  const buf = Buffer.from(content, 'utf8');

  if (sftp) {
    try {
      await sftpWriteBuffer(sftp, tmpRemote, buf);
      try {
        await sftpRename(sftp, tmpRemote, remotePath);
      } catch {
        const mvRes = await execSsh(conn, `mv -f ${shellQuote(tmpRemote)} ${shellQuote(remotePath)}`);
        if (mvRes.code !== 0) {
          throw new Error(mvRes.stderr.trim() || `Failed to rename ${tmpRemote}`);
        }
      }
    } catch (err) {
      await execSsh(conn, `rm -f ${shellQuote(tmpRemote)}`).catch(() => {});
      throw err;
    }
  } else {
    const res = await execSsh(
      conn,
      `cat > ${shellQuote(tmpRemote)} && mv -f ${shellQuote(tmpRemote)} ${shellQuote(remotePath)}`,
      buf,
    );
    if (res.code !== 0) {
      await execSsh(conn, `rm -f ${shellQuote(tmpRemote)}`).catch(() => {});
      throw new Error(`Failed writing ${remotePath}: ${res.stderr.trim() || `exit ${res.code}`}`);
    }
  }

  if (mode) {
    const chmodRes = await execSsh(conn, `chmod ${mode} ${shellQuote(remotePath)}`);
    if (chmodRes.code !== 0) {
      throw new Error(`chmod ${mode} ${remotePath} failed: ${chmodRes.stderr.trim()}`);
    }
  }
}

async function probeTvStatus(conn) {
  const probeScript = [
    `ROOT=${shellQuote(IGALLERY_DATA_ROOT)}`,
    `BASE=${shellQuote(REMOTE_BASE_DIR)}`,
    `INIT=${shellQuote(REMOTE_INIT_SCRIPT_PATH)}`,
    'echo "===MOUNTS==="',
    'awk -v p="$ROOT/" \'index($2, p) == 1 { sub(p, "", $2); print $2 }\' /proc/mounts 2>/dev/null | sort -u',
    'echo "===THEMES==="',
    'if [ -d "$ROOT" ]; then',
    '  for d in "$ROOT/"*; do',
    '    [ -d "$d" ] || continue',
    '    name="$(basename "$d")"',
    '    cnt=$(find "$d" -maxdepth 1 -type f \\( -name "*.jpg" -o -name "*.JPG" -o -name "*.jpeg" -o -name "*.JPEG" \\) 2>/dev/null | wc -l)',
    '    echo "$name:$cnt"',
    '  done',
    'fi',
    'echo "===META==="',
    'if [ -d "$BASE/wallpapers" ]; then',
    '  staged=$(find "$BASE/wallpapers" -maxdepth 1 -type f -name "*.jpg" 2>/dev/null | wc -l)',
    'else',
    '  staged=0',
    'fi',
    'echo "staged:$staged"',
    'if [ -x "$INIT" ]; then echo "init:1"; else echo "init:0"; fi',
    'if [ -f "$BASE/enabled" ]; then echo "enabled:1"; else echo "enabled:0"; fi',
    'free_kb=$(df -k /media/developer 2>/dev/null | awk \'NR==2 { print $4 }\')',
    'echo "free_kb:$free_kb"',
  ].join('\n');

  const res = await execSsh(conn, probeScript);
  if (res.code !== 0 && !res.stdout) {
    throw new Error(`TV status probe failed: ${res.stderr.trim() || `exit ${res.code}`}`);
  }

  let section = '';
  const activeMounts = [];
  const rawThemes = [];
  let stagedCount = 0;
  let initScriptInstalled = false;
  let freeSpaceMB = null;

  for (const rawLine of res.stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line === '===MOUNTS===') {
      section = 'mounts';
      continue;
    }
    if (line === '===THEMES===') {
      section = 'themes';
      continue;
    }
    if (line === '===META===') {
      section = 'meta';
      continue;
    }

    if (section === 'mounts') {
      activeMounts.push(line);
    } else if (section === 'themes') {
      const idx = line.lastIndexOf(':');
      if (idx > 0) {
        const name = line.slice(0, idx);
        const slotCount = Number.parseInt(line.slice(idx + 1).trim(), 10) || 0;
        rawThemes.push({ name, slotCount });
      }
    } else if (section === 'meta') {
      if (line.startsWith('staged:')) {
        stagedCount = Number.parseInt(line.slice('staged:'.length).trim(), 10) || 0;
      } else if (line.startsWith('init:')) {
        initScriptInstalled = line.slice('init:'.length).trim() === '1';
      } else if (line.startsWith('free_kb:')) {
        const kb = Number.parseInt(line.slice('free_kb:'.length).trim(), 10);
        if (Number.isFinite(kb)) {
          freeSpaceMB = Math.floor(kb / 1024);
        }
      }
    }
  }

  const mountSet = new Set(activeMounts);
  const availableThemes = rawThemes
    .filter((t) => t.slotCount > 0 || VALID_THEMES.includes(t.name))
    .map((t) => ({
      name: t.name,
      slotCount: t.slotCount,
      mounted: mountSet.has(t.name),
    }));

  return {
    connectionState: 'connected',
    mode: activeMounts.length > 0 ? 'injected' : 'stock',
    activeMounts,
    availableThemes,
    stagedCount,
    freeSpaceMB,
    initScriptInstalled,
    error: null,
  };
}

export async function getTvStatus(tvConfig, password = '') {
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    return await probeTvStatus(conn);
  } catch (err) {
    return {
      connectionState: classifyConnectionError(err),
      mode: 'unknown',
      activeMounts: [],
      availableThemes: [],
      stagedCount: 0,
      freeSpaceMB: null,
      initScriptInstalled: false,
      error: err.message || String(err),
    };
  } finally {
    if (conn) {
      try {
        conn.end();
      } catch {
        // ignore
      }
    }
  }
}

async function unmountAllGalleryThemes(conn) {
  const cmd = [
    `ROOT=${shellQuote(IGALLERY_DATA_ROOT)}`,
    'for m in $(awk -v p="$ROOT/" \'index($2, p) == 1 { print $2 }\' /proc/mounts 2>/dev/null | sort -u); do',
    '  tries=0',
    '  while grep -q " $m " /proc/mounts && [ "$tries" -lt 10 ]; do',
    '    umount "$m" 2>/dev/null || umount -l "$m" 2>/dev/null || break',
    '    tries=$((tries + 1))',
    '  done',
    '  echo "unmounted:$m"',
    'done',
    `m=${shellQuote(IGALLERY_APP_ART_DIR)}`,
    'tries=0',
    'while grep -q " $m " /proc/mounts && [ "$tries" -lt 10 ]; do',
    '  umount "$m" 2>/dev/null || umount -l "$m" 2>/dev/null || break',
    '  tries=$((tries + 1))',
    'done',
    'echo "unmounted:$m"',
  ].join('\n');
  return execSsh(conn, cmd);
}

function makeRemoteWallpaperName(index, originalFilename) {
  const stem = path
    .basename(originalFilename, path.extname(originalFilename))
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64) || 'wallpaper';
  return `${String(index + 1).padStart(2, '0')}_${stem}.jpg`;
}

export async function injectWallpapers(tvConfig, password, normalizedEntries, themes = VALID_THEMES) {
  if (!Array.isArray(normalizedEntries) || normalizedEntries.length === 0) {
    throw new Error('At least one normalized wallpaper is required to inject.');
  }
  const requestedThemes = (Array.isArray(themes) ? themes : []).filter((t) => VALID_THEMES.includes(t));
  if (requestedThemes.length === 0) {
    throw new Error('At least one valid gallery theme must be selected.');
  }

  const log = [];
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    log.push(`Connected to ${tvConfig.host}:${tvConfig.port || 22} as ${tvConfig.username || 'root'}`);

    let sftp = null;
    try {
      sftp = await openSftp(conn);
      log.push('SFTP subsystem opened');
    } catch {
      log.push('SFTP subsystem unavailable; using SSH stream transfer fallback');
    }

    const umountRes = await unmountAllGalleryThemes(conn);
    const unmountedLines = umountRes.stdout.trim().split(/\r?\n/).filter(Boolean);
    if (unmountedLines.length > 0) {
      log.push(`Unmounted existing overlays (${unmountedLines.length}) to inspect stock squashfs slots`);
    }

    const themeSlots = new Map();
    for (const theme of requestedThemes) {
      const themeDir = `${IGALLERY_DATA_ROOT}/${theme}`;
      const listRes = await execSsh(
        conn,
        `if [ -d ${shellQuote(themeDir)} ]; then find ${shellQuote(themeDir)} -maxdepth 1 -type f \\( -name "*.jpg" -o -name "*.JPG" -o -name "*.jpeg" -o -name "*.JPEG" \\) -exec basename {} \\; ; fi`,
      );
      const files = listRes.stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

      if (files.length > 0) {
        themeSlots.set(theme, files);
        log.push(`Theme "${theme}": discovered ${files.length} stock slots`);
      } else {
        log.push(`Theme "${theme}": skipped (directory missing or no stock JPEGs)`);
      }
    }

    if (themeSlots.size === 0) {
      throw new Error(`No stock gallery JPEG slots found under ${IGALLERY_DATA_ROOT} for themes: ${requestedThemes.join(', ')}`);
    }

    let appArtFiles = [];
    if (themeSlots.has('artgallery')) {
      const appRes = await execSsh(
        conn,
        `find ${shellQuote(IGALLERY_APP_ART_DIR)} -maxdepth 1 -type f -name "*.jpg" -exec basename {} \\; 2>/dev/null`,
      );
      appArtFiles = appRes.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
      if (appArtFiles.length > 0) {
        log.push(`Art Gallery also plays ${appArtFiles.length} stock paintings from the app assets; overriding them too`);
      }
    }

    const mkdirRes = await execSsh(
      conn,
      `mkdir -p ${shellQuote(REMOTE_WALLPAPERS_DIR)} ${shellQuote(REMOTE_MOUNTS_DIR)} ${shellQuote(path.posix.dirname(REMOTE_INIT_SCRIPT_PATH))}`,
    );
    if (mkdirRes.code !== 0) {
      throw new Error(`Failed creating remote directories: ${mkdirRes.stderr.trim()}`);
    }

    const uploadedFiles = [];
    for (let i = 0; i < normalizedEntries.length; i += 1) {
      const entry = normalizedEntries[i];
      const remoteName = makeRemoteWallpaperName(i, entry.filename);
      const remotePath = `${REMOTE_WALLPAPERS_DIR}/${remoteName}`;
      await uploadFileAtomic(conn, sftp, entry.localPath, remotePath);
      uploadedFiles.push({ sourceFilename: entry.filename, remoteName, remotePath });
      log.push(`Uploaded ${entry.filename} -> ${remoteName}`);
    }

    // Remove stale files from remote wallpapers dir not in the new upload set.
    const existingRes = await execSsh(
      conn,
      `find ${shellQuote(REMOTE_WALLPAPERS_DIR)} -maxdepth 1 -type f -exec basename {} \\;`,
    );
    const keepSet = new Set(uploadedFiles.map((f) => f.remoteName));
    const staleFiles = existingRes.stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((name) => name && !keepSet.has(name));

    if (staleFiles.length > 0) {
      const rmTargets = staleFiles.map((name) => shellQuote(`${REMOTE_WALLPAPERS_DIR}/${name}`)).join(' ');
      await execSsh(conn, `rm -f ${rmTargets}`);
      log.push(`Removed ${staleFiles.length} stale staged wallpaper(s)`);
    }

    // Rebuild mounts/<theme>/ with hardlinks cycling across uploaded wallpapers.
    const rebuildCommands = [`rm -rf ${shellQuote(REMOTE_MOUNTS_DIR)}/*`];
    const manifestMapping = {};
    let totalSlotsMapped = 0;

    for (const [theme, stockFiles] of themeSlots.entries()) {
      const mountDir = `${REMOTE_MOUNTS_DIR}/${theme}`;
      rebuildCommands.push(`mkdir -p ${shellQuote(mountDir)}`);
      manifestMapping[theme] = [];

      for (let idx = 0; idx < stockFiles.length; idx += 1) {
        const stockName = stockFiles[idx];
        const chosen = uploadedFiles[idx % uploadedFiles.length];
        const src = `${REMOTE_WALLPAPERS_DIR}/${chosen.remoteName}`;
        const dst = `${mountDir}/${stockName}`;
        rebuildCommands.push(`ln ${shellQuote(src)} ${shellQuote(dst)} 2>/dev/null || cp ${shellQuote(src)} ${shellQuote(dst)}`);
        manifestMapping[theme].push({ slot: stockName, file: chosen.remoteName, source: chosen.sourceFilename });
        totalSlotsMapped += 1;
      }
    }

    if (appArtFiles.length > 0) {
      const mountDir = `${REMOTE_MOUNTS_DIR}/${APP_ART_MOUNT_NAME}`;
      rebuildCommands.push(`mkdir -p ${shellQuote(mountDir)}`);
      manifestMapping[APP_ART_MOUNT_NAME] = [];
      for (let idx = 0; idx < appArtFiles.length; idx += 1) {
        const stockName = appArtFiles[idx];
        const chosen = uploadedFiles[(idx + 1) % uploadedFiles.length];
        const src = `${REMOTE_WALLPAPERS_DIR}/${chosen.remoteName}`;
        const dst = `${mountDir}/${stockName}`;
        rebuildCommands.push(`ln ${shellQuote(src)} ${shellQuote(dst)} 2>/dev/null || cp ${shellQuote(src)} ${shellQuote(dst)}`);
        manifestMapping[APP_ART_MOUNT_NAME].push({ slot: stockName, file: chosen.remoteName, source: chosen.sourceFilename });
        totalSlotsMapped += 1;
      }
    }

    // Dropbear rejects commands longer than ~9 KB, so stream the script through stdin.
    const rebuildRes = await execSsh(conn, 'sh -s', Buffer.from(`set -e\n${rebuildCommands.join('\n')}\n`, 'utf8'));
    if (rebuildRes.code !== 0) {
      throw new Error(`Failed building mount trees: ${rebuildRes.stderr.trim()}`);
    }
    log.push(`Mapped ${totalSlotsMapped} gallery slots across ${themeSlots.size} theme(s) via hardlinks`);

    const initScript = buildInitScript();
    await uploadTextAtomic(conn, sftp, initScript, REMOTE_INIT_SCRIPT_PATH, '755');
    log.push(`Installed boot script at ${REMOTE_INIT_SCRIPT_PATH}`);

    const manifest = {
      updatedAt: new Date().toISOString(),
      wallpapers: uploadedFiles.map((f) => ({ source: f.sourceFilename, staged: f.remoteName })),
      themes: [...themeSlots.keys()],
      totalSlotsMapped,
      mapping: manifestMapping,
    };
    await uploadTextAtomic(conn, sftp, `${JSON.stringify(manifest, null, 2)}\n`, REMOTE_MANIFEST_PATH, '644');
    await uploadTextAtomic(conn, sftp, '1\n', REMOTE_ENABLED_FLAG, '644');

    const mountNowRes = await execSsh(conn, `${shellQuote(REMOTE_INIT_SCRIPT_PATH)} --now`);
    if (mountNowRes.code !== 0) {
      throw new Error(`Mount script failed: ${mountNowRes.stderr.trim() || mountNowRes.stdout.trim()}`);
    }
    for (const line of mountNowRes.stdout.trim().split(/\r?\n/).filter(Boolean)) {
      log.push(line);
    }

    const status = await probeTvStatus(conn);
    const mountedThemes = [...themeSlots.keys()].filter((t) => status.activeMounts.includes(t));
    if (mountedThemes.length !== themeSlots.size) {
      throw new Error(
        `Mount verification incomplete. Expected [${[...themeSlots.keys()].join(', ')}], active [${status.activeMounts.join(', ')}].`,
      );
    }

    return {
      ok: true,
      injectedWallpapers: normalizedEntries.map((e) => e.filename),
      mountedThemes,
      totalSlotsMapped,
      status,
      log,
    };
  } finally {
    if (conn) {
      try {
        conn.end();
      } catch {
        // ignore
      }
    }
  }
}

export async function restoreStock(tvConfig, password = '') {
  const log = [];
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    log.push(`Connected to ${tvConfig.host}:${tvConfig.port || 22}`);

    await execSsh(conn, `rm -f ${shellQuote(REMOTE_ENABLED_FLAG)}`);
    log.push('Disabled boot auto-mount flag');

    const umountRes = await unmountAllGalleryThemes(conn);
    const lines = umountRes.stdout.trim().split(/\r?\n/).filter(Boolean);
    if (lines.length > 0) {
      log.push(...lines);
    } else {
      log.push('No active gallery bind mounts found');
    }

    const status = await probeTvStatus(conn);
    return {
      ok: true,
      status,
      log,
    };
  } finally {
    if (conn) {
      try {
        conn.end();
      } catch {
        // ignore
      }
    }
  }
}

async function ensureLocalKeypair(requestedKeyPath = '') {
  const sshDir = path.join(os.homedir(), '.ssh');
  let keyPath = expandHomePath(requestedKeyPath || '');

  if (keyPath) {
    try {
      await fs.access(keyPath);
    } catch {
      keyPath = '';
    }
  }

  if (!keyPath) {
    const defaultEd25519 = path.join(sshDir, 'id_ed25519');
    try {
      await fs.access(defaultEd25519);
      keyPath = defaultEd25519;
    } catch {
      keyPath = path.join(sshDir, 'lginjector_ed25519');
      try {
        await fs.access(keyPath);
      } catch {
        await fs.mkdir(sshDir, { recursive: true, mode: 0o700 });
        await execFileAsync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-C', 'lginjector', '-f', keyPath]);
      }
    }
  }

  const pubPath = `${keyPath}.pub`;
  let publicKey = '';
  try {
    publicKey = (await fs.readFile(pubPath, 'utf8')).trim();
  } catch {
    const { stdout } = await execFileAsync('ssh-keygen', ['-y', '-f', keyPath]);
    publicKey = stdout.trim();
  }

  if (!publicKey) {
    throw new Error(`Could not extract public key for ${keyPath}.`);
  }

  return { privateKeyPath: keyPath, publicKey };
}

function sendTelnetCommand(host, telnetPort, command, sentinel, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let bufferText = '';
    let commandSent = false;
    let loginSent = false;
    let settled = false;

    const finish = (err, output) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(sendFallbackTimer);
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      if (err) reject(err);
      else resolve(output);
    };

    const sendCommandOnce = () => {
      if (commandSent || settled) return;
      commandSent = true;
      socket.write(`${command}\n`);
    };

    const timer = setTimeout(() => {
      finish(new Error(`Telnet key authorization timed out after ${timeoutMs}ms on ${host}:${telnetPort}.`));
    }, timeoutMs);

    let sendFallbackTimer = null;

    socket.on('connect', () => {
      sendFallbackTimer = setTimeout(sendCommandOnce, 700);
    });

    socket.on('data', (chunk) => {
      // Reply WONT/DONT to Telnet IAC option negotiations so BusyBox telnetd proceeds.
      const replies = [];
      const cleanBytes = [];
      for (let i = 0; i < chunk.length; i += 1) {
        if (chunk[i] === 0xff && i + 2 < chunk.length) {
          const cmd = chunk[i + 1];
          const opt = chunk[i + 2];
          if (cmd === 0xfd) {
            replies.push(0xff, 0xfc, opt);
          } else if (cmd === 0xfb) {
            replies.push(0xff, 0xfe, opt);
          }
          i += 2;
          continue;
        }
        cleanBytes.push(chunk[i]);
      }

      if (replies.length > 0) {
        socket.write(Buffer.from(replies));
      }

      const text = Buffer.from(cleanBytes).toString('utf8');
      bufferText += text;

      if (!loginSent && /login:\s*$/i.test(bufferText)) {
        loginSent = true;
        socket.write('root\n');
        return;
      }

      if (!commandSent && /[#\$]\s*$/.test(bufferText)) {
        sendCommandOnce();
      }

      if (bufferText.includes(sentinel)) {
        socket.write('exit\n');
        finish(null, bufferText);
      }
    });

    socket.once('error', (err) => {
      finish(new Error(`Telnet connection to ${host}:${telnetPort} failed: ${err.message}`));
    });

    socket.once('close', () => {
      if (!settled) {
        if (bufferText.includes(sentinel)) {
          finish(null, bufferText);
        } else {
          finish(new Error(`Telnet connection closed before key authorization completed.`));
        }
      }
    });

    socket.connect(telnetPort, host);
  });
}

export async function authorizeKeyViaTelnet({
  host,
  sshPort = 22,
  telnetPort = 23,
  username = 'root',
  privateKeyPath = '',
}) {
  if (!host) {
    throw new Error('TV host is required to authorize SSH key.');
  }

  const keypair = await ensureLocalKeypair(privateKeyPath);
  const sentinel = '__LGINJECTOR_KEY_OK__';
  const quotedKey = shellQuote(keypair.publicKey);
  const cmd = [
    'mkdir -p /home/root/.ssh',
    'chmod 700 /home/root/.ssh',
    `(grep -qxF ${quotedKey} /home/root/.ssh/authorized_keys 2>/dev/null || printf '%s\\n' ${quotedKey} >> /home/root/.ssh/authorized_keys)`,
    'chmod 600 /home/root/.ssh/authorized_keys',
    `echo ${sentinel}`,
  ].join(' && ');

  await sendTelnetCommand(host, Number(telnetPort) || 23, cmd, sentinel);

  let sshVerified = false;
  let verifyMessage = 'Public key installed via Telnet.';
  let conn;
  try {
    conn = await connectSsh(
      {
        host,
        port: Number(sshPort) || 22,
        username,
        authMode: 'key',
        privateKeyPath: keypair.privateKeyPath,
      },
      '',
    );
    const check = await execSsh(conn, 'echo ok');
    sshVerified = check.code === 0 && check.stdout.trim() === 'ok';
    verifyMessage = sshVerified
      ? 'SSH key installed via Telnet and verified over SSH.'
      : 'SSH key installed via Telnet, but SSH check returned unexpected output.';
  } catch (err) {
    verifyMessage = `SSH key installed via Telnet, but SSH verification failed: ${err.message}`;
  } finally {
    if (conn) {
      try {
        conn.end();
      } catch {
        // ignore
      }
    }
  }

  return {
    ok: true,
    privateKeyPath: keypair.privateKeyPath,
    publicKey: keypair.publicKey,
    sshVerified,
    message: verifyMessage,
  };
}

// ---- custom application management ------------------------------------------

export const REMOTE_APP_DIR = '/media/developer/apps/usr/palm/applications';
export const REMOTE_IPK_TMP_DIR = '/media/developer/temp';
const APP_ID_RE = /^[a-z0-9][a-z0-9._-]{1,127}$/;

function assertAppId(id) {
  if (typeof id !== 'string' || !APP_ID_RE.test(id)) {
    throw new Error(`Invalid app id: ${id}`);
  }
}

function analyzeLunaOutput(text) {
  const lower = text.toLowerCase();
  if (/"returnvalue"\s*:\s*false/.test(lower) || lower.includes('failed') || /"errorcode"\s*:\s*-?[1-9]/.test(lower)) {
    return 'failed';
  }
  if (lower.includes('installed') || lower.includes('removed') || lower.includes('"success"') || lower.includes('"status":"complete"')) {
    return 'success';
  }
  return 'pending';
}

async function runLunaSubscription(conn, uri, payload, timeoutSec = 90) {
  const logFile = `/tmp/lginjector-luna-${process.pid}-${Date.now()}.log`;
  const payloadJson = JSON.stringify(payload);
  const start = [
    `luna-send -i -f ${shellQuote(uri)} ${shellQuote(payloadJson)} > ${shellQuote(logFile)} 2>&1 &`,
    'LPID=$!',
    'i=0',
    `while [ $i -lt ${timeoutSec} ]; do`,
    '  sleep 1; i=$((i+1))',
    `  if grep -qiE 'installed|removed|failed|"returnValue" *: *false|"errorCode" *: *-?[1-9]' ${shellQuote(logFile)} 2>/dev/null; then sleep 1; break; fi`,
    `  kill -0 $LPID 2>/dev/null || break`,
    'done',
    'kill $LPID 2>/dev/null',
    `cat ${shellQuote(logFile)}`,
    `rm -f ${shellQuote(logFile)}`,
  ].join('\n');
  const res = await execSsh(conn, `sh -c ${shellQuote(start)}`);
  const output = `${res.stdout}${res.stderr}`.trim();
  return { output, state: analyzeLunaOutput(output) };
}

export async function listInstalledApps(tvConfig, password = '') {
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    const script = [
      `for d in ${shellQuote(REMOTE_APP_DIR)}/*/; do`,
      '  [ -f "$d/appinfo.json" ] || continue',
      '  echo "@@APP@@"',
      '  cat "$d/appinfo.json"',
      '  echo',
      'done',
    ].join('\n');
    const res = await execSsh(conn, `sh -c ${shellQuote(script)}`);
    const apps = [];
    for (const chunk of res.stdout.split('@@APP@@').slice(1)) {
      try {
        const info = JSON.parse(chunk.trim());
        if (info?.id) {
          apps.push({
            id: info.id,
            title: info.title || info.id,
            version: info.version || '',
            type: info.type || '',
            vendor: info.vendor || '',
          });
        }
      } catch {
        // skip unreadable appinfo
      }
    }
    return { ok: true, apps };
  } finally {
    if (conn) {
      try {
        conn.end();
      } catch {
        // ignore
      }
    }
  }
}

export async function installApp(tvConfig, password, pkg) {
  assertAppId(pkg?.id);
  const log = [];
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    log.push(`Connected to ${tvConfig.host}:${tvConfig.port || 22}`);

    let sftp = null;
    try {
      sftp = await openSftp(conn);
    } catch {
      log.push('SFTP unavailable; using SSH stream transfer fallback');
    }

    const mk = await execSsh(conn, `mkdir -p ${shellQuote(REMOTE_IPK_TMP_DIR)}`);
    if (mk.code !== 0) throw new Error(`Cannot create ${REMOTE_IPK_TMP_DIR}: ${mk.stderr.trim()}`);

    const remoteIpk = `${REMOTE_IPK_TMP_DIR}/${pkg.id}.ipk`;
    await uploadFileAtomic(conn, sftp, pkg.path, remoteIpk);
    log.push(`Uploaded ${pkg.id}@${pkg.version} (${pkg.size} bytes)`);

    const result = await runLunaSubscription(conn, 'luna://com.webos.appInstallService/dev/install', {
      id: pkg.id,
      ipkUrl: remoteIpk,
      subscribe: true,
    });
    await execSsh(conn, `rm -f ${shellQuote(remoteIpk)}`).catch(() => {});

    if (result.state !== 'success') {
      throw new Error(
        result.state === 'failed'
          ? `webOS rejected the package: ${result.output.slice(-400)}`
          : `Install did not confirm in time: ${result.output.slice(-400) || 'no output'}`,
      );
    }
    log.push(`Installed ${pkg.id}`);
    return { ok: true, id: pkg.id, version: pkg.version, log };
  } finally {
    if (conn) {
      try {
        conn.end();
      } catch {
        // ignore
      }
    }
  }
}

export async function removeApp(tvConfig, password, id) {
  assertAppId(id);
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    const result = await runLunaSubscription(conn, 'luna://com.webos.appInstallService/dev/remove', {
      id,
      subscribe: true,
    });
    if (result.state === 'failed') {
      throw new Error(`webOS could not remove ${id}: ${result.output.slice(-400)}`);
    }
    return { ok: true, id, output: result.output };
  } finally {
    if (conn) {
      try {
        conn.end();
      } catch {
        // ignore
      }
    }
  }
}

export async function launchApp(tvConfig, password, id) {
  assertAppId(id);
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    const res = await execSsh(
      conn,
      `luna-send -n 1 luna://com.webos.service.applicationmanager/launch ${shellQuote(JSON.stringify({ id }))}`,
    );
    const out = `${res.stdout}${res.stderr}`.trim();
    if (/"returnValue"\s*:\s*false/.test(out)) throw new Error(`Launch failed: ${out}`);
    return { ok: true, id, output: out };
  } finally {
    if (conn) {
      try {
        conn.end();
      } catch {
        // ignore
      }
    }
  }
}

// ---- Home launcher themes -----------------------------------------------------
//
// The Home bar (com.webos.app.home) is a QML app that webOS restores from a CRIU snapshot. Everything
// the snapshot already loaded (GlobalStyle, the ribbon, ...) is frozen in it, so a theme has to:
// bind-mount patched QML over the launcher, drop the snapshot the same way LG's own scripts do
// (remove its pgid), and cold-start Home once so webOS dumps a fresh snapshot that contains the theme.

export const HOME_QML_DIR = '/usr/palm/applications/com.webos.app.home/qml';
export const REMOTE_HOME_THEME_DIR = `${REMOTE_BASE_DIR}/home-theme`;
export const REMOTE_THEME_INIT_SCRIPT_PATH = '/var/lib/webosbrew/init.d/31-lginjector-theme';
const HOME_SNAPSHOT_TMP = '/tmp/checkpoint/com.webos.app.home';
const HOME_SNAPSHOT_EMMC = '/mnt/lg/cmn_data/checkpoint/com.webos.app.home';
const ROOT_VIEW_DIR = '/tmp/lginjector-rootview';

function closeQuietly(conn) {
  if (!conn) return;
  try {
    conn.end();
  } catch {
    // ignore
  }
}

function execSshBuffer(conn, command) {
  return new Promise((resolve, reject) => {
    conn.exec(command, (err, stream) => {
      if (err) return reject(err);
      const chunks = [];
      let stderr = '';
      stream.on('data', (chunk) => chunks.push(chunk));
      stream.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
      });
      stream.once('close', (code) => resolve({ code: code ?? 0, stdout: Buffer.concat(chunks), stderr }));
      stream.once('error', reject);
    });
  });
}

let scriptCounter = 0;

// Scripts go to a file first: tools such as luna-send read stdin and would swallow the rest of a piped script.
async function runScript(conn, lines) {
  const file = `/tmp/lginjector-${process.pid}-${(scriptCounter += 1)}.sh`;
  return execSsh(
    conn,
    `cat > ${file} && sh ${file} </dev/null; rc=$?; rm -f ${file}; exit $rc`,
    Buffer.from(`${lines.join('\n')}\n`, 'utf8'),
  );
}

const THEME_SHELL_VARS = [
  `B=${shellQuote(REMOTE_HOME_THEME_DIR)}`,
  `H=${shellQuote(HOME_QML_DIR)}`,
  `C=${shellQuote(HOME_SNAPSHOT_TMP)}`,
  `E=${shellQuote(HOME_SNAPSHOT_EMMC)}`,
];

const UNMOUNT_HOME_LINES = [
  't=0',
  'while grep -q " $H " /proc/mounts && [ "$t" -lt 10 ]; do umount "$H" 2>/dev/null || umount -l "$H" 2>/dev/null || break; t=$((t + 1)); done',
];

const STOP_HOME_LINES = [
  'kill $(pidof com.webos.app.home) 2>/dev/null',
  'w=0',
  'while pidof com.webos.app.home >/dev/null && [ "$w" -lt 10 ]; do sleep 1; w=$((w + 1)); done',
];

const PRELOAD_HOME = `luna-send -n 1 luna://com.webos.service.applicationmanager/launch '{"id":"com.webos.app.home","preload":"full"}' >/dev/null`;
const SHOW_HOME = `luna-send -n 1 luna://com.webos.service.applicationmanager/launch '{"id":"com.webos.app.home"}' >/dev/null`;

// Cold start: no snapshot to restore, so Home reads every QML file from disk and webOS dumps a new snapshot.
// SAM needs a moment to notice the old process died before it accepts a new launch.
const COLD_START_HOME_LINES = [
  'rm -f "$C/pgid" "$E/pgid"',
  ...STOP_HOME_LINES,
  'for attempt in 1 2 3; do',
  '  sleep 2',
  `  ${PRELOAD_HOME}`,
  '  w=0',
  '  while ! pidof com.webos.app.home >/dev/null && [ "$w" -lt 8 ]; do sleep 1; w=$((w + 1)); done',
  '  pidof com.webos.app.home >/dev/null && break',
  'done',
  'pidof com.webos.app.home >/dev/null || { echo "Home did not start" >&2; exit 6; }',
  'w=0',
  'while [ ! -f "$E/pgid" ] && [ "$w" -lt 30 ]; do sleep 1; w=$((w + 1)); done',
  '[ -f "$E/pgid" ] && cp "$E/MD5SUM" "$B/snapshot.md5" 2>/dev/null',
  'true',
];

export function buildThemeInitScript() {
  return [
    '#!/bin/sh',
    ...THEME_SHELL_VARS,
    '[ -f "$B/enabled" ] || exit 0',
    '[ -f "$B/qml/main.qml" ] || exit 0',
    '(',
    '  i=0',
    '  while [ ! -f "$H/main.qml" ] && [ "$i" -lt 60 ]; do sleep 1; i=$((i + 1)); done',
    '  [ -f "$H/main.qml" ] || exit 0',
    '  if [ "$(cat /etc/starfish-release 2>/dev/null)" != "$(cat "$B/firmware" 2>/dev/null)" ]; then',
    '    rm -f "$B/enabled"',
    '    exit 0',
    '  fi',
    '  grep -q " $H " /proc/mounts || mount --bind "$B/qml" "$H" || exit 0',
    '  w=0',
    '  while ! pidof com.webos.app.home >/dev/null && [ "$w" -lt 90 ]; do sleep 1; w=$((w + 1)); done',
    '  if [ -f "$E/pgid" ] && cmp -s "$E/MD5SUM" "$B/snapshot.md5"; then',
    ...STOP_HOME_LINES.map((l) => `    ${l}`),
    `    ${PRELOAD_HOME}`,
    '  else',
    ...COLD_START_HOME_LINES.map((l) => `    ${l}`),
    '  fi',
    ') >/dev/null 2>&1 &',
    'exit 0',
    '',
  ].join('\n');
}

async function captureScreenPng(conn, method = 'GRAPHIC') {
  const remote = `/tmp/lginjector-capture-${process.pid}.png`;
  const payload = JSON.stringify({ path: remote, width: 1920, height: 1080, method, format: 'PNG' });
  const res = await execSsh(conn, `luna-send -n 1 luna://com.webos.service.tv.capture/executeOneShot ${shellQuote(payload)}`);
  if (!/"returnValue"\s*:\s*true/.test(res.stdout)) throw new Error(`Screen capture failed: ${res.stdout.trim() || res.stderr.trim()}`);
  const file = await execSshBuffer(conn, `cat ${shellQuote(remote)}; rm -f ${shellQuote(remote)}`);
  if (file.code !== 0 || file.stdout.length === 0) throw new Error('Screen capture produced no image.');
  return file.stdout;
}

// A launcher whose QML failed to load leaves the bottom of the UI layer empty.
export async function homeLooksRendered(png) {
  const { default: sharp } = await import('sharp');
  const stats = await sharp(png).extract({ left: 0, top: 820, width: 1920, height: 260 }).stats();
  return Math.max(...stats.channels.slice(0, 3).map((c) => c.stdev)) > 10;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function showHomeAndCapture(conn, timeoutMs = 15000) {
  await runScript(conn, [SHOW_HOME]);
  const deadline = Date.now() + timeoutMs;
  await sleep(2500);
  while (Date.now() < deadline) {
    const png = await captureScreenPng(conn).catch(() => null);
    if (png && (await homeLooksRendered(png))) {
      await sleep(1500);
      return (await captureScreenPng(conn).catch(() => null)) || png;
    }
    await sleep(1500);
  }
  return null;
}

async function toPreviewDataUrl(png) {
  const { default: sharp } = await import('sharp');
  const jpg = await sharp(png).resize(1280).jpeg({ quality: 82 }).toBuffer();
  return `data:image/jpeg;base64,${jpg.toString('base64')}`;
}

export async function captureTvScreen(tvConfig, password = '', method = 'DISPLAY') {
  if (!['DISPLAY', 'GRAPHIC'].includes(method)) throw new Error(`Unknown capture method ${method}`);
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    return await captureScreenPng(conn, method);
  } finally {
    closeQuietly(conn);
  }
}

export async function getHomeThemeStatus(tvConfig, password = '') {
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    const res = await runScript(conn, [
      ...THEME_SHELL_VARS,
      'grep -q " $H " /proc/mounts && echo mounted=1 || echo mounted=0',
      '[ -f "$B/enabled" ] && echo enabled=1 || echo enabled=0',
      'echo "@@ACTIVE@@"',
      'cat "$B/active.json" 2>/dev/null',
    ]);
    const [head, activeRaw = ''] = res.stdout.split('@@ACTIVE@@');
    let active = null;
    try {
      active = activeRaw.trim() ? JSON.parse(activeRaw) : null;
    } catch {
      active = null;
    }
    const mounted = /mounted=1/.test(head);
    const enabled = /enabled=1/.test(head);
    return { ok: true, mounted, enabled, active: mounted && enabled ? active : null };
  } finally {
    closeQuietly(conn);
  }
}

async function restoreStockLauncher(conn) {
  return runScript(conn, [
    ...THEME_SHELL_VARS,
    ...UNMOUNT_HOME_LINES,
    'rm -f "$B/enabled" "$B/active.json" "$B/snapshot.md5"',
    'grep -q " $H " /proc/mounts && { echo "launcher is still mounted" >&2; exit 5; }',
    ...COLD_START_HOME_LINES,
  ]);
}

export async function applyHomeTheme(tvConfig, password, theme, { applyPatches, patchedFiles }) {
  const log = [];
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    log.push(`Connected to ${tvConfig.host}:${tvConfig.port || 22}`);

    const staging = `${REMOTE_HOME_THEME_DIR}/staging`;
    // A non-recursive bind of / shows the stock launcher even while a theme is mounted over it.
    const prep = await runScript(conn, [
      'set -e',
      `[ -f ${shellQuote(`${HOME_QML_DIR}/main.qml`)} ] || { echo "Home launcher QML not found at ${HOME_QML_DIR}" >&2; exit 3; }`,
      `mkdir -p ${shellQuote(REMOTE_HOME_THEME_DIR)} ${shellQuote(ROOT_VIEW_DIR)}`,
      `grep -q " ${ROOT_VIEW_DIR} " /proc/mounts || mount --bind / ${shellQuote(ROOT_VIEW_DIR)}`,
      `rm -rf ${shellQuote(staging)}`,
      `mkdir -p ${shellQuote(staging)}`,
      `cp -a ${shellQuote(`${ROOT_VIEW_DIR}${HOME_QML_DIR}`)}/. ${shellQuote(staging)}/`,
      `umount ${shellQuote(ROOT_VIEW_DIR)}`,
    ]);
    if (prep.code !== 0) throw new Error(`Could not copy the stock launcher: ${prep.stderr.trim() || `exit ${prep.code}`}`);
    log.push('Copied the stock Home launcher from the TV');

    const sources = new Map();
    for (const rel of patchedFiles) {
      const res = await execSshBuffer(conn, `cat ${shellQuote(`${staging}/${rel}`)}`);
      if (res.code === 0) sources.set(rel, res.stdout.toString('utf8'));
    }
    const patched = applyPatches(sources);
    log.push(`Patched ${patched.size} launcher file(s) for ${theme.name}`);

    let sftp = null;
    try {
      sftp = await openSftp(conn);
    } catch {
      sftp = null;
    }
    for (const [rel, content] of patched) {
      const remote = `${staging}/${rel}`;
      await execSsh(conn, `mkdir -p ${shellQuote(path.posix.dirname(remote))}`);
      await uploadTextAtomic(conn, sftp, content, remote);
    }

    const active = {
      id: theme.id,
      name: theme.name,
      version: theme.version,
      options: theme.options || {},
      appliedAt: new Date().toISOString(),
    };
    const swap = await runScript(conn, [
      ...THEME_SHELL_VARS,
      ...UNMOUNT_HOME_LINES,
      'rm -rf "$B/qml.prev"',
      '[ -d "$B/qml" ] && mv "$B/qml" "$B/qml.prev"',
      'mv "$B/staging" "$B/qml"',
      'mount --bind "$B/qml" "$H" || { echo "bind mount failed" >&2; exit 4; }',
      `printf '%s' ${shellQuote(JSON.stringify(active))} > "$B/active.json"`,
      'cat /etc/starfish-release > "$B/firmware"',
      'touch "$B/enabled"',
      'rm -rf "$B/qml.prev"',
    ]);
    if (swap.code !== 0) throw new Error(`Could not mount the theme: ${swap.stderr.trim() || `exit ${swap.code}`}`);
    await uploadTextAtomic(conn, sftp, buildThemeInitScript(), REMOTE_THEME_INIT_SCRIPT_PATH, '755');
    log.push(`Mounted ${theme.name} over the launcher and installed ${REMOTE_THEME_INIT_SCRIPT_PATH}`);

    const cold = await runScript(conn, [...THEME_SHELL_VARS, ...COLD_START_HOME_LINES]);
    const png = cold.code === 0 ? await showHomeAndCapture(conn) : null;
    if (!png) {
      await restoreStockLauncher(conn);
      await runScript(conn, [SHOW_HOME]);
      throw new Error(`The Home bar did not render with ${theme.name}, so LG Injector restored the stock launcher.`);
    }
    log.push('Cold-started the Home bar with the theme and saved a new launcher snapshot');
    return { ok: true, active, log, screenshot: await toPreviewDataUrl(png) };
  } finally {
    closeQuietly(conn);
  }
}

export async function restoreHomeTheme(tvConfig, password = '') {
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    const res = await restoreStockLauncher(conn);
    if (res.code !== 0) throw new Error(`Restore failed: ${res.stderr.trim() || `exit ${res.code}`}`);
    await runScript(conn, [SHOW_HOME]);
    return { ok: true, log: ['Unmounted the theme and cold-started the stock Home launcher'] };
  } finally {
    closeQuietly(conn);
  }
}

// ---- custom app icons ---------------------------------------------------------
//
// A custom icon is bind-mounted over every icon file an app declares (Home draws mediumLargeIcon, then
// largeIcon, then icon), so nothing of the app itself is modified. The mounts are listed in a file that an
// init.d script replays after each boot. Home keeps decoded icons in its snapshot, hence the cold start.

export const REMOTE_ICONS_DIR = `${REMOTE_BASE_DIR}/icons`;
export const REMOTE_ICON_MOUNTS_FILE = `${REMOTE_ICONS_DIR}/mounts`;
export const REMOTE_ICONS_INIT_SCRIPT_PATH = '/var/lib/webosbrew/init.d/32-lginjector-icons';
const SAFE_TV_PATH = /^\/[A-Za-z0-9._/+-]+$/;

export function buildIconsInitScript() {
  return [
    '#!/bin/sh',
    `F=${shellQuote(REMOTE_ICON_MOUNTS_FILE)}`,
    '[ -f "$F" ] || exit 0',
    '(',
    '  i=0',
    '  while [ "$i" -lt 90 ]; do',
    '    pending=0',
    '    while read -r id src dst; do',
    '      [ -n "$dst" ] || continue',
    '      grep -q " $dst " /proc/mounts && continue',
    '      if [ -f "$src" ] && [ -f "$dst" ]; then mount --bind "$src" "$dst"; else pending=1; fi',
    '    done < "$F"',
    '    [ "$pending" = 0 ] && break',
    '    sleep 2; i=$((i + 2))',
    '  done',
    ') >/dev/null 2>&1 &',
    'exit 0',
    '',
  ].join('\n');
}

export function parseIconMounts(text) {
  return String(text || '')
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length === 3 && parts.every(Boolean))
    .map(([appId, src, dst]) => ({ appId, src, dst }));
}

function cleanIconPath(value) {
  if (typeof value !== 'string' || !value) return '';
  const p = value.replace(/^file:\/\//, '');
  return SAFE_TV_PATH.test(p) && !p.includes('..') ? p : '';
}

// Binary-safe multi-file read over one SSH exec: each file is prefixed with "@@F <size>\n".
async function readRemoteFiles(conn, paths) {
  if (paths.length === 0) return new Map();
  const script = paths
    .map((p) => `f=${shellQuote(p)}; if [ -f "$f" ]; then printf '@@F %s\\n' "$(wc -c < "$f")"; cat "$f"; else printf '@@F -1\\n'; fi`)
    .join('\n');
  const res = await execSshBuffer(conn, `sh -c ${shellQuote(script)}`);
  const out = new Map();
  let pos = 0;
  for (const p of paths) {
    const nl = res.stdout.indexOf(0x0a, pos);
    if (nl === -1 || res.stdout.toString('latin1', pos, pos + 4) !== '@@F ') break;
    const size = parseInt(res.stdout.toString('latin1', pos + 4, nl).trim(), 10);
    pos = nl + 1;
    if (size >= 0) {
      out.set(p, res.stdout.subarray(pos, pos + size));
      pos += size;
    }
  }
  return out;
}

async function readLaunchPoints(conn) {
  const res = await execSsh(conn, `luna-send -n 1 luna://com.webos.service.applicationmanager/listLaunchPoints '{}'`);
  let data;
  try {
    data = JSON.parse(res.stdout);
  } catch {
    throw new Error(`Could not list the TV's apps: ${res.stdout.trim().slice(0, 200) || res.stderr.trim()}`);
  }
  if (!data.returnValue) throw new Error(`Could not list the TV's apps: ${data.errorText || 'unknown error'}`);
  return (data.launchPoints || [])
    .map((lp) => {
      const iconPaths = [...new Set([lp.mediumLargeIcon, lp.largeIcon, lp.icon].map(cleanIconPath).filter(Boolean))];
      return { appId: lp.id, launchPointId: lp.launchPointId, title: lp.title || lp.id, iconPaths };
    })
    .filter((lp) => lp.appId && APP_ID_RE.test(lp.appId) && lp.iconPaths.length > 0);
}

async function readIconMounts(conn) {
  const res = await execSsh(conn, `cat ${shellQuote(REMOTE_ICON_MOUNTS_FILE)} 2>/dev/null`);
  return parseIconMounts(res.stdout);
}

async function toThumbnail(bytes) {
  const { default: sharp } = await import('sharp');
  const png = await sharp(bytes).resize(96, 96, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  return `data:image/png;base64,${png.toString('base64')}`;
}

export async function listAppIcons(tvConfig, password = '') {
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    const launchPoints = await readLaunchPoints(conn);
    const custom = new Set((await readIconMounts(conn)).map((m) => m.appId));
    const files = await readRemoteFiles(conn, launchPoints.map((lp) => lp.iconPaths[0]));
    const apps = [];
    const seen = new Set();
    for (const lp of launchPoints) {
      if (seen.has(lp.appId)) continue;
      seen.add(lp.appId);
      const bytes = files.get(lp.iconPaths[0]);
      apps.push({
        id: lp.appId,
        title: lp.title,
        custom: custom.has(lp.appId),
        icon: bytes ? await toThumbnail(bytes).catch(() => '') : '',
      });
    }
    return { ok: true, apps: apps.sort((a, b) => a.title.localeCompare(b.title)) };
  } finally {
    closeQuietly(conn);
  }
}

async function remountIcons(conn, sftp, mounts, changedDsts) {
  const lines = [
    `F=${shellQuote(REMOTE_ICON_MOUNTS_FILE)}`,
    ...changedDsts.map((dst) => `while grep -q ${shellQuote(` ${dst} `)} /proc/mounts; do umount ${shellQuote(dst)} 2>/dev/null || umount -l ${shellQuote(dst)} || break; done`),
    ...mounts
      .filter((m) => changedDsts.includes(m.dst))
      .map((m) => `mount --bind ${shellQuote(m.src)} ${shellQuote(m.dst)} || { echo "could not mount over ${m.dst}" >&2; exit 4; }`),
  ];
  const res = await runScript(conn, lines);
  if (res.code !== 0) throw new Error(`Could not swap the icon: ${res.stderr.trim() || `exit ${res.code}`}`);
  await uploadTextAtomic(conn, sftp, mounts.map((m) => `${m.appId} ${m.src} ${m.dst}`).join('\n') + '\n', REMOTE_ICON_MOUNTS_FILE, '644');
  await uploadTextAtomic(conn, sftp, buildIconsInitScript(), REMOTE_ICONS_INIT_SCRIPT_PATH, '755');
}

async function coldStartHome(conn) {
  const res = await runScript(conn, [...THEME_SHELL_VARS, ...COLD_START_HOME_LINES]);
  await runScript(conn, [SHOW_HOME]).catch(() => {});
  if (res.code !== 0) throw new Error('The icon was changed, but the Home bar did not restart. Restart the TV to see it.');
}

async function openSftpQuietly(conn) {
  try {
    return await openSftp(conn);
  } catch {
    return null;
  }
}

export async function setAppIcon(tvConfig, password, appId, imageBytes) {
  assertAppId(appId);
  const { default: sharp } = await import('sharp');
  await sharp(imageBytes).metadata().catch(() => {
    throw new Error('That file is not an image LG Injector can read (use PNG, JPG or WebP).');
  });
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    const lps = (await readLaunchPoints(conn)).filter((lp) => lp.appId === appId);
    if (lps.length === 0) throw new Error(`${appId} is not installed on the TV.`);
    const dsts = [...new Set(lps.flatMap((lp) => lp.iconPaths))];
    const originals = await readRemoteFiles(conn, dsts);
    const dir = `${REMOTE_ICONS_DIR}/${appId}`;
    const mk = await execSsh(conn, `mkdir -p ${shellQuote(dir)}`);
    if (mk.code !== 0) throw new Error(`Cannot create ${dir}: ${mk.stderr.trim()}`);

    const fresh = [];
    for (const [i, dst] of dsts.entries()) {
      const meta = originals.get(dst) ? await sharp(originals.get(dst)).metadata().catch(() => ({})) : {};
      const width = meta.width || 256;
      const height = meta.height || width;
      const png = await sharp(imageBytes)
        .resize(width, height, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();
      const src = `${dir}/${i}.png`;
      const up = await execSsh(conn, `cat > ${shellQuote(`${src}.tmp`)} && mv -f ${shellQuote(`${src}.tmp`)} ${shellQuote(src)}`, png);
      if (up.code !== 0) throw new Error(`Could not upload the icon: ${up.stderr.trim()}`);
      fresh.push({ appId, src, dst });
    }

    const mounts = [...(await readIconMounts(conn)).filter((m) => m.appId !== appId && !dsts.includes(m.dst)), ...fresh];
    await remountIcons(conn, await openSftpQuietly(conn), mounts, dsts);
    await coldStartHome(conn);
    return { ok: true, id: appId, files: dsts.length };
  } finally {
    closeQuietly(conn);
  }
}

export async function resetAppIcon(tvConfig, password, appId) {
  assertAppId(appId);
  let conn;
  try {
    conn = await connectSsh(tvConfig, password);
    const all = await readIconMounts(conn);
    const dsts = all.filter((m) => m.appId === appId).map((m) => m.dst);
    if (dsts.length === 0) return { ok: true, id: appId, files: 0 };
    await remountIcons(conn, await openSftpQuietly(conn), all.filter((m) => m.appId !== appId), dsts);
    await execSsh(conn, `rm -rf ${shellQuote(`${REMOTE_ICONS_DIR}/${appId}`)}`);
    await coldStartHome(conn);
    return { ok: true, id: appId, files: dsts.length };
  } finally {
    closeQuietly(conn);
  }
}
