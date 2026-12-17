import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { DEFAULT_ROOT_DIR, VALID_FITS } from './config.mjs';

export const SUPPORTED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff']);
export const TV_WIDTH = 3840;
export const TV_HEIGHT = 2160;

const PROGRESSIVE_SOF_MARKERS = new Set([0xc2, 0xc6, 0xca, 0xce]);
const SEQUENTIAL_SOF_MARKERS = new Set([0xc0, 0xc1, 0xc3, 0xc5, 0xc7, 0xc9, 0xcb, 0xcd, 0xcf]);

export function sanitizeFilename(name) {
  if (typeof name !== 'string') {
    const err = new Error('Filename must be a string.');
    err.statusCode = 400;
    err.code = 'INVALID_FILENAME';
    throw err;
  }

  const trimmed = name.trim();
  if (
    !trimmed ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    trimmed.includes('\0') ||
    /[\x00-\x1f\x7f]/.test(trimmed) ||
    trimmed.startsWith('.') ||
    path.basename(trimmed) !== trimmed
  ) {
    const err = new Error(`Invalid filename: "${name}".`);
    err.statusCode = 400;
    err.code = 'INVALID_FILENAME';
    throw err;
  }

  const ext = path.extname(trimmed).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(ext)) {
    const err = new Error(
      `Unsupported image extension "${ext || '(none)'}". Supported: ${[...SUPPORTED_EXTENSIONS].join(', ')}.`,
    );
    err.statusCode = 400;
    err.code = 'UNSUPPORTED_EXTENSION';
    throw err;
  }

  return trimmed;
}

export function isSupportedImageFilename(name) {
  try {
    sanitizeFilename(name);
    return true;
  } catch {
    return false;
  }
}

/**
 * Parses JPEG top-level segment markers so EXIF/APP1 embedded thumbnails
 * cannot spoof the primary frame's SOF0 (baseline) vs SOF2 (progressive) marker.
 */
export function detectJpegProgressiveFromBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return false;
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return false;

  let offset = 2;
  while (offset < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }

    while (offset < buf.length && buf[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= buf.length) break;

    const marker = buf[offset];
    offset += 1;

    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      if (marker === 0xd9) break;
      continue;
    }

    if (marker === 0xda) {
      break;
    }

    if (PROGRESSIVE_SOF_MARKERS.has(marker)) {
      return true;
    }
    if (SEQUENTIAL_SOF_MARKERS.has(marker)) {
      return false;
    }

    if (offset + 2 > buf.length) break;
    const segmentLength = buf.readUInt16BE(offset);
    if (segmentLength < 2) break;
    offset += segmentLength;
  }

  return false;
}

export async function detectJpegProgressive(filePath) {
  const buf = await fs.readFile(filePath);
  return detectJpegProgressiveFromBuffer(buf);
}

export async function inspectImage(filePath) {
  const [stat, bytes] = await Promise.all([fs.stat(filePath), fs.readFile(filePath)]);
  const meta = await sharp(bytes).metadata();
  const format = meta.format || 'unknown';
  const width = meta.width || 0;
  const height = meta.height || 0;
  const isProgressive = format === 'jpeg' ? detectJpegProgressiveFromBuffer(bytes) : false;
  const hasRotation = Boolean(meta.orientation && meta.orientation !== 1);
  const needsConversion =
    format !== 'jpeg' || width !== TV_WIDTH || height !== TV_HEIGHT || isProgressive || hasRotation;

  return {
    filename: path.basename(filePath),
    sizeBytes: stat.size,
    width,
    height,
    format,
    isProgressive,
    needsConversion,
    mtimeMs: Math.round(stat.mtimeMs),
  };
}

