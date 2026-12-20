import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

export const THEME_FORMAT = 1;
export const HOME_APP_ID = 'com.webos.app.home';
export const THEME_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/;
const SAFE_REL_PATH = /^(?!\/)(?!.*\.\.)[A-Za-z0-9_./-]+\.(qml|js)$/;

function themeError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function validateTheme(theme) {
  if (!theme || typeof theme !== 'object') throw themeError('theme.json must contain an object.');
  if (theme.format !== THEME_FORMAT) throw themeError(`Unsupported theme format ${theme.format}; this LG Injector reads format ${THEME_FORMAT}.`);
  if (!THEME_ID_PATTERN.test(theme.id || '')) throw themeError(`Invalid theme id "${theme.id}".`);
  for (const field of ['name', 'version']) {
    if (typeof theme[field] !== 'string' || !theme[field].trim()) throw themeError(`Theme ${theme.id} is missing "${field}".`);
  }
  if (theme.target?.app !== HOME_APP_ID) throw themeError(`Theme ${theme.id} targets "${theme.target?.app}", only ${HOME_APP_ID} is supported.`);
  if (!Array.isArray(theme.patches) || theme.patches.length === 0) throw themeError(`Theme ${theme.id} has no patches.`);
  theme.patches.forEach((p, i) => {
    const where = `Theme ${theme.id} patch #${i + 1}`;
    if (!SAFE_REL_PATH.test(p?.file || '')) throw themeError(`${where} has an unsafe file path "${p?.file}".`);
    if (typeof p.find !== 'string' || p.find === '') throw themeError(`${where} needs a non-empty "find".`);
    if (typeof p.replace !== 'string') throw themeError(`${where} needs a "replace" string.`);
    if (!Number.isInteger(p.count) || p.count < 1) throw themeError(`${where} needs a positive integer "count".`);
  });
  const files = theme.files || {};
  for (const [rel, content] of Object.entries(files)) {
    if (!SAFE_REL_PATH.test(rel)) throw themeError(`Theme ${theme.id} ships an unsafe file path "${rel}".`);
    if (typeof content !== 'string') throw themeError(`Theme ${theme.id} file "${rel}" must be a string.`);
  }
  return theme;
}

export function patchedFileList(theme) {
  return [...new Set(theme.patches.map((p) => p.file))];
}

function countOccurrences(haystack, needle) {
  let count = 0;
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at === -1) return count;
    count += 1;
    from = at + needle.length;
  }
}

const APP_TILE = 'Containers/Main/AppTile.qml';
const UNIFIED_APP_TILE = 'Containers/Main/UnifiedAppTile.qml';
const RELATED_LIST = 'Containers/Sub/RelatedList.qml';
const LAUNCH_POINT = 'Containers/Main/LaunchPoint.qml';
const MAIN_RIBBON = 'Containers/Main/MainRibbon.qml';
const GLOBAL_STYLE = 'AppInitializer/GlobalStyle.qml';
const POP_OUT_OFFSET = '                anchors.verticalCenterOffset: -style.popUp.height\n';
const RIBBON_DELEGATE_WIDTH = '                dynamicWidth: objData ? style.tile.getTileWidth(objData.tileType) : 0\n';
const STOCK_TITLE_VISIBLE = '        visible: root.anchors.verticalCenterOffset === -style.popUp.height\n';

