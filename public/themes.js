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
    optionInputs: [...document.querySelectorAll('#themesDrawer [data-option]')],
    previewImg: $('themePreviewImg'),
    previewEmpty: $('themePreviewEmpty'),
    previewName: $('themePreviewName'),
    previewNote: $('themePreviewNote'),
    previewApply: $('themePreviewApply'),
  };
  const OPTIONS_KEY = 'lgi.themeOptions';
  const OPTION_LABELS = { hideAppNames: 'app names hidden', hideSubmenu: 'preview row hidden', hideRecent: 'recent apps slot hidden' };
  const STOCK = {
    id: 'stock',
    name: 'LG Stock',
    kind: 'stock',
    version: '',
    description: "LG's original Home bar. Turn on an option above for a cleaner stock look.",
    hasPreview: true,
    optionPreviews: ['hideAppNames', 'hideSubmenu', 'hideRecent', 'hideAppNames+hideSubmenu', 'hideAppNames+hideRecent', 'hideSubmenu+hideRecent', 'hideAppNames+hideSubmenu+hideRecent'],
  };
  let activeId = null;
  let activeOptions = {};
  let busy = false;
  let themes = [];
  let selectedId = null;
  let options = loadOptions();

  function loadOptions() {
    try {
      return JSON.parse(localStorage.getItem(OPTIONS_KEY)) || {};
    } catch {
      return {};
    }
  }

  const optionKey = (opts) => Object.keys(OPTION_LABELS).filter((k) => opts[k]).join('+');

  function previewUrl(theme) {
    const key = optionKey(options);
    const exact = !key || theme.optionPreviews?.includes(key);
    if (theme.id === STOCK.id) return { src: `/previews/stock${key ? `-${key.replaceAll('+', '-')}` : ''}.jpg`, exact: true };
    const q = new URLSearchParams({ options: exact ? key : '', v: theme.version || '' });
    return { src: `/api/themes/${encodeURIComponent(theme.id)}/preview?${q}`, exact };
  }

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
    for (const input of dom.optionInputs) input.disabled = next;
    if (next) renderStatus(null, label);
    else renderPreview();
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
      const extras = Object.keys(OPTION_LABELS).filter((k) => status.active.options?.[k]).map((k) => OPTION_LABELS[k]);
      const version = status.active.id === STOCK.id ? '' : ` v${status.active.version}`;
      text.textContent = `${status.active.name}${version} is active${extras.length ? ` · ${extras.join(' · ')}` : ''}`;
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

  const KIND_LABELS = { layout: 'Layout + colours', stock: 'Built in' };
  const hasOptions = () => Boolean(optionKey(options));
  const canApply = (theme) => !theme.error && !busy && (theme.id !== STOCK.id || hasOptions());

  function renderPreview() {
    const theme = [STOCK, ...themes].find((t) => t.id === selectedId);
    dom.previewApply.disabled = !theme || !canApply(theme);
    if (!theme) {
      dom.previewImg.hidden = true;
      dom.previewEmpty.hidden = false;
      dom.previewName.textContent = 'No theme selected';
      dom.previewNote.textContent = '';
      return;
    }
    dom.previewName.textContent = theme.name;
    dom.previewApply.textContent = theme.id === STOCK.id ? 'Apply options to TV' : `Apply ${theme.name} to TV`;
    if (theme.hasPreview) {
      const { src, exact } = previewUrl(theme);
      dom.previewImg.src = src;
      dom.previewImg.hidden = false;
      dom.previewEmpty.hidden = true;
      dom.previewNote.textContent = exact
        ? 'Real capture from an LG TV with these settings.'
        : 'This capture shows the theme without your options; they are added when you apply.';
    } else {
      dom.previewImg.hidden = true;
      dom.previewEmpty.hidden = false;
      dom.previewEmpty.textContent = 'This theme has no preview image.';
      dom.previewNote.textContent = '';
    }
    if (theme.id === STOCK.id && !hasOptions()) dom.previewNote.textContent = 'Turn on an option above to apply it to the stock Home bar.';
  }

  function select(id) {
    selectedId = id;
    for (const el of dom.grid.querySelectorAll('.theme-card')) el.dataset.selected = String(el.dataset.id === id);
    renderPreview();
  }

  function card(theme) {
    const el = document.createElement('article');
    el.className = 'theme-card';
    el.dataset.id = theme.id;
    el.dataset.active = String(theme.id === activeId);
    el.dataset.selected = String(theme.id === selectedId);
    el.dataset.invalid = String(Boolean(theme.error));
    el.tabIndex = 0;
    el.addEventListener('click', (e) => {
      if (!e.target.closest('button')) select(theme.id);
    });

    const media = document.createElement('div');
    media.className = 'theme-card-media';
    if (theme.hasPreview) {
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.alt = `${theme.name} preview`;
      img.src = previewUrl(theme).src;
      media.append(img);
    }
    if (theme.kind) {
      const kind = document.createElement('span');
      kind.className = 'theme-kind';
      kind.textContent = KIND_LABELS[theme.kind] || 'Colours';
      media.append(kind);
    }

    const body = document.createElement('div');
    body.className = 'theme-card-body';
    const title = document.createElement('strong');
    title.textContent = theme.error ? theme.folder : `${theme.name}`;
    const meta = document.createElement('span');
    meta.className = 'theme-card-meta';
    meta.textContent = theme.error
      ? 'Invalid theme'
      : theme.id === STOCK.id
        ? 'Comes with your TV'
        : `v${theme.version}${theme.testedOn?.length ? ` · tested on ${theme.testedOn[0]}` : ''}`;
    const desc = document.createElement('p');
    desc.textContent = theme.error || theme.description;
    body.append(title, meta, desc);

    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = `btn ${theme.id === activeId ? 'btn-secondary' : 'btn-primary'}`;
    apply.textContent = theme.id === STOCK.id ? 'Apply options' : theme.id === activeId ? 'Re-apply' : 'Apply to TV';
    apply.dataset.stock = String(theme.id === STOCK.id);
    apply.disabled = !canApply(theme);
    apply.addEventListener('click', () => applyTheme(theme));
    body.append(apply);

    el.append(media, body);
    return el;
  }

  async function loadThemes() {
    const data = await api('/api/themes');
    dom.dir.textContent = data.themesDir;
    themes = data.themes;
    if (!selectedId || ![STOCK, ...themes].some((t) => t.id === selectedId)) selectedId = activeId || themes[0]?.id || STOCK.id;
    const cards = [...themes, STOCK].map(card);
    if (themes.length === 0) {
      const p = document.createElement('p');
      p.className = 'helper-text theme-grid-empty';
      p.textContent = 'No themes yet. Click Download themes above, then import the zip.';
      cards.unshift(p);
    }
    dom.grid.replaceChildren(...cards);
    renderPreview();
  }

  async function loadStatus() {
    try {
      const status = await api('/api/tv/theme');
      activeId = status.active?.id || null;
      activeOptions = status.active?.options || {};
      if (localStorage.getItem(OPTIONS_KEY) === null && activeId) setOptions(activeOptions);
      renderStatus(status);
    } catch {
      activeId = null;
      activeOptions = {};
      renderStatus(null);
    }
  }

  async function refreshAll() {
    await loadStatus();
    await loadThemes().catch((err) => toast('error', 'Cannot list themes', err.message));
  }

  function setOptions(next) {
    options = { ...next };
    for (const input of dom.optionInputs) input.checked = Boolean(options[input.dataset.option]);
  }

  function onOptionsChanged() {
    options = Object.fromEntries(dom.optionInputs.map((i) => [i.dataset.option, i.checked]));
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(options));
    for (const theme of [STOCK, ...themes]) {
      const el = dom.grid.querySelector(`.theme-card[data-id="${CSS.escape(theme.id)}"]`);
      const img = el?.querySelector('.theme-card-media img');
      if (img) img.src = previewUrl(theme).src;
      const btn = el?.querySelector('button');
      if (btn) btn.disabled = !canApply(theme);
    }
    renderPreview();
  }

  setOptions(options);
  for (const input of dom.optionInputs) input.addEventListener('change', onOptionsChanged);
  dom.previewApply.addEventListener('click', () => {
    const theme = [STOCK, ...themes].find((t) => t.id === selectedId);
    if (theme) applyTheme(theme);
  });

  async function applyTheme(theme) {
    setBusy(true, `Applying ${theme.name}… the Home bar restarts on the TV (about 30 seconds)`);
    try {
      const result = await post('/api/tv/theme/apply', { id: theme.id, options });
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
