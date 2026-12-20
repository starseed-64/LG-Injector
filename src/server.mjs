import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  DEFAULT_ROOT_DIR,
  VALID_FITS,
  detectSshKeys,
  loadConfig,
  saveConfig,
  updateConfig,
} from './config.mjs';
import {
  getPreview,
  getThumbnail,
  inspectImage,
  listWallpapers,
  normalizeForTv,
  sanitizeFilename,
} from './images.mjs';
import { listLocalApps, resolveAppPackage, sanitizeAppFilename } from './apps.mjs';
import {
  applyThemePatches,
  findTheme,
  importThemeZip,
  listThemes,
  normalizeThemeOptions,
  optionKey,
  optionKeyFromQuery,
  patchedFileList,
  STOCK_THEME,
  THEME_OPTIONS,
  withThemeOptions,
} from './themes.mjs';
import * as defaultTvClient from './tv-client.mjs';

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
const MAX_JSON_BYTES = 140 * 1024 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, err) {
  const statusCode = err?.statusCode || (err?.code === 'ENOENT' ? 404 : 500);
  sendJson(res, statusCode, {
    ok: false,
    error: err?.message || 'Internal server error',
    code: err?.code || undefined,
  });
}

function readRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let rejected = false;

    req.on('data', (chunk) => {
      if (rejected) return;
      total += chunk.length;
      if (total > maxBytes) {
        rejected = true;
        const err = new Error(`Request payload exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
        err.statusCode = 413;
        reject(err);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });

    req.once('end', () => {
      if (!rejected) resolve(Buffer.concat(chunks));
    });
    req.once('error', (err) => {
      if (!rejected) reject(err);
    });
  });
}

async function readJsonBody(req, maxBytes = MAX_JSON_BYTES) {
  const raw = await readRequestBody(req, maxBytes);
  if (raw.length === 0) return {};
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    const err = new Error('Request body must be valid JSON.');
    err.statusCode = 400;
    throw err;
  }
}

async function serveStaticFile(res, publicDir, urlPath) {
  let relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  try {
    relPath = decodeURIComponent(relPath);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const resolvedPublic = path.resolve(publicDir);
  const fullPath = path.resolve(resolvedPublic, relPath);
  if (fullPath !== resolvedPublic && !fullPath.startsWith(`${resolvedPublic}${path.sep}`)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(fullPath);
    if (!stat.isFile()) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const content = await fs.readFile(fullPath);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': content.length,
      'Cache-Control': ['.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=300',
    });
    res.end(content);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    throw err;
  }
}

async function sendImageFile(res, filePath) {
  const bytes = await fs.readFile(filePath);
  res.writeHead(200, {
    'Content-Type': 'image/jpeg',
    'Content-Length': bytes.length,
    'Cache-Control': 'no-cache',
  });
  res.end(bytes);
}

function decodeRouteFilename(rawSegment) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawSegment);
  } catch {
    const err = new Error('Invalid URL-encoded filename.');
    err.statusCode = 400;
    throw err;
  }
  return sanitizeFilename(decoded);
}

export function createServer({
  rootDir = DEFAULT_ROOT_DIR,
  port = Number(process.env.PORT) || 4747,
  host = '127.0.0.1',
  tvClient = defaultTvClient,
} = {}) {
  const publicDir = path.join(rootDir, 'public');
  const wallpapersDir = path.join(rootDir, 'Wallpapers');
  const cacheRoot = path.join(rootDir, '.cache');
  const appsDir = path.join(rootDir, 'Apps');
  const themesDir = path.join(rootDir, 'Themes');
  let sessionPassword = '';

  function buildConfigResponse(cfg) {
    return {
      ...cfg,
      hasSessionPassword: Boolean(sessionPassword),
      detectedSshKeys: detectSshKeys(),
    };
  }

  async function resolveWallpaperFit(filename, queryFit) {
    if (queryFit && VALID_FITS.includes(queryFit)) return queryFit;
    const cfg = await loadConfig(rootDir);
    const match = cfg.wallpapers.find((w) => w.filename === filename);
    return match && VALID_FITS.includes(match.fit) ? match.fit : 'cover';
  }

  async function handleRequest(req, res) {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = url.pathname;
    const method = (req.method || 'GET').toUpperCase();

    if (pathname === '/api/config' && method === 'GET') {
      const cfg = await loadConfig(rootDir);
      return sendJson(res, 200, buildConfigResponse(cfg));
    }

    if (pathname === '/api/config' && method === 'PUT') {
      const body = await readJsonBody(req);
      const suppliedPassword =
        typeof body.password === 'string'
          ? body.password
          : typeof body.tv?.password === 'string'
            ? body.tv.password
            : undefined;

      if (body.clearPassword === true) {
        sessionPassword = '';
      } else if (suppliedPassword !== undefined && suppliedPassword !== '') {
        sessionPassword = suppliedPassword;
      }

      const patch = {};
      if (body.tv && typeof body.tv === 'object') {
        const tvPatch = { ...body.tv };
        delete tvPatch.password;
        patch.tv = tvPatch;
      }
      if (body.wallpapers !== undefined) {
        patch.wallpapers = body.wallpapers;
      }

      const updated = await updateConfig(patch, rootDir);
      return sendJson(res, 200, buildConfigResponse(updated));
    }

    if (pathname === '/api/wallpapers' && method === 'GET') {
      const cfg = await loadConfig(rootDir);
      const wallpapers = await listWallpapers(rootDir, cfg.wallpapers);
      return sendJson(res, 200, { wallpapers });
    }

    if (pathname === '/api/wallpapers/upload' && method === 'POST') {
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      let filename;
      let fileBuffer;

      if (contentType.includes('application/json')) {
        const body = await readJsonBody(req, MAX_JSON_BYTES);
        filename = sanitizeFilename(body.filename);
        if (typeof body.dataBase64 !== 'string' || !body.dataBase64.trim()) {
          const err = new Error('dataBase64 is required for JSON upload.');
          err.statusCode = 400;
          throw err;
        }
        const stripped = body.dataBase64.replace(/^data:[^;]+;base64,/, '');
        fileBuffer = Buffer.from(stripped, 'base64');
      } else {
        const rawHeaderName = req.headers['x-filename'];
        if (typeof rawHeaderName !== 'string' || !rawHeaderName.trim()) {
          const err = new Error('X-Filename header is required for binary upload.');
          err.statusCode = 400;
          throw err;
        }
        let decodedName;
        try {
          decodedName = decodeURIComponent(rawHeaderName);
        } catch {
          decodedName = rawHeaderName;
        }
        filename = sanitizeFilename(decodedName);
        fileBuffer = await readRequestBody(req, MAX_UPLOAD_BYTES);
      }

      if (!fileBuffer || fileBuffer.length === 0) {
        const err = new Error('Uploaded file is empty.');
        err.statusCode = 400;
        throw err;
      }

      // Verify bytes represent a decodable image before touching Wallpapers/.
      try {
        const meta = await sharp(fileBuffer).metadata();
        if (!meta.width || !meta.height) {
          throw new Error('Unrecognized image dimensions.');
        }
      } catch (imgErr) {
        const err = new Error(`Uploaded file is not a valid image: ${imgErr.message}`);
        err.statusCode = 400;
        throw err;
      }

      await fs.mkdir(wallpapersDir, { recursive: true });
      const targetPath = path.join(wallpapersDir, filename);
      const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
      try {
        await fs.writeFile(tmpPath, fileBuffer);
        await fs.rename(tmpPath, targetPath);
      } catch (writeErr) {
        await fs.unlink(tmpPath).catch(() => {});
        throw writeErr;
      }

      const cfg = await loadConfig(rootDir);
      const existsInConfig = cfg.wallpapers.some((w) => w.filename === filename);
      if (!existsInConfig) {
        cfg.wallpapers.push({ filename, enabled: true, fit: 'cover' });
        await saveConfig(cfg, rootDir);
      }

      const info = await inspectImage(targetPath);
      const cfgEntry = cfg.wallpapers.find((w) => w.filename === filename) || { enabled: true, fit: 'cover' };
      const encoded = encodeURIComponent(filename);
      return sendJson(res, 201, {
        ok: true,
        wallpaper: {
          ...info,
          enabled: cfgEntry.enabled,
          fit: cfgEntry.fit,
          thumbUrl: `/api/wallpapers/${encoded}/thumb?fit=${cfgEntry.fit}`,
          previewUrl: `/api/wallpapers/${encoded}/preview?fit=${cfgEntry.fit}`,
        },
      });
    }

    if (pathname === '/api/wallpapers/order' && method === 'PUT') {
      const body = await readJsonBody(req);
      const cfg = await loadConfig(rootDir);
      const existingByName = new Map(cfg.wallpapers.map((w) => [w.filename, w]));

      let nextEntries;
      if (Array.isArray(body)) {
        nextEntries = body;
      } else if (Array.isArray(body.wallpapers)) {
        nextEntries = body.wallpapers;
      } else if (Array.isArray(body.order)) {
        nextEntries = body.order.map((item) => {
          if (typeof item === 'string') {
            const prev = existingByName.get(item);
            return {
              filename: item,
              enabled: prev ? prev.enabled : true,
              fit: prev ? prev.fit : 'cover',
            };
          }
          return item;
        });
      } else {
        const err = new Error('Expected wallpapers array or order array.');
        err.statusCode = 400;
        throw err;
      }

      const normalized = nextEntries.map((entry) => {
        const filename = sanitizeFilename(entry?.filename);
        const prev = existingByName.get(filename);
        const fit = entry?.fit !== undefined ? entry.fit : prev?.fit || 'cover';
        if (!VALID_FITS.includes(fit)) {
          const err = new Error(`Invalid fit mode "${fit}" for ${filename}.`);
          err.statusCode = 400;
          throw err;
        }
        const enabled = entry?.enabled !== undefined ? Boolean(entry.enabled) : prev ? prev.enabled : true;
        return { filename, enabled, fit };
      });

      const updated = await updateConfig({ wallpapers: normalized }, rootDir);
      const wallpapers = await listWallpapers(rootDir, updated.wallpapers);
      return sendJson(res, 200, { ok: true, wallpapers });
    }

    const thumbMatch = pathname.match(/^\/api\/wallpapers\/([^/]+)\/thumb$/);
    if (thumbMatch && method === 'GET') {
      const filename = decodeRouteFilename(thumbMatch[1]);
      const fullPath = path.join(wallpapersDir, filename);
      await fs.access(fullPath).catch(() => {
        const err = new Error(`Wallpaper "${filename}" not found.`);
        err.statusCode = 404;
        throw err;
      });
      const fit = await resolveWallpaperFit(filename, url.searchParams.get('fit'));
      const thumbPath = await getThumbnail(fullPath, fit, cacheRoot);
      return sendImageFile(res, thumbPath);
    }

    const previewMatch = pathname.match(/^\/api\/wallpapers\/([^/]+)\/preview$/);
    if (previewMatch && method === 'GET') {
      const filename = decodeRouteFilename(previewMatch[1]);
      const fullPath = path.join(wallpapersDir, filename);
      await fs.access(fullPath).catch(() => {
        const err = new Error(`Wallpaper "${filename}" not found.`);
        err.statusCode = 404;
        throw err;
      });
      const fit = await resolveWallpaperFit(filename, url.searchParams.get('fit'));
      const previewPath = await getPreview(fullPath, fit, cacheRoot);
      return sendImageFile(res, previewPath);
    }

    const deleteMatch = pathname.match(/^\/api\/wallpapers\/([^/]+)$/);
    if (deleteMatch && method === 'DELETE') {
      const filename = decodeRouteFilename(deleteMatch[1]);
      const fullPath = path.join(wallpapersDir, filename);
      try {
        await fs.unlink(fullPath);
      } catch (unlinkErr) {
        if (unlinkErr?.code === 'ENOENT') {
          const err = new Error(`Wallpaper "${filename}" not found.`);
          err.statusCode = 404;
          throw err;
        }
        throw unlinkErr;
      }

      const cfg = await loadConfig(rootDir);
      const filtered = cfg.wallpapers.filter((w) => w.filename !== filename);
      await saveConfig({ ...cfg, wallpapers: filtered }, rootDir);
      return sendJson(res, 200, { ok: true, deleted: filename });
    }

    if (pathname === '/api/apps' && method === 'GET') {
      return sendJson(res, 200, { ok: true, apps: await listLocalApps(appsDir), appsDir });
    }

    if (pathname === '/api/apps/upload' && method === 'POST') {
      const rawName = req.headers['x-filename'];
      if (typeof rawName !== 'string' || !rawName.trim()) {
        const err = new Error('X-Filename header is required.');
        err.statusCode = 400;
        throw err;
      }
      let decoded = rawName;
      try {
        decoded = decodeURIComponent(rawName);
      } catch {
        // keep raw
      }
      const filename = sanitizeAppFilename(decoded);
      if (!filename.toLowerCase().endsWith('.ipk')) {
        const err = new Error('Only .ipk packages can be uploaded. Drop app folders into Apps/ directly.');
        err.statusCode = 400;
        throw err;
      }
      const bytes = await readRequestBody(req, MAX_UPLOAD_BYTES);
      if (bytes.length === 0) {
        const err = new Error('Uploaded file is empty.');
        err.statusCode = 400;
        throw err;
      }
      await fs.mkdir(appsDir, { recursive: true });
      await fs.writeFile(path.join(appsDir, filename), bytes);
      await resolveAppPackage(appsDir, filename, path.join(cacheRoot, 'apps')).catch(async (err) => {
        await fs.unlink(path.join(appsDir, filename)).catch(() => {});
        throw err;
      });
      return sendJson(res, 201, { ok: true, apps: await listLocalApps(appsDir) });
    }

    if (pathname === '/api/tv/apps' && method === 'GET') {
      const cfg = await loadConfig(rootDir);
      return sendJson(res, 200, await tvClient.listInstalledApps(cfg.tv, sessionPassword));
    }

    if (pathname === '/api/tv/apps/install' && method === 'POST') {
      const body = await readJsonBody(req);
      if (typeof body.password === 'string' && body.password !== '') sessionPassword = body.password;
      if (typeof body.source !== 'string' || !body.source) {
        const err = new Error('source (name inside Apps/) is required.');
        err.statusCode = 400;
        throw err;
      }
      const cfg = await loadConfig(rootDir);
      const pkg = await resolveAppPackage(appsDir, body.source, path.join(cacheRoot, 'apps'));
      const result = await tvClient.installApp(cfg.tv, sessionPassword, pkg);
      if (body.launch === true) {
        await tvClient.launchApp(cfg.tv, sessionPassword, pkg.id).catch(() => {});
      }
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/tv/apps/remove' && method === 'POST') {
      const body = await readJsonBody(req);
      const cfg = await loadConfig(rootDir);
      return sendJson(res, 200, await tvClient.removeApp(cfg.tv, sessionPassword, body.id));
    }

    if (pathname === '/api/tv/apps/launch' && method === 'POST') {
      const body = await readJsonBody(req);
      const cfg = await loadConfig(rootDir);
      return sendJson(res, 200, await tvClient.launchApp(cfg.tv, sessionPassword, body.id));
    }

    if (pathname === '/api/tv/icons' && method === 'GET') {
      const cfg = await loadConfig(rootDir);
      return sendJson(res, 200, await tvClient.listAppIcons(cfg.tv, sessionPassword));
    }

    const iconMatch = pathname.match(/^\/api\/tv\/icons\/([a-z0-9][a-z0-9._-]{1,127})(\/reset)?$/);
    if (iconMatch && method === 'POST') {
      const cfg = await loadConfig(rootDir);
      if (iconMatch[2]) return sendJson(res, 200, await tvClient.resetAppIcon(cfg.tv, sessionPassword, iconMatch[1]));
      const bytes = await readRequestBody(req, MAX_UPLOAD_BYTES);
      if (bytes.length === 0) {
        const err = new Error('Uploaded image is empty.');
        err.statusCode = 400;
        throw err;
      }
      return sendJson(res, 200, await tvClient.setAppIcon(cfg.tv, sessionPassword, iconMatch[1], bytes));
    }

    if (pathname === '/api/themes' && method === 'GET') {
      const options = Object.entries(THEME_OPTIONS).map(([id, o]) => ({ id, label: o.label }));
      return sendJson(res, 200, { ok: true, themes: await listThemes(themesDir), themesDir, options });
    }

    if (pathname === '/api/themes/import' && method === 'POST') {
      const bytes = await readRequestBody(req, MAX_UPLOAD_BYTES);
      if (bytes.length === 0) {
        const err = new Error('Uploaded file is empty.');
        err.statusCode = 400;
        throw err;
      }
      await fs.mkdir(themesDir, { recursive: true });
      const imported = await importThemeZip(bytes, themesDir);
      return sendJson(res, 201, { ok: true, imported, themes: await listThemes(themesDir) });
    }

    const themePreviewMatch = pathname.match(/^\/api\/themes\/([a-z0-9-]+)\/preview$/);
    if (themePreviewMatch && method === 'GET') {
      const { previewPath: basePreview, optionPreviews } = await findTheme(themesDir, themePreviewMatch[1]);
      const key = optionKeyFromQuery(url.searchParams.get('options'));
      const previewPath = optionPreviews[key] || basePreview;
      res.setHeader('X-Preview-Options', optionPreviews[key] ? key : '');
      if (!previewPath) {
        const err = new Error('This theme has no preview image.');
        err.statusCode = 404;
        throw err;
      }
      return sendImageFile(res, previewPath);
    }

    if (pathname === '/api/tv/theme' && method === 'GET') {
      const cfg = await loadConfig(rootDir);
      return sendJson(res, 200, await tvClient.getHomeThemeStatus(cfg.tv, sessionPassword));
    }

    if (pathname === '/api/tv/theme/apply' && method === 'POST') {
      const body = await readJsonBody(req);
      if (typeof body.password === 'string' && body.password !== '') sessionPassword = body.password;
      const options = normalizeThemeOptions(body.options);
      const base = body.id === STOCK_THEME.id ? STOCK_THEME : (await findTheme(themesDir, body.id)).theme;
      if (base === STOCK_THEME && !optionKey(options)) {
        const err = new Error('Pick at least one option, or use Restore stock Home.');
        err.statusCode = 400;
        throw err;
      }
      const theme = withThemeOptions(base, options);
      const cfg = await loadConfig(rootDir);
      const result = await tvClient.applyHomeTheme(cfg.tv, sessionPassword, theme, {
        patchedFiles: patchedFileList(theme),
        applyPatches: (sources) => applyThemePatches(sources, theme),
      });
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/tv/theme/restore' && method === 'POST') {
      const body = await readJsonBody(req);
      if (typeof body.password === 'string' && body.password !== '') sessionPassword = body.password;
      const cfg = await loadConfig(rootDir);
      return sendJson(res, 200, await tvClient.restoreHomeTheme(cfg.tv, sessionPassword));
    }

    if (pathname === '/api/tv/screenshot' && method === 'GET') {
      const cfg = await loadConfig(rootDir);
      const methodParam = url.searchParams.get('layer') === 'ui' ? 'GRAPHIC' : 'DISPLAY';
      const png = await tvClient.captureTvScreen(cfg.tv, sessionPassword, methodParam);
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
      res.end(png);
      return;
    }

    if (pathname === '/api/tv/status' && method === 'GET') {
      const cfg = await loadConfig(rootDir);
      const status = await tvClient.getTvStatus(cfg.tv, sessionPassword);
      return sendJson(res, 200, status);
    }

    if (pathname === '/api/tv/inject' && method === 'POST') {
      const body = await readJsonBody(req);
      if (typeof body.password === 'string' && body.password !== '') {
        sessionPassword = body.password;
      }

      const cfg = await loadConfig(rootDir);
      const allWallpapers = await listWallpapers(rootDir, cfg.wallpapers);
      const selected = Array.isArray(body.wallpapers)
        ? allWallpapers.filter((w) => body.wallpapers.includes(w.filename))
        : allWallpapers.filter((w) => w.enabled);

      if (selected.length === 0) {
        const err = new Error('No enabled wallpapers to inject.');
        err.statusCode = 400;
        throw err;
      }

      const themes = Array.isArray(body.themes) && body.themes.length > 0 ? body.themes : cfg.tv.themes;
      if (!themes || themes.length === 0) {
        const err = new Error('Select at least one gallery theme before injecting.');
        err.statusCode = 400;
        throw err;
      }

      const normalizedEntries = [];
      for (const wp of selected) {
        const sourcePath = path.join(wallpapersDir, wp.filename);
        const normalized = await normalizeForTv(sourcePath, wp.fit, cacheRoot);
        normalizedEntries.push({
          filename: wp.filename,
          localPath: normalized.path,
          fit: wp.fit,
          cached: normalized.cached,
        });
      }

      const result = await tvClient.injectWallpapers(cfg.tv, sessionPassword, normalizedEntries, themes);
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/tv/restore' && method === 'POST') {
      const body = await readJsonBody(req);
      if (typeof body.password === 'string' && body.password !== '') {
        sessionPassword = body.password;
      }
      const cfg = await loadConfig(rootDir);
      const result = await tvClient.restoreStock(cfg.tv, sessionPassword);
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/tv/authorize-key' && method === 'POST') {
      const body = await readJsonBody(req);
      const cfg = await loadConfig(rootDir);
      const targetHost = typeof body.host === 'string' && body.host.trim() ? body.host.trim() : cfg.tv.host;
      const telnetPort = body.telnetPort !== undefined ? Number(body.telnetPort) : 23;
      const privateKeyPath =
        typeof body.privateKeyPath === 'string' && body.privateKeyPath.trim()
          ? body.privateKeyPath.trim()
          : cfg.tv.privateKeyPath;

      const result = await tvClient.authorizeKeyViaTelnet({
        host: targetHost,
        sshPort: cfg.tv.port,
        telnetPort,
        username: cfg.tv.username,
        privateKeyPath,
      });

      const updated = await updateConfig(
        {
          tv: {
            host: targetHost,
            authMode: 'key',
            privateKeyPath: result.privateKeyPath,
          },
        },
        rootDir,
      );

      return sendJson(res, 200, {
        ...result,
        config: buildConfigResponse(updated),
      });
    }

    if (pathname.startsWith('/api/')) {
      return sendJson(res, 404, { ok: false, error: `Unknown API route: ${method} ${pathname}` });
    }

    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405);
      res.end('Method Not Allowed');
      return;
    }

    return serveStaticFile(res, publicDir, pathname);
  }

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        sendError(res, err);
      } else {
        res.end();
      }
    });
  });

  return {
    server,
    start() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.removeListener('error', reject);
          const addr = server.address();
          const boundPort = typeof addr === 'object' && addr ? addr.port : port;
          resolve({
            host,
            port: boundPort,
            url: `http://${host}:${boundPort}`,
          });
        });
      });
    },
    close() {
      return new Promise((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    },
  };
}

function openBrowser(url) {
  try {
    if (process.platform === 'darwin') {
      const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    } else if (process.platform === 'win32') {
      const child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    }
  } catch {
    // Non-fatal if running headless.
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const noOpen = process.argv.includes('--no-open') || process.env.LGINJECTOR_NO_OPEN === '1';
  const port = Number(process.env.PORT) || 4747;
  const app = createServer({ rootDir: DEFAULT_ROOT_DIR, port });

  app
    .start()
    .then(({ url }) => {
      console.log(`LG Injector running at ${url}`);
      if (!noOpen) {
        openBrowser(url);
      }
    })
    .catch((err) => {
      console.error(`Failed to start LG Injector: ${err.message}`);
      process.exit(1);
    });
}
