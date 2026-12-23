let state = null;
let uiMode = 'collapsed';
let hoverTimer = null;
let leaveTimer = null;
let pendingSleepModeId = null;
let cachedAudioDevices = [];
let manualGhost = false;
let currentBrowsePath = '';
let clipFilter = 'all';
let weekOffset = 0;
let selectedDateStr = new Date().toDateString();
let liveNotifBanner = null; // { title, sub, mood, icon, until }
let liveNotifTimer = null;
let sessionDockOverride = null; // temporary in-island override while a mode is active
let lastTrackedModeId = null;
const smoothMedia = {
  trackKey: '',
  basePos: 0,
  syncedAt: 0,
  lastServerPos: -1,
  lastPct: 0
};

function getSmoothMediaPos(npObj) {
  if (!npObj || typeof npObj !== 'object' || !(npObj.durSec > 0)) return 0;
  if (!npObj.isPlaying) return Math.min(npObj.durSec, Math.max(0, npObj.posSec || 0));
  const elapsed = smoothMedia.syncedAt > 0 ? Math.max(0, (Date.now() - smoothMedia.syncedAt) / 1000) : 0;
  return Math.min(npObj.durSec, Math.max(0, smoothMedia.basePos + elapsed));
}

function syncSmoothMedia(npObj) {
  if (!npObj || typeof npObj !== 'object' || !(npObj.durSec > 0)) {
    smoothMedia.trackKey = '';
    smoothMedia.basePos = 0;
    smoothMedia.syncedAt = 0;
    smoothMedia.lastServerPos = -1;
    smoothMedia.lastPct = 0;
    return;
  }
  const key = `${npObj.title || ''}|${npObj.artist || ''}|${npObj.durSec}`;
  const srvPos = Number(npObj.posSec) || 0;
  const now = Date.now();

  if (key !== smoothMedia.trackKey) {
    smoothMedia.trackKey = key;
    smoothMedia.basePos = srvPos;
    smoothMedia.syncedAt = now;
    smoothMedia.lastServerPos = srvPos;
    smoothMedia.lastPct = 0;
    return;
  }

  // If paused, hold exact position
  if (!npObj.isPlaying) {
    smoothMedia.basePos = srvPos;
    smoothMedia.syncedAt = now;
    smoothMedia.lastServerPos = srvPos;
    return;
  }

  // Re-sync only on real forward progress or real user seek (never snap backwards on stale SMTC checkpoints)
  const currentEst = getSmoothMediaPos(npObj);
  const diff = srvPos - currentEst;
  const serverRewound = smoothMedia.lastServerPos >= 0 && srvPos < smoothMedia.lastServerPos - 1;
  if (srvPos !== smoothMedia.lastServerPos) {
    smoothMedia.lastServerPos = srvPos;
    if (serverRewound || diff > 1.5 || (diff > -1.5 && diff <= 1.5)) {
      smoothMedia.basePos = Math.max(srvPos, serverRewound ? 0 : currentEst - 0.5);
      smoothMedia.syncedAt = now;
    }
  } else if (currentEst > npObj.durSec) {
    smoothMedia.basePos = npObj.durSec;
    smoothMedia.syncedAt = now;
  }
}

function getEffectiveDockMode() {
  if (sessionDockOverride) return sessionDockOverride;
  const activeMode = state?.runtime?.activeModeId
    ? state.data?.modes?.find((m) => m.id === state.runtime.activeModeId)
    : null;
  if (activeMode && activeMode.dockMode && activeMode.dockMode !== 'inherit') {
    return activeMode.dockMode;
  }
  return state?.data?.settings?.dockMode || 'smart';
}

function triggerKirbyActivity({ title, sub = '', mood = 'auch', icon = '🔔', durationMs = 5500 }) {
  liveNotifBanner = { title, sub, mood, icon, until: Date.now() + durationMs };
  clearTimeout(liveNotifTimer);
  renderTopViews();
  syncBaseViewMode();
  liveNotifTimer = setTimeout(() => {
    liveNotifBanner = null;
    renderTopViews();
    syncBaseViewMode();
  }, durationMs);
}

function formatMinSec(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = String(s % 60).padStart(2, '0');
  return `${m}:${r}`;
}

const shell = document.getElementById('island-shell');

function renderKirbyInto(el, mood) {
  if (!el) return;
  const assets = state?.kirbyAssets || {};
  const fallback = mood === 'auch' ? (assets.angry || assets.idle) : assets.idle;
  const url = assets[mood] || fallback;
  const targetKey = url || '__orb__';
  if (el.dataset.kirbyKey === targetKey) return;
  el.dataset.kirbyKey = targetKey;
  if (url) {
    el.innerHTML = `<img src="${url}" alt="Kirby" />`;
  } else {
    el.innerHTML = `<div class="kirby-orb" title="Suelta tus .png en assets/kirby/"></div>`;
  }
}

function getCurrentKirbyMood() {
  if (!state) return 'idle';
  if (liveNotifBanner && Date.now() < liveNotifBanner.until) {
    return liveNotifBanner.mood || 'auch';
  }
  const { runtime, data } = state;
  if (runtime.activeDownload) return 'code';
  if (runtime.procrastinationAlertApp || runtime.procrastinationKeywordAlert) return 'angry';
  if (runtime.battery?.hasBattery && !runtime.battery.charging && runtime.battery.percent <= (data.settings.batteryThreshold || 20)) {
    return 'battery';
  }
  if (runtime.sleepTimerRemaining > 0) return 'sleep';
  if (runtime.activeModeId) {
    const mode = data.modes.find((m) => m.id === runtime.activeModeId);
    if (mode?.kirbyMood) return mode.kirbyMood;
  }
  return 'idle';
}

function shouldShowPill() {
  if (!state) return false;
  const { runtime, data } = state;
  const effDock = getEffectiveDockMode();
  if (effDock === 'fixed') return true;
  const activeMode = runtime.activeModeId
    ? data.modes.find((m) => m.id === runtime.activeModeId)
    : null;
  const modeForcesPill = Boolean(
    activeMode &&
    !sessionDockOverride &&
    (!activeMode.dockMode || activeMode.dockMode === 'inherit') &&
    effDock === 'smart'
  );
  const hasLiveMediaProgress = Boolean(
    runtime.nowPlaying &&
    typeof runtime.nowPlaying === 'object' &&
    runtime.nowPlaying.isPlaying &&
    runtime.nowPlaying.durSec > 0 &&
    effDock !== 'hairline' &&
    !(activeMode && activeMode.dockMode === 'smart')
  );
  const lowBat = runtime.battery?.hasBattery && !runtime.battery.charging && runtime.battery.percent <= (data.settings.batteryThreshold || 20);
  const hasLiveActivity = Boolean((liveNotifBanner && Date.now() < liveNotifBanner.until) || runtime.activeDownload);
  return Boolean(
    hasLiveActivity ||
    hasLiveMediaProgress ||
    modeForcesPill ||
    runtime.sleepTimerRemaining > 0 ||
    runtime.pomodoroRemaining > 0 ||
    runtime.procrastinationAlertApp ||
    runtime.procrastinationKeywordAlert ||
    runtime.idleAlertApp ||
    runtime.upcomingEvent ||
    lowBat
  );
}

function formatSeconds(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = String(Math.floor(s / 3600)).padStart(2, '0');
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const r = String(s % 60).padStart(2, '0');
  return `${h}:${m}:${r}`;
}

