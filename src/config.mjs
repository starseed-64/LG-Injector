import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');
export const VALID_THEMES = ['spring', 'artgallery', 'artphotos'];
export const VALID_FITS = ['cover', 'contain'];
export const VALID_AUTH_MODES = ['key', 'password'];

const PREFERRED_KEY_NAMES = ['lginjector_ed25519', 'id_ed25519', 'id_rsa', 'id_ecdsa'];
const EXCLUDED_SSH_FILES = new Set([
  'config',
  'authorized_keys',
  'authorized_keys2',
  'environment',
  'rc',
  '.DS_Store',
  'Thumbs.db',
]);

let moduleSessionPassword = '';
const writeQueues = new Map();

export function getSessionPassword() {
  return moduleSessionPassword;
}

export function setSessionPassword(password) {
  moduleSessionPassword = typeof password === 'string' ? password : '';
}

export function expandHomePath(filePath) {
  if (typeof filePath !== 'string' || !filePath) return '';
  if (filePath === '~') return os.homedir();
  if (filePath.startsWith('~/') || filePath.startsWith('~\\')) {
    return path.join(os.homedir(), filePath.slice(2));
  }
  return filePath;
}

export function detectSshKeys(sshDir = path.join(os.homedir(), '.ssh')) {
  let entries;
  try {
    entries = fsSync.readdirSync(sshDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const candidates = [];
  for (const entry of entries) {
    const name = entry.name;
    if (name.endsWith('.pub') || name.startsWith('known_hosts') || EXCLUDED_SSH_FILES.has(name)) {
      continue;
    }
    const fullPath = path.join(sshDir, name);
    try {
      const stat = fsSync.statSync(fullPath);
      if (!stat.isFile()) continue;
      candidates.push({ name, fullPath });
    } catch {
      continue;
    }
  }

  candidates.sort((a, b) => {
    const ai = PREFERRED_KEY_NAMES.indexOf(a.name);
    const bi = PREFERRED_KEY_NAMES.indexOf(b.name);
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    return a.name.localeCompare(b.name);
  });

  return candidates.map((c) => c.fullPath);
}

export function autoPickPrivateKey(sshDir = path.join(os.homedir(), '.ssh')) {
  for (const name of ['lginjector_ed25519', 'id_ed25519', 'id_rsa']) {
    const candidate = path.join(sshDir, name);
    try {
      if (fsSync.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      continue;
    }
  }
  return '';
}

export function createDefaultConfig(sshDir) {
  return {
    tv: {
      host: '192.168.178.32',
      port: 22,
      username: 'root',
      authMode: 'key',
      privateKeyPath: autoPickPrivateKey(sshDir),
      themes: [...VALID_THEMES],
    },
    wallpapers: [],
  };
}

export function getConfigPath(rootDir = DEFAULT_ROOT_DIR) {
  return path.join(rootDir, 'config.json');
}

function makeValidationError(message) {
  const err = new Error(message);
  err.statusCode = 400;
  err.code = 'VALIDATION_ERROR';
  return err;
}

export function validateTvConfig(input, { strict = false, sshDir } = {}) {
  const defaults = createDefaultConfig(sshDir).tv;
  const raw = input && typeof input === 'object' ? input : {};

  let host = defaults.host;
  if (raw.host !== undefined) {
    if (typeof raw.host !== 'string' || !raw.host.trim() || /[\s\0]/.test(raw.host.trim())) {
      if (strict) throw makeValidationError('TV host must be a valid hostname or IP address.');
    } else {
      host = raw.host.trim();
    }
  }

  let port = defaults.port;
  if (raw.port !== undefined) {
    const parsedPort = Number(raw.port);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      if (strict) throw makeValidationError('SSH port must be an integer between 1 and 65535.');
    } else {
      port = parsedPort;
    }
  }

  let username = defaults.username;
  if (raw.username !== undefined) {
    if (typeof raw.username !== 'string' || !raw.username.trim() || /[\s\0]/.test(raw.username.trim())) {
      if (strict) throw makeValidationError('SSH username must be a non-empty string without spaces.');
    } else {
      username = raw.username.trim();
    }
  }

  let authMode = defaults.authMode;
  if (raw.authMode !== undefined) {
    if (!VALID_AUTH_MODES.includes(raw.authMode)) {
      if (strict) throw makeValidationError(`authMode must be one of: ${VALID_AUTH_MODES.join(', ')}.`);
    } else {
      authMode = raw.authMode;
    }
  }

  let privateKeyPath = defaults.privateKeyPath;
  if (raw.privateKeyPath !== undefined) {
    if (typeof raw.privateKeyPath !== 'string') {
      if (strict) throw makeValidationError('privateKeyPath must be a string.');
    } else {
      const trimmed = raw.privateKeyPath.trim();
      privateKeyPath = trimmed ? expandHomePath(trimmed) : autoPickPrivateKey(sshDir);
    }
  }

  let themes = [...defaults.themes];
  if (raw.themes !== undefined) {
    if (!Array.isArray(raw.themes)) {
      if (strict) throw makeValidationError('themes must be an array.');
    } else {
      const deduped = [];
      for (const theme of raw.themes) {
        if (!VALID_THEMES.includes(theme)) {
          if (strict) throw makeValidationError(`Invalid theme "${theme}". Allowed: ${VALID_THEMES.join(', ')}.`);
          continue;
        }
        if (!deduped.includes(theme)) deduped.push(theme);
      }
      themes = deduped;
    }
  }

  return {
    host,
    port,
    username,
    authMode,
    privateKeyPath,
    themes,
  };
}

export function validateWallpaperEntries(input, { strict = false } = {}) {
  if (input === undefined) return [];
  if (!Array.isArray(input)) {
    if (strict) throw makeValidationError('wallpapers must be an array.');
    return [];
  }

  const seen = new Set();
  const entries = [];
  for (const item of input) {
    if (!item || typeof item !== 'object' || typeof item.filename !== 'string' || !item.filename.trim()) {
      if (strict) throw makeValidationError('Each wallpaper entry must include a valid filename.');
      continue;
    }
    const filename = item.filename.trim();
    if (seen.has(filename)) continue;
    seen.add(filename);

    const enabled = item.enabled === undefined ? true : Boolean(item.enabled);
    let fit = 'cover';
    if (item.fit !== undefined) {
      if (!VALID_FITS.includes(item.fit)) {
        if (strict) throw makeValidationError(`Invalid fit "${item.fit}" for ${filename}. Allowed: ${VALID_FITS.join(', ')}.`);
      } else {
        fit = item.fit;
      }
    }

    entries.push({ filename, enabled, fit });
  }

  return entries;
}

export function sanitizeConfigForDisk(config, { strict = false, sshDir } = {}) {
  return {
    tv: validateTvConfig(config?.tv, { strict, sshDir }),
    wallpapers: validateWallpaperEntries(config?.wallpapers, { strict }),
  };
}

export async function loadConfig(rootDir = DEFAULT_ROOT_DIR, options = {}) {
  const configPath = getConfigPath(rootDir);
  try {
    const rawText = await fs.readFile(configPath, 'utf8');
    const parsed = JSON.parse(rawText);
    return sanitizeConfigForDisk(parsed, { strict: false, sshDir: options.sshDir });
  } catch (err) {
    if (err?.code === 'ENOENT') {
      return createDefaultConfig(options.sshDir);
    }
    return createDefaultConfig(options.sshDir);
  }
}

export async function saveConfig(config, rootDir = DEFAULT_ROOT_DIR, options = {}) {
  const clean = sanitizeConfigForDisk(config, { strict: Boolean(options.strict), sshDir: options.sshDir });
  const configPath = getConfigPath(rootDir);
  const tmpPath = `${configPath}.tmp`;

  const prev = writeQueues.get(configPath) || Promise.resolve();
  const next = prev.catch(() => {}).then(async () => {
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(tmpPath, `${JSON.stringify(clean, null, 2)}\n`, 'utf8');
    await fs.rename(tmpPath, configPath);
    return clean;
  });

  writeQueues.set(configPath, next);
  try {
    return await next;
  } finally {
    if (writeQueues.get(configPath) === next) {
      writeQueues.delete(configPath);
    }
  }
}

export async function updateConfig(patch, rootDir = DEFAULT_ROOT_DIR, options = {}) {
  const current = await loadConfig(rootDir, options);
  const nextTv = patch?.tv ? { ...current.tv, ...patch.tv } : current.tv;
  const nextWallpapers = patch?.wallpapers !== undefined ? patch.wallpapers : current.wallpapers;

  // Never allow password fields to persist to disk.
  delete nextTv.password;

  return saveConfig(
    { tv: nextTv, wallpapers: nextWallpapers },
    rootDir,
    { strict: true, sshDir: options.sshDir },
  );
}