// Options are applied on top of whatever theme is chosen (or the stock launcher). Patches marked `all`
// replace every occurrence and may match nothing, because themes rewrite the same titles differently.
export const THEME_OPTIONS = {
  hideAppNames: {
    label: 'Hide app names',
    patches: [
      { file: APP_TILE, find: STOCK_TITLE_VISIBLE, replace: '        visible: false\n', all: true },
      { file: UNIFIED_APP_TILE, find: STOCK_TITLE_VISIBLE, replace: '        visible: false\n', all: true },
      { file: APP_TILE, find: 'text: root.onScreen ? (entry.title || "") : ""', replace: 'text: ""', all: true },
      // Straight-tile layouts (Glass Dock, Side Rail) lift the focused icon to make room for its name;
      // without names it stays centred. Slanted bars keep LG's pop-up, which moves the whole tile.
      {
        file: LAUNCH_POINT,
        find: POP_OUT_OFFSET,
        replace: '                anchors.verticalCenterOffset: style.tile.angle === 0 ? 0 : -style.popUp.height\n',
        all: true,
      },
    ],
  },
  // A disabled, invisible preview row is skipped by KeyNavigation, and every path into the "sub" state
  // checks sub.display first, so the remote can never land on the hidden row.
  hideSubmenu: {
    label: 'Hide the preview row',
    patches: [
      {
        file: RELATED_LIST,
        find: '    property bool display: root.state === "show"\n',
        replace: '    property bool display: false\n    visible: false\n',
        count: 1,
      },
    ],
  },
  // The recent slot stays in the model (LG's code addresses apps by index) but takes no space,
  // and Left/Right between the system icons and the first app jump over it.
  hideRecent: {
    label: 'Hide the recent apps slot',
    patches: [
      {
        file: GLOBAL_STYLE,
        find: '            case "recent":\n                return normalWidth;\n',
        replace: '            case "recent":\n                return 0;\n',
        count: 1,
      },
      {
        file: MAIN_RIBBON,
        find: RIBBON_DELEGATE_WIDTH,
        replace: `${RIBBON_DELEGATE_WIDTH}                visible: !(objData && objData.isRecentTile)\n`,
        count: 1,
      },
      { file: MAIN_RIBBON, find: '                        if(index === 0) {\n', replace: '                        if(index <= 1) {\n', count: 1 },
      {
        file: MAIN_RIBBON,
        find: '                            mainList.currentIndex = 0;\n                            mainList.currentItem.forceActiveFocus();\n',
        replace: '                            mainList.currentIndex = 1;\n                            mainList.currentItem.forceActiveFocus();\n',
        count: 1,
      },
      {
        file: MAIN_RIBBON,
        find: '                mainList.positionViewAtBeginning();\n                mainList.currentIndex = 0;\n',
        replace: '                mainList.positionViewAtBeginning();\n                mainList.currentIndex = 1;\n',
        count: 1,
      },
    ],
  },
};

export function normalizeThemeOptions(input) {
  const out = {};
  for (const key of Object.keys(THEME_OPTIONS)) out[key] = Boolean(input?.[key]);
  return out;
}

export function optionKey(options) {
  return Object.keys(THEME_OPTIONS).filter((k) => options?.[k]).join('+');
}

// Accepts "a+b" (what the web UI sends) as well as "a,b".
export function optionKeyFromQuery(value) {
  return optionKey(Object.fromEntries(String(value || '').split(/[\s,+]+/).map((k) => [k, true])));
}

export const STOCK_THEME = { id: 'stock', name: 'LG Stock', version: '-', patches: [] };

// The theme as it is actually applied: its own patches followed by the selected option patches.
export function withThemeOptions(theme, options) {
  const opts = normalizeThemeOptions(options);
  const extra = Object.keys(THEME_OPTIONS).filter((k) => opts[k]).flatMap((k) => THEME_OPTIONS[k].patches);
  return { ...theme, options: opts, patches: [...theme.patches, ...extra] };
}

// Patches apply in order against the TV's own stock files; every anchor must match exactly `count` times
// so a firmware update that moves LG's code fails loudly instead of producing a half-themed launcher.
export function applyThemePatches(sources, theme) {
  const out = new Map(sources);
  theme.patches.forEach((p, i) => {
    const text = out.get(p.file);
    if (text === undefined) {
      if (p.all) return;
      throw themeError(`Patch #${i + 1}: ${p.file} does not exist on this TV.`, 409);
    }
    const found = countOccurrences(text, p.find);
    if (p.all) {
      out.set(p.file, text.split(p.find).join(p.replace));
      return;
    }
    if (found !== p.count) {
      throw themeError(
        `Patch #${i + 1} expected ${p.count} match(es) in ${p.file} but found ${found}. ` +
          'This firmware differs from the one the theme was built for.',
        409,
      );
    }
    out.set(p.file, text.split(p.find).join(p.replace));
  });
  for (const [rel, content] of Object.entries(theme.files || {})) out.set(rel, content);
  return out;
}

export async function loadThemeFolder(folder) {
  const raw = await fs.readFile(path.join(folder, 'theme.json'), 'utf8');
  let theme;
  try {
    theme = JSON.parse(raw);
  } catch (err) {
    throw themeError(`${path.basename(folder)}/theme.json is not valid JSON: ${err.message}`);
  }
  validateTheme(theme);
  const existing = async (name) => {
    const base = typeof name === 'string' ? path.basename(name) : '';
    if (!base) return '';
    const full = path.join(folder, base);
    return (await fs.access(full).then(() => true, () => false)) ? full : '';
  };
  const previewPath = await existing(theme.preview);
  // Optional real captures with options applied, keyed like "hideAppNames+hideSubmenu".
  const optionPreviews = {};
  for (const [key, name] of Object.entries(theme.previews || {})) {
    const full = await existing(name);
    if (full) optionPreviews[key] = full;
  }
  return { theme, folder, previewPath, optionPreviews };
}