function formatRelativeTime(ts) {
  if (!ts) return '';
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m`;
  return `${Math.floor(diffMin / 60)}h`;
}

function getIdleBaseMode() {
  if (shouldShowPill()) return 'pill';
  return getEffectiveDockMode() === 'hairline' ? 'hairline' : 'collapsed';
}

let expandRefreshTimer = null;

function setUiMode(next) {
  if (uiMode === next) return;
  uiMode = next;
  shell.classList.remove('state-collapsed', 'state-hairline', 'state-pill', 'state-expanded');
  shell.classList.add(`state-${next}`);
  syncFullscreenGhost();
  window.kirbyAPI.setWindowMode(next);
  clearTimeout(expandRefreshTimer);
  if (next === 'expanded') {
    window.kirbyAPI.setIgnoreMouse(false);
    // Defer IPC refresh until after the 60fps open animation completes
    expandRefreshTimer = setTimeout(() => {
      if (uiMode === 'expanded') refreshQuickAndAudio();
    }, 260);
  } else if (typeof closeSpotlight === 'function') {
    closeSpotlight();
  }
  const outside = document.getElementById('kirby-outside-slot');
  if (outside) outside.classList.toggle('is-hidden-slide', next !== 'expanded');
}

function syncFullscreenGhost() {
  const isFs = Boolean(state?.runtime?.isFullscreen) || manualGhost;
  shell.classList.toggle('is-fullscreen-ghost', isFs && uiMode !== 'expanded');
  const ghostBtn = document.getElementById('btn-ghost-mode');
  if (ghostBtn) {
    const ico = window.KirbyIcons ? window.KirbyIcons.span(manualGhost ? 'eye-off' : 'eye', 12) : '';
    ghostBtn.innerHTML = `${ico}<span>${manualGhost ? 'Invisible ON' : 'Invisible'}</span>`;
    ghostBtn.style.color = manualGhost ? 'var(--accent)' : '';
  }
}

function syncBaseViewMode() {
  if (uiMode === 'expanded') return;
  setUiMode(getIdleBaseMode());
}

function openSubview(name, title) {
  document.querySelectorAll('.subview').forEach((el) => el.classList.remove('active'));
  document.querySelectorAll('.c-dot').forEach((d) => d.classList.toggle('active', d.dataset.subview === name));
  const target = document.getElementById(`subview-${name}`);
  if (target) target.classList.add('active');
  if (title) {
    document.getElementById('page-title').textContent = title;
  } else {
    const dot = document.querySelector(`.c-dot[data-subview="${name}"]`);
    if (dot?.dataset.title) document.getElementById('page-title').textContent = dot.dataset.title;
  }
  if (name === 'audio-apps') refreshAudioStatus();
  if (name === 'settings') populateSettings();
  if (name === 'shelf') refreshFolderBrowser(currentBrowsePath || state?.data?.settings?.pinnedFolderPath);
}

function applyTheme() {
  if (!state) return;
  const { settings } = state.data;
  const activeMode = state.runtime.activeModeId
    ? state.data.modes.find((m) => m.id === state.runtime.activeModeId)
    : null;
  const accent = activeMode?.color || settings.pillColor || '#38bdf8';
  document.documentElement.style.setProperty('--accent', accent);
  shell.classList.remove('theme-neon', 'theme-glass', 'theme-liquid', 'theme-solid');
  shell.classList.add(`theme-${settings.pillTheme || 'neon'}`);
  syncFullscreenGhost();
}

function showToastWithKirby(message, mood = 'idle', actionLabel = '', onAction = null) {
  const toast = document.getElementById('toast-banner');
  renderKirbyInto(document.getElementById('kirby-toast-slot'), mood);
  document.getElementById('toast-banner-text').textContent = message;
  const actionBtn = document.getElementById('toast-banner-action');
  if (actionBtn) {
    if (actionLabel && typeof onAction === 'function') {
      actionBtn.textContent = actionLabel;
      actionBtn.classList.remove('hidden');
      actionBtn.onclick = () => {
        onAction();
        toast.classList.add('hidden');
      };
    } else {
      actionBtn.classList.add('hidden');
      actionBtn.onclick = null;
    }
  }
  toast.classList.remove('hidden');
  clearTimeout(window.__kirbyToastTimer);
  window.__kirbyToastTimer = setTimeout(() => toast.classList.add('hidden'), actionLabel ? 6500 : 4000);
}

function renderTopViews() {
  if (!state) return;
  const { runtime, data } = state;
  document.body.classList.toggle('low-power-mode', Boolean(runtime.lowPowerActive));
  const mood = getCurrentKirbyMood();
  const ballSlot = document.getElementById('kirby-ball-slot');
  const pillSlot = document.getElementById('kirby-pill-slot');
  const outSlot = document.getElementById('kirby-outside-slot');
  renderKirbyInto(ballSlot, mood);
  renderKirbyInto(pillSlot, mood);
  renderKirbyInto(outSlot, mood);
  outSlot.classList.toggle('is-hidden-slide', uiMode !== 'expanded');

  const isNotifWaving = Boolean(liveNotifBanner && Date.now() < liveNotifBanner.until);
  const isDownloading = Boolean(runtime.activeDownload);
  [ballSlot, pillSlot, outSlot].forEach((el) => {
    if (!el) return;
    el.classList.toggle('is-kirby-waving', isNotifWaving);
    el.classList.toggle('is-kirby-downloading', !isNotifWaving && isDownloading);
  });

  const now = new Date();
  const datePart = now.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
  const timePart = now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  document.getElementById('notch-datetime').textContent = `${datePart} · ${timePart}`;

  const wEl = document.getElementById('notch-weather');
  if (wEl) {
    const w = runtime.weather;
    if (w && typeof w.temp === 'number') {
      wEl.textContent = `${w.emoji || '🌤️'} ${w.temp}°`;
      wEl.title = `${w.city ? w.city + ' · ' : ''}${w.temp}°C · ${w.desc || ''} (clic para actualizar)`;
      wEl.classList.remove('hidden');
    } else {
      wEl.classList.add('hidden');
    }
  }

  const activeMode = runtime.activeModeId ? data.modes.find((m) => m.id === runtime.activeModeId) : null;
  const activeBanner = liveNotifBanner && Date.now() < liveNotifBanner.until ? liveNotifBanner : null;
  const activeDl = runtime.activeDownload;

  document.getElementById('pill-mode-name').textContent = activeBanner
    ? activeBanner.title.slice(0, 20)
    : activeDl
      ? activeDl.name.slice(0, 16)
      : activeMode
        ? activeMode.name
        : runtime.pomodoroRemaining > 0
          ? 'Pomodoro'
          : runtime.sleepTimerRemaining > 0
            ? 'Dormir'
            : 'Kirby';

  let mainTimeText = timePart;
  if (activeBanner) mainTimeText = activeBanner.sub || '';
  else if (activeDl) {
    const pctPart = typeof activeDl.percent === 'number' && activeDl.percent >= 0 ? `${activeDl.percent}%` : `${activeDl.sizeMb} MB`;
    const spdPart = activeDl.speedMb > 0 ? ` · ${activeDl.speedMb} MB/s` : '';
    mainTimeText = `${pctPart}${spdPart}`;
  }
  else if (runtime.sleepTimerRemaining > 0) mainTimeText = formatSeconds(runtime.sleepTimerRemaining);
  else if (runtime.pomodoroRemaining > 0) mainTimeText = formatSeconds(runtime.pomodoroRemaining);
  else if (activeMode) mainTimeText = formatSeconds(runtime.elapsedSeconds);

  const np = runtime.nowPlaying;
  const npObj = np && typeof np === 'object' ? np : null;
  const npPlaying = Boolean(npObj ? npObj.isPlaying : np);
  const npText = npObj ? `${npObj.artist ? npObj.artist + ' - ' : ''}${npObj.title}` : (np || '');

  document.getElementById('pill-timer').textContent = mainTimeText;
  document.getElementById('home-big-timer').textContent = mainTimeText;
  document.getElementById('pill-eq').classList.toggle('hidden', !npPlaying || Boolean(activeDl));
  document.getElementById('top-eq').classList.toggle('hidden', !npPlaying);

  const subEl = document.getElementById('pill-subtext');
  if (activeDl) subEl.textContent = `${activeDl.sizeMb} MB`;
  else if (runtime.upcomingEvent) subEl.textContent = runtime.upcomingEvent.title;
  else if (npText) subEl.textContent = npPlaying ? npText : `⏸ ${npText}`;
  else subEl.textContent = '';

  // Liquid left-to-right progress bar inside the pill (downloads take strict priority over media; paused media clears liquid)
  let liquidPct = -1;
  if (activeDl) {
    if (typeof activeDl.percent === 'number' && activeDl.percent >= 0) {
      liquidPct = activeDl.percent;
    }
  } else if (runtime.pomodoroTotal > 0 && runtime.pomodoroRemaining > 0) {
    liquidPct = ((runtime.pomodoroTotal - runtime.pomodoroRemaining) / runtime.pomodoroTotal) * 100;
  } else if (runtime.sleepTimerTotal > 0 && runtime.sleepTimerRemaining > 0) {
    liquidPct = ((runtime.sleepTimerTotal - runtime.sleepTimerRemaining) / runtime.sleepTimerTotal) * 100;
  } else if (activeMode && activeMode.rewardMinutes > 0 && runtime.elapsedSeconds > 0) {
    liquidPct = Math.min(100, (runtime.elapsedSeconds / (activeMode.rewardMinutes * 60)) * 100);
  } else if (npObj && npObj.isPlaying && npObj.durSec > 0) {
    const estPos = getSmoothMediaPos(npObj);
    liquidPct = Math.min(100, Math.max(0, (estPos / npObj.durSec) * 100));
  }
  const liqEl = document.getElementById('pill-liquid-fill');
  if (liqEl) {
    if (liquidPct >= 0) {
      const clamped = Math.max(2, Math.min(100, liquidPct));
      const curTrackKey = npObj && typeof npObj === 'object' ? `${npObj.title || ''}|${npObj.artist || ''}` : '';
      const trackChanged = curTrackKey !== smoothMedia.lastRenderedTrack;
      smoothMedia.lastRenderedTrack = curTrackKey;
      // Snap cleanly without backwards animation only when track resets
      if (trackChanged || clamped < smoothMedia.lastPct - 25) {
        liqEl.style.transition = 'none';
        liqEl.style.width = `${clamped.toFixed(2)}%`;
        void liqEl.offsetWidth;
        liqEl.style.transition = '';
      } else {
        liqEl.style.width = `${clamped.toFixed(2)}%`;
      }
      smoothMedia.lastPct = clamped;
      liqEl.classList.add('active');
    } else {
      smoothMedia.lastPct = 0;
      liqEl.style.width = '0%';
      liqEl.classList.remove('active');
    }
  }

  const callEl = document.getElementById('pill-call');
  if (callEl) callEl.classList.toggle('hidden', !runtime.inCall);

  const rewardEl = document.getElementById('pill-reward');
  if (activeMode && runtime.rewardAchieved && activeMode.rewardLabel) {
    rewardEl.textContent = `${activeMode.rewardEmoji || ''} ${activeMode.rewardLabel}`.trim();
    rewardEl.classList.remove('hidden');
  } else {
    rewardEl.classList.add('hidden');
  }

  const batEl = document.getElementById('pill-battery');
  if (runtime.battery?.hasBattery && !runtime.battery.charging && runtime.battery.percent <= (data.settings.batteryThreshold || 20)) {
    batEl.textContent = `${runtime.battery.percent}%`;
    batEl.classList.remove('hidden');
  } else {
    batEl.classList.add('hidden');
  }

  const hasAlert = Boolean(runtime.procrastinationAlertApp || runtime.procrastinationKeywordAlert || runtime.idleAlertApp);
  document.getElementById('pill-alert-dot').classList.toggle('hidden', !hasAlert);
  document.getElementById('btn-stop-mode').classList.toggle('hidden', !activeMode);

  const sleepBar = document.getElementById('sleep-active-bar');
  if (runtime.sleepTimerRemaining > 0) {
    sleepBar.classList.remove('hidden');
    document.getElementById('sleep-countdown-text').textContent = formatSeconds(runtime.sleepTimerRemaining);
  } else {
    sleepBar.classList.add('hidden');
  }

  const tPomoText = document.getElementById('today-pomo-status');
  const tPomoStart = document.getElementById('btn-today-pomo-start');
  const tPomoStop = document.getElementById('btn-today-pomo-stop');
  if (runtime.pomodoroRemaining > 0) {
    const remStr = formatSeconds(runtime.pomodoroRemaining);
    if (tPomoText) {
      tPomoText.textContent = remStr;
      tPomoText.classList.remove('hidden');
    }
    document.getElementById('today-pomo-min')?.classList.add('hidden');
    if (tPomoStart) tPomoStart.classList.add('hidden');
    if (tPomoStop) tPomoStop.classList.remove('hidden');
  } else {
    if (tPomoText) tPomoText.classList.add('hidden');
    document.getElementById('today-pomo-min')?.classList.remove('hidden');
    if (tPomoStart) tPomoStart.classList.remove('hidden');
    if (tPomoStop) tPomoStop.classList.add('hidden');
  }

  // Imagen 1 Music Player
  document.getElementById('audio-now-playing').textContent = npObj?.title || npText || 'Nada sonando';
  document.getElementById('media-artist').textContent = npObj?.artist || (npObj?.isSpotify ? 'Spotify' : 'Windows Media');
  const coverEl = document.getElementById('media-cover');
  if (coverEl) {
    const thumbKey = npObj?.thumbnail || '__none__';
    if (coverEl.dataset.thumbKey !== thumbKey) {
      coverEl.dataset.thumbKey = thumbKey;
      coverEl.innerHTML = npObj?.thumbnail
        ? `<img src="${npObj.thumbnail}" alt="" />`
        : (window.KirbyIcons ? window.KirbyIcons.svg('music', 18) : '');
    }
  }
  document.getElementById('media-spotify-dot')?.classList.toggle('hidden', !npObj?.isSpotify);
  document.getElementById('media-eq')?.classList.toggle('hidden', !npObj?.isPlaying);
  document.querySelector('.player-card')?.classList.toggle('is-playing', Boolean(npObj?.isPlaying));
  document.getElementById('media-pos').textContent = formatMinSec(npObj?.posSec || 0);
  document.getElementById('media-dur').textContent = formatMinSec(npObj?.durSec || 0);
  const pct = npObj?.durSec > 0 ? Math.min(100, (npObj.posSec / npObj.durSec) * 100) : 0;
  const fillEl = document.getElementById('media-progress-fill');
  if (fillEl) fillEl.style.width = `${pct}%`;

  const batMedia = document.getElementById('media-bat-pill');
  if (batMedia) {
    batMedia.textContent = runtime.battery?.hasBattery
      ? `${runtime.battery.charging ? '⚡' : '🔋'}${runtime.battery.percent}%`
      : '';
  }

  renderAlertBanner();
}

function renderAlertBanner() {
  const banner = document.getElementById('alert-banner');
  const textEl = document.getElementById('alert-banner-text');
  const actionsEl = document.getElementById('alert-banner-actions');
  const alertSlot = document.getElementById('kirby-alert-slot');
  const { procrastinationAlertApp, procrastinationKeywordAlert, idleAlertApp } = state.runtime;

  if (procrastinationKeywordAlert) {
    renderKirbyInto(alertSlot, 'angry');
    banner.classList.remove('hidden');
    textEl.textContent = `! ¡Tienes que estudiar! (${procrastinationKeywordAlert.keyword})`;
    actionsEl.innerHTML = '';
    const snoozeBtn = document.createElement('button');
    snoozeBtn.className = 'dark-pill';
    snoozeBtn.textContent = 'Ya lo cierro';
    snoozeBtn.onclick = () => window.kirbyAPI.snoozeForbiddenApp(`kw:${procrastinationKeywordAlert.keyword}`);
    actionsEl.appendChild(snoozeBtn);
    return;
  }

  if (procrastinationAlertApp) {
    renderKirbyInto(alertSlot, 'angry');
    banner.classList.remove('hidden');
    textEl.textContent = `Estás en modo activo (${procrastinationAlertApp.name}). ¿Seguro que quieres seguir procrastinando?`;
    actionsEl.innerHTML = '';
    const killBtn = document.createElement('button');
    killBtn.className = 'dark-pill danger';
    killBtn.textContent = 'Cerrar';
    killBtn.onclick = () => window.kirbyAPI.killApp({ pid: procrastinationAlertApp.pid });
    const snoozeBtn = document.createElement('button');
    snoozeBtn.className = 'dark-pill';
    snoozeBtn.textContent = 'Seguir';
    snoozeBtn.onclick = () => window.kirbyAPI.snoozeForbiddenApp(procrastinationAlertApp.name);
    actionsEl.append(killBtn, snoozeBtn);
    return;
  }

  if (idleAlertApp) {
    renderKirbyInto(alertSlot, 'chill');
    banner.classList.remove('hidden');
    const activeMode = state.runtime.activeModeId
      ? state.data.modes.find((m) => m.id === state.runtime.activeModeId)
      : null;
    textEl.textContent = `${idleAlertApp.name} · ${idleAlertApp.idleMinutes}m sin uso (${idleAlertApp.ramMb} MB)`;
    actionsEl.innerHTML = '';

    const killBtn = document.createElement('button');
    killBtn.className = 'dark-pill danger';
    killBtn.textContent = 'Cerrar';
    killBtn.onclick = () => window.kirbyAPI.killApp({ pid: idleAlertApp.pid });
    actionsEl.appendChild(killBtn);

    if (activeMode) {
      const modeBtn = document.createElement('button');
      modeBtn.className = 'dark-pill';
      modeBtn.title = `No recordar ${idleAlertApp.name} mientras esté activo ${activeMode.name}`;
      modeBtn.textContent = `No en ${activeMode.name.slice(0, 9)}`;
      modeBtn.onclick = () => window.kirbyAPI.ignoreIdleAppScoped(idleAlertApp.name, 'mode', activeMode.id);
      actionsEl.appendChild(modeBtn);
    } else {
      const snoozeBtn = document.createElement('button');
      snoozeBtn.className = 'dark-pill';
      snoozeBtn.title = 'Silenciar hasta que vuelvas a abrirla';
      snoozeBtn.textContent = 'Ahora no';
      snoozeBtn.onclick = () => window.kirbyAPI.ignoreIdleAppScoped(idleAlertApp.name, 'session');
      actionsEl.appendChild(snoozeBtn);
    }

    const globalBtn = document.createElement('button');
    globalBtn.className = 'dark-pill';
    globalBtn.title = `No recordar ${idleAlertApp.name} nunca (global)`;
    globalBtn.textContent = 'No avisar';
    globalBtn.onclick = () => window.kirbyAPI.ignoreIdleAppScoped(idleAlertApp.name, 'global');
    actionsEl.appendChild(globalBtn);

    const cfgBtn = document.createElement('button');
    cfgBtn.className = 'dark-pill icon-sq';
    cfgBtn.title = 'Abrir reglas de notificaciones';
    cfgBtn.setAttribute('aria-label', 'Configurar reglas de notificaciones');
    cfgBtn.innerHTML = window.KirbyIcons ? window.KirbyIcons.svg('settings', 11) : '⚙';
    cfgBtn.onclick = () => {
      window.kirbyAPI.openNotificationsPopup({ tab: activeMode ? 'modes' : 'idle', modeId: activeMode?.id || '' });
      setUiMode(getIdleBaseMode());
      window.kirbyAPI.setIgnoreMouse(true);
    };
    actionsEl.appendChild(cfgBtn);
    return;
  }

  banner.classList.add('hidden');
}

function getAppBadgeColor(name) {
  const n = (name || '').toLowerCase();
  if (n.includes('whatsapp')) return '#25D366';
  if (n.includes('spotify')) return '#1DB954';
  if (n.includes('discord')) return '#5865F2';
  if (n.includes('code')) return '#007ACC';
  if (n.includes('opera')) return '#FA1E4E';
  if (n.includes('antigravity')) return '#a855f7';
  return '#3b82f6';
}

function renderQuickLaunchDock() {
  const box = document.getElementById('today-quick-apps');
  if (!box) return;
  box.innerHTML = '';
  const icons = state.runtime.quickAppIcons || {};
  (state.data.quickLaunchApps || []).forEach((appName) => {
    const btn = document.createElement('button');
    btn.className = 'quick-app-btn';
    btn.dataset.appName = appName;
    btn.title = `Abrir ${appName} · Arrastra para mover · Clic derecho para quitar`;
    if (icons[appName]) {
      const img = document.createElement('img');
      img.src = icons[appName];
      img.alt = appName;
      img.draggable = false;
      img.onerror = () => {
        btn.style.background = getAppBadgeColor(appName);
        btn.style.color = '#fff';
        btn.textContent = appName[0].toUpperCase();
      };
      btn.appendChild(img);
    } else {
      btn.style.background = getAppBadgeColor(appName);
      btn.style.color = '#fff';
      btn.textContent = appName[0].toUpperCase();
    }
    let armedRemove = false;
    let disarmTimer = null;
    let suppressClick = false;
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || armedRemove) return;
      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      const onMove = (ev) => {
        if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 7) {
          dragging = true;
          suppressClick = true;
          btn.style.opacity = '0.6';
        }
        if (!dragging) return;
        const siblings = Array.from(box.children).filter((el) => el !== btn);
        for (const sib of siblings) {
          const r = sib.getBoundingClientRect();
          if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) {
            const midX = r.left + r.width / 2;
            if (ev.clientX < midX) box.insertBefore(btn, sib);
            else box.insertBefore(btn, sib.nextSibling);
            break;
          }
        }
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        if (dragging) {
          btn.style.opacity = '';
          const ordered = Array.from(box.children).map((el) => el.dataset.appName).filter(Boolean);
          if (ordered.length) window.kirbyAPI.saveQuickApps(ordered);
          setTimeout(() => { suppressClick = false; }, 60);
        }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
    btn.oncontextmenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (armedRemove) {
        clearTimeout(disarmTimer);
        const next = (state.data.quickLaunchApps || []).filter((x) => x !== appName);
        window.kirbyAPI.saveQuickApps(next);
        return;
      }
      armedRemove = true;
      btn.style.outline = '2px solid #ef4444';
      btn.dataset.prevHtml = btn.innerHTML;
      btn.innerHTML = '<span style="color:#f87171;font-weight:800;font-size:13px">✕</span>';
      btn.title = `Clic otra vez para quitar ${appName}`;
      disarmTimer = setTimeout(() => {
        armedRemove = false;
        btn.style.outline = '';
        if (btn.dataset.prevHtml) btn.innerHTML = btn.dataset.prevHtml;
        btn.title = `Abrir ${appName} · Arrastra para mover · Clic derecho para quitar`;
      }, 3000);
    };
    btn.onclick = () => {
      if (suppressClick) return;
      if (armedRemove) {
        clearTimeout(disarmTimer);
        const next = (state.data.quickLaunchApps || []).filter((x) => x !== appName);
        window.kirbyAPI.saveQuickApps(next);
        return;
      }
      window.kirbyAPI.launchQuickApp(appName);
    };
    box.appendChild(btn);
  });
}

let installedAppsCache = null;
let quickAppsDraft = new Set();

async function openQuickAppsPicker() {
  quickAppsDraft = new Set(state?.data?.quickLaunchApps || []);
  document.getElementById('quick-picker-search').value = '';
  openSubview('quick-picker', 'Inicios rápidos');
  if (!installedAppsCache) {
    document.getElementById('quick-picker-list').innerHTML = '<div class="muted-sub">Cargando apps de Windows...</div>';
    installedAppsCache = await window.kirbyAPI.getInstalledApps();
  }
  renderQuickPickerList();
}

function renderQuickPickerList() {
  const q = (document.getElementById('quick-picker-search').value || '').toLowerCase().trim();
  const list = document.getElementById('quick-picker-list');
  list.innerHTML = '';
  (installedAppsCache || []).filter((a) => !q || a.name.toLowerCase().includes(q)).slice(0, 50).forEach((app) => {
    const label = document.createElement('label');
    label.className = 'c-row';
    label.style.cursor = 'pointer';
    const left = document.createElement('span');
    left.style.cssText = 'display:flex;align-items:center;gap:8px';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = quickAppsDraft.has(app.name);
    cb.onchange = () => {
      if (cb.checked) quickAppsDraft.add(app.name);
      else quickAppsDraft.delete(app.name);
    };
    const txt = document.createElement('span');
    txt.textContent = app.name;
    left.append(cb, txt);
    label.appendChild(left);
    list.appendChild(label);
  });
}

function renderTodayPage() {
  const notifsEl = document.getElementById('today-notifs');
  notifsEl.innerHTML = '';

  const allNotifs = [
    ...(state.runtime.kirbyNotifications || []),
    ...(state.runtime.windowsNotifications || [])
  ].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  const clearBtn = document.getElementById('btn-clear-today-notifs');
  if (clearBtn) clearBtn.classList.toggle('hidden', allNotifs.length === 0);
  const countLbl = document.getElementById('today-notif-count');
  if (countLbl) {
    countLbl.textContent = allNotifs.length > 0 ? `Notificaciones (${allNotifs.length})` : 'Notificaciones';
  }

  if (allNotifs.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'notif-pill';
    const sub = document.createElement('span');
    sub.className = 'muted-sub';
    sub.textContent = state.data.settings?.winNotifsEnabled === false
      ? 'Notif. de Windows desactivadas'
      : 'Sin notificaciones pendientes';
    empty.appendChild(sub);
    notifsEl.appendChild(empty);
  } else {
    const pickNotifColor = (name) => {
      const n = String(name || '').toLowerCase();
      if (n.includes('whatsapp')) return '#22c55e';
      if (n.includes('discord')) return '#5865f2';
      if (n.includes('seguridad') || n.includes('defender')) return '#f59e0b';
      if (n.includes('nvidia')) return '#76b900';
      if (n.includes('spotify')) return '#1db954';
      if (n.includes('chatterino') || n.includes('twitch')) return '#a855f7';
      const palette = ['#22c55e', '#3b82f6', '#f59e0b', '#ec4899', '#a855f7', '#06b6d4'];
      let hash = 0;
      for (let i = 0; i < n.length; i++) hash = (hash * 31 + n.charCodeAt(i)) | 0;
      return palette[Math.abs(hash) % palette.length];
    };

    allNotifs.slice(0, 25).forEach((n) => {
      const row = document.createElement('div');
      row.className = 'notif-pill';
      const left = document.createElement('div');
      left.className = 'notif-left';

      if (n.source === 'kirby') {
        const k = document.createElement('div');
        k.className = 'kirby-mini';
        const notifMood = n.mood && n.mood !== 'idle' ? n.mood : 'auch';
        renderKirbyInto(k, notifMood);
        left.appendChild(k);
      } else {
        const icon = document.createElement('div');
        icon.className = 'notif-app-icon';
        icon.style.background = pickNotifColor(n.app);
        icon.textContent = (n.app || 'W')[0].toUpperCase();
        left.appendChild(icon);
      }

      const txt = document.createElement('div');
      txt.style.cssText = 'min-width:0;flex:1;overflow:hidden';
      const titleEl = document.createElement('div');
      titleEl.className = 'notif-title';
      titleEl.textContent = n.title || '';
      const subEl = document.createElement('div');
      subEl.className = 'notif-sub';
      subEl.textContent = n.source === 'windows' && n.app && n.body
        ? `${n.app} · ${n.body}`
        : (n.body || n.app || '');
      txt.append(titleEl, subEl);
      left.appendChild(txt);

      const right = document.createElement('div');
      right.style.cssText = 'display:flex;align-items:center;gap:2px;flex-shrink:0';
      const t = document.createElement('span');
      t.className = 'notif-time';
      t.textContent = formatRelativeTime(n.timestamp);
      right.appendChild(t);

      if (n.source === 'windows' && n.app) {
        const mute = document.createElement('button');
        mute.className = 'notif-mute';
        mute.innerHTML = window.KirbyIcons ? window.KirbyIcons.svg('bell-off', 11) : '×';
        mute.title = `Silenciar notificaciones de ${n.app}`;
        mute.setAttribute('aria-label', `Silenciar ${n.app}`);
        mute.onclick = (e) => {
          e.stopPropagation();
          window.kirbyAPI.muteWindowsNotifApp(n.app);
          showToastWithKirby(`Silenciada: ${n.app}`, 'chill');
        };
        right.appendChild(mute);
      }

      const x = document.createElement('button');
      x.className = 'notif-dismiss';
      x.innerHTML = window.KirbyIcons ? window.KirbyIcons.svg('x', 11) : '×';
      x.title = 'Descartar';
      x.setAttribute('aria-label', 'Descartar notificación');
      x.onclick = (e) => {
        e.stopPropagation();
        window.kirbyAPI.dismissNotification(n.id);
      };
      right.appendChild(x);

      row.append(left, right);
      row.style.cursor = 'pointer';
      row.title = 'Clic para abrir notificación completa';
      row.onclick = () => {
        const rect = row.getBoundingClientRect();
        const assets = state?.kirbyAssets || {};
        const notifMood = n.mood && n.mood !== 'idle' ? n.mood : 'auch';
        const kirbyUrl = assets[notifMood] || assets.angry || assets.idle || '';
        window.kirbyAPI.openNotifDetailPopup({
          notif: n,
          color: pickNotifColor(n.app),
          kirbyUrl,
          pillColor: state?.data?.settings?.pillColor || '#f43f8e',
          anchor: {
            x: Math.round(window.screenX + rect.left),
            y: Math.round(window.screenY + rect.top)
          }
        });
      };
      notifsEl.appendChild(row);
    });
  }

  renderQuickLaunchDock();

  // 2-Week Calendar Grid (14 days: current week + next week)
  const strip = document.getElementById('week-strip');
  strip.innerHTML = '';
  const now = new Date();
  const mondayOffset = (now.getDay() + 6) % 7;
  const monday = new Date(now);
  monday.setDate(now.getDate() - mondayOffset + weekOffset * 7);
  const labels = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
  const allEvents = [...(state.runtime.googleEvents || []), ...(state.data.localEvents || [])];

  const monthLbl = document.getElementById('week-month-lbl');
  if (monthLbl) {
    monthLbl.textContent = monday.toLocaleDateString('es-ES', { month: 'short', year: '2-digit' });
  }

  labels.forEach((lbl) => {
    const h = document.createElement('div');
    h.className = 'week-day-lbl';
    h.textContent = lbl;
    strip.appendChild(h);
  });

  for (let i = 0; i < 14; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const dStr = d.toDateString();
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const isToday = dStr === now.toDateString();
    const isSelected = dStr === selectedDateStr;
    const evsForDay = allEvents.filter((ev) => new Date(ev.start).toDateString() === dStr);
    const tasksForDay = (state.data.todos || []).filter((t) => !t.done && t.dueDate === ymd);
    const dotColors = [...new Set([
      ...evsForDay.map((e) => e.color || '#3b82f6'),
      ...(tasksForDay.length > 0 ? ['#22c55e'] : [])
    ])].slice(0, 3);
    const dotsHtml = dotColors.map((c) => `<span class="week-dot" style="background:${c}"></span>`).join('');
    const cell = document.createElement('div');
    cell.innerHTML = `
      <div class="week-day-num ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}">${d.getDate()}</div>
      <div class="week-dots-row">${dotsHtml}</div>
    `;
    cell.onclick = () => {
      selectedDateStr = dStr;
      renderTodayPage();
    };
    strip.appendChild(cell);
  }

  const selDate = new Date(selectedDateStr);
  const selYmd = `${selDate.getFullYear()}-${String(selDate.getMonth() + 1).padStart(2, '0')}-${String(selDate.getDate()).padStart(2, '0')}`;
  const isSelToday = selectedDateStr === now.toDateString();
  const doneEventsSet = (() => {
    try { return new Set(JSON.parse(localStorage.getItem('kirby_done_events') || '[]')); } catch { return new Set(); }
  })();
  const getEvKey = (ev) => String(ev.id || `${ev.title || ''}_${ev.start || ''}`);
  const dayTodos = (state.data.todos || []).filter((t) => !t.done && (t.dueDate === selYmd || (isSelToday && !t.dueDate)));
  const dayEvents = allEvents.filter((ev) => new Date(ev.start).toDateString() === selectedDateStr && !doneEventsSet.has(getEvKey(ev)));
  const dayReminders = (state.data.reminders || []).filter((r) => !r.fired && new Date(r.triggerAt).toDateString() === selectedDateStr);
  document.getElementById('today-tasks-count').textContent = `${dayTodos.length} tareas · ${dayEvents.length + dayReminders.length} ev`;

  function makeTwoClickDeleteBtn(onConfirmedDelete) {
    const btn = document.createElement('button');
    btn.className = 'mini-act-btn del';
    const trashSvg = window.KirbyIcons ? window.KirbyIcons.svg('trash', 10) : '×';
    btn.innerHTML = trashSvg;
    btn.title = 'Clic 2 veces para eliminar';
    btn.setAttribute('aria-label', 'Eliminar');
    let armed = false;
    let timer = null;
    btn.onclick = (e) => {
      e.stopPropagation();
      if (!armed) {
        armed = true;
        btn.classList.add('armed');
        btn.textContent = '¿?';
        timer = setTimeout(() => {
          armed = false;
          btn.classList.remove('armed');
          btn.innerHTML = trashSvg;
        }, 3000);
      } else {
        clearTimeout(timer);
        onConfirmedDelete();
      }
    };
    return btn;
  }

  function makeStatusDot(color) {
    const dot = document.createElement('span');
    dot.className = 'today-item-dot';
    dot.style.background = color;
    return dot;
  }

  const dayItemsBox = document.getElementById('today-day-items');
  if (dayItemsBox) {
    dayItemsBox.innerHTML = '';
    const checkSvg = window.KirbyIcons ? window.KirbyIcons.svg('check', 10) : '✓';
    dayReminders.forEach((rem) => {
      const row = document.createElement('div');
      row.className = 'today-mini-item';
      const doneBtn = document.createElement('button');
      doneBtn.className = 'mini-act-btn done';
      doneBtn.innerHTML = checkSvg;
      doneBtn.title = 'Marcar como hecha';
      doneBtn.setAttribute('aria-label', 'Marcar recordatorio como hecho');
      doneBtn.onclick = (e) => {
        e.stopPropagation();
        if (state?.data?.settings?.soundEnabled) {
          window.playRewardChime(state.data.settings.soundVolume ?? 0.18);
        }
        window.kirbyAPI.deleteReminder(rem.id);
        showToastWithKirby(`Completada: ${rem.title}`, 'chill');
      };
      const txt = document.createElement('span');
      txt.className = 'today-mini-txt';
      txt.title = 'Clic para ver en grande';
      const hm = new Date(rem.triggerAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
      txt.textContent = `${hm} · ${rem.title}`;
      txt.onclick = () => {
        window.kirbyAPI.openItemDetailPopup({ kind: 'reminder', item: rem });
        setUiMode(getIdleBaseMode());
        window.kirbyAPI.setIgnoreMouse(true);
      };
      row.append(makeStatusDot('#fb923c'), doneBtn, txt, makeTwoClickDeleteBtn(() => window.kirbyAPI.deleteReminder(rem.id)));
      dayItemsBox.appendChild(row);
    });
    dayEvents.forEach((ev) => {
      const row = document.createElement('div');
      row.className = 'today-mini-item';
      const doneBtn = document.createElement('button');
      doneBtn.className = 'mini-act-btn done';
      doneBtn.innerHTML = checkSvg;
      doneBtn.title = 'Marcar como realizada';
      doneBtn.setAttribute('aria-label', 'Marcar evento como realizado');
      doneBtn.onclick = (e) => {
        e.stopPropagation();
        if (state?.data?.settings?.soundEnabled) {
          window.playRewardChime(state.data.settings.soundVolume ?? 0.18);
        }
        doneEventsSet.add(getEvKey(ev));
        try { localStorage.setItem('kirby_done_events', JSON.stringify([...doneEventsSet].slice(-200))); } catch {}
        showToastWithKirby(`Realizada: ${ev.title}`, 'chill');
        renderTodayPage();
      };
      const txt = document.createElement('span');
      txt.className = 'today-mini-txt';
      txt.title = 'Clic para ver en grande';
      const hm = ev.allDay ? 'Todo el día' : new Date(ev.start).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
      txt.textContent = `${hm} · ${ev.title}`;
      txt.onclick = () => {
        window.kirbyAPI.openItemDetailPopup({ kind: 'event', item: ev });
        setUiMode(getIdleBaseMode());
        window.kirbyAPI.setIgnoreMouse(true);
      };
      row.append(makeStatusDot(ev.color || '#3b82f6'), doneBtn, txt);
      if (ev.source === 'local' || ev.source === 'google_api') {
        row.appendChild(makeTwoClickDeleteBtn(() => window.kirbyAPI.deleteLocalEvent(ev.id, ev.source)));
      }
      dayItemsBox.appendChild(row);
    });
    dayTodos.forEach((t) => {
      const row = document.createElement('div');
      row.className = 'today-mini-item';
      const doneBtn = document.createElement('button');
      doneBtn.className = 'mini-act-btn done';
      doneBtn.innerHTML = checkSvg;
      doneBtn.title = 'Completar tarea';
      doneBtn.setAttribute('aria-label', 'Completar tarea');
      doneBtn.onclick = (e) => {
        e.stopPropagation();
        if (state?.data?.settings?.soundEnabled) {
          window.playRewardChime(state.data.settings.soundVolume ?? 0.18);
        }
        window.kirbyAPI.toggleTodo(t.id);
        showToastWithKirby(`Completada: ${t.text}`, 'chill');
      };
      const txt = document.createElement('span');
      txt.className = 'today-mini-txt';
      txt.title = 'Clic para ver en grande';
      txt.textContent = t.text;
      txt.onclick = () => {
        window.kirbyAPI.openItemDetailPopup({ kind: 'todo', item: t });
        setUiMode(getIdleBaseMode());
        window.kirbyAPI.setIgnoreMouse(true);
      };
      row.append(makeStatusDot('#34d399'), doneBtn, txt, makeTwoClickDeleteBtn(() => window.kirbyAPI.deleteTodo(t.id)));
      dayItemsBox.appendChild(row);
    });
    if (dayEvents.length === 0 && dayTodos.length === 0 && dayReminders.length === 0) {
      dayItemsBox.innerHTML = '<div class="muted-sub">Nada este día</div>';
    }
  }
}

function renderModes() {
  const homePills = document.getElementById('home-modes-pills');
  const modesList = document.getElementById('modes-grid');
  const todayMenu = document.getElementById('today-modes-menu');
  const todayBtn = document.getElementById('btn-today-modes');
  homePills.innerHTML = '';
  modesList.innerHTML = '';
  if (todayMenu) todayMenu.innerHTML = '';

  const activeMode = state.runtime.activeModeId
    ? state.data.modes.find((m) => m.id === state.runtime.activeModeId)
    : null;
  if (todayBtn) {
    const bolt = window.KirbyIcons ? window.KirbyIcons.span('bolt', 11) : '';
    const chev = window.KirbyIcons ? window.KirbyIcons.span('chevron-down', 11) : '';
    const lbl = activeMode ? activeMode.name : 'Modos';
    todayBtn.innerHTML = `${bolt}<span></span>${chev}`;
    todayBtn.querySelector('span:not(.k-ico)').textContent = lbl;
  }

  state.data.modes.forEach((mode) => {
    const isActive = state.runtime.activeModeId === mode.id;

    if (todayMenu) {
      const item = document.createElement('button');
      item.className = `modes-drop-item ${isActive ? 'is-active' : ''}`;
      item.innerHTML = `<span>${mode.emoji || '⚡'} ${mode.name}</span><span>${isActive ? '●' : ''}</span>`;
      item.onclick = (e) => {
        e.stopPropagation();
        todayMenu.classList.add('hidden');
        handleModeClick(mode);
      };
      todayMenu.appendChild(item);
    }
    // In Modos tab: clicking a mode opens its config popup & collapses the island immediately
    const pill = document.createElement('button');
    pill.className = `mode-pill ${isActive ? 'is-active' : ''}`;
    pill.textContent = `✎ ${mode.emoji || ''} ${mode.name}`.trim();
    pill.onclick = () => {
      openModeEditor(mode);
      setUiMode(getIdleBaseMode());
      window.kirbyAPI.setIgnoreMouse(true);
    };
    homePills.appendChild(pill);

    const row = document.createElement('div');
    row.className = 'c-row';
    row.innerHTML = `<span class="c-row-main">${mode.emoji || ''} ${mode.name}</span>`;
    const acts = document.createElement('div');
    acts.style.display = 'flex';
    acts.style.gap = '4px';
    const actBtn = document.createElement('button');
    actBtn.className = 'dark-pill accent';
    actBtn.textContent = isActive ? 'Activo' : 'Activar';
    actBtn.onclick = () => handleModeClick(mode);
    const editBtn = document.createElement('button');
    editBtn.className = 'dark-pill';
    editBtn.textContent = 'Editar';
    editBtn.onclick = () => openModeEditor(mode);
    acts.append(actBtn, editBtn);
    row.appendChild(acts);
    modesList.appendChild(row);
  });

  if (todayMenu && activeMode) {
    const stopItem = document.createElement('button');
    stopItem.className = 'modes-drop-item';
    stopItem.style.color = '#f87171';
    stopItem.textContent = '⏹️ Parar modo activo';
    stopItem.onclick = (e) => {
      e.stopPropagation();
      todayMenu.classList.add('hidden');
      if (state?.data?.settings?.soundEnabled) window.playFiumChum(state.data.settings.soundVolume ?? 0.18);
      window.kirbyAPI.stopMode();
    };
    todayMenu.appendChild(stopItem);
  }
}

async function handleModeClick(mode) {
  if (mode.isSleepMode) {
    pendingSleepModeId = mode.id;
    document.getElementById('sleep-immediate-url').value = mode.sleepDefaultUrl || '';
    document.getElementById('sleep-minutes').value = mode.sleepDefaultMinutes ?? 45;
    document.getElementById('sleep-action').value = mode.sleepDefaultAction || 'shutdown';
    openSubview('sleep', 'Modo Dormir');
    return;
  }
  if (state.data.settings.soundEnabled) {
    window.playFiumChum(state.data.settings.soundVolume ?? 0.65);
  }
  await window.kirbyAPI.activateMode(mode.id);
}

function openModeEditor(mode) {
  window.kirbyAPI.openModeEditor(mode?.id || '');
}

function jumpToCalendarDate(isoDate) {
  if (!isoDate) return;
  const target = new Date(isoDate);
  if (Number.isNaN(target.getTime())) return;
  const now = new Date();
  const nowMon = new Date(now);
  nowMon.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  nowMon.setHours(0, 0, 0, 0);
  const tgtMon = new Date(target);
  tgtMon.setDate(target.getDate() - ((target.getDay() + 6) % 7));
  tgtMon.setHours(0, 0, 0, 0);
  weekOffset = Math.round((tgtMon.getTime() - nowMon.getTime()) / (7 * 24 * 60 * 60 * 1000));
  selectedDateStr = target.toDateString();
  openSubview('today', 'Today');
  renderTodayPage();
}

function renderTodosAndNotes() {
  const grid = document.getElementById('notes-grid');
  if (grid) {
    grid.innerHTML = '';
    const notes = [...(state.data.notes || [])].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (!notes.length) {
      grid.innerHTML = '<div class="muted-sub" style="grid-column:1/-1;padding:10px">Pulsa + para crear tu primera nota rápida</div>';
    } else {
      notes.forEach((n) => {
        const tile = document.createElement('div');
        tile.className = 'note-tile';
        tile.onclick = () => {
          window.kirbyAPI.openNotePopup(n.id);
          setUiMode(getIdleBaseMode());
          window.kirbyAPI.setIgnoreMouse(true);
        };

        const titleEl = document.createElement('div');
        titleEl.className = 'note-tile-title';
        titleEl.textContent = n.title || 'Sin título';

        const bodyEl = document.createElement('div');
        bodyEl.className = 'note-tile-body';
        bodyEl.textContent = n.body || '';

        const delBtn = document.createElement('button');
        delBtn.className = 'note-tile-del';
        delBtn.textContent = '✕';
        delBtn.onclick = (e) => {
          e.stopPropagation();
          window.kirbyAPI.deleteNoteItem(n.id);
        };

        tile.append(titleEl, bodyEl, delBtn);

        if (n.eventRef && n.eventRef.start) {
          const evBtn = document.createElement('button');
          evBtn.className = 'note-tile-ev';
          const d = new Date(n.eventRef.start);
          const dayLbl = Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
          evBtn.textContent = `📅 ${n.eventRef.title}${dayLbl ? ' · ' + dayLbl : ''}`;
          evBtn.title = 'Ir a este día en Today';
          evBtn.onclick = (e) => {
            e.stopPropagation();
            jumpToCalendarDate(n.eventRef.start);
          };
          tile.appendChild(evBtn);
        }

        grid.appendChild(tile);
      });
    }
  }

  const noteArea = document.getElementById('quick-note-area');
  if (noteArea && document.activeElement !== noteArea) noteArea.value = state.data.quickNote || '';

  const list = document.getElementById('todos-list');
  if (!list) return;
  const todos = state.data.todos || [];
  const doneCount = todos.filter((t) => t.done).length;
  document.getElementById('todo-ratio').textContent = `${doneCount}/${todos.length}`;
  document.getElementById('todo-date-sub').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  list.innerHTML = '';
  todos.forEach((t) => {
    const row = document.createElement('div');
    row.className = `todo-pill ${t.done ? '' : 'pending'}`;
    const left = document.createElement('div');
    left.className = `c-row-main ${t.done ? 'todo-done' : ''}`;
    left.style.cssText = 'display:flex;align-items:center;gap:6px';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = Boolean(t.done);
    cb.style.cursor = 'pointer';
    cb.onchange = () => {
      if (cb.checked && state?.data?.settings?.soundEnabled) {
        window.playRewardChime(state.data.settings.soundVolume ?? 0.18);
      }
      window.kirbyAPI.toggleTodo(t.id);
    };
    const span = document.createElement('span');
    span.textContent = t.text;
    span.style.cursor = 'pointer';
    span.title = 'Clic para ver en grande';
    span.onclick = () => {
      window.kirbyAPI.openItemDetailPopup({ kind: 'todo', item: t });
      setUiMode(getIdleBaseMode());
      window.kirbyAPI.setIgnoreMouse(true);
    };
    left.append(cb, span);
    const calBtn = document.createElement('button');
    calBtn.className = 'dark-pill';
    calBtn.textContent = '📅';
    calBtn.title = 'Añadir esta tarea a Google Calendar';
    calBtn.onclick = async () => {
      const baseDate = new Date(selectedDateStr);
      const now = new Date();
      baseDate.setHours(now.getHours() + 1, 0, 0, 0);
      const endDate = new Date(baseDate.getTime() + 60 * 60 * 1000);
      await window.kirbyAPI.addLocalEvent({
        title: t.text,
        start: baseDate.toISOString(),
        end: endDate.toISOString()
      });
      showToastWithKirby(`📅 Añadida al calendario: ${t.text}`, 'chill');
    };
    const delBtn = document.createElement('button');
    delBtn.className = 'dark-pill danger';
    delBtn.textContent = '✕';
    delBtn.onclick = () => window.kirbyAPI.deleteTodo(t.id);
    row.append(left, calBtn, delBtn);
    list.appendChild(row);
  });
}

function getFileExtStyle(filename) {
  const ext = (filename.split('.').pop() || '').toUpperCase();
  const isImage = ['PNG', 'JPG', 'JPEG', 'GIF', 'WEBP'].includes(ext);
  const colors = {
    PDF: '#ef4444',
    C: '#3b82f6',
    CPP: '#2563eb',
    H: '#60a5fa',
    JS: '#eab308',
    TS: '#3b82f6',
    PY: '#22c55e',
    ZIP: '#f59e0b',
    RAR: '#f59e0b',
    DOCX: '#6366f1',
    TXT: '#71717a'
  };
  return {
    ext: ext.slice(0, 4) || 'FILE',
    isImage,
    bg: colors[ext] || '#3f3f46'
  };
}

function renderShelfAndClipboard() {
  const shelfList = document.getElementById('shelf-list');
  shelfList.innerHTML = '';
  (state.data.fileShelf || []).forEach((f) => {
    const info = getFileExtStyle(f.name);
    const tile = document.createElement('div');
    tile.className = 'shelf-tile';
    tile.draggable = true;
    tile.title = `${f.name} — Arrastra fuera para moverlo o doble clic para abrir`;

    const thumb = document.createElement('div');
    thumb.className = 'shelf-thumb';
    if (info.isImage) {
      const url = `file:///${f.path.replace(/\\/g, '/')}`;
      thumb.innerHTML = `<img src="${url}" alt="" />`;
    } else {
      thumb.style.background = info.bg;
      thumb.textContent = `.${info.ext}`;
    }

    const nameEl = document.createElement('div');
    nameEl.className = 'shelf-name';
    nameEl.textContent = f.name;

    const delBtn = document.createElement('button');
    delBtn.className = 'shelf-del';
    delBtn.textContent = '✕';
    delBtn.onclick = (e) => {
      e.stopPropagation();
      window.kirbyAPI.removeShelfFile(f.id);
    };

    const moveBtn = document.createElement('button');
    moveBtn.className = 'shelf-move';
    moveBtn.textContent = '→📁';
    moveBtn.title = 'Mover a la carpeta abierta';
    moveBtn.onclick = async (e) => {
      e.stopPropagation();
      const dest = currentBrowsePath || state?.data?.settings?.pinnedFolderPath;
      if (!dest) return openSubview('shelf', 'Bandeja & Carpeta');
      const res = await window.kirbyAPI.moveShelfToFolder(f.id, f.path, dest);
      if (res) renderFolderEntries(res);
    };

    const mobBtn = document.createElement('button');
    mobBtn.className = 'shelf-mobile';
    mobBtn.textContent = '📱';
    mobBtn.title = 'Enviar al móvil';
    mobBtn.onclick = (e) => {
      e.stopPropagation();
      window.kirbyAPI.sendFileToMobile(f.path);
    };

    tile.ondblclick = () => window.kirbyAPI.openShelfFile(f.path);
    tile.addEventListener('dragstart', (e) => {
      e.preventDefault();
      window.kirbyAPI.startShelfDrag(f.path);
    });

    tile.append(thumb, nameEl, moveBtn, mobBtn, delBtn);
    shelfList.appendChild(tile);
  });

  const miniStrip = document.getElementById('mini-clips-strip');
  if (miniStrip) {
    miniStrip.innerHTML = '';
    const recent = (state.data.clipboardVault || []).slice(0, 2);
    if (!recent.length) {
      miniStrip.innerHTML = '<span class="muted-sub" style="font-size:10.5px">Portapapeles vacío</span>';
    } else {
      recent.forEach((item) => {
        const chip = document.createElement('button');
        chip.className = 'mini-clip-chip';
        chip.title = item.type === 'image' ? 'Clic para copiar imagen' : (item.text || item.label);
        chip.textContent = item.type === 'image' ? `🖼️ ${item.label || 'Imagen'}` : (item.label || item.text || 'Clip');
        chip.onclick = async () => {
          if (item.type !== 'image' && /^https?:\/\//i.test(item.text || '')) {
            window.kirbyAPI.openUrl(item.text);
          } else {
            await window.kirbyAPI.copyClipboardItem(item);
            showToastWithKirby('Copiado al portapapeles', getCurrentKirbyMood());
          }
        };
        miniStrip.appendChild(chip);
      });
    }
  }

  const clipList = document.getElementById('clipboard-list');
  if (!clipList) return;
  clipList.innerHTML = '';
  const q = (document.getElementById('clip-search')?.value || '').toLowerCase().trim();
  const filteredClips = (state.data.clipboardVault || []).filter((item) => {
    if (clipFilter === 'image' && item.type !== 'image') return false;
    if (clipFilter === 'pinned' && !item.pinned) return false;
    if (q && !(item.label || '').toLowerCase().includes(q) && !(item.text || '').toLowerCase().includes(q)) return false;
    return true;
  });

  filteredClips.slice(0, 10).forEach((item) => {
    const row = document.createElement('div');
    row.className = 'c-row';
    row.dataset.clipId = item.id;
    const isUrl = item.type !== 'image' && /^https?:\/\//i.test(item.text);

    const handle = document.createElement('span');
    handle.className = 'clip-drag-handle';
    handle.textContent = '⋮⋮';
    handle.title = 'Agarra y mueve arriba o abajo para ordenar';
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      row.classList.add('is-dragging');
      const onMove = (ev) => {
        const siblings = Array.from(clipList.children).filter((el) => el !== row);
        for (const sib of siblings) {
          const rect = sib.getBoundingClientRect();
          const mid = rect.top + rect.height / 2;
          if (ev.clientY < mid && sib.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) {
            clipList.insertBefore(row, sib);
            break;
          } else if (ev.clientY > mid && sib.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_PRECEDING) {
            clipList.insertBefore(sib, row);
            break;
          }
        }
      };
      const onUp = () => {
        row.classList.remove('is-dragging');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        const orderedIds = Array.from(clipList.children).map((el) => el.dataset.clipId).filter(Boolean);
        if (orderedIds.length) window.kirbyAPI.reorderClipboard(orderedIds);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
    row.appendChild(handle);

    if (item.type === 'image' && item.imagePath) {
      row.draggable = true;
      row.addEventListener('dragstart', (e) => {
        e.preventDefault();
        window.kirbyAPI.startShelfDrag(item.imagePath);
      });
      const thumb = document.createElement('img');
      thumb.className = 'clip-thumb';
      thumb.src = `file:///${item.imagePath.replace(/\\/g, '/')}`;
      row.appendChild(thumb);
    }

    const title = document.createElement('span');
    title.className = 'c-row-main';
    title.textContent = `${isUrl ? '🌐 ' : ''}${item.label}`;
    row.appendChild(title);

        const pinBtn = document.createElement('button');
        pinBtn.className = `dark-pill icon-sq ${item.pinned ? 'accent' : ''}`;
        pinBtn.innerHTML = window.KirbyIcons ? window.KirbyIcons.svg('pin', 11) : 'Pin';
        pinBtn.title = 'Fijar';
        pinBtn.setAttribute('aria-label', 'Fijar clip');
        pinBtn.onclick = () => window.kirbyAPI.pinClipboardItem(item.id);

    const copyBtn = document.createElement('button');
    copyBtn.className = 'dark-pill';
    copyBtn.textContent = 'Copiar';
    copyBtn.onclick = () => {
      window.kirbyAPI.copyClipboardItem(item);
      copyBtn.textContent = '✓';
      setTimeout(() => (copyBtn.textContent = 'Copiar'), 700);
    };
    const acts = [pinBtn, copyBtn];
    if (isUrl) {
      const openBtn = document.createElement('button');
      openBtn.className = 'dark-pill accent';
      openBtn.textContent = 'Abrir';
      openBtn.onclick = () => window.kirbyAPI.openUrl(item.text);
      acts.push(openBtn);
    }
    const delBtn = document.createElement('button');
    delBtn.className = 'dark-pill danger';
    delBtn.textContent = '✕';
    delBtn.onclick = () => window.kirbyAPI.deleteClipboardItem(item.id);
    acts.push(delBtn);
    row.append(...acts);
    clipList.appendChild(row);
  });
}