export async function listWallpapers(rootDir = DEFAULT_ROOT_DIR, configWallpapers = []) {
  const wallpapersDir = path.join(rootDir, 'Wallpapers');
  let dirEntries;
  try {
    dirEntries = await fs.readdir(wallpapersDir, { withFileTypes: true });
  } catch (err) {
    if (err?.code === 'ENOENT') return [];
    throw err;
  }

  const diskFiles = [];
  for (const entry of dirEntries) {
    if (!isSupportedImageFilename(entry.name)) continue;
    if (entry.isFile()) {
      diskFiles.push(entry.name);
    } else if (entry.isSymbolicLink()) {
      try {
        const targetStat = await fs.stat(path.join(wallpapersDir, entry.name));
        if (targetStat.isFile()) diskFiles.push(entry.name);
      } catch {
        continue;
      }
    }
  }

  const diskSet = new Set(diskFiles);
  const configMap = new Map();
  const orderedNames = [];

  for (const cfg of configWallpapers || []) {
    if (cfg && typeof cfg.filename === 'string' && diskSet.has(cfg.filename) && !configMap.has(cfg.filename)) {
      configMap.set(cfg.filename, cfg);
      orderedNames.push(cfg.filename);
    }
  }

  const remaining = diskFiles
    .filter((name) => !configMap.has(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

  orderedNames.push(...remaining);

  const results = [];
  for (let i = 0; i < orderedNames.length; i += 1) {
    const filename = orderedNames[i];
    const fullPath = path.join(wallpapersDir, filename);
    const cfg = configMap.get(filename);
    const enabled = cfg?.enabled === undefined ? true : Boolean(cfg.enabled);
    const fit = VALID_FITS.includes(cfg?.fit) ? cfg.fit : 'cover';

    let info;
    try {
      info = await inspectImage(fullPath);
    } catch {
      continue;
    }

    const encoded = encodeURIComponent(filename);
    results.push({
      ...info,
      enabled,
      fit,
      order: results.length,
      thumbUrl: `/api/wallpapers/${encoded}/thumb?fit=${fit}`,
      previewUrl: `/api/wallpapers/${encoded}/preview?fit=${fit}`,
    });
  }

  return results;
}

function validateFit(fit) {
  if (!VALID_FITS.includes(fit)) {
    const err = new Error(`Invalid fit mode "${fit}". Allowed: ${VALID_FITS.join(', ')}.`);
    err.statusCode = 400;
    err.code = 'INVALID_FIT';
    throw err;
  }
  return fit;
}

async function computeCacheKey(filePath, fit, variantTag) {
  const bytes = await fs.readFile(filePath);
  const fileHash = crypto.createHash('sha256').update(bytes).digest('hex');
  return crypto
    .createHash('sha256')
    .update(`${fileHash}:${fit}:${variantTag}`)
    .digest('hex')
    .slice(0, 32);
}

async function fileExistsNonEmpty(targetPath) {
  try {
    const stat = await fs.stat(targetPath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

export async function normalizeForTv(filePath, fit = 'cover', cacheRoot = path.join(DEFAULT_ROOT_DIR, '.cache')) {
  validateFit(fit);
  const key = await computeCacheKey(filePath, fit, '3840x2160-baseline-q90');
  const tvCacheDir = path.join(cacheRoot, 'tv');
  const targetPath = path.join(tvCacheDir, `${key}.jpg`);

  if (await fileExistsNonEmpty(targetPath)) {
    const stat = await fs.stat(targetPath);
    return {
      path: targetPath,
      width: TV_WIDTH,
      height: TV_HEIGHT,
      format: 'jpeg',
      isProgressive: false,
      sizeBytes: stat.size,
      cached: true,
    };
  }

  await fs.mkdir(tvCacheDir, { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;

  try {
    await sharp(filePath)
      .rotate()
      .resize(TV_WIDTH, TV_HEIGHT, {
        fit,
        position: 'centre',
        background: { r: 0, g: 0, b: 0, alpha: 1 },
      })
      .toColorspace('srgb')
      .jpeg({
        quality: 90,
        progressive: false,
        chromaSubsampling: '4:2:0',
        mozjpeg: false,
      })
      .toFile(tmpPath);

    const outBytes = await fs.readFile(tmpPath);
    const outMeta = await sharp(outBytes).metadata();
    const outProgressive = detectJpegProgressiveFromBuffer(outBytes);

    if (outMeta.format !== 'jpeg' || outMeta.width !== TV_WIDTH || outMeta.height !== TV_HEIGHT || outProgressive) {
      throw new Error(
        `Normalized output failed TV verification (format=${outMeta.format}, ${outMeta.width}x${outMeta.height}, progressive=${outProgressive}).`,
      );
    }

    await fs.rename(tmpPath, targetPath);
    return {
      path: targetPath,
      width: TV_WIDTH,
      height: TV_HEIGHT,
      format: 'jpeg',
      isProgressive: false,
      sizeBytes: outBytes.length,
      cached: false,
    };
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

async function renderCachedVariant(filePath, fit, { subdir, width, height, quality, variantTag, cacheRoot }) {
  validateFit(fit);
  const key = await computeCacheKey(filePath, fit, variantTag);
  const dir = path.join(cacheRoot, subdir);
  const targetPath = path.join(dir, `${key}.jpg`);

  if (await fileExistsNonEmpty(targetPath)) {
    return targetPath;
  }

  await fs.mkdir(dir, { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;

  try {
    await sharp(filePath)
      .rotate()
      .resize(width, height, {
        fit,
        position: 'centre',
        background: { r: 0, g: 0, b: 0, alpha: 1 },
      })
      .toColorspace('srgb')
      .jpeg({
        quality,
        progressive: false,
        chromaSubsampling: '4:2:0',
      })
      .toFile(tmpPath);

    await fs.rename(tmpPath, targetPath);
    return targetPath;
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

export async function getThumbnail(filePath, fit = 'cover', cacheRoot = path.join(DEFAULT_ROOT_DIR, '.cache')) {
  return renderCachedVariant(filePath, fit, {
    subdir: 'thumbs',
    width: 480,
    height: 270,
    quality: 82,
    variantTag: '480x270-thumb-q82',
    cacheRoot,
  });
}

export async function getPreview(filePath, fit = 'cover', cacheRoot = path.join(DEFAULT_ROOT_DIR, '.cache')) {
  return renderCachedVariant(filePath, fit, {
    subdir: 'previews',
    width: 1280,
    height: 720,
    quality: 86,
    variantTag: '1280x720-preview-q86',
    cacheRoot,
  });
}