export async function listThemes(themesDir) {
  const entries = await fs.readdir(themesDir, { withFileTypes: true }).catch(() => []);
  const themes = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const folder = path.join(themesDir, entry.name);
    try {
      const { theme, previewPath, optionPreviews } = await loadThemeFolder(folder);
      themes.push({
        id: theme.id,
        name: theme.name,
        version: theme.version,
        kind: theme.kind || 'color',
        description: theme.description || '',
        testedOn: theme.testedOn || [],
        folder: entry.name,
        hasPreview: Boolean(previewPath),
        optionPreviews: Object.keys(optionPreviews),
      });
    } catch (err) {
      if (err.code === 'ENOENT') continue;
      themes.push({ id: entry.name, folder: entry.name, error: err.message });
    }
  }
  return themes.sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
}

export async function findTheme(themesDir, id) {
  if (!THEME_ID_PATTERN.test(id || '')) throw themeError(`Invalid theme id "${id}".`);
  const entries = await fs.readdir(themesDir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const folder = path.join(themesDir, entry.name);
    const loaded = await loadThemeFolder(folder).catch(() => null);
    if (loaded?.theme.id === id) return loaded;
  }
  throw themeError(`Theme "${id}" is not in Themes/.`, 404);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function readZip(buffer) {
  const minEocd = 22;
  let eocd = -1;
  for (let i = buffer.length - minEocd; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw themeError('Not a zip file.');
  const entryCount = buffer.readUInt16LE(eocd + 10);
  let ptr = buffer.readUInt32LE(eocd + 16);
  const files = [];
  for (let i = 0; i < entryCount; i++) {
    if (buffer.readUInt32LE(ptr) !== 0x02014b50) throw themeError('Corrupt zip central directory.');
    const method = buffer.readUInt16LE(ptr + 10);
    const crc = buffer.readUInt32LE(ptr + 16);
    const compSize = buffer.readUInt32LE(ptr + 20);
    const nameLen = buffer.readUInt16LE(ptr + 28);
    const extraLen = buffer.readUInt16LE(ptr + 30);
    const commentLen = buffer.readUInt16LE(ptr + 32);
    const localOffset = buffer.readUInt32LE(ptr + 42);
    const name = buffer.toString('utf8', ptr + 46, ptr + 46 + nameLen);
    ptr += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLen + localExtraLen;
    const raw = buffer.subarray(start, start + compSize);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = zlib.inflateRawSync(raw);
    else throw themeError(`Zip entry ${name} uses unsupported compression ${method}.`);
    if (crc32(data) !== crc) throw themeError(`Zip entry ${name} failed its checksum.`);
    files.push({ name, data });
  }
  return files;
}

// A theme pack zip holds one folder per theme (each with theme.json); a single-theme zip may have theme.json at its root.
export async function importThemeZip(buffer, themesDir) {
  const files = readZip(buffer);
  const groups = new Map();
  for (const f of files) {
    const parts = f.name.split('/').filter(Boolean);
    if (parts.some((p) => p === '..' || p.startsWith('.')) || parts.length === 0) continue;
    const themeJsonIdx = parts.lastIndexOf('theme.json');
    const dirParts = parts.slice(0, -1);
    const key = dirParts.join('/');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ base: parts[parts.length - 1], data: f.data, isThemeJson: themeJsonIdx === parts.length - 1 });
  }
  const imported = [];
  for (const [, entries] of groups) {
    const themeJson = entries.find((e) => e.isThemeJson);
    if (!themeJson) continue;
    let theme;
    try {
      theme = validateTheme(JSON.parse(themeJson.data.toString('utf8')));
    } catch (err) {
      throw themeError(`Theme pack contains an invalid theme.json: ${err.message}`);
    }
    const target = path.join(themesDir, theme.id);
    const staging = `${target}.importing-${process.pid}`;
    await fs.rm(staging, { recursive: true, force: true });
    await fs.mkdir(staging, { recursive: true });
    for (const e of entries) {
      if (!/^[A-Za-z0-9._-]+$/.test(e.base)) continue;
      await fs.writeFile(path.join(staging, e.base), e.data);
    }
    await fs.rm(target, { recursive: true, force: true });
    await fs.rename(staging, target);
    imported.push({ id: theme.id, name: theme.name, version: theme.version });
  }
  if (imported.length === 0) throw themeError('No theme.json found in the zip.');
  return imported;
}