async function refreshFolderBrowser(dirPath) {
  const res = await window.kirbyAPI.listFolder(dirPath);
  if (res) renderFolderEntries(res);
}

function renderFolderEntries(res) {
  currentBrowsePath = res.path || '';
  const nameEl = document.getElementById('folder-current-name');
  const listEl = document.getElementById('folder-list');
  if (!nameEl || !listEl) return;

  if (!currentBrowsePath) {
    nameEl.textContent = 'Sin carpeta';
    listEl.innerHTML = '<div class="muted-sub" style="padding:8px 0">Pulsa 📁 Elegir para fijar tu carpeta (ej. ING INFORMATICA)</div>';
    return;
  }

  const parts = currentBrowsePath.replace(/\\+$/, '').split('\\');
  nameEl.textContent = parts[parts.length - 1] || currentBrowsePath;
  nameEl.title = currentBrowsePath;
  listEl.innerHTML = '';

  (res.entries || []).forEach((ent) => {
    const row = document.createElement('div');
    row.className = 'c-row';
    row.style.cursor = 'pointer';
    const entIcon = window.KirbyIcons ? window.KirbyIcons.span(ent.isDir ? 'folder' : 'file', 12) : '';
    const mainSpan = document.createElement('span');
    mainSpan.className = 'c-row-main';
    mainSpan.style.cssText = 'display:inline-flex;align-items:center;gap:6px';
    mainSpan.innerHTML = entIcon;
    const nameTxt = document.createElement('span');
    nameTxt.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    nameTxt.textContent = ent.name;
    mainSpan.appendChild(nameTxt);
    row.appendChild(mainSpan);
    if (!ent.isDir) {
      row.draggable = true;
      row.addEventListener('dragstart', (e) => {
        e.preventDefault();
        window.kirbyAPI.startShelfDrag(ent.path);
      });
      const extSpan = document.createElement('span');
      extSpan.className = 'muted-sub mono';
      extSpan.textContent = ent.ext || '';
      const mobBtn = document.createElement('button');
      mobBtn.className = 'dark-pill icon-sq';
      mobBtn.innerHTML = window.KirbyIcons ? window.KirbyIcons.svg('smartphone', 11) : 'Móvil';
      mobBtn.title = 'Enviar al móvil';
      mobBtn.setAttribute('aria-label', `Enviar ${ent.name} al móvil`);
      mobBtn.onclick = (e) => {
        e.stopPropagation();
        window.kirbyAPI.sendFileToMobile(ent.path);
      };
      row.append(extSpan, mobBtn);
    }
    row.onclick = () => {
      if (ent.isDir) refreshFolderBrowser(ent.path);
      else window.kirbyAPI.openShelfFile(ent.path);
    };
    listEl.appendChild(row);
  });
}

