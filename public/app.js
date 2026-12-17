(() => {
  const DEFAULT_THEMES = ['spring', 'artgallery', 'artphotos'];
  const ACCEPTED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
  const MAX_LOGS = 120;

  const THEMES_META = [
    { key: 'spring', label: 'Spring' },
    { key: 'artgallery', label: 'Art Gallery' },
    { key: 'artphotos', label: 'Art Photos' },
  ];

  const SVG = {
    check: '<svg viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.25 6.25L4.75 8.75L9.75 3.25" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    up: '<svg class="icon-xs" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.5 9.75L8 6.25L11.5 9.75" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    down: '<svg class="icon-xs" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.5 6.25L8 9.75L11.5 6.25" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    trash: '<svg class="icon-xs" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 4.5H13M5.75 4.5V3.25A.75.75 0 0 1 6.5 2.5H9.5A.75.75 0 0 1 10.25 3.25V4.5M4.5 4.5L5.1 12.6A1 1 0 0 0 6.1 13.5H9.9A1 1 0 0 0 10.9 12.6L11.5 4.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close: '<svg class="icon-xs" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  };

  const state = {
    config: {
      tv: {
        host: '',
        port: 22,
        username: 'root',
        authMode: 'key',
        privateKeyPath: '',
        themes: [...DEFAULT_THEMES],
        detectedKeyPaths: [],
        hasPassword: false,
      },
      wallpapersDir: '',
    },
    wallpapers: [],
    summary: { total: 0, enabled: 0, needsConversion: 0 },
    selectedFilename: null,
    confirmDeleteFilename: null,
    tvStatus: null,
    cacheBust: Date.now(),
    busy: {
      status: false,
      inject: false,
      restore: false,
      upload: false,
      saveConfig: false,
      authorizeKey: false,
      reorder: false,
    },
    uploadProgress: null,
    drawerOpen: false,
    drawerAuthMode: 'key',
    logOpen: false,
    logs: [],
    dragFilename: null,
    dropTargetFilename: null,
    dropPosition: null,
    dropzoneDragDepth: 0,
  };

  const dom = {
    tvStatusPill: document.getElementById('tvStatusPill'),
    tvStatusPillText: document.getElementById('tvStatusPillText'),
    refreshStatusBtn: document.getElementById('refreshStatusBtn'),
    openSettingsBtn: document.getElementById('openSettingsBtn'),
    previewIndex: document.getElementById('previewIndex'),
    previewFilename: document.getElementById('previewFilename'),
    fitCoverBtn: document.getElementById('fitCoverBtn'),
    fitContainBtn: document.getElementById('fitContainBtn'),
    previewImage: document.getElementById('previewImage'),
    previewEmpty: document.getElementById('previewEmpty'),
    previewOverlay: document.getElementById('previewOverlay'),
    previewDims: document.getElementById('previewDims'),
    previewSize: document.getElementById('previewSize'),
    previewEncodingBadge: document.getElementById('previewEncodingBadge'),
    previewDisabledBadge: document.getElementById('previewDisabledBadge'),
    tvPowerLed: document.getElementById('tvPowerLed'),
    tvContextBanner: document.getElementById('tvContextBanner'),
    tvTelemetrySummary: document.getElementById('tvTelemetrySummary'),
    themesGroup: document.getElementById('themesGroup'),
    injectBtn: document.getElementById('injectBtn'),
    injectBtnLabel: document.getElementById('injectBtnLabel'),
    injectBtnSub: document.getElementById('injectBtnSub'),
    restoreBtn: document.getElementById('restoreBtn'),
    libraryCountBadge: document.getElementById('libraryCountBadge'),
    conversionSummaryBadge: document.getElementById('conversionSummaryBadge'),
    uploadDropzone: document.getElementById('uploadDropzone'),
    fileInput: document.getElementById('fileInput'),
    dropzoneTitle: document.getElementById('dropzoneTitle'),
    dropzoneSub: document.getElementById('dropzoneSub'),
    wallpaperList: document.getElementById('wallpaperList'),
    activityFooter: document.getElementById('activityFooter'),
    toggleLogBtn: document.getElementById('toggleLogBtn'),
    toggleLogChevronBtn: document.getElementById('toggleLogChevronBtn'),
    clearLogBtn: document.getElementById('clearLogBtn'),
    logCountPill: document.getElementById('logCountPill'),
    logLatestPreview: document.getElementById('logLatestPreview'),
    activityBody: document.getElementById('activityBody'),
    logEntries: document.getElementById('logEntries'),
    drawerBackdrop: document.getElementById('drawerBackdrop'),
    settingsDrawer: document.getElementById('settingsDrawer'),
    closeSettingsBtn: document.getElementById('closeSettingsBtn'),
    drawerStatusCard: document.getElementById('drawerStatusCard'),
    drawerStatusTitle: document.getElementById('drawerStatusTitle'),
    drawerStatusDetail: document.getElementById('drawerStatusDetail'),
    connectionForm: document.getElementById('connectionForm'),
    tvHostInput: document.getElementById('tvHostInput'),
    tvPortInput: document.getElementById('tvPortInput'),
    tvUserInput: document.getElementById('tvUserInput'),
    authKeyTab: document.getElementById('authKeyTab'),
    authPasswordTab: document.getElementById('authPasswordTab'),
    keyPathField: document.getElementById('keyPathField'),
    tvKeyPathInput: document.getElementById('tvKeyPathInput'),
    detectedKeysList: document.getElementById('detectedKeysList'),
    detectedKeyChips: document.getElementById('detectedKeyChips'),
    passwordField: document.getElementById('passwordField'),
    passwordSetBadge: document.getElementById('passwordSetBadge'),
    tvPasswordInput: document.getElementById('tvPasswordInput'),
    saveTestBtn: document.getElementById('saveTestBtn'),
    saveTestBtnLabel: document.getElementById('saveTestBtnLabel'),
    authorizeKeyBtn: document.getElementById('authorizeKeyBtn'),
    authorizeKeyBtnLabel: document.getElementById('authorizeKeyBtnLabel'),
    authorizeResult: document.getElementById('authorizeResult'),
    wallpapersDirDisplay: document.getElementById('wallpapersDirDisplay'),
    toastStack: document.getElementById('toastStack'),
  };

  function withCacheBust(url) {
    if (!url) return '';
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}t=${state.cacheBust}`;
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatDimensions(width, height) {
    if (!width || !height) return 'Unknown size';
    return `${width} × ${height}`;
  }

  function formatTime(date = new Date()) {
    return date.toTimeString().slice(0, 8);
  }

  function sanitizeErrorMessage(err) {
    const raw = typeof err === 'string' ? err : err?.message || 'Unexpected error';
    return String(raw).split('\n')[0].trim() || 'Unexpected error';
  }

  function isSupportedImageFile(file) {
    if (!file || !file.name) return false;
    const dot = file.name.lastIndexOf('.');
    const ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : '';
    return ACCEPTED_EXTENSIONS.has(ext);
  }

  function getSelectedWallpaper() {
    if (!state.selectedFilename) return null;
    return state.wallpapers.find((w) => w.filename === state.selectedFilename) || null;
  }

  function getActiveThemes() {
    const raw = state.config?.tv?.themes;
    return Array.isArray(raw) ? raw : [...DEFAULT_THEMES];
  }

  function describeTvStatus(status, isChecking) {
    if (isChecking && !status) {
      return {
        tone: 'neutral',
        pillText: 'Checking TV…',
        headline: 'Checking TV connection…',
        detail: state.config.tv.host ? `Contacting ${state.config.tv.host}` : 'Loading TV settings',
      };
    }

    if (!status) {
      return {
        tone: 'offline',
        pillText: 'TV Offline/Standby',
        headline: 'TV status unavailable',
        detail: 'Verify TV power and IP address in TV Connection.',
      };
    }

    if (status.connectionState === 'connected') {
      const modeMap = {
        injected: {
          pillText: 'Connected · Custom Active',
          headline: 'Connected · Custom wallpapers mounted',
        },
        stock: {
          pillText: 'Connected · Stock Paintings',
          headline: 'Connected · Original LG stock paintings active',
        },
        unknown: {
          pillText: 'Connected · Status Unknown',
          headline: 'Connected to TV',
        },
      };
      const entry = modeMap[status.mode] || modeMap.unknown;
      const parts = [];
      if (state.config.tv.host) parts.push(state.config.tv.host);
      if (Array.isArray(status.activeMounts) && status.activeMounts.length > 0) {
        parts.push(`mounted: ${status.activeMounts.join(', ')}`);
      }
      if (typeof status.freeSpaceMB === 'number') {
        parts.push(`${status.freeSpaceMB} MB free`);
      }
      return {
        tone: 'emerald',
        pillText: entry.pillText,
        headline: entry.headline,
        detail: parts.join(' · ') || 'SSH connection verified',
      };
    }

    if (status.connectionState === 'auth_failed') {
      return {
        tone: 'amber',
        pillText: 'Auth Required',
        headline: 'SSH authentication failed',
        detail: status.error
          ? `${sanitizeErrorMessage(status.error)} — Open TV Connection to authorize this computer's key or enter the session password.`
          : 'Open TV Connection to authorize this computer via Telnet or enter a session password.',
      };
    }

    return {
      tone: 'offline',
      pillText: 'TV Offline/Standby',
      headline: 'TV unreachable or in standby',
      detail: status.error
        ? `${sanitizeErrorMessage(status.error)} — Ensure the TV is powered on and on the same LAN.`
        : 'Ensure the TV is powered on, Homebrew Channel SSH is enabled, and the IP address is correct.',
    };
  }

  async function apiRequest(url, options = {}) {
    const response = await fetch(url, options);
    const contentType = response.headers.get('content-type') || '';
    let payload = null;

    if (contentType.includes('application/json')) {
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
    } else {
      const text = await response.text();
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          payload = { error: text };
        }
      }
    }

    if (!response.ok) {
      const message = payload?.error || payload?.message || `Request failed (${response.status})`;
      const error = new Error(sanitizeErrorMessage(message));
      error.status = response.status;
      error.payload = payload;
      throw error;
    }

    return payload;
  }

  function addLog(level, message, details = null) {
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      time: formatTime(),
      level,
      message: sanitizeErrorMessage(message),
      details: Array.isArray(details)
        ? details.map((line) => String(line).trim()).filter(Boolean)
        : typeof details === 'string' && details.trim()
          ? details.trim().split('\n').slice(0, 12)
          : null,
    };

    state.logs.unshift(entry);
    if (state.logs.length > MAX_LOGS) {
      state.logs.length = MAX_LOGS;
    }
    renderLogs();
  }

  function showToast(tone, title, description = '', durationMs = 4600) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.dataset.tone = tone;

    const copy = document.createElement('div');
    copy.className = 'toast-copy';

    const titleEl = document.createElement('span');
    titleEl.className = 'toast-title';
    titleEl.textContent = title;
    copy.appendChild(titleEl);

    if (description) {
      const descEl = document.createElement('span');
      descEl.className = 'toast-desc';
      descEl.textContent = sanitizeErrorMessage(description);
      copy.appendChild(descEl);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.innerHTML = SVG.close;

    const dismiss = () => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    };
    closeBtn.addEventListener('click', dismiss);

    toast.append(copy, closeBtn);
    dom.toastStack.appendChild(toast);

    while (dom.toastStack.children.length > 4) {
      dom.toastStack.removeChild(dom.toastStack.firstChild);
    }

    if (durationMs > 0) {
      setTimeout(dismiss, durationMs);
    }
  }

  function renderTvStatus() {
    const view = describeTvStatus(state.tvStatus, state.busy.status);

    dom.tvStatusPill.dataset.tone = view.tone;
    dom.tvStatusPillText.textContent = view.pillText;
    dom.tvPowerLed.dataset.tone = view.tone;
    dom.refreshStatusBtn.disabled = state.busy.status;
    dom.refreshStatusBtn.classList.toggle('is-spinning', state.busy.status);

    dom.drawerStatusCard.dataset.tone = view.tone;
    dom.drawerStatusTitle.textContent = view.headline;
    dom.drawerStatusDetail.textContent = view.detail;

    const status = state.tvStatus;
    if (status && status.connectionState === 'connected') {
      const parts = [];
      if (typeof status.stagedCount === 'number') {
        parts.push(`${status.stagedCount} staged on TV`);
      }
      if (typeof status.freeSpaceMB === 'number') {
        parts.push(`${status.freeSpaceMB} MB free`);
      }
      if (status.initScriptInstalled) {
        parts.push('Boot persist active');
      }
      dom.tvTelemetrySummary.textContent = parts.join(' · ');
    } else {
      dom.tvTelemetrySummary.textContent = state.config.tv.host ? `Target ${state.config.tv.host}` : '';
    }

    if (status && (status.connectionState === 'auth_failed' || status.connectionState === 'unreachable')) {
      dom.tvContextBanner.hidden = false;
      dom.tvContextBanner.dataset.tone = view.tone;
      dom.tvContextBanner.replaceChildren();

      const copy = document.createElement('div');
      copy.className = 'context-banner-copy';

      const title = document.createElement('span');
      title.className = 'context-banner-title';
      title.textContent = view.headline;

      const detail = document.createElement('span');
      detail.textContent = view.detail;

      copy.append(title, detail);

      const actions = document.createElement('div');
      actions.className = 'context-banner-actions';

      if (status.connectionState === 'unreachable') {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'btn-subtle-sm';
        retryBtn.textContent = 'Retry';
        retryBtn.addEventListener('click', () => loadTvStatus({ logResult: true }));
        actions.appendChild(retryBtn);
      }

      const settingsBtn = document.createElement('button');
      settingsBtn.type = 'button';
      settingsBtn.className = status.connectionState === 'auth_failed' ? 'btn-danger-sm' : 'btn-subtle-sm';
      settingsBtn.textContent = status.connectionState === 'auth_failed' ? 'Setup TV Auth' : 'TV Connection';
      settingsBtn.addEventListener('click', openDrawer);
      actions.appendChild(settingsBtn);

      dom.tvContextBanner.append(copy, actions);
    } else {
      dom.tvContextBanner.hidden = true;
    }
  }

  function renderPreview() {
    const selected = getSelectedWallpaper();
    const index = selected ? state.wallpapers.findIndex((w) => w.filename === selected.filename) : -1;

    if (!selected) {
      dom.previewIndex.textContent = 'No selection';
      dom.previewFilename.textContent = 'Select or add a wallpaper';
      dom.previewImage.hidden = true;
      dom.previewImage.removeAttribute('src');
      delete dom.previewImage.dataset.src;
      dom.previewEmpty.hidden = false;
      dom.previewOverlay.hidden = true;
      dom.fitCoverBtn.disabled = true;
      dom.fitContainBtn.disabled = true;
      dom.fitCoverBtn.setAttribute('aria-pressed', 'true');
      dom.fitContainBtn.setAttribute('aria-pressed', 'false');
      return;
    }

    const fit = selected.fit === 'contain' ? 'contain' : 'cover';
    const previewBase = selected.previewUrl || `/api/wallpapers/${encodeURIComponent(selected.filename)}/preview`;

    dom.previewIndex.textContent = `${index + 1} / ${state.wallpapers.length}`;
    dom.previewFilename.textContent = selected.filename;
    dom.previewFilename.title = selected.filename;

    dom.fitCoverBtn.disabled = false;
    dom.fitContainBtn.disabled = false;
    dom.fitCoverBtn.setAttribute('aria-pressed', String(fit === 'cover'));
    dom.fitContainBtn.setAttribute('aria-pressed', String(fit === 'contain'));

    dom.previewEmpty.hidden = true;
    dom.previewImage.hidden = false;
    dom.previewImage.dataset.fit = fit;
    dom.previewImage.alt = selected.filename;

    const nextSrc = withCacheBust(previewBase);
    if (dom.previewImage.dataset.src !== nextSrc) {
      dom.previewImage.dataset.src = nextSrc;
      dom.previewImage.src = nextSrc;
    }

    dom.previewOverlay.hidden = false;
    dom.previewDims.textContent = formatDimensions(selected.width, selected.height);
    dom.previewSize.textContent = formatBytes(selected.sizeBytes);

    if (selected.needsConversion) {
      dom.previewEncodingBadge.className = 'glass-pill glass-pill-convert';
      dom.previewEncodingBadge.textContent = selected.isProgressive
        ? 'Progressive · Auto-converts to 4K Baseline on inject'
        : 'Auto-converts to 4K Baseline on inject';
    } else {
      dom.previewEncodingBadge.className = 'glass-pill glass-pill-ready';
      dom.previewEncodingBadge.textContent = '4K Baseline Ready';
    }

    dom.previewDisabledBadge.hidden = Boolean(selected.enabled);
  }

  function renderThemes() {
    const activeThemes = new Set(getActiveThemes());
    const themeInfoMap = new Map();

    if (Array.isArray(state.tvStatus?.availableThemes)) {
      for (const item of state.tvStatus.availableThemes) {
        if (item && item.name) {
          themeInfoMap.set(item.name, item);
        }
      }
    }

    dom.themesGroup.replaceChildren();

    for (const meta of THEMES_META) {
      const checked = activeThemes.has(meta.key);
      const tvTheme = themeInfoMap.get(meta.key);

      const label = document.createElement('label');
      label.className = 'theme-pill';
      label.dataset.checked = String(checked);

      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = checked;
      input.value = meta.key;
      input.addEventListener('change', () => toggleTheme(meta.key, input.checked));

      const checkBox = document.createElement('span');
      checkBox.className = 'theme-check';
      checkBox.innerHTML = SVG.check;

      const copy = document.createElement('span');
      copy.className = 'theme-copy';

      const nameRow = document.createElement('span');
      nameRow.className = 'theme-name-row';

      const nameEl = document.createElement('span');
      nameEl.className = 'theme-name';
      nameEl.textContent = meta.label;
      nameRow.appendChild(nameEl);

      if (tvTheme?.mounted) {
        const dot = document.createElement('span');
        dot.className = 'theme-mounted-dot';
        dot.title = 'Custom wallpapers mounted on TV';
        nameRow.appendChild(dot);
      }

      const metaEl = document.createElement('span');
      metaEl.className = 'theme-meta';
      if (tvTheme && typeof tvTheme.slotCount === 'number') {
        metaEl.textContent = `${meta.key} · ${tvTheme.slotCount} slots`;
      } else {
        metaEl.textContent = meta.key;
      }

      copy.append(nameRow, metaEl);
      label.append(input, checkBox, copy);
      dom.themesGroup.appendChild(label);
    }
  }

  function renderActionButtons() {
    const enabledCount = state.summary.enabled;
    const themes = getActiveThemes();
    const busyAnyTvOp = state.busy.inject || state.busy.restore;

    if (state.busy.inject) {
      dom.injectBtn.disabled = true;
      dom.injectBtnLabel.textContent = 'Injecting to TV…';
      dom.injectBtnSub.textContent = 'Converting & mounting galleries';
    } else {
      const canInject = enabledCount > 0 && themes.length > 0 && !busyAnyTvOp;
      dom.injectBtn.disabled = !canInject;
      dom.injectBtnLabel.textContent = 'Inject to TV';
      if (enabledCount === 0) {
        dom.injectBtnSub.textContent = 'Enable at least 1 wallpaper';
      } else if (themes.length === 0) {
        dom.injectBtnSub.textContent = 'Select at least 1 gallery';
      } else {
        const wpWord = enabledCount === 1 ? 'wallpaper' : 'wallpapers';
        const thWord = themes.length === 1 ? 'gallery' : 'galleries';
        dom.injectBtnSub.textContent = `${enabledCount} ${wpWord} · ${themes.length} ${thWord}`;
      }
    }

    dom.restoreBtn.disabled = busyAnyTvOp;
    const restoreMain = dom.restoreBtn.querySelector('.cta-main');
    if (restoreMain) {
      restoreMain.textContent = state.busy.restore ? 'Restoring Stock…' : 'Restore Stock Paintings';
    }
  }

  function renderDropzone() {
    dom.uploadDropzone.classList.toggle('is-uploading', state.busy.upload);
    if (state.uploadProgress) {
      const { current, total, filename } = state.uploadProgress;
      dom.dropzoneTitle.textContent = `Uploading ${current} of ${total}…`;
      dom.dropzoneSub.textContent = filename;
    } else {
      dom.dropzoneTitle.textContent = 'Drop images here or click to add';
      dom.dropzoneSub.textContent = 'JPG, PNG, WebP · Auto-converts to 4K Baseline on inject';
    }
  }

  function renderWallpaperList() {
    const { total, enabled, needsConversion } = state.summary;
    dom.libraryCountBadge.textContent = `${enabled}/${total}`;
    dom.libraryCountBadge.title = `${enabled} enabled of ${total} total wallpapers`;

    if (needsConversion > 0) {
      dom.conversionSummaryBadge.hidden = false;
      dom.conversionSummaryBadge.textContent = `${needsConversion} auto-convert`;
    } else {
      dom.conversionSummaryBadge.hidden = true;
    }

    dom.wallpaperList.replaceChildren();

    if (state.wallpapers.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'library-empty';
      empty.textContent = 'No wallpapers yet. Drop JPG, PNG, or WebP images above to build your OLED gallery.';
      dom.wallpaperList.appendChild(empty);
      return;
    }

    state.wallpapers.forEach((wp, index) => {
      const isSelected = wp.filename === state.selectedFilename;
      const isConfirming = wp.filename === state.confirmDeleteFilename;

      const item = document.createElement('div');
      item.className = 'wallpaper-item';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(isSelected));
      item.dataset.filename = wp.filename;
      item.draggable = !isConfirming;

      if (isSelected) item.classList.add('is-selected');
      if (!wp.enabled) item.classList.add('is-disabled');
      if (state.dragFilename === wp.filename) item.classList.add('is-dragging');
      if (state.dropTargetFilename === wp.filename && state.dropPosition) {
        item.classList.add(state.dropPosition === 'before' ? 'drop-before' : 'drop-after');
      }

      item.addEventListener('click', (e) => {
        if (e.target.closest('button, input, .wp-confirm')) return;
        selectWallpaper(wp.filename);
      });

      item.addEventListener('dragstart', (e) => {
        if (e.target.closest('button, input, .wp-confirm')) {
          e.preventDefault();
          return;
        }
        state.dragFilename = wp.filename;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', wp.filename);
        item.classList.add('is-dragging');
      });

      item.addEventListener('dragover', (e) => {
        if (!state.dragFilename || state.dragFilename === wp.filename) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const rect = item.getBoundingClientRect();
        const nextPosition = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
        if (state.dropTargetFilename !== wp.filename || state.dropPosition !== nextPosition) {
          clearDropIndicators();
          state.dropTargetFilename = wp.filename;
          state.dropPosition = nextPosition;
          item.classList.add(nextPosition === 'before' ? 'drop-before' : 'drop-after');
        }
      });

      item.addEventListener('drop', (e) => {
        if (!state.dragFilename || state.dragFilename === wp.filename) return;
        e.preventDefault();
        const fromFilename = state.dragFilename;
        const position = state.dropPosition || 'after';
        clearDragState();
        reorderByFilename(fromFilename, wp.filename, position);
      });

      item.addEventListener('dragend', () => {
        clearDragState();
        renderWallpaperList();
      });

      const checkWrap = document.createElement('label');
      checkWrap.className = 'wp-check-wrap';
      checkWrap.title = wp.enabled ? 'Included in TV injection' : 'Excluded from TV injection';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'wp-checkbox';
      checkbox.checked = Boolean(wp.enabled);
      checkbox.setAttribute('aria-label', `Enable ${wp.filename}`);
      checkbox.addEventListener('change', () => toggleWallpaperEnabled(wp.filename, checkbox.checked));
      checkWrap.appendChild(checkbox);

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'wp-thumb';
      const thumbImg = document.createElement('img');
      const thumbBase = wp.thumbUrl || `/api/wallpapers/${encodeURIComponent(wp.filename)}/thumb`;
      thumbImg.src = withCacheBust(thumbBase);
      thumbImg.alt = '';
      thumbImg.loading = 'lazy';
      thumbImg.dataset.fit = wp.fit === 'contain' ? 'contain' : 'cover';
      thumbWrap.appendChild(thumbImg);

      const info = document.createElement('div');
      info.className = 'wp-info';

      const nameEl = document.createElement('div');
      nameEl.className = 'wp-name';
      nameEl.textContent = wp.filename;
      nameEl.title = wp.filename;

      const metaRow = document.createElement('div');
      metaRow.className = 'wp-meta';

      const dimsEl = document.createElement('span');
      dimsEl.className = 'mono';
      dimsEl.textContent = wp.width && wp.height ? `${wp.width}×${wp.height}` : formatBytes(wp.sizeBytes);
      metaRow.appendChild(dimsEl);

      const statusBadge = document.createElement('span');
      if (wp.needsConversion) {
        statusBadge.className = 'badge badge-amber';
        statusBadge.textContent = wp.isProgressive ? 'Progressive → Auto-fix' : 'Auto-convert';
      } else {
        statusBadge.className = 'badge badge-emerald';
        statusBadge.textContent = 'Ready';
      }
      metaRow.appendChild(statusBadge);

      if (wp.fit === 'contain') {
        const fitBadge = document.createElement('span');
        fitBadge.className = 'badge badge-neutral';
        fitBadge.textContent = 'Letterbox';
        metaRow.appendChild(fitBadge);
      }

      info.append(nameEl, metaRow);

      const actions = document.createElement('div');
      actions.className = 'wp-actions';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'icon-btn';
      upBtn.disabled = index === 0;
      upBtn.title = 'Move up';
      upBtn.setAttribute('aria-label', `Move ${wp.filename} up`);
      upBtn.innerHTML = SVG.up;
      upBtn.addEventListener('click', () => moveWallpaper(index, -1));

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'icon-btn';
      downBtn.disabled = index === state.wallpapers.length - 1;
      downBtn.title = 'Move down';
      downBtn.setAttribute('aria-label', `Move ${wp.filename} down`);
      downBtn.innerHTML = SVG.down;
      downBtn.addEventListener('click', () => moveWallpaper(index, 1));

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'icon-btn icon-btn-danger';
      removeBtn.title = 'Delete from Wallpapers/';
      removeBtn.setAttribute('aria-label', `Delete ${wp.filename}`);
      removeBtn.innerHTML = SVG.trash;
      removeBtn.addEventListener('click', () => {
        state.confirmDeleteFilename = isConfirming ? null : wp.filename;
        renderWallpaperList();
      });

      actions.append(upBtn, downBtn, removeBtn);
      item.append(checkWrap, thumbWrap, info, actions);

      if (isConfirming) {
        const confirmBar = document.createElement('div');
        confirmBar.className = 'wp-confirm';

        const prompt = document.createElement('span');
        prompt.textContent = 'Permanently delete from Wallpapers/?';

        const confirmActions = document.createElement('div');
        confirmActions.className = 'wp-confirm-actions';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn-subtle-sm';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', () => {
          state.confirmDeleteFilename = null;
          renderWallpaperList();
        });

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'btn-danger-sm';
        deleteBtn.textContent = 'Delete';
        deleteBtn.addEventListener('click', () => deleteWallpaper(wp.filename));

        confirmActions.append(cancelBtn, deleteBtn);
        confirmBar.append(prompt, confirmActions);
        item.appendChild(confirmBar);
      }

      dom.wallpaperList.appendChild(item);
    });
  }

  function renderDrawerFields() {
    const tv = state.config.tv || {};
    dom.tvHostInput.value = tv.host || '';
    dom.tvPortInput.value = tv.port || 22;
    dom.tvUserInput.value = tv.username || 'root';
    dom.tvKeyPathInput.value = tv.privateKeyPath || '';
    dom.tvPasswordInput.value = '';
    dom.passwordSetBadge.hidden = !tv.hasPassword;
    dom.wallpapersDirDisplay.textContent = state.config.wallpapersDir || 'Wallpapers/';

    setDrawerAuthMode(tv.authMode === 'password' ? 'password' : 'key');
    renderDetectedKeyPaths();
  }

  function setDrawerAuthMode(mode) {
    state.drawerAuthMode = mode === 'password' ? 'password' : 'key';
    dom.authKeyTab.setAttribute('aria-pressed', String(state.drawerAuthMode === 'key'));
    dom.authPasswordTab.setAttribute('aria-pressed', String(state.drawerAuthMode === 'password'));
    dom.keyPathField.hidden = state.drawerAuthMode !== 'key';
    dom.passwordField.hidden = state.drawerAuthMode !== 'password';
  }

  function renderDetectedKeyPaths() {
    const paths = Array.isArray(state.config.tv?.detectedKeyPaths) ? state.config.tv.detectedKeyPaths : [];
    const currentPath = dom.tvKeyPathInput.value.trim();

    dom.detectedKeysList.replaceChildren();
    dom.detectedKeyChips.replaceChildren();

    if (paths.length === 0) {
      dom.detectedKeyChips.hidden = true;
      return;
    }

    dom.detectedKeyChips.hidden = false;
    for (const keyPath of paths) {
      const opt = document.createElement('option');
      opt.value = keyPath;
      dom.detectedKeysList.appendChild(opt);

      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'key-chip';
      if (keyPath === currentPath) chip.classList.add('is-active');
      chip.textContent = keyPath;
      chip.title = `Use ${keyPath}`;
      chip.addEventListener('click', () => {
        dom.tvKeyPathInput.value = keyPath;
        renderDetectedKeyPaths();
      });
      dom.detectedKeyChips.appendChild(chip);
    }
  }

  function renderLogs() {
    dom.logCountPill.textContent = String(state.logs.length);
    dom.clearLogBtn.hidden = state.logs.length === 0 || !state.logOpen;

    if (state.logs.length === 0) {
      dom.logLatestPreview.textContent = 'Ready';
    } else {
      const latest = state.logs[0];
      dom.logLatestPreview.textContent = `${latest.time} · ${latest.message}`;
    }

    dom.activityFooter.dataset.open = String(state.logOpen);
    dom.activityBody.hidden = !state.logOpen;
    dom.toggleLogBtn.setAttribute('aria-expanded', String(state.logOpen));
    dom.toggleLogChevronBtn.setAttribute('aria-expanded', String(state.logOpen));

    dom.logEntries.replaceChildren();

    if (state.logs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'log-msg';
      empty.style.color = 'var(--text-tertiary)';
      empty.textContent = 'No activity yet.';
      dom.logEntries.appendChild(empty);
      return;
    }

    for (const entry of state.logs) {
      const row = document.createElement('div');
      row.className = 'log-row';

      const timeEl = document.createElement('span');
      timeEl.className = 'log-time mono';
      timeEl.textContent = entry.time;

      const levelEl = document.createElement('span');
      levelEl.className = `log-level log-level-${entry.level}`;
      levelEl.textContent = entry.level;

      const msgEl = document.createElement('span');
      msgEl.className = 'log-msg';
      msgEl.textContent = entry.message;

      row.append(timeEl, levelEl, msgEl);

      if (entry.details && entry.details.length > 0) {
        const detailsEl = document.createElement('div');
        detailsEl.className = 'log-details';
        detailsEl.textContent = entry.details.join('\n');
        row.appendChild(detailsEl);
      }

      dom.logEntries.appendChild(row);
    }
  }

  function renderAll() {
    renderTvStatus();
    renderPreview();
    renderThemes();
    renderActionButtons();
    renderDropzone();
    renderWallpaperList();
    renderLogs();
  }

  function applyWallpapersPayload(data, preferredSelection = null) {
    state.wallpapers = Array.isArray(data?.wallpapers) ? data.wallpapers : [];
    state.summary = data?.summary || {
      total: state.wallpapers.length,
      enabled: state.wallpapers.filter((w) => w.enabled).length,
      needsConversion: state.wallpapers.filter((w) => w.needsConversion).length,
    };

    const targetSelection = preferredSelection || state.selectedFilename;
    if (targetSelection && state.wallpapers.some((w) => w.filename === targetSelection)) {
      state.selectedFilename = targetSelection;
    } else {
      state.selectedFilename = state.wallpapers[0]?.filename || null;
    }

    if (state.confirmDeleteFilename && !state.wallpapers.some((w) => w.filename === state.confirmDeleteFilename)) {
      state.confirmDeleteFilename = null;
    }

    renderPreview();
    renderWallpaperList();
    renderActionButtons();
  }

  function selectWallpaper(filename) {
    if (state.selectedFilename === filename) return;
    state.selectedFilename = filename;
    renderPreview();
    renderWallpaperList();
  }

  function clearDropIndicators() {
    const items = dom.wallpaperList.querySelectorAll('.drop-before, .drop-after');
    for (const el of items) {
      el.classList.remove('drop-before', 'drop-after');
    }
  }

  function clearDragState() {
    state.dragFilename = null;
    state.dropTargetFilename = null;
    state.dropPosition = null;
    clearDropIndicators();
  }

  async function loadConfig() {
    const data = await apiRequest('/api/config');
    if (data && data.tv) {
      state.config = {
        tv: {
          ...state.config.tv,
          ...data.tv,
          themes: Array.isArray(data.tv.themes) ? data.tv.themes : [...DEFAULT_THEMES],
          detectedKeyPaths: Array.isArray(data.tv.detectedKeyPaths) ? data.tv.detectedKeyPaths : [],
        },
        wallpapersDir: data.wallpapersDir || state.config.wallpapersDir,
      };
    }
    renderThemes();
    renderActionButtons();
    renderTvStatus();
    if (state.drawerOpen) {
      renderDrawerFields();
    }
  }

  async function loadWallpapers(preferredSelection = null) {
    const data = await apiRequest('/api/wallpapers');
    applyWallpapersPayload(data, preferredSelection);
  }

  async function loadTvStatus({ logResult = false } = {}) {
    state.busy.status = true;
    renderTvStatus();

    try {
      const status = await apiRequest('/api/tv/status');
      state.tvStatus = status;
      renderTvStatus();
      renderThemes();
      renderActionButtons();

      if (logResult) {
        const view = describeTvStatus(status, false);
        const level = status.connectionState === 'connected'
          ? 'ok'
          : status.connectionState === 'auth_failed'
            ? 'warn'
            : 'error';
        addLog(level, `${view.pillText} — ${view.detail}`);
      }
      return status;
    } catch (err) {
      state.tvStatus = {
        connectionState: 'unreachable',
        mode: 'unknown',
        activeMounts: [],
        availableThemes: [],
        stagedCount: 0,
        freeSpaceMB: null,
        initScriptInstalled: false,
        error: sanitizeErrorMessage(err),
      };
      renderTvStatus();
      renderThemes();
      if (logResult) {
        addLog('error', `TV status check failed: ${sanitizeErrorMessage(err)}`);
      }
      return state.tvStatus;
    } finally {
      state.busy.status = false;
      renderTvStatus();
    }
  }

  async function persistWallpaperOrder(previousWallpapers) {
    state.busy.reorder = true;
    try {
      const items = state.wallpapers.map(({ filename, enabled, fit }) => ({
        filename,
        enabled: Boolean(enabled),
        fit: fit === 'contain' ? 'contain' : 'cover',
      }));
      const updated = await apiRequest('/api/wallpapers/order', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      applyWallpapersPayload(updated);
    } catch (err) {
      state.wallpapers = previousWallpapers;
      state.summary = {
        total: state.wallpapers.length,
        enabled: state.wallpapers.filter((w) => w.enabled).length,
        needsConversion: state.wallpapers.filter((w) => w.needsConversion).length,
      };
      renderPreview();
      renderWallpaperList();
      renderActionButtons();
      addLog('error', `Failed to save wallpaper order: ${sanitizeErrorMessage(err)}`);
      showToast('error', 'Could not save order', err.message);
    } finally {
      state.busy.reorder = false;
    }
  }

  function updateSummaryFromWallpapers() {
    state.summary = {
      total: state.wallpapers.length,
      enabled: state.wallpapers.filter((w) => w.enabled).length,
      needsConversion: state.wallpapers.filter((w) => w.needsConversion).length,
    };
  }

  async function toggleWallpaperEnabled(filename, enabled) {
    const previous = state.wallpapers.map((w) => ({ ...w }));
    const target = state.wallpapers.find((w) => w.filename === filename);
    if (!target) return;

    target.enabled = Boolean(enabled);
    updateSummaryFromWallpapers();
    renderPreview();
    renderWallpaperList();
    renderActionButtons();
    await persistWallpaperOrder(previous);
  }

  async function setSelectedFitMode(fit) {
    const selected = getSelectedWallpaper();
    if (!selected || selected.fit === fit) return;

    const previous = state.wallpapers.map((w) => ({ ...w }));
    selected.fit = fit;
    renderPreview();
    renderWallpaperList();
    await persistWallpaperOrder(previous);
  }

  async function moveWallpaper(index, delta) {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= state.wallpapers.length) return;

    const previous = state.wallpapers.map((w) => ({ ...w }));
    const [moved] = state.wallpapers.splice(index, 1);
    state.wallpapers.splice(nextIndex, 0, moved);
    renderPreview();
    renderWallpaperList();
    await persistWallpaperOrder(previous);
  }

  async function reorderByFilename(fromFilename, toFilename, position) {
    const fromIndex = state.wallpapers.findIndex((w) => w.filename === fromFilename);
    const toIndex = state.wallpapers.findIndex((w) => w.filename === toFilename);
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;

    const previous = state.wallpapers.map((w) => ({ ...w }));
    const [moved] = state.wallpapers.splice(fromIndex, 1);
    let insertIndex = state.wallpapers.findIndex((w) => w.filename === toFilename);
    if (position === 'after') insertIndex += 1;
    state.wallpapers.splice(insertIndex, 0, moved);

    renderPreview();
    renderWallpaperList();
    await persistWallpaperOrder(previous);
  }

  async function deleteWallpaper(filename) {
    const indexBefore = state.wallpapers.findIndex((w) => w.filename === filename);
    state.confirmDeleteFilename = null;

    try {
      await apiRequest(`/api/wallpapers/${encodeURIComponent(filename)}`, {
        method: 'DELETE',
      });

      const remaining = state.wallpapers.filter((w) => w.filename !== filename);
      const nextPreferred = state.selectedFilename === filename
        ? (remaining[indexBefore]?.filename || remaining[indexBefore - 1]?.filename || null)
        : state.selectedFilename;

      await loadWallpapers(nextPreferred);
      addLog('info', `Deleted ${filename} from Wallpapers/`);
      showToast('emerald', 'Wallpaper deleted', filename);
    } catch (err) {
      addLog('error', `Failed to delete ${filename}: ${sanitizeErrorMessage(err)}`);
      showToast('error', 'Delete failed', err.message);
      renderWallpaperList();
    }
  }

  async function uploadFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0 || state.busy.upload) return;

    const supported = files.filter(isSupportedImageFile);
    const skippedCount = files.length - supported.length;

    if (skippedCount > 0) {
      showToast('amber', 'Unsupported files skipped', 'Only JPG, PNG, and WebP images are supported.');
      addLog('warn', `Skipped ${skippedCount} unsupported file(s) during upload.`);
    }

    if (supported.length === 0) return;

    state.busy.upload = true;
    let uploadedCount = 0;
    let lastUploadedFilename = null;

    try {
      for (let i = 0; i < supported.length; i += 1) {
        const file = supported[i];
        state.uploadProgress = { current: i + 1, total: supported.length, filename: file.name };
        renderDropzone();

        try {
          const data = await apiRequest('/api/wallpapers/upload', {
            method: 'POST',
            headers: {
              'X-Filename': encodeURIComponent(file.name),
              'Content-Type': file.type || 'application/octet-stream',
            },
            body: file,
          });
          uploadedCount += 1;
          lastUploadedFilename = data?.wallpaper?.filename || file.name;
          addLog('ok', `Added ${lastUploadedFilename} (${formatBytes(file.size)})`);
        } catch (err) {
          addLog('error', `Upload failed for ${file.name}: ${sanitizeErrorMessage(err)}`);
          showToast('error', `Upload failed: ${file.name}`, err.message);
        }
      }

      if (uploadedCount > 0) {
        state.cacheBust = Date.now();
        await loadWallpapers(lastUploadedFilename);
        const label = uploadedCount === 1 ? lastUploadedFilename : `${uploadedCount} wallpapers added`;
        showToast('emerald', 'Wallpaper library updated', label);
      }
    } finally {
      state.busy.upload = false;
      state.uploadProgress = null;
      dom.fileInput.value = '';
      renderDropzone();
    }
  }

  async function toggleTheme(themeKey, checked) {
    const previous = getActiveThemes();
    const set = new Set(previous);
    if (checked) set.add(themeKey);
    else set.delete(themeKey);

    const nextThemes = THEMES_META.map((m) => m.key).filter((k) => set.has(k));
    state.config.tv.themes = nextThemes;
    renderThemes();
    renderActionButtons();

    try {
      const updated = await apiRequest('/api/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ themes: nextThemes }),
      });
      if (updated?.tv) {
        state.config.tv = { ...state.config.tv, ...updated.tv };
      }
      renderThemes();
      renderActionButtons();
    } catch (err) {
      state.config.tv.themes = previous;
      renderThemes();
      renderActionButtons();
      addLog('error', `Failed to save target galleries: ${sanitizeErrorMessage(err)}`);
      showToast('error', 'Could not update galleries', err.message);
    }
  }

  async function handleInject() {
    const themes = getActiveThemes();
    if (state.busy.inject || state.busy.restore || state.summary.enabled === 0 || themes.length === 0) return;

    state.busy.inject = true;
    renderActionButtons();
    addLog('info', `Injecting ${state.summary.enabled} wallpaper(s) into ${themes.join(', ')}…`);

    try {
      const result = await apiRequest('/api/tv/inject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ themes }),
      });

      if (result?.status) {
        state.tvStatus = result.status;
      }

      if (result?.ok === false) {
        const errMsg = result.error || result.message || 'Injection did not complete';
        addLog('error', `Injection failed: ${errMsg}`, result.log);
        showToast('error', 'Injection failed', errMsg, 6000);
      } else {
        const count = Array.isArray(result?.injectedWallpapers)
          ? result.injectedWallpapers.length
          : state.summary.enabled;
        const mounted = Array.isArray(result?.mountedThemes) ? result.mountedThemes : themes;
        const slots = typeof result?.totalSlotsMapped === 'number' ? ` (${result.totalSlotsMapped} slots mapped)` : '';
        const summaryMsg = `Injected ${count} wallpaper(s) across ${mounted.join(', ')}${slots}`;

        addLog('ok', summaryMsg, result?.log);
        showToast('emerald', 'Injected to TV', summaryMsg, 5500);
      }

      renderTvStatus();
      renderThemes();
    } catch (err) {
      const details = err.payload?.log || null;
      addLog('error', `Injection failed: ${sanitizeErrorMessage(err)}`, details);
      showToast('error', 'Injection failed', err.message, 6000);
      if (err.payload?.status) {
        state.tvStatus = err.payload.status;
        renderTvStatus();
        renderThemes();
      }
    } finally {
      state.busy.inject = false;
      renderActionButtons();
    }
  }

  async function handleRestore() {
    if (state.busy.inject || state.busy.restore) return;

    state.busy.restore = true;
    renderActionButtons();
    addLog('info', 'Restoring original LG stock paintings…');

    try {
      const result = await apiRequest('/api/tv/restore', {
        method: 'POST',
      });

      if (result?.status) {
        state.tvStatus = result.status;
      }

      if (result?.ok === false) {
        const errMsg = result.error || result.message || 'Restore failed';
        addLog('error', `Restore failed: ${errMsg}`, result.log);
        showToast('error', 'Restore failed', errMsg, 6000);
      } else {
        addLog('ok', 'Unmounted custom overlay · Original LG stock paintings restored.', result?.log);
        showToast('emerald', 'Stock paintings restored', 'Original LG Gallery paintings are active again.');
      }

      renderTvStatus();
      renderThemes();
    } catch (err) {
      addLog('error', `Restore failed: ${sanitizeErrorMessage(err)}`, err.payload?.log || null);
      showToast('error', 'Restore failed', err.message, 6000);
    } finally {
      state.busy.restore = false;
      renderActionButtons();
    }
  }

  function openDrawer() {
    state.drawerOpen = true;
    dom.authorizeResult.hidden = true;
    renderDrawerFields();
    renderTvStatus();
    dom.drawerBackdrop.hidden = false;
    dom.settingsDrawer.hidden = false;
    dom.tvHostInput.focus();
  }

  function closeDrawer() {
    if (!state.drawerOpen) return;
    state.drawerOpen = false;
    dom.drawerBackdrop.hidden = true;
    dom.settingsDrawer.hidden = true;
    dom.openSettingsBtn.focus();
  }

  async function handleSaveConnection(event) {
    event.preventDefault();
    if (state.busy.saveConfig) return;

    const host = dom.tvHostInput.value.trim();
    const port = Number.parseInt(dom.tvPortInput.value, 10) || 22;
    const username = dom.tvUserInput.value.trim() || 'root';
    const authMode = state.drawerAuthMode;
    const privateKeyPath = dom.tvKeyPathInput.value.trim();
    const password = dom.tvPasswordInput.value;

    if (!host) {
      showToast('amber', 'TV IP required', 'Enter your LG TV IP address before testing.');
      dom.tvHostInput.focus();
      return;
    }

    const body = { host, port, username, authMode };
    if (authMode === 'key') {
      body.privateKeyPath = privateKeyPath;
    } else if (password.length > 0) {
      body.password = password;
    }

    state.busy.saveConfig = true;
    dom.saveTestBtn.disabled = true;
    dom.saveTestBtnLabel.textContent = 'Saving & Testing…';

    try {
      const updated = await apiRequest('/api/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (updated?.tv) {
        state.config = {
          tv: {
            ...state.config.tv,
            ...updated.tv,
            detectedKeyPaths: Array.isArray(updated.tv.detectedKeyPaths)
              ? updated.tv.detectedKeyPaths
              : state.config.tv.detectedKeyPaths,
          },
          wallpapersDir: updated.wallpapersDir || state.config.wallpapersDir,
        };
      }

      dom.tvPasswordInput.value = '';
      dom.passwordSetBadge.hidden = !state.config.tv.hasPassword;
      addLog('info', `Saved TV connection (${username}@${host}:${port}, ${authMode === 'key' ? 'SSH Key' : 'Password'}). Testing…`);

      const status = await loadTvStatus({ logResult: true });
      if (status?.connectionState === 'connected') {
        showToast('emerald', 'TV connected', `${host} is ready.`);
      } else if (status?.connectionState === 'auth_failed') {
        showToast('amber', 'Authentication required', 'Authorize this computer via Telnet or check your key/password.');
      } else {
        showToast('amber', 'TV unreachable', 'Saved settings, but the TV did not respond (it may be in standby).');
      }
    } catch (err) {
      addLog('error', `Failed to save TV settings: ${sanitizeErrorMessage(err)}`);
      showToast('error', 'Save failed', err.message);
    } finally {
      state.busy.saveConfig = false;
      dom.saveTestBtn.disabled = false;
      dom.saveTestBtnLabel.textContent = 'Save & Test Connection';
    }
  }

  async function handleAuthorizeKey() {
    if (state.busy.authorizeKey) return;

    const host = dom.tvHostInput.value.trim() || state.config.tv.host;
    if (!host) {
      showToast('amber', 'TV IP required', 'Enter your TV IP address above first.');
      dom.tvHostInput.focus();
      return;
    }

    state.busy.authorizeKey = true;
    dom.authorizeKeyBtn.disabled = true;
    dom.authorizeKeyBtnLabel.textContent = 'Authorizing via Telnet…';
    dom.authorizeResult.hidden = true;
    addLog('info', `Authorizing this computer's SSH key on ${host} via Telnet (port 23)…`);

    try {
      const result = await apiRequest('/api/tv/authorize-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host, telnetPort: 23 }),
      });

      if (result?.ok === false) {
        const msg = result.message || result.error || 'Key authorization failed';
        dom.authorizeResult.hidden = false;
        dom.authorizeResult.dataset.tone = 'error';
        dom.authorizeResult.textContent = sanitizeErrorMessage(msg);
        addLog('error', `Key setup failed: ${msg}`);
        showToast('error', 'Key authorization failed', msg, 6000);
        return;
      }

      const verifyNote = result?.sshVerified
        ? 'SSH key verified. You can now turn Telnet back OFF in Homebrew Channel.'
        : 'Key installed. Turn Telnet back OFF and test SSH connection.';
      const resultText = [result?.message, verifyNote].filter(Boolean).join(' ');

      dom.authorizeResult.hidden = false;
      dom.authorizeResult.dataset.tone = 'emerald';
      dom.authorizeResult.textContent = resultText;

      addLog('ok', `SSH key authorized (${result?.privateKeyPath || 'key ready'}). ${verifyNote}`);
      showToast('emerald', 'Computer authorized', verifyNote, 6000);

      await loadConfig();
      renderDrawerFields();
      await loadTvStatus({ logResult: true });
    } catch (err) {
      const msg = sanitizeErrorMessage(err);
      dom.authorizeResult.hidden = false;
      dom.authorizeResult.dataset.tone = 'error';
      dom.authorizeResult.textContent = `${msg} — Confirm Telnet is temporarily toggled ON in Homebrew Channel on the TV.`;
      addLog('error', `Telnet key authorization failed: ${msg}`);
      showToast('error', 'Key authorization failed', msg, 6000);
    } finally {
      state.busy.authorizeKey = false;
      dom.authorizeKeyBtn.disabled = false;
      dom.authorizeKeyBtnLabel.textContent = 'Authorize This Computer via Telnet';
    }
  }

  function toggleActivityLog() {
    state.logOpen = !state.logOpen;
    renderLogs();
  }

  function hasFilePayload(event) {
    const types = event.dataTransfer?.types;
    return Boolean(types && Array.from(types).includes('Files'));
  }

  function bindEvents() {
    dom.tvStatusPill.addEventListener('click', openDrawer);
    dom.openSettingsBtn.addEventListener('click', openDrawer);
    dom.closeSettingsBtn.addEventListener('click', closeDrawer);
    dom.drawerBackdrop.addEventListener('click', closeDrawer);

    dom.refreshStatusBtn.addEventListener('click', () => loadTvStatus({ logResult: true }));

    dom.fitCoverBtn.addEventListener('click', () => setSelectedFitMode('cover'));
    dom.fitContainBtn.addEventListener('click', () => setSelectedFitMode('contain'));

    dom.injectBtn.addEventListener('click', handleInject);
    dom.restoreBtn.addEventListener('click', handleRestore);

    dom.uploadDropzone.addEventListener('click', () => {
      if (!state.busy.upload) dom.fileInput.click();
    });

    dom.uploadDropzone.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && !state.busy.upload) {
        e.preventDefault();
        dom.fileInput.click();
      }
    });

    dom.fileInput.addEventListener('change', (e) => {
      uploadFiles(e.target.files);
    });

    dom.uploadDropzone.addEventListener('dragenter', (e) => {
      if (!hasFilePayload(e)) return;
      e.preventDefault();
      state.dropzoneDragDepth += 1;
      dom.uploadDropzone.classList.add('is-dragover');
    });

    dom.uploadDropzone.addEventListener('dragover', (e) => {
      if (!hasFilePayload(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });

    dom.uploadDropzone.addEventListener('dragleave', (e) => {
      if (!hasFilePayload(e)) return;
      state.dropzoneDragDepth = Math.max(0, state.dropzoneDragDepth - 1);
      if (state.dropzoneDragDepth === 0) {
        dom.uploadDropzone.classList.remove('is-dragover');
      }
    });

    dom.uploadDropzone.addEventListener('drop', (e) => {
      if (!hasFilePayload(e)) return;
      e.preventDefault();
      state.dropzoneDragDepth = 0;
      dom.uploadDropzone.classList.remove('is-dragover');
      uploadFiles(e.dataTransfer.files);
    });

    window.addEventListener('dragover', (e) => {
      if (hasFilePayload(e)) e.preventDefault();
    });

    window.addEventListener('drop', (e) => {
      if (hasFilePayload(e)) e.preventDefault();
    });

    dom.authKeyTab.addEventListener('click', () => setDrawerAuthMode('key'));
    dom.authPasswordTab.addEventListener('click', () => setDrawerAuthMode('password'));
    dom.tvKeyPathInput.addEventListener('input', renderDetectedKeyPaths);
    dom.connectionForm.addEventListener('submit', handleSaveConnection);
    dom.authorizeKeyBtn.addEventListener('click', handleAuthorizeKey);

    dom.toggleLogBtn.addEventListener('click', toggleActivityLog);
    dom.toggleLogChevronBtn.addEventListener('click', toggleActivityLog);
    dom.clearLogBtn.addEventListener('click', () => {
      state.logs = [];
      renderLogs();
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (state.drawerOpen) {
          closeDrawer();
          return;
        }
        if (state.confirmDeleteFilename) {
          state.confirmDeleteFilename = null;
          renderWallpaperList();
        }
        return;
      }

      if (state.drawerOpen || state.wallpapers.length < 2) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const currentIndex = state.wallpapers.findIndex((w) => w.filename === state.selectedFilename);
        if (currentIndex < 0) return;
        const nextIndex = e.key === 'ArrowDown'
          ? Math.min(state.wallpapers.length - 1, currentIndex + 1)
          : Math.max(0, currentIndex - 1);
        if (nextIndex !== currentIndex) {
          e.preventDefault();
          selectWallpaper(state.wallpapers[nextIndex].filename);
        }
      }
    });
  }

  async function init() {
    bindEvents();
    renderAll();

    try {
      await Promise.all([loadConfig(), loadWallpapers()]);
    } catch (err) {
      addLog('error', `Initial load failed: ${sanitizeErrorMessage(err)}`);
      showToast('error', 'Failed to load workspace', err.message);
    }

    await loadTvStatus({ logResult: true });
  }

  // Pick up files dropped straight into the Wallpapers/ folder without a manual reload.
  let lastLibrarySignature = '';
  const librarySignature = (list) => list.map((w) => `${w.filename}:${w.sizeBytes}:${w.mtimeMs}`).join('|');

  async function syncLibraryFromDisk() {
    if (document.hidden || state.busy.upload || state.busy.inject || state.busy.restore) return;
    try {
      const data = await apiRequest('/api/wallpapers');
      const incoming = Array.isArray(data?.wallpapers) ? data.wallpapers : [];
      const signature = librarySignature(incoming);
      if (signature === lastLibrarySignature) return;
      const known = new Set(state.wallpapers.map((w) => w.filename));
      const added = incoming.filter((w) => !known.has(w.filename));
      const firstRun = lastLibrarySignature === '';
      lastLibrarySignature = signature;
      if (librarySignature(state.wallpapers) === signature) return;
      applyWallpapersPayload(data);
      renderAll();
      if (!firstRun && added.length > 0) {
        addLog('info', `Detected ${added.length} new wallpaper(s) in Wallpapers/: ${added.map((w) => w.filename).join(', ')}`);
        showToast('success', `${added.length} new wallpaper(s) found`, added.map((w) => w.filename).join(', '));
      }
    } catch {
      // Server unreachable or busy; try again on the next tick.
    }
  }

  setInterval(syncLibraryFromDisk, 3000);
  window.addEventListener('focus', syncLibraryFromDisk);
  document.addEventListener('visibilitychange', syncLibraryFromDisk);

  init().then(() => {
    lastLibrarySignature = librarySignature(state.wallpapers);
  });
})();
