(() => {
  const $ = (id) => document.getElementById(id);
  const dom = {
    open: $('openAppsBtn'),
    close: $('closeAppsBtn'),
    backdrop: $('appsBackdrop'),
    drawer: $('appsDrawer'),
    local: $('localAppsList'),
    tv: $('tvAppsList'),
    icons: $('iconAppsList'),
    iconFile: $('iconFileInput'),
    dir: $('appsDirDisplay'),
    upload: $('appsUploadBtn'),
    file: $('appsFileInput'),
    refresh: $('appsRefreshBtn'),
    toasts: $('toastStack'),
  };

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
    setTimeout(() => el.remove(), 6000);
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

  function post(url, payload) {
    return api(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  function row({ title, subtitle, invalid = false, actions = [], icon = null }) {
    const el = document.createElement('div');
    el.className = 'app-row';
    el.dataset.invalid = String(invalid);
    if (icon !== null) {
      const img = document.createElement('img');
      img.className = 'app-row-icon';
      img.alt = '';
      if (icon) img.src = icon;
      el.append(img);
    }
    const copy = document.createElement('div');
    copy.className = 'app-row-copy';
    const strong = document.createElement('strong');
    strong.textContent = title;
    const span = document.createElement('span');
    span.textContent = subtitle;
    copy.append(strong, span);
    const box = document.createElement('div');
    box.className = 'app-row-actions';
    for (const action of actions) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn ${action.primary ? 'btn-primary' : 'btn-secondary'}`;
      b.textContent = action.label;
      b.disabled = Boolean(action.disabled);
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await action.run();
        } catch (err) {
          toast('error', action.label + ' failed', err.message);
        } finally {
          b.disabled = Boolean(action.disabled);
        }
      });
      box.append(b);
    }
    el.append(copy, box);
    return el;
  }

  function empty(container, text) {
    container.replaceChildren();
    const p = document.createElement('p');
    p.className = 'helper-text';
    p.textContent = text;
    container.append(p);
  }

  async function loadLocal() {
    const data = await api('/api/apps');
    dom.dir.textContent = data.appsDir;
    if (data.apps.length === 0) return empty(dom.local, 'No apps yet. Add a folder or .ipk to the Apps folder.');
    dom.local.replaceChildren(
      ...data.apps.map((app) =>
        row({
          title: app.title,
          subtitle: app.valid
            ? `${app.id} · v${app.version || '?'} · ${app.kind}`
            : `Invalid: ${app.problems.join('; ')}`,
          invalid: !app.valid,
          actions: [
            {
              label: 'Install',
              primary: true,
              disabled: !app.valid,
              run: async () => {
                toast('info', `Installing ${app.title}…`);
                await post('/api/tv/apps/install', { source: app.source, launch: false });
                toast('success', `${app.title} installed`);
                await loadTv();
              },
            },
          ],
        }),
      ),
    );
  }

  async function loadTv() {
    try {
      const data = await api('/api/tv/apps');
      if (data.apps.length === 0) return empty(dom.tv, 'No developer-installed apps found.');
      dom.tv.replaceChildren(
        ...data.apps.map((app) =>
          row({
            title: app.title,
            subtitle: `${app.id} · v${app.version}`,
            actions: [
              {
                label: 'Launch',
                run: async () => {
                  await post('/api/tv/apps/launch', { id: app.id });
                  toast('success', `Launched ${app.title}`);
                },
              },
              {
                label: 'Remove',
                run: async () => {
                  if (!window.confirm(`Remove ${app.title} from the TV?`)) return;
                  await post('/api/tv/apps/remove', { id: app.id });
                  toast('success', `${app.title} removed`);
                  await loadTv();
                },
              },
            ],
          }),
        ),
      );
    } catch (err) {
      empty(dom.tv, `Cannot read TV apps: ${err.message}`);
    }
  }

  function pickImage() {
    return new Promise((resolve) => {
      dom.iconFile.value = '';
      dom.iconFile.onchange = () => resolve(dom.iconFile.files[0] || null);
      dom.iconFile.click();
    });
  }

  async function loadIcons() {
    empty(dom.icons, 'Loading the TV\'s apps…');
    try {
      const data = await api('/api/tv/icons');
      if (data.apps.length === 0) return empty(dom.icons, 'No apps found on the TV.');
      dom.icons.replaceChildren(
        ...data.apps.map((app) =>
          row({
            title: app.title,
            subtitle: `${app.id}${app.custom ? ' · custom icon' : ''}`,
            icon: app.icon,
            actions: [
              {
                label: 'Change icon',
                primary: true,
                run: async () => {
                  const file = await pickImage();
                  if (!file) return;
                  toast('info', `Changing the ${app.title} icon…`, 'The Home bar restarts once.');
                  await api(`/api/tv/icons/${encodeURIComponent(app.id)}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/octet-stream' },
                    body: file,
                  });
                  toast('success', `${app.title} has a new icon`);
                  await loadIcons();
                },
              },
              ...(app.custom
                ? [
                    {
                      label: 'Reset',
                      run: async () => {
                        toast('info', `Restoring the original ${app.title} icon…`);
                        await post(`/api/tv/icons/${encodeURIComponent(app.id)}/reset`, {});
                        toast('success', `${app.title} icon restored`);
                        await loadIcons();
                      },
                    },
                  ]
                : []),
            ],
          }),
        ),
      );
    } catch (err) {
      empty(dom.icons, `Cannot read the TV's apps: ${err.message}`);
    }
  }

  function refreshAll() {
    loadLocal().catch((err) => toast('error', 'Cannot list local apps', err.message));
    loadTv();
    loadIcons();
  }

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
  dom.backdrop.addEventListener('click', closeDrawer);
  dom.refresh.addEventListener('click', refreshAll);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !dom.drawer.hidden) closeDrawer();
  });
  dom.upload.addEventListener('click', () => dom.file.click());
  dom.file.addEventListener('change', async () => {
    const file = dom.file.files[0];
    dom.file.value = '';
    if (!file) return;
    try {
      await api('/api/apps/upload', {
        method: 'POST',
        headers: { 'X-Filename': encodeURIComponent(file.name), 'Content-Type': 'application/octet-stream' },
        body: file,
      });
      toast('success', `${file.name} added to Apps/`);
      await loadLocal();
    } catch (err) {
      toast('error', 'Upload failed', err.message);
    }
  });
})();