function renderCalendarAndWatcher() {
  const calList = document.getElementById('calendar-list');
  if (calList) {
    calList.innerHTML = '';
    const todayStr = new Date().toDateString();
    (state.data.reminders || [])
      .filter((r) => !r.fired && new Date(r.triggerAt).toDateString() === todayStr)
      .sort((a, b) => new Date(a.triggerAt) - new Date(b.triggerAt))
      .forEach((rem) => {
        const row = document.createElement('div');
        row.className = 'c-row';
        const when = new Date(rem.triggerAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
        row.innerHTML = `<span class="c-row-main">⏰ ${rem.title} (${when})</span>`;
        calList.appendChild(row);
      });
  }

  const watchList = document.getElementById('watcher-list');
  watchList.innerHTML = '';
  [...(state.runtime.processes || [])].sort((a, b) => b.ramMb - a.ramMb).slice(0, 6).forEach((p) => {
    const row = document.createElement('div');
    row.className = 'c-row';
    row.innerHTML = `<span class="c-row-main">${p.name} · ${p.ramMb} MB</span>`;
    const killBtn = document.createElement('button');
    killBtn.className = 'dark-pill danger';
    killBtn.textContent = 'Cerrar';
    killBtn.onclick = () => window.kirbyAPI.killApp({ pid: p.pid });
    row.appendChild(killBtn);
    watchList.appendChild(row);
  });
}

async function refreshAudioStatus() {
  const status = await window.kirbyAPI.getAudioStatus();
  if (!status) return;
  document.getElementById('master-vol-slider').value = status.masterVolume;
  document.getElementById('master-vol-val').textContent = `${status.masterVolume}%`;
  const micBtn = document.getElementById('btn-mic-mute');
  if (micBtn) {
    const ico = window.KirbyIcons ? window.KirbyIcons.span(status.micMuted ? 'mic-off' : 'mic', 12) : '';
    micBtn.innerHTML = `${ico}<span>${status.micMuted ? 'Mute' : 'Mic'}</span>`;
    micBtn.classList.toggle('is-on', !status.micMuted);
  }

  cachedAudioDevices = status.devices || [];
  const activeDev = cachedAudioDevices.find((d) => d.isDefault) || cachedAudioDevices[0];
  document.getElementById('active-device-name').textContent = activeDev ? activeDev.name.split('(')[0].trim() : 'Salida';

  const devList = document.getElementById('audio-devices-list');
  if (devList) {
    devList.innerHTML = '';
    cachedAudioDevices.forEach((dev) => {
      const btn = document.createElement('button');
      btn.className = `device-pill ${dev.isDefault ? 'active' : ''}`;
      btn.textContent = dev.name;
      btn.onclick = async () => {
        await window.kirbyAPI.switchAudioDevice(dev.id);
        refreshAudioStatus();
      };
      devList.appendChild(btn);
    });
  }

  const sessList = document.getElementById('app-sessions-list');
  sessList.innerHTML = '';
  (status.appSessions || []).forEach((s) => {
    const row = document.createElement('div');
    row.className = 'app-vol-row';
    row.innerHTML = `<span class="c-row-main">${s.name}</span><input type="range" min="0" max="100" value="${s.volume}" /><span class="mono muted-sub">${s.volume}%</span>`;
    const slider = row.querySelector('input');
    const valSpan = row.querySelector('.muted-sub');
    slider.oninput = () => (valSpan.textContent = `${slider.value}%`);
    slider.onchange = () => window.kirbyAPI.setAppVolume(s.pid, Number(slider.value));
    sessList.appendChild(row);
  });
}

async function refreshQuickAndAudio() {
  refreshAudioStatus();
  const dockMode = getEffectiveDockMode();
  const quickDockLbl = document.getElementById('btn-quick-dock-label');
  if (quickDockLbl) quickDockLbl.textContent = DOCK_LABELS[dockMode] || 'Kirby';

  const q = await window.kirbyAPI.getQuickStatus();
  if (!q) return;
  document.getElementById('quick-wifi-state').textContent = q.wifi === 'On' ? 'Wi-Fi' : 'Off';
  document.getElementById('btn-quick-wifi').classList.toggle('is-on', q.wifi === 'On');
  document.getElementById('quick-bt-state').textContent = q.bluetooth === 'On' ? 'BT' : 'Off';
  document.getElementById('btn-quick-bt').classList.toggle('is-on', q.bluetooth === 'On');
  document.getElementById('quick-dnd-state').textContent = 'DND';
  document.getElementById('btn-quick-dnd').classList.toggle('is-on', Boolean(q.dnd));

  const brightCard = document.getElementById('brightness-card');
  if (q.brightness >= 0) {
    brightCard.classList.remove('hidden');
    document.getElementById('brightness-slider').value = q.brightness;
    document.getElementById('brightness-val').textContent = `${q.brightness}%`;
  } else {
    brightCard.classList.add('hidden');
  }
}

const THEME_LABELS = { neon: 'Neón', glass: 'Cristal', liquid: 'Liquid', solid: 'Negro' };
const DOCK_LABELS = { smart: 'Kirby', hairline: 'Línea 5px', fixed: 'Píldora' };

function populateSettings() {
  if (!state?.data?.settings) return;
  const s = state.data.settings;
  const themeLbl = document.getElementById('lbl-set-theme');
  const dockLbl = document.getElementById('lbl-set-dock');
  const soundLbl = document.getElementById('lbl-set-sound');
  const soundBtn = document.getElementById('btn-set-sound-toggle');
  const autoLbl = document.getElementById('lbl-set-autosaver');
  const autoBtn = document.getElementById('btn-set-autosaver-toggle');

  const effDock = getEffectiveDockMode();
  if (themeLbl) themeLbl.textContent = THEME_LABELS[s.pillTheme] || 'Neón';
  if (dockLbl) dockLbl.textContent = DOCK_LABELS[effDock] || 'Kirby';
  const quickDockLbl = document.getElementById('btn-quick-dock-label');
  if (quickDockLbl) quickDockLbl.textContent = DOCK_LABELS[effDock] || 'Kirby';

  const soundOn = Boolean(s.soundEnabled);
  if (soundLbl) soundLbl.textContent = soundOn ? 'ON' : 'OFF';
  if (soundBtn) soundBtn.classList.toggle('is-on', soundOn);

  const autoSaverOn = s.autoBatterySaver !== false;
  if (autoLbl) autoLbl.textContent = autoSaverOn ? 'ON' : 'OFF';
  if (autoBtn) autoBtn.classList.toggle('is-on', autoSaverOn);

  const credsBtn = document.getElementById('btn-google-creds');
  const authBtn = document.getElementById('btn-google-auth');
  if (credsBtn && state?.googleStatus) {
    const keyIco = window.KirbyIcons ? window.KirbyIcons.span('key', 11) : '';
    credsBtn.innerHTML = `${keyIco}<span>${state.googleStatus.hasCreds ? 'JSON ✓' : 'JSON'}</span>`;
  }
  if (authBtn && state?.googleStatus) {
    const cloudIco = window.KirbyIcons ? window.KirbyIcons.span('cloud', 12) : '';
    authBtn.innerHTML = `${cloudIco}<span>${state.googleStatus.connected ? 'Google ✓' : 'Google'}</span>`;
    authBtn.classList.toggle('is-on', state.googleStatus.connected);
  }
}

function renderAll() {
  if (!state) return;
  const curModeId = state.runtime?.activeModeId || null;
  if (curModeId !== lastTrackedModeId) {
    lastTrackedModeId = curModeId;
    sessionDockOverride = null;
  }
  window.__customSoundAssets = state.soundAssets || {};
  applyTheme();
  syncBaseViewMode();
  renderTopViews();
  renderTodayPage();
  renderModes();
  renderTodosAndNotes();
  renderShelfAndClipboard();
  renderCalendarAndWatcher();
  populateSettings();
}

function isInShelfView() {
  const shelf = document.getElementById('subview-shelf');
  return Boolean(shelf && shelf.classList.contains('active'));
}

shell.addEventListener('mouseenter', () => {
  clearTimeout(leaveTimer);
  if (uiMode !== 'expanded') {
    // Keep click-through active & fade to 22% so user sees & clicks Opera tabs underneath!
    shell.classList.add('is-peeking');
    hoverTimer = setTimeout(() => {
      shell.classList.remove('is-peeking');
      setUiMode('expanded');
    }, 500);
  } else {
    window.kirbyAPI.setIgnoreMouse(false);
  }
});

function isUserTypingInNotch() {
  const tag = (document.activeElement?.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select';
}

shell.addEventListener('mouseleave', () => {
  clearTimeout(hoverTimer);
  shell.classList.remove('is-peeking');
  if (uiMode === 'expanded') {
    if (tourActive || isUserTypingInNotch() || isInShelfView()) return;
    leaveTimer = setTimeout(() => {
      if (tourActive || isUserTypingInNotch() || isInShelfView()) return;
      setUiMode(getIdleBaseMode());
      window.kirbyAPI.setIgnoreMouse(true);
    }, 750);
  } else {
    window.kirbyAPI.setIgnoreMouse(true);
  }
});

document.addEventListener('focusout', () => {
  if (uiMode !== 'expanded') return;
  setTimeout(() => {
    if (!isUserTypingInNotch() && !isInShelfView() && !shell.matches(':hover')) {
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(() => {
        if (!isUserTypingInNotch() && !isInShelfView() && !shell.matches(':hover')) {
          setUiMode(getIdleBaseMode());
          window.kirbyAPI.setIgnoreMouse(true);
        }
      }, 750);
    }
  }, 50);
});

document.getElementById('kirby-outside-slot').onclick = () => {
  setUiMode(getIdleBaseMode());
  window.kirbyAPI.setIgnoreMouse(true);
};

document.querySelectorAll('[data-subview]').forEach((btn) => {
  btn.addEventListener('click', () => openSubview(btn.dataset.subview, btn.dataset.title));
});

document.getElementById('btn-clear-today-notifs').onclick = () => window.kirbyAPI.clearNotifications();
document.getElementById('btn-today-notif-cfg')?.addEventListener('click', () => {
  window.kirbyAPI.openNotificationsPopup({ tab: 'idle' });
  setUiMode(getIdleBaseMode());
  window.kirbyAPI.setIgnoreMouse(true);
});
document.getElementById('btn-edit-quick-apps').onclick = () => openQuickAppsPicker();
document.getElementById('quick-picker-search').addEventListener('input', renderQuickPickerList);
document.getElementById('btn-save-quick-apps').onclick = async () => {
  await window.kirbyAPI.saveQuickApps(Array.from(quickAppsDraft));
  openSubview('today', 'Today');
};

document.getElementById('btn-today-modes').onclick = (e) => {
  e.stopPropagation();
  document.getElementById('today-modes-menu').classList.toggle('hidden');
};

document.addEventListener('click', (e) => {
  const menu = document.getElementById('today-modes-menu');
  if (menu && !menu.classList.contains('hidden') && !e.target.closest('.modes-dropdown-wrap')) {
    menu.classList.add('hidden');
  }
});

document.getElementById('btn-stop-mode').onclick = () => {
  if (state?.data?.settings?.soundEnabled) window.playFiumChum(state.data.settings.soundVolume ?? 0.18);
  window.kirbyAPI.stopMode();
};
document.getElementById('btn-ghost-mode').onclick = () => {
  manualGhost = !manualGhost;
  syncFullscreenGhost();
};
document.getElementById('btn-panic').onclick = () => window.kirbyAPI.panicMinimize();
document.getElementById('btn-collapse-notch').onclick = () => {
  setUiMode(getIdleBaseMode());
  window.kirbyAPI.setIgnoreMouse(true);
};

const weatherBtn = document.getElementById('notch-weather');
if (weatherBtn) {
  weatherBtn.onclick = () => window.kirbyAPI.refreshWeather?.();
}
document.getElementById('btn-cancel-sleep').onclick = () => window.kirbyAPI.cancelSleepTimer();

function startPomodoroFromInput(inputEl) {
  const raw = (inputEl?.value || '').replace(/\D/g, '');
  const mins = Math.max(1, Math.min(240, Number(raw) || 25));
  if (inputEl) inputEl.value = String(mins);
  if (state?.data?.settings?.soundEnabled) window.playFiumChum(state.data.settings.soundVolume ?? 0.18);
  window.kirbyAPI.startPomodoro(mins);
}

document.getElementById('btn-today-pomo-start').onclick = () => startPomodoroFromInput(document.getElementById('today-pomo-min'));
document.getElementById('btn-today-pomo-stop').onclick = () => window.kirbyAPI.stopPomodoro();

document.getElementById('btn-cycle-audio').onclick = () => {
  openSubview('audio-apps', 'Salidas y Audio');
};

document.getElementById('btn-quick-wifi').onclick = async () => {
  await window.kirbyAPI.toggleWifi();
  refreshQuickAndAudio();
};
document.getElementById('btn-quick-bt').onclick = () => {
  window.kirbyAPI.openBluetoothPopup();
  setUiMode(getIdleBaseMode());
  window.kirbyAPI.setIgnoreMouse(true);
};
document.getElementById('btn-quick-dnd').onclick = async () => {
  const btn = document.getElementById('btn-quick-dnd');
  const next = !btn.classList.contains('is-on');
  btn.classList.toggle('is-on', next);
  const lbl = document.getElementById('quick-dnd-state');
  if (lbl) lbl.textContent = next ? 'DND ON' : 'DND';
  await window.kirbyAPI.toggleDnd(next);
};
async function cycleCurrentDockMode() {
  const order = ['smart', 'hairline', 'fixed'];
  const cur = getEffectiveDockMode();
  const next = order[(order.indexOf(cur) + 1) % order.length];
  if (state?.runtime?.activeModeId) {
    sessionDockOverride = next;
    populateSettings();
    syncBaseViewMode();
    showToastWithKirby(`🏝️ Reposo ahora: ${DOCK_LABELS[next]}`, 'chill');
  } else {
    sessionDockOverride = null;
    await window.kirbyAPI.saveSettings({ dockMode: next });
  }
}

const quickDockBtn = document.getElementById('btn-quick-dock');
if (quickDockBtn) quickDockBtn.onclick = () => cycleCurrentDockMode();

const brightSlider = document.getElementById('brightness-slider');
brightSlider.oninput = () => (document.getElementById('brightness-val').textContent = `${brightSlider.value}%`);
brightSlider.onchange = () => window.kirbyAPI.setBrightness(Number(brightSlider.value));

document.getElementById('btn-media-prev').onclick = () => window.kirbyAPI.sendMediaKey('prev');
document.getElementById('btn-media-play').onclick = () => window.kirbyAPI.sendMediaKey('playpause');
document.getElementById('btn-media-next').onclick = () => window.kirbyAPI.sendMediaKey('next');
document.getElementById('btn-open-spotify').onclick = () => window.kirbyAPI.openUrl('spotify:');
document.getElementById('btn-refresh-audio').onclick = () => refreshAudioStatus();

const masterSlider = document.getElementById('master-vol-slider');
const masterValEl = document.getElementById('master-vol-val');
let prevMasterVol = 60;
masterSlider.oninput = () => (masterValEl.textContent = `${masterSlider.value}%`);
masterSlider.onchange = () => {
  const v = Number(masterSlider.value);
  if (v > 0) prevMasterVol = v;
  window.kirbyAPI.setMasterVolume(v);
};
if (masterValEl) {
  masterValEl.style.cursor = 'pointer';
  masterValEl.title = 'Clic para silenciar / restaurar volumen';
  masterValEl.onclick = () => {
    const cur = Number(masterSlider.value) || 0;
    const next = cur > 0 ? 0 : Math.max(20, prevMasterVol || 60);
    if (cur > 0) prevMasterVol = cur;
    masterSlider.value = next;
    masterValEl.textContent = `${next}%`;
    window.kirbyAPI.setMasterVolume(next);
  };
}
document.getElementById('btn-mic-mute').onclick = async () => {
  const res = await window.kirbyAPI.toggleMicMute();
  const micBtn = document.getElementById('btn-mic-mute');
  if (micBtn) {
    const ico = window.KirbyIcons ? window.KirbyIcons.span(res.micMuted ? 'mic-off' : 'mic', 12) : '';
    micBtn.innerHTML = `${ico}<span>${res.micMuted ? 'Mute' : 'Mic'}</span>`;
    micBtn.classList.toggle('is-on', !res.micMuted);
  }
};

const dropZone = document.getElementById('drop-zone');
[shell, dropZone].forEach((t) => {
  t.addEventListener('dragover', (e) => { e.preventDefault(); });
  t.addEventListener('drop', async (e) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files || []).map((f) => ({
      name: f.name,
      path: window.kirbyAPI.getFilePath(f)
    })).filter((f) => Boolean(f.path));
    if (files.length > 0) {
      await window.kirbyAPI.addShelfFiles(files);
      openSubview('shelf', 'Bandeja & Clip');
    }
  });
});

