(() => {
  const $ = (id) => document.getElementById(id);
  const dom = {
    open: $('openThemesBtn'),
    close: $('closeThemesBtn'),
    backdrop: $('themesBackdrop'),
    drawer: $('themesDrawer'),
    status: $('themeStatus'),
    restore: $('themeRestoreBtn'),
    capture: $('themeCaptureBtn'),
    shot: $('themeShot'),
    grid: $('themeGrid'),
    dir: $('themesDirDisplay'),
    importBtn: $('themesImportBtn'),
    file: $('themesFileInput'),
    refresh: $('themesRefreshBtn'),
    toasts: $('toastStack'),
  };
  let activeId = null;
  let busy = false;

  function toast(tone, title, desc = '') {
    const el = document.createElement('div');
    el.className = 'toast';
    el.dataset.tone = tone;
    const copy = document.createElement('div');
    copy.className = 'toast-copy';
    const t = document.createElement('div');
    t.className = 'toast-title';
    t.textContent = title;
    copy.append(t);
    if (desc) {
      const d = document.createElement('div');
      d.className = 'toast-desc';
      d.textContent = desc;
      copy.append(d);
    }
    el.append(copy);
    dom.toasts.append(el);
    setTimeout(() => el.remove(), 7000);
  }

  async function api(url, options = {}) {
    const res = await fetch(url, options);
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
    return body;
  }

  const post = (url, payload = {}) =>
    api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });

  function setBusy(next, label = '') {
    busy = next;
    dom.drawer.dataset.busy = String(next);
    for (const b of dom.drawer.querySelectorAll('button:not(#closeThemesBtn)')) b.disabled = next;
    if (next) renderStatus(null, label);
  }

  function renderStatus(status, pending = '') {
    dom.status.replaceChildren();
    const dot = document.createElement('span');
    dot.className = 'status-dot';
    const text = document.createElement('span');
    const setTone = (tone) => { dom.status.dataset.tone = tone; };
    if (pending) {
      setTone('amber');
      text.textContent = pending;
    } else if (status?.active) {
      setTone('emerald');
      text.textContent = `${status.active.name} v${status.active.version} is active`;
    } else if (status) {
      setTone('neutral');
      text.textContent = 'Stock LG Home bar';
    } else {
      setTone('offline');
      text.textContent = 'TV not reachable';
    }
    dom.status.append(dot, text);
  }

  function showShot(src) {
    dom.shot.src = src;
    dom.shot.hidden = false;
  }

  function card(theme) {
    const el = document.createElement('article');
    el.className = 'theme-card';
    el.dataset.active = String(theme.id === activeId);
    el.dataset.invalid = String(Boolean(theme.error));

    const media = document.createElement('div');
    media.className = 'theme-card-media';
    if (theme.hasPreview) {
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.alt = `${theme.name} preview`;
      img.src = `/api/themes/${encodeURIComponent(theme.id)}/preview?v=${encodeURIComponent(theme.version || '')}`;
      media.append(img);
    }
    if (theme.kind) {
      const kind = document.createElement('span');
      kind.className = 'theme-kind';
      kind.textContent = theme.kind === 'layout' ? 'Layout + colours' : 'Colours';
      media.append(kind);
    }

    const body = document.createElement('div');
    body.className = 'theme-card-body';
    const title = document.createElement('strong');
    title.textContent = theme.error ? theme.folder : `${theme.name}`;
    const meta = document.createElement('span');
    meta.className = 'theme-card-meta';
    meta.textContent = theme.error ? 'Invalid theme' : `v${theme.version}${theme.testedOn?.length ? ` · tested on ${theme.testedOn[0]}` : ''}`;
    const desc = document.createElement('p');
    desc.textContent = theme.error || theme.description;
    body.append(title, meta, desc);

    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = `btn ${theme.id === activeId ? 'btn-secondary' : 'btn-primary'}`;
    apply.textContent = theme.id === activeId ? 'Re-apply' : 'Apply to TV';
    apply.disabled = Boolean(theme.error) || busy;
    apply.addEventListener('click', () => applyTheme(theme));
    body.append(apply);

    el.append(media, body);
    return el;
  }

  async function loadThemes() {
    const data = await api('/api/themes');
    dom.dir.textContent = data.themesDir;
    if (data.themes.length === 0) {
      const p = document.createElement('p');
      p.className = 'helper-text';
      p.textContent = 'No themes yet. Import the LG Themes zip to get started.';
      dom.grid.replaceChildren(p);
      return;
    }
    dom.grid.replaceChildren(...data.themes.map(card));
  }

  async function loadStatus() {
    try {
      const status = await api('/api/tv/theme');
      activeId = status.active?.id || null;
      renderStatus(status);
    } catch {
      activeId = null;
      renderStatus(null);
    }
  }

  async function refreshAll() {
    await loadStatus();
    await loadThemes().catch((err) => toast('error', 'Cannot list themes', err.message));
  }

  async function applyTheme(theme) {
    setBusy(true, `Applying ${theme.name}… the Home bar restarts on the TV (about 30 seconds)`);
    try {
      const result = await post('/api/tv/theme/apply', { id: theme.id });
      if (result.screenshot) showShot(result.screenshot);
      toast('success', `${theme.name} applied`, 'The capture below is taken from the TV.');
    } catch (err) {
      toast('error', `${theme.name} was not applied`, err.message);
    } finally {
      setBusy(false);
      await refreshAll();
    }
  }

  dom.restore.addEventListener('click', async () => {
    setBusy(true, 'Restoring the stock Home bar…');
    try {
      await post('/api/tv/theme/restore');
      toast('success', 'Stock Home bar restored');
    } catch (err) {
      toast('error', 'Restore failed', err.message);
    } finally {
      setBusy(false);
      await refreshAll();
    }
  });

  dom.capture.addEventListener('click', async () => {
    dom.capture.disabled = true;
    try {
      const res = await fetch('/api/tv/screenshot');
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `HTTP ${res.status}`);
      showShot(URL.createObjectURL(await res.blob()));
    } catch (err) {
      toast('error', 'Capture failed', err.message);
    } finally {
      dom.capture.disabled = busy;
    }
  });

  dom.importBtn.addEventListener('click', () => dom.file.click());
  dom.file.addEventListener('change', async () => {
    const file = dom.file.files[0];
    dom.file.value = '';
    if (!file) return;
    try {
      const data = await api('/api/themes/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/zip' },
        body: file,
      });
      toast('success', `Imported ${data.imported.length} theme(s)`, data.imported.map((t) => t.name).join(', '));
      await loadThemes();
    } catch (err) {
      toast('error', 'Import failed', err.message);
    }
  });

  function openDrawer() {
    dom.backdrop.hidden = false;
    dom.drawer.hidden = false;
    refreshAll();
  }

  function closeDrawer() {
    dom.backdrop.hidden = true;
    dom.drawer.hidden = true;
  }

  dom.open.addEventListener('click', openDrawer);
  dom.close.addEventListener('click', closeDrawer);
  dom.backdrop.addEventListener('click', () => {
    if (!busy) closeDrawer();
  });
  dom.refresh.addEventListener('click', refreshAll);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !dom.drawer.hidden && !busy) closeDrawer();
  });
})();