let noteTimer = null;
const quickNoteArea = document.getElementById('quick-note-area');
if (quickNoteArea) {
  quickNoteArea.addEventListener('input', (e) => {
    document.getElementById('note-saved-badge').textContent = 'Guardando...';
    clearTimeout(noteTimer);
    noteTimer = setTimeout(async () => {
      await window.kirbyAPI.saveQuickNote(e.target.value);
      document.getElementById('note-saved-badge').textContent = '✓';
    }, 400);
  });
}
const newNoteBtn = document.getElementById('btn-new-note');
if (newNoteBtn) {
  newNoteBtn.onclick = () => {
    window.kirbyAPI.openNotePopup(null);
    setUiMode(getIdleBaseMode());
    window.kirbyAPI.setIgnoreMouse(true);
  };
}
let tourActive = false;

window.kirbyAPI.onTourSubview((payload) => {
  tourActive = Boolean(payload?.active);
  if (tourActive) {
    setUiMode('expanded');
    window.kirbyAPI.setIgnoreMouse(false);
  }
  if (payload?.subview) {
    openSubview(payload.subview, payload.title || 'Today');
  }
});

window.kirbyAPI.onJumpToDate((isoDate) => {
  setUiMode('expanded');
  jumpToCalendarDate(isoDate);
});
function openTaskCreatorPopup() {
  window.kirbyAPI.openTaskPopup();
  setUiMode(getIdleBaseMode());
  window.kirbyAPI.setIgnoreMouse(true);
}

const todayAddBtn = document.getElementById('btn-today-add-item');
if (todayAddBtn) todayAddBtn.onclick = openTaskCreatorPopup;
const openTaskPopupBtn = document.getElementById('btn-open-task-popup');
if (openTaskPopupBtn) openTaskPopupBtn.onclick = openTaskCreatorPopup;
const openAlarmPopupBtn = document.getElementById('btn-open-alarm-popup');
if (openAlarmPopupBtn) openAlarmPopupBtn.onclick = openTaskCreatorPopup;
const clearDoneBtn = document.getElementById('btn-clear-done');
if (clearDoneBtn) clearDoneBtn.onclick = () => window.kirbyAPI.clearDoneTodos();

const captureClipBtn = document.getElementById('btn-capture-clip');
if (captureClipBtn) {
  captureClipBtn.onclick = async () => {
    await window.kirbyAPI.captureClipboard();
    showToastWithKirby('Guardado en portapapeles', getCurrentKirbyMood());
  };
}
const openClipsBtn = document.getElementById('btn-open-clips-popup');
if (openClipsBtn) {
  openClipsBtn.onclick = () => {
    window.kirbyAPI.openClipboardPopup();
    setUiMode(getIdleBaseMode());
    window.kirbyAPI.setIgnoreMouse(true);
  };
}

document.getElementById('btn-cal-sync').onclick = async () => {
  await window.kirbyAPI.refreshCalendar();
  showToastWithKirby('Calendario sincronizado', getCurrentKirbyMood());
};

document.getElementById('btn-week-prev').onclick = () => {
  weekOffset -= 1;
  renderTodayPage();
};
document.getElementById('btn-week-next').onclick = () => {
  weekOffset += 1;
  renderTodayPage();
};

document.getElementById('btn-pick-folder').onclick = async () => {
  const res = await window.kirbyAPI.pickPinnedFolder();
  if (res) renderFolderEntries(res);
};

document.getElementById('btn-send-to-mobile').onclick = () => {
  window.kirbyAPI.sendFileToMobile();
};

document.getElementById('btn-folder-up').onclick = () => {
  if (!currentBrowsePath) return;
  const parts = currentBrowsePath.replace(/\\+$/, '').split('\\');
  if (parts.length <= 1) return;
  parts.pop();
  const parent = parts.join('\\') + (parts.length === 1 ? '\\' : '');
  refreshFolderBrowser(parent);
};
const addClipBtn = document.getElementById('btn-add-clip');
if (addClipBtn) {
  addClipBtn.onclick = async () => {
    const text = document.getElementById('clip-text').value;
    if (!text.trim()) return;
    await window.kirbyAPI.addClipboardItem(text, text.trim().slice(0, 32));
    document.getElementById('clip-text').value = '';
  };
}

document.getElementById('btn-open-stats').onclick = () => window.kirbyAPI.openStatsPopup();
document.getElementById('btn-open-mobile').onclick = () => {
  window.kirbyAPI.openMobilePopup();
  setUiMode(getIdleBaseMode());
  window.kirbyAPI.setIgnoreMouse(true);
};
document.getElementById('btn-open-winlab-media').onclick = () => {
  window.kirbyAPI.openWinLabPopup();
  setUiMode(getIdleBaseMode());
  window.kirbyAPI.setIgnoreMouse(true);
};

document.querySelectorAll('.clip-filter').forEach((btn) => {
  btn.onclick = () => {
    clipFilter = btn.dataset.filter;
    document.querySelectorAll('.clip-filter').forEach((b) => b.classList.toggle('active', b === btn));
    renderShelfAndClipboard();
  };
});
document.getElementById('clip-search')?.addEventListener('input', renderShelfAndClipboard);

document.getElementById('sleep-action').onchange = (e) => {
  document.getElementById('sleep-action-url').classList.toggle('hidden', e.target.value !== 'open_url');
};
document.getElementById('btn-sleep-cancel-prompt').onclick = () => {
  pendingSleepModeId = null;
  openSubview('modes', 'Modos');
};
document.getElementById('btn-sleep-confirm').onclick = async () => {
  if (!pendingSleepModeId) return;
  if (state.data.settings.soundEnabled) window.playFiumChum(state.data.settings.soundVolume ?? 0.65);
  await window.kirbyAPI.activateMode(pendingSleepModeId, {
    immediateUrl: document.getElementById('sleep-immediate-url').value.trim(),
    minutes: Number(document.getElementById('sleep-minutes').value) || 0,
    action: document.getElementById('sleep-action').value,
    actionUrl: document.getElementById('sleep-action-url').value.trim()
  });
  pendingSleepModeId = null;
  openSubview('today', 'Today');
};

document.getElementById('btn-new-mode').onclick = () => {
  openModeEditor(null);
  setUiMode(getIdleBaseMode());
  window.kirbyAPI.setIgnoreMouse(true);
};
document.getElementById('btn-new-mode-2').onclick = () => openModeEditor(null);
document.getElementById('btn-cancel-mode').onclick = () => openSubview('modes', 'Modos');
document.getElementById('btn-save-mode').onclick = async () => {
  const id = document.getElementById('edit-mode-id').value || `mode_${Date.now()}`;
  const splitCsv = (v) => v.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  const updated = {
    id,
    name: document.getElementById('edit-mode-name').value.trim() || 'Mi Modo',
    emoji: document.getElementById('edit-mode-emoji').value.trim() || '⚡',
    kirbyMood: document.getElementById('edit-mode-mood').value,
    color: document.getElementById('edit-mode-color').value,
    urls: splitCsv(document.getElementById('edit-mode-urls').value),
    spotifyUri: document.getElementById('edit-mode-spotify').value.trim(),
    powerPlan: document.getElementById('edit-mode-power').value,
    doNotDisturb: document.getElementById('edit-mode-dnd').checked,
    isSleepMode: document.getElementById('edit-mode-issleep').checked,
    closeApps: splitCsv(document.getElementById('edit-mode-close').value),
    forbiddenApps: splitCsv(document.getElementById('edit-mode-forbidden').value),
    forbiddenKeywords: splitCsv(document.getElementById('edit-mode-keywords').value),
    rewardMinutes: Number(document.getElementById('edit-mode-reward-min').value) || 0,
    rewardEmoji: document.getElementById('edit-mode-reward-emoji').value.trim(),
    rewardLabel: document.getElementById('edit-mode-reward-label').value.trim()
  };
  const modes = [...state.data.modes];
  const idx = modes.findIndex((m) => m.id === id);
  if (idx >= 0) modes[idx] = { ...modes[idx], ...updated };
  else modes.push(updated);
  await window.kirbyAPI.saveModes(modes);
  openSubview('modes', 'Modos');
};
document.getElementById('btn-delete-mode').onclick = async () => {
  const id = document.getElementById('edit-mode-id').value;
  if (!id) return;
  await window.kirbyAPI.saveModes(state.data.modes.filter((m) => m.id !== id));
  openSubview('modes', 'Modos');
};

document.getElementById('btn-open-kirby-folder').onclick = () => window.kirbyAPI.openKirbyFolder();
document.getElementById('btn-open-sounds-folder').onclick = () => window.kirbyAPI.openSoundsFolder();
document.getElementById('btn-google-creds').onclick = async () => {
  const ok = await window.kirbyAPI.pickGoogleCreds();
  if (ok) showToastWithKirby('🔑 credentials.json cargado', 'chill');
};
document.getElementById('btn-google-auth').onclick = async () => {
  if (state?.googleStatus?.connected) {
    await window.kirbyAPI.logoutGoogle();
    showToastWithKirby('Google desconectado', 'idle');
    return;
  }
  if (!state?.googleStatus?.hasCreds) {
    showToastWithKirby('Primero carga credentials.json', 'angry');
    return;
  }
  const res = await window.kirbyAPI.loginGoogle();
  if (res === true || res?.ok) showToastWithKirby('☁️ ¡Google conectado!', 'chill');
  else showToastWithKirby(`Error Google: ${res?.error || 'cancelado'}`, 'angry');
};
document.getElementById('btn-open-settings-popup').onclick = () => {
  window.kirbyAPI.openSettingsPopup();
  setUiMode(getIdleBaseMode());
  window.kirbyAPI.setIgnoreMouse(true);
};
document.getElementById('btn-open-notifs-settings')?.addEventListener('click', () => {
  window.kirbyAPI.openNotificationsPopup({ tab: 'idle' });
  setUiMode(getIdleBaseMode());
  window.kirbyAPI.setIgnoreMouse(true);
});
document.getElementById('btn-open-winlab-settings').onclick = () => {
  window.kirbyAPI.openWinLabPopup();
  setUiMode(getIdleBaseMode());
  window.kirbyAPI.setIgnoreMouse(true);
};
document.getElementById('btn-settings-mobile').onclick = () => {
  window.kirbyAPI.openMobilePopup();
  setUiMode(getIdleBaseMode());
  window.kirbyAPI.setIgnoreMouse(true);
};
document.getElementById('btn-set-theme-cycle').onclick = async () => {
  const order = ['neon', 'glass', 'liquid', 'solid'];
  const cur = state?.data?.settings?.pillTheme || 'neon';
  const next = order[(order.indexOf(cur) + 1) % order.length];
  await window.kirbyAPI.saveSettings({ pillTheme: next });
};
document.getElementById('btn-set-dock-cycle').onclick = () => cycleCurrentDockMode();
document.getElementById('btn-set-sound-toggle').onclick = async () => {
  const cur = Boolean(state?.data?.settings?.soundEnabled);
  await window.kirbyAPI.saveSettings({ soundEnabled: !cur });
};
document.getElementById('btn-set-autosaver-toggle').onclick = async () => {
  const cur = state?.data?.settings?.autoBatterySaver !== false;
  await window.kirbyAPI.saveSettings({ autoBatterySaver: !cur });
  showToastWithKirby(!cur ? '🔋 Auto-ahorro activado' : '🔋 Auto-ahorro desactivado', 'chill');
};
document.getElementById('btn-relaunch-app').onclick = () => window.kirbyAPI.relaunchApp();
document.getElementById('btn-quit-app').onclick = () => window.kirbyAPI.quitApp();

window.kirbyAPI.getInitialState().then((initial) => {
  state = initial;
  syncSmoothMedia(state?.runtime?.nowPlaying);
  renderAll();
});

window.kirbyAPI.onStateUpdate((nextState) => {
  state = nextState;
  syncSmoothMedia(state?.runtime?.nowPlaying);
  renderAll();
});

// Lightweight 1s timer tick (updates only clocks & liquid progress without re-rendering lists/GIFs/scrolls)
window.kirbyAPI.onTimerTick?.((tick) => {
  if (!state || !tick) return;
  Object.assign(state.runtime, tick);
  renderTopViews();
  syncBaseViewMode();
});

// Zero-cost 1s local tick to keep pill liquid fill gliding smoothly without spawning PowerShell
setInterval(() => {
  if (!state || uiMode !== 'pill') return;
  const np = state.runtime?.nowPlaying;
  if (np && typeof np === 'object' && np.isPlaying && np.durSec > 0 && !state.runtime?.activeDownload) {
    const estPos = getSmoothMediaPos(np);
    const pct = Math.min(100, Math.max(2, (estPos / np.durSec) * 100));
    smoothMedia.lastPct = pct;
    const liqEl = document.getElementById('pill-liquid-fill');
    if (liqEl) {
      liqEl.style.width = `${pct.toFixed(2)}%`;
      liqEl.classList.add('active');
    }
  }
}, 1000);

// Soft cozy "pum" tap on any button click inside the notch
document.getElementById('view-expanded').addEventListener('click', (e) => {
  if (!state?.data?.settings?.soundEnabled) return;
  const hit = e.target.closest('button, .today-tasks-card');
  if (hit) {
    window.playSoftTap(state.data.settings.soundVolume ?? 0.18);
  }
});

window.kirbyAPI.onAlert((alert) => {
  const vol = state?.data?.settings?.soundVolume ?? 0.18;
  const soundOn = Boolean(state?.data?.settings?.soundEnabled);
  if (alert?.type === 'reward') {
    if (soundOn) window.playRewardChime(vol);
    showToastWithKirby(alert.title || 'Meta conseguida', getCurrentKirbyMood());
  } else if (alert?.type === 'alarm') {
    if (soundOn) window.playAlertSound(vol);
    triggerKirbyActivity({ icon: '⏰', title: alert.title || 'Alarma', sub: 'Ahora', mood: 'angry', durationMs: 6500 });
    showToastWithKirby(alert.title || '⏰ ¡Recordatorio!', 'angry');
  } else if (alert?.type === 'bt-incoming') {
    if (soundOn) window.playNotifChime(vol);
    triggerKirbyActivity({
      icon: '🦷',
      title: alert.title || 'Bluetooth',
      sub: 'Conexión BT',
      mood: 'chill',
      durationMs: 7500,
      onClick: () => window.kirbyAPI.openBluetoothPopup()
    });
    showToastWithKirby(`🦷 ${alert.title || 'Solicitud Bluetooth'}`, 'chill', () => window.kirbyAPI.openBluetoothPopup());
  } else if (alert?.type === 'notif') {
    if (soundOn) window.playNotifChime(vol);
    triggerKirbyActivity({
      icon: '🔔',
      title: alert.title || 'Notificación',
      sub: (alert.body || '').slice(0, 14),
      mood: alert.mood || 'auch',
      durationMs: 5500
    });
    showToastWithKirby(`🔔 ${alert.title || 'Notificación'}`, alert.mood || 'auch');
  } else if (alert?.type === 'download-start') {
    if (soundOn) window.playNotifChime(vol);
    triggerKirbyActivity({
      icon: '⬇️',
      title: alert.title || 'Descargando',
      sub: 'Descargando',
      mood: 'code',
      durationMs: 4500
    });
    showToastWithKirby(`⬇️ Descargando: ${alert.title || 'archivo'}`, 'code');
  } else if (alert?.type === 'download-done') {
    if (soundOn) window.playRewardChime(vol);
    triggerKirbyActivity({
      icon: '✅',
      title: alert.title || 'Descarga lista',
      sub: 'Listo',
      mood: 'chill',
      durationMs: 5500
    });
    showToastWithKirby(
      `✅ Descarga lista: ${alert.title || 'archivo'}`,
      'chill',
      alert.filePath ? 'Abrir' : '',
      alert.filePath ? () => window.kirbyAPI.openShelfFile(alert.filePath) : null
    );
  } else if (alert?.type === 'alert') {
    if (soundOn) window.playAlertSound(vol);
    if (alert.title) {
      const icon = alert.kind === 'idle' ? '⏳' : '⚠️';
      triggerKirbyActivity({
        icon,
        title: alert.title,
        sub: (alert.body || '').slice(0, 18),
        mood: alert.mood || (alert.kind === 'idle' ? 'chill' : 'angry'),
        durationMs: 6500
      });
      if (uiMode === 'expanded') {
        showToastWithKirby(`${icon} ${alert.title}${alert.body ? ` · ${alert.body}` : ''}`, alert.mood || 'chill');
      }
    }
  }
});

// KEYBOARD (TAB / ARROWS) & WHEEL CAROUSEL NAVIGATION
function stepCarousel(delta) {
  const dots = Array.from(document.querySelectorAll('#carousel-dots .c-dot'));
  if (dots.length === 0) return;
  let idx = dots.findIndex((d) => d.classList.contains('active'));
  if (idx < 0) idx = 0;
  const nextIdx = (idx + delta + dots.length) % dots.length;
  const target = dots[nextIdx];
  openSubview(target.dataset.subview, target.dataset.title);
}

// ===== MINI-SPOTLIGHT COMMAND BAR (Ctrl+K / 🔍) =====
let spotlightAppsCache = null;
let spotlightItems = [];
let spotlightIdx = 0;

function isSpotlightOpen() {
  const ov = document.getElementById('spotlight-overlay');
  return Boolean(ov && !ov.classList.contains('hidden'));
}

function evalQuickMath(raw) {
  let expr = raw.trim();
  if (expr.startsWith('=')) expr = expr.slice(1).trim();
  if (!expr || !/[0-9]/.test(expr) || !/[+\-*/%^()]/.test(expr)) return null;
  if (!/^[0-9+\-*/().,\s%^]+$/.test(expr)) return null;
  try {
    const normalized = expr.replace(/,/g, '.').replace(/\^/g, '**');
    const val = Function(`"use strict"; return (${normalized});`)();
    if (typeof val === 'number' && Number.isFinite(val)) {
      return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(4)));
    }
  } catch {}
  return null;
}

function collapseNotchNow() {
  closeSpotlight();
  setUiMode(getIdleBaseMode());
  window.kirbyAPI.setIgnoreMouse(true);
}

function buildSpotlightResults(query) {
  const q = String(query || '').trim();
  const qLower = q.toLowerCase();
  const items = [];

  // 1. Instant Calculator
  const mathRes = evalQuickMath(q);
  if (mathRes !== null) {
    items.push({
      icon: '🧮',
      title: `= ${mathRes}`,
      sub: 'Enter para copiar resultado',
      run: async () => {
        await window.kirbyAPI.copyClipboardItem(mathRes);
        closeSpotlight();
        showToastWithKirby(`🧮 Copiado: ${mathRes}`, 'chill');
      }
    });
  }

  // 2. Quick Pomodoro: "pomo 25" / "timer 10"
  const pomoMatch = qLower.match(/^(?:pomo|pomodoro|timer|temporizador)\s*(\d+)$/);
  if (pomoMatch) {
    const mins = Math.max(0, Math.min(240, Number(pomoMatch[1])));
    items.push({
      icon: '🍅',
      title: mins > 0 ? `Iniciar Pomodoro de ${mins} min` : 'Detener Pomodoro',
      sub: 'Temporizador rápido',
      run: async () => {
        if (mins > 0) await window.kirbyAPI.startPomodoro(mins);
        else await window.kirbyAPI.stopPomodoro();
        closeSpotlight();
      }
    });
  }

  // 3. Volume: "vol 40"
  const volMatch = qLower.match(/^(?:vol|volumen)\s*(\d+)$/);
  if (volMatch) {
    const v = Math.max(0, Math.min(100, Number(volMatch[1])));
    items.push({
      icon: '🔊',
      title: `Poner volumen al ${v}%`,
      sub: 'Audio maestro',
      run: async () => {
        await window.kirbyAPI.setMasterVolume(v);
        closeSpotlight();
        showToastWithKirby(`🔊 Volumen al ${v}%`, 'chill');
      }
    });
  }

  // 4. Brightness: "brillo 60"
  const briMatch = qLower.match(/^(?:brillo|bri)\s*(\d+)$/);
  if (briMatch) {
    const b = Math.max(5, Math.min(100, Number(briMatch[1])));
    items.push({
      icon: '☀️',
      title: `Poner brillo al ${b}%`,
      sub: 'Pantalla',
      run: async () => {
        await window.kirbyAPI.setBrightness(b);
        closeSpotlight();
        showToastWithKirby(`☀️ Brillo al ${b}%`, 'chill');
      }
    });
  }

  // 5. Web shortcuts: "g ...", "yt ...", or URL
  if (qLower.startsWith('g ') && q.length > 2) {
    const term = q.slice(2).trim();
    items.push({
      icon: '🌐',
      title: `Buscar en Google: "${term}"`,
      sub: 'Navegador',
      run: () => {
        window.kirbyAPI.openUrl(`https://www.google.com/search?q=${encodeURIComponent(term)}`);
        collapseNotchNow();
      }
    });
  } else if (qLower.startsWith('yt ') && q.length > 3) {
    const term = q.slice(3).trim();
    items.push({
      icon: '▶️',
      title: `Buscar en YouTube: "${term}"`,
      sub: 'Navegador',
      run: () => {
        window.kirbyAPI.openUrl(`https://www.youtube.com/results?search_query=${encodeURIComponent(term)}`);
        collapseNotchNow();
      }
    });
  } else if (/^(https?:\/\/)?[a-z0-9-]+(\.[a-z]{2,})(\/.*)?$/i.test(q) && !q.includes(' ')) {
    const url = /^https?:\/\//i.test(q) ? q : `https://${q}`;
    items.push({
      icon: '🌐',
      title: `Abrir ${q}`,
      sub: 'Navegador',
      run: () => {
        window.kirbyAPI.openUrl(url);
        collapseNotchNow();
      }
    });
  }

  // 6. Kirby Modes
  const modes = state?.data?.modes || [];
  for (const m of modes) {
    if (!qLower || m.name.toLowerCase().includes(qLower) || m.id.toLowerCase().includes(qLower)) {
      items.push({
        icon: m.emoji || '⚡',
        title: `Modo ${m.name}`,
        sub: state?.runtime?.activeModeId === m.id ? 'Activo' : 'Activar modo',
        run: async () => {
          await window.kirbyAPI.activateMode(m.id);
          collapseNotchNow();
        }
      });
    }
  }

  // 7. Quick system actions
  const quickActions = [
    { kw: 'parar stop modo', iconSvg: 'square', title: 'Parar modo activo', sub: 'Modos', run: async () => { await window.kirbyAPI.stopMode(); closeSpotlight(); } },
    { kw: 'ajustes configuracion settings', iconSvg: 'settings', title: 'Abrir Ajustes', sub: 'Pop-up', run: () => { window.kirbyAPI.openSettingsPopup(); collapseNotchNow(); } },
    { kw: 'notificaciones avisos apps sin uso inactividad silenciar reglas', iconSvg: 'bell', title: 'Notificaciones y Apps sin uso', sub: 'Pop-up', run: () => { window.kirbyAPI.openNotificationsPopup({ tab: 'idle' }); collapseNotchNow(); } },
    { kw: 'windows lab personalizar barra oscuro iconos transparencias animaciones', iconSvg: 'sliders', title: 'Windows Lab (Personalizar Win11)', sub: 'Pop-up', run: () => { window.kirbyAPI.openWinLabPopup(); collapseNotchNow(); } },
    { kw: 'bluetooth bt cascos auriculares emparejar conectar', iconSvg: 'bluetooth', title: 'Bluetooth (Dispositivos y conectar)', sub: 'Pop-up', run: () => { window.kirbyAPI.openBluetoothPopup(); collapseNotchNow(); } },
    { kw: 'stats estadisticas cpu ram gpu', iconSvg: 'bar-chart', title: 'Estadísticas del PC', sub: 'Pop-up', run: () => { window.kirbyAPI.openStatsPopup(); collapseNotchNow(); } },
    { kw: 'qr movil telefono remote teclado', iconSvg: 'smartphone', title: 'Abrir Control Kirby QR', sub: 'Pop-up', run: () => { window.kirbyAPI.openMobilePopup(); collapseNotchNow(); } },
    { kw: 'tarea alarma recordatorio nueva', iconSvg: 'calendar', title: 'Nueva tarea / alarma', sub: 'Pop-up', run: () => { window.kirbyAPI.openTaskPopup(); collapseNotchNow(); } },
    { kw: 'micro mute silenciar', iconSvg: 'mic', title: 'Silenciar / activar micrófono', sub: 'Audio', run: async () => { await window.kirbyAPI.toggleMicMute(); closeSpotlight(); showToastWithKirby('Micrófono cambiado', 'chill'); } },
    { kw: 'panico minimizar escritorio', iconSvg: 'minimize', title: 'Pánico (minimizar todo)', sub: 'Sistema', run: () => { window.kirbyAPI.panicMinimize(); collapseNotchNow(); } },
    { kw: 'invisible ocultar fantasma', iconSvg: 'eye', title: manualGhost ? 'Desactivar modo invisible' : 'Activar modo invisible', sub: 'Isla', run: () => { manualGhost = !manualGhost; syncFullscreenGhost(); closeSpotlight(); } },
    { kw: 'exportar backup perfil copia', iconSvg: 'download', title: 'Exportar perfil (.json)', sub: 'Ajustes', run: () => { window.kirbyAPI.exportProfile(); collapseNotchNow(); } },
    { kw: 'reiniciar relaunch', iconSvg: 'refresh', title: 'Reiniciar Kirby Island', sub: 'App', run: () => window.kirbyAPI.relaunchApp() }
  ];
  for (const act of quickActions) {
    if (!qLower || act.title.toLowerCase().includes(qLower) || act.kw.includes(qLower)) {
      items.push(act);
    }
  }

  // 8. Installed Apps (when user types at least 2 chars)
  if (qLower.length >= 2 && Array.isArray(spotlightAppsCache)) {
    const matchedApps = spotlightAppsCache
      .filter((a) => a.name.toLowerCase().includes(qLower) || (a.process || '').toLowerCase().includes(qLower))
      .slice(0, 6);
    for (const a of matchedApps) {
      items.push({
        icon: '🚀',
        title: a.name,
        sub: 'Abrir / traer app',
        run: () => {
          window.kirbyAPI.launchQuickApp(a.name);
          collapseNotchNow();
        }
      });
    }
  }

  // 9. Fallback Google search if query has text and few/no exact hits
  if (q.length >= 2 && !qLower.startsWith('g ') && !qLower.startsWith('yt ') && mathRes === null) {
    items.push({
      icon: '🔍',
      title: `Buscar "${q}" en Google`,
      sub: 'Navegador',
      run: () => {
        window.kirbyAPI.openUrl(`https://www.google.com/search?q=${encodeURIComponent(q)}`);
        collapseNotchNow();
      }
    });
  }

  return items.slice(0, 8);
}

function renderSpotlightList() {
  const listEl = document.getElementById('spotlight-list');
  if (!listEl) return;
  listEl.innerHTML = '';
  if (spotlightIdx >= spotlightItems.length) spotlightIdx = 0;
  spotlightItems.forEach((item, idx) => {
    const btn = document.createElement('button');
    btn.className = 'spot-item' + (idx === spotlightIdx ? ' active' : '');
    const left = document.createElement('span');
    left.className = 'spot-left';
    const ic = document.createElement('span');
    ic.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;color:var(--text-secondary)';
    if (item.iconSvg && window.KirbyIcons) {
      ic.innerHTML = window.KirbyIcons.svg(item.iconSvg, 13);
    } else {
      ic.textContent = item.icon || '·';
    }
    const ttl = document.createElement('span');
    ttl.className = 'spot-title';
    ttl.textContent = item.title || '';
    left.appendChild(ic);
    left.appendChild(ttl);
    const sub = document.createElement('span');
    sub.className = 'spot-sub';
    sub.textContent = item.sub || '';
    btn.appendChild(left);
    btn.appendChild(sub);
    btn.onmouseenter = () => {
      spotlightIdx = idx;
      listEl.querySelectorAll('.spot-item').forEach((el, j) => el.classList.toggle('active', j === idx));
    };
    btn.onclick = () => item.run();
    listEl.appendChild(btn);
  });
}

function openSpotlight() {
  const ov = document.getElementById('spotlight-overlay');
  const inp = document.getElementById('spotlight-input');
  if (!ov || !inp) return;
  ov.classList.remove('hidden');
  inp.value = '';
  spotlightIdx = 0;
  spotlightItems = buildSpotlightResults('');
  renderSpotlightList();
  setTimeout(() => inp.focus(), 10);
  if (!spotlightAppsCache) {
    window.kirbyAPI.getInstalledApps().then((apps) => {
      spotlightAppsCache = Array.isArray(apps) ? apps : [];
      if (isSpotlightOpen()) {
        spotlightItems = buildSpotlightResults(inp.value);
        renderSpotlightList();
      }
    }).catch(() => {});
  }
}

function closeSpotlight() {
  const ov = document.getElementById('spotlight-overlay');
  if (ov) ov.classList.add('hidden');
}

const spotBtn = document.getElementById('btn-open-spotlight');
if (spotBtn) {
  spotBtn.onclick = () => (isSpotlightOpen() ? closeSpotlight() : openSpotlight());
}
const spotInput = document.getElementById('spotlight-input');
if (spotInput) {
  spotInput.addEventListener('input', () => {
    spotlightIdx = 0;
    spotlightItems = buildSpotlightResults(spotInput.value);
    renderSpotlightList();
  });
  spotInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (spotlightItems.length) {
        spotlightIdx = (spotlightIdx + 1) % spotlightItems.length;
        renderSpotlightList();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (spotlightItems.length) {
        spotlightIdx = (spotlightIdx - 1 + spotlightItems.length) % spotlightItems.length;
        renderSpotlightList();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = spotlightItems[spotlightIdx];
      if (target) target.run();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeSpotlight();
    }
  });
}

window.addEventListener('keydown', (e) => {
  if (uiMode !== 'expanded') return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (isSpotlightOpen()) closeSpotlight();
    else openSpotlight();
    return;
  }
  if (isSpotlightOpen()) return;
  const tag = (document.activeElement?.tagName || '').toLowerCase();
  const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

  if (e.key === 'Tab' && !isTyping) {
    e.preventDefault();
    stepCarousel(e.shiftKey ? -1 : 1);
  } else if (!isTyping && !e.ctrlKey && !e.metaKey && /^[1-6]$/.test(e.key)) {
    const dots = Array.from(document.querySelectorAll('#carousel-dots .c-dot'));
    const target = dots[Number(e.key) - 1];
    if (target) {
      e.preventDefault();
      openSubview(target.dataset.subview, target.dataset.title);
    }
  } else if (e.key === 'ArrowRight' && !isTyping) {
    e.preventDefault();
    stepCarousel(1);
  } else if (e.key === 'ArrowLeft' && !isTyping) {
    e.preventDefault();
    stepCarousel(-1);
  } else if (e.key === 'Escape') {
    setUiMode(getIdleBaseMode());
    window.kirbyAPI.setIgnoreMouse(true);
  }
});

document.getElementById('carousel-dots').addEventListener('wheel', (e) => {
  e.preventDefault();
  stepCarousel(e.deltaY > 0 || e.deltaX > 0 ? 1 : -1);
}, { passive: false });

window.kirbyAPI.onToggleExpand(() => {
  if (uiMode === 'expanded') {
    setUiMode(getIdleBaseMode());
    window.kirbyAPI.setIgnoreMouse(true);
  } else {
    setUiMode('expanded');
  }
});
