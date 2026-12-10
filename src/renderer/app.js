let state = null;
let uiMode = 'collapsed';
let hoverTimer = null;
let leaveTimer = null;
let pendingSleepModeId = null;

const shell = document.getElementById('island-shell');

function renderKirbyInto(el, mood) {
  if (!el) return;
  const assets = state?.kirbyAssets || {};
  const url = assets[mood] || assets.idle;
  if (url) {
    el.innerHTML = `<img src="${url}" alt="Kirby" />`;
  } else {
    el.innerHTML = `<div class="kirby-orb" title="Suelta tus .png en assets/kirby/"></div>`;
  }
}

function getCurrentKirbyMood() {
  if (!state) return 'idle';
  const { runtime, data } = state;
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
  if (data.settings.dockMode === 'fixed') return true;
  const lowBat = runtime.battery?.hasBattery && !runtime.battery.charging && runtime.battery.percent <= (data.settings.batteryThreshold || 20);
  return Boolean(
    runtime.activeModeId ||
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

function setUiMode(next) {
  if (uiMode === next) return;
  uiMode = next;
  shell.classList.remove('state-collapsed', 'state-pill', 'state-expanded');
  shell.classList.add(`state-${next}`);
  window.kirbyAPI.setWindowMode(next);
  if (next === 'expanded') {
    window.kirbyAPI.setIgnoreMouse(false);
    refreshQuickAndAudio();
  }
}

function syncBaseViewMode() {
  if (uiMode === 'expanded') return;
  setUiMode(shouldShowPill() ? 'pill' : 'collapsed');
}

function openSubview(name) {
  document.querySelectorAll('.subview').forEach((el) => el.classList.remove('active'));
  document.querySelectorAll('.top-tab').forEach((t) => t.classList.toggle('active', t.dataset.subview === name));
  const target = document.getElementById(`subview-${name}`);
  if (target) target.classList.add('active');
  if (name === 'audio-apps') refreshAudioStatus();
  if (name === 'settings') populateSettings();
}

function applyTheme() {
  if (!state) return;
  const { settings } = state.data;
  const activeMode = state.runtime.activeModeId
    ? state.data.modes.find((m) => m.id === state.runtime.activeModeId)
    : null;
  const accent = activeMode?.color || settings.pillColor || '#38bdf8';
  document.documentElement.style.setProperty('--accent', accent);
  shell.classList.remove('theme-neon', 'theme-glass', 'theme-solid');
  shell.classList.add(`theme-${settings.pillTheme || 'neon'}`);
}

function showToastWithKirby(message, mood = 'idle') {
  const toast = document.getElementById('toast-banner');
  const textEl = document.getElementById('toast-banner-text');
  renderKirbyInto(document.getElementById('kirby-toast-slot'), mood);
  textEl.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(window.__kirbyToastTimer);
  window.__kirbyToastTimer = setTimeout(() => toast.classList.add('hidden'), 4500);
}

function renderTopViews() {
  if (!state) return;
  const { runtime, data } = state;
  const mood = getCurrentKirbyMood();
  renderKirbyInto(document.getElementById('kirby-ball-slot'), mood);
  renderKirbyInto(document.getElementById('kirby-pill-slot'), mood);
  renderKirbyInto(document.getElementById('kirby-header-slot'), mood);

  const activeMode = runtime.activeModeId ? data.modes.find((m) => m.id === runtime.activeModeId) : null;
  document.getElementById('pill-mode-name').textContent = activeMode
    ? `${activeMode.emoji} ${activeMode.name}`
    : runtime.pomodoroRemaining > 0
      ? 'Pomodoro'
      : runtime.sleepTimerRemaining > 0
        ? 'Dormir'
        : 'Kirby';

  let mainTimeText = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  if (runtime.sleepTimerRemaining > 0) mainTimeText = formatSeconds(runtime.sleepTimerRemaining);
  else if (runtime.pomodoroRemaining > 0) mainTimeText = formatSeconds(runtime.pomodoroRemaining);
  else if (activeMode) mainTimeText = formatSeconds(runtime.elapsedSeconds);

  document.getElementById('pill-timer').textContent = mainTimeText;
  document.getElementById('home-big-timer').textContent = mainTimeText;
  document.getElementById('pill-eq').classList.toggle('hidden', !runtime.nowPlaying);

  const subEl = document.getElementById('pill-subtext');
  if (runtime.upcomingEvent) subEl.textContent = runtime.upcomingEvent.title;
  else if (runtime.nowPlaying) subEl.textContent = runtime.nowPlaying;
  else subEl.textContent = '';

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

  document.getElementById('header-status').textContent = activeMode
    ? `${activeMode.name}`
    : 'En reposo';
  document.getElementById('btn-stop-mode').classList.toggle('hidden', !activeMode);

  const sleepBar = document.getElementById('sleep-active-bar');
  if (runtime.sleepTimerRemaining > 0) {
    sleepBar.classList.remove('hidden');
    document.getElementById('sleep-countdown-text').textContent = formatSeconds(runtime.sleepTimerRemaining);
  } else {
    sleepBar.classList.add('hidden');
  }

  const pomoText = document.getElementById('pomo-status-text');
  const pomoStart = document.getElementById('btn-pomo-start');
  const pomoStop = document.getElementById('btn-pomo-stop');
  if (runtime.pomodoroRemaining > 0) {
    pomoText.textContent = formatSeconds(runtime.pomodoroRemaining);
    pomoStart.classList.add('hidden');
    pomoStop.classList.remove('hidden');
  } else {
    pomoText.textContent = `${document.getElementById('pomo-minutes').value || 25}:00`;
    pomoStart.classList.remove('hidden');
    pomoStop.classList.add('hidden');
  }

  document.getElementById('audio-now-playing').textContent = runtime.nowPlaying || 'Nada sonando en Spotify';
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
    textEl.textContent = `! ¡Tienes que estudiar! (${procrastinationKeywordAlert.keyword} detectado)`;
    actionsEl.innerHTML = '';
    const snoozeBtn = document.createElement('button');
    snoozeBtn.className = 'ghost-btn';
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
    killBtn.className = 'ghost-btn danger';
    killBtn.textContent = 'Cerrar';
    killBtn.onclick = () => window.kirbyAPI.killApp({ pid: procrastinationAlertApp.pid });

    const snoozeBtn = document.createElement('button');
    snoozeBtn.className = 'ghost-btn';
    snoozeBtn.textContent = 'Seguir';
    snoozeBtn.onclick = () => window.kirbyAPI.snoozeForbiddenApp(procrastinationAlertApp.name);

    actionsEl.append(killBtn, snoozeBtn);
    return;
  }

  if (idleAlertApp) {
    renderKirbyInto(alertSlot, 'idle');
    banner.classList.remove('hidden');
    textEl.textContent = `Llevas ${idleAlertApp.idleMinutes} min sin usar ${idleAlertApp.name} (${idleAlertApp.ramMb} MB).`;
    actionsEl.innerHTML = '';
    const killBtn = document.createElement('button');
    killBtn.className = 'ghost-btn danger';
    killBtn.textContent = 'Cerrar';
    killBtn.onclick = () => window.kirbyAPI.killApp({ pid: idleAlertApp.pid });

    const ignoreBtn = document.createElement('button');
    ignoreBtn.className = 'ghost-btn';
    ignoreBtn.textContent = 'Ignorar';
    ignoreBtn.onclick = () => window.kirbyAPI.ignoreIdleApp(idleAlertApp.name);

    actionsEl.append(killBtn, ignoreBtn);
    return;
  }

  banner.classList.add('hidden');
}

function renderModes() {
  const homePills = document.getElementById('home-modes-pills');
  const modesList = document.getElementById('modes-grid');
  homePills.innerHTML = '';
  modesList.innerHTML = '';

  state.data.modes.forEach((mode) => {
    const isActive = state.runtime.activeModeId === mode.id;

    // Clean pill in Home
    const pill = document.createElement('button');
    pill.className = `mode-pill ${isActive ? 'is-active' : ''}`;
    pill.textContent = `${mode.emoji || ''} ${mode.name}`.trim();
    pill.onclick = () => handleModeClick(mode);
    homePills.appendChild(pill);

    // Clean row in Modos view
    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `
      <div class="list-row-main">
        <div class="list-row-title">${mode.emoji || ''} ${mode.name}</div>
        <div class="list-row-sub">${mode.rewardMinutes > 0 ? `Meta: ${mode.rewardMinutes} min (${mode.rewardLabel})` : 'Sin meta'}</div>
      </div>
    `;
    const actions = document.createElement('div');
    actions.className = 'list-row-actions';
    const actBtn = document.createElement('button');
    actBtn.className = 'ghost-btn accent';
    actBtn.textContent = isActive ? 'Activo' : 'Activar';
    actBtn.onclick = () => handleModeClick(mode);

    const editBtn = document.createElement('button');
    editBtn.className = 'ghost-btn';
    editBtn.textContent = 'Editar';
    editBtn.onclick = () => openModeEditor(mode);

    actions.append(actBtn, editBtn);
    row.appendChild(actions);
    modesList.appendChild(row);
  });
}

async function handleModeClick(mode) {
  if (mode.isSleepMode) {
    pendingSleepModeId = mode.id;
    document.getElementById('sleep-immediate-url').value = mode.sleepDefaultUrl || '';
    document.getElementById('sleep-minutes').value = mode.sleepDefaultMinutes ?? 45;
    document.getElementById('sleep-action').value = mode.sleepDefaultAction || 'shutdown';
    openSubview('sleep');
    return;
  }
  if (state.data.settings.soundEnabled) {
    window.playFiumChum(state.data.settings.soundVolume ?? 0.65);
  }
  await window.kirbyAPI.activateMode(mode.id);
}

function openModeEditor(mode) {
  const isNew = !mode;
  document.getElementById('editor-title').textContent = isNew ? 'Nuevo modo' : `Editar: ${mode.name}`;
  document.getElementById('edit-mode-id').value = mode?.id || '';
  document.getElementById('edit-mode-name').value = mode?.name || '';
  document.getElementById('edit-mode-emoji').value = mode?.emoji || '⚡';
  document.getElementById('edit-mode-mood').value = mode?.kirbyMood || 'idle';
  document.getElementById('edit-mode-color').value = mode?.color || '#38bdf8';
  document.getElementById('edit-mode-urls').value = (mode?.urls || []).join('\n');
  document.getElementById('edit-mode-spotify').value = mode?.spotifyUri || '';
  document.getElementById('edit-mode-power').value = mode?.powerPlan || 'keep';
  document.getElementById('edit-mode-dnd').checked = Boolean(mode?.doNotDisturb);
  document.getElementById('edit-mode-issleep').checked = Boolean(mode?.isSleepMode);
  document.getElementById('edit-mode-close').value = (mode?.closeApps || []).join(', ');
  document.getElementById('edit-mode-forbidden').value = (mode?.forbiddenApps || []).join(', ');
  document.getElementById('edit-mode-keywords').value = (mode?.forbiddenKeywords || []).join(', ');
  document.getElementById('edit-mode-reward-min').value = mode?.rewardMinutes || 0;
  document.getElementById('edit-mode-reward-emoji').value = mode?.rewardEmoji || '';
  document.getElementById('edit-mode-reward-label').value = mode?.rewardLabel || '';
  document.getElementById('btn-delete-mode').classList.toggle('hidden', isNew);
  openSubview('mode-editor');
}

function renderShelfAndWebs() {
  const shelfList = document.getElementById('shelf-list');
  shelfList.innerHTML = '';
  (state.data.fileShelf || []).forEach((f) => {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `<div class="list-row-main"><div class="list-row-title">${f.name}</div><div class="list-row-sub">${f.path}</div></div>`;
    const actions = document.createElement('div');
    actions.className = 'list-row-actions';
    const openBtn = document.createElement('button');
    openBtn.className = 'ghost-btn';
    openBtn.textContent = 'Abrir';
    openBtn.onclick = () => window.kirbyAPI.openShelfFile(f.path);
    const delBtn = document.createElement('button');
    delBtn.className = 'ghost-btn danger';
    delBtn.textContent = '✕';
    delBtn.onclick = () => window.kirbyAPI.removeShelfFile(f.id);
    actions.append(openBtn, delBtn);
    row.appendChild(actions);
    shelfList.appendChild(row);
  });

  const websList = document.getElementById('webs-list');
  websList.innerHTML = '';
  (state.data.pinnedWebs || []).forEach((w) => {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `<div class="list-row-main"><div class="list-row-title">${w.title}</div><div class="list-row-sub">${w.url}</div></div>`;
    const actions = document.createElement('div');
    actions.className = 'list-row-actions';
    const openBtn = document.createElement('button');
    openBtn.className = 'ghost-btn';
    openBtn.textContent = 'Abrir';
    openBtn.onclick = () => window.kirbyAPI.openUrl(w.url);
    const delBtn = document.createElement('button');
    delBtn.className = 'ghost-btn danger';
    delBtn.textContent = '✕';
    delBtn.onclick = () => window.kirbyAPI.removePinnedWeb(w.id);
    actions.append(openBtn, delBtn);
    row.appendChild(actions);
    websList.appendChild(row);
  });
}

function renderNotesAndTodos() {
  const noteArea = document.getElementById('quick-note-area');
  if (document.activeElement !== noteArea) noteArea.value = state.data.quickNote || '';

  const list = document.getElementById('todos-list');
  list.innerHTML = '';
  (state.data.todos || []).forEach((t) => {
    const row = document.createElement('div');
    row.className = 'list-row';
    const left = document.createElement('label');
    left.className = `list-row-main ${t.done ? 'todo-done' : ''}`;
    left.style.cssText = 'display:flex;align-items:center;gap:8px;cursor:pointer;margin:0';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = Boolean(t.done);
    cb.onchange = () => window.kirbyAPI.toggleTodo(t.id);
    const span = document.createElement('span');
    span.className = 'list-row-title';
    span.textContent = t.text;
    left.append(cb, span);
    const delBtn = document.createElement('button');
    delBtn.className = 'ghost-btn danger';
    delBtn.textContent = '✕';
    delBtn.onclick = () => window.kirbyAPI.deleteTodo(t.id);
    row.append(left, delBtn);
    list.appendChild(row);
  });
}

function renderClipboard() {
  const list = document.getElementById('clipboard-list');
  list.innerHTML = '';
  (state.data.clipboardVault || []).forEach((item) => {
    const row = document.createElement('div');
    row.className = 'list-row';
    const isUrl = /^https?:\/\//i.test(item.text);
    row.innerHTML = `<div class="list-row-main"><div class="list-row-title">${item.label}</div><div class="list-row-sub">${item.text}</div></div>`;
    const actions = document.createElement('div');
    actions.className = 'list-row-actions';
    const copyBtn = document.createElement('button');
    copyBtn.className = 'ghost-btn';
    copyBtn.textContent = 'Copiar';
    copyBtn.onclick = () => {
      window.kirbyAPI.copyClipboardItem(item.text);
      copyBtn.textContent = '✓';
      setTimeout(() => (copyBtn.textContent = 'Copiar'), 800);
    };
    actions.appendChild(copyBtn);
    if (isUrl) {
      const openBtn = document.createElement('button');
      openBtn.className = 'ghost-btn';
      openBtn.textContent = 'Abrir';
      openBtn.onclick = () => window.kirbyAPI.openUrl(item.text);
      actions.appendChild(openBtn);
    }
    const delBtn = document.createElement('button');
    delBtn.className = 'ghost-btn danger';
    delBtn.textContent = '✕';
    delBtn.onclick = () => window.kirbyAPI.deleteClipboardItem(item.id);
    actions.appendChild(delBtn);
    row.appendChild(actions);
    list.appendChild(row);
  });
}

function renderCalendar() {
  const list = document.getElementById('calendar-list');
  list.innerHTML = '';
  const all = [...(state.runtime.googleEvents || []), ...(state.data.localEvents || [])];
  all.sort((a, b) => new Date(a.start) - new Date(b.start));
  all.slice(0, 12).forEach((ev) => {
    const row = document.createElement('div');
    row.className = 'list-row';
    const when = new Date(ev.start).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    row.innerHTML = `<div class="list-row-main"><div class="list-row-title">${ev.title}</div><div class="list-row-sub">${when}</div></div>`;
    if (ev.source === 'local') {
      const actions = document.createElement('div');
      actions.className = 'list-row-actions';
      const gcalBtn = document.createElement('button');
      gcalBtn.className = 'ghost-btn';
      gcalBtn.textContent = 'Google';
      gcalBtn.onclick = () => window.kirbyAPI.openEventInGoogle(ev);
      const icsBtn = document.createElement('button');
      icsBtn.className = 'ghost-btn';
      icsBtn.textContent = '.ics';
      icsBtn.onclick = () => window.kirbyAPI.exportEventIcs(ev);
      const delBtn = document.createElement('button');
      delBtn.className = 'ghost-btn danger';
      delBtn.textContent = '✕';
      delBtn.onclick = () => window.kirbyAPI.deleteLocalEvent(ev.id);
      actions.append(gcalBtn, icsBtn, delBtn);
      row.appendChild(actions);
    }
    list.appendChild(row);
  });
}

function renderWatcher() {
  const list = document.getElementById('watcher-list');
  list.innerHTML = '';
  [...(state.runtime.processes || [])].sort((a, b) => b.ramMb - a.ramMb).forEach((p) => {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `<div class="list-row-main"><div class="list-row-title">${p.name}</div><div class="list-row-sub">${p.ramMb} MB · ${p.title}</div></div>`;
    const killBtn = document.createElement('button');
    killBtn.className = 'ghost-btn danger';
    killBtn.textContent = 'Cerrar';
    killBtn.onclick = () => window.kirbyAPI.killApp({ pid: p.pid });
    row.appendChild(killBtn);
    list.appendChild(row);
  });
}

let cachedAudioDevices = [];

async function refreshAudioStatus() {
  const status = await window.kirbyAPI.getAudioStatus();
  if (!status) return;
  document.getElementById('master-vol-slider').value = status.masterVolume;
  document.getElementById('master-vol-val').textContent = `${status.masterVolume}%`;
  document.getElementById('btn-mic-mute').textContent = status.micMuted ? 'Micro: OFF' : 'Micro: ON';

  cachedAudioDevices = status.devices || [];
  const activeDev = cachedAudioDevices.find((d) => d.isDefault) || cachedAudioDevices[0];
  document.getElementById('active-device-name').textContent = activeDev ? activeDev.name.split('(')[0].trim() : 'Audio';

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
    row.innerHTML = `<span class="list-row-title">${s.name}</span><input type="range" min="0" max="100" value="${s.volume}" /><span class="mono small-dim">${s.volume}%</span>`;
    const slider = row.querySelector('input');
    const valSpan = row.querySelector('.small-dim');
    slider.oninput = () => (valSpan.textContent = `${slider.value}%`);
    slider.onchange = () => window.kirbyAPI.setAppVolume(s.pid, Number(slider.value));
    sessList.appendChild(row);
  });
}

async function refreshQuickAndAudio() {
  refreshAudioStatus();
  const dockMode = state?.data?.settings?.dockMode || 'smart';
  document.getElementById('btn-quick-dock-label').textContent = dockMode === 'fixed' ? 'Fija' : 'Smart';

  const q = await window.kirbyAPI.getQuickStatus();
  if (!q) return;
  document.getElementById('quick-wifi-state').textContent = q.wifi;
  document.getElementById('btn-quick-wifi').classList.toggle('is-on', q.wifi === 'On');
  document.getElementById('quick-bt-state').textContent = q.bluetooth;
  document.getElementById('btn-quick-bt').classList.toggle('is-on', q.bluetooth === 'On');
  document.getElementById('quick-dnd-state').textContent = q.dnd ? 'On' : 'Off';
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

function populateSettings() {
  const s = state.data.settings;
  document.getElementById('set-theme').value = s.pillTheme || 'neon';
  document.getElementById('set-color').value = s.pillColor || '#38bdf8';
  document.getElementById('set-sound').checked = Boolean(s.soundEnabled);
  document.getElementById('set-idle-min').value = s.idleMinutes || 60;
  document.getElementById('set-battery').value = s.batteryThreshold || 20;
  document.getElementById('set-panic').value = s.panicShortcut || 'CommandOrControl+Shift+H';
  document.getElementById('set-ics-url').value = s.googleIcsUrl || '';
}

function renderNotifications() {
  const list = document.getElementById('notifications-list');
  const badge = document.getElementById('notif-badge');
  if (!list) return;
  list.innerHTML = '';

  const all = [
    ...(state.runtime.kirbyNotifications || []),
    ...(state.runtime.windowsNotifications || [])
  ].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  if (badge) badge.classList.toggle('hidden', all.length === 0);

  if (all.length === 0) {
    list.innerHTML = '<div class="small-dim" style="padding:12px 0">No hay notificaciones recientes.</div>';
    return;
  }

  all.slice(0, 20).forEach((n) => {
    const row = document.createElement('div');
    row.className = 'list-row';
    const timeStr = n.timestamp
      ? new Date(n.timestamp).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
      : '';
    const left = document.createElement('div');
    left.style.cssText = 'display:flex;align-items:center;gap:10px;flex:1;min-width:0';
    const kSlot = document.createElement('div');
    kSlot.className = 'kirby-mini';
    renderKirbyInto(kSlot, n.mood || 'idle');

    const main = document.createElement('div');
    main.className = 'list-row-main';
    main.innerHTML = `
      <div class="list-row-title">${n.title}</div>
      <div class="list-row-sub">${n.app}${n.body ? ' · ' + n.body : ''}${timeStr ? ' · ' + timeStr : ''}</div>
    `;
    left.append(kSlot, main);
    row.appendChild(left);
    list.appendChild(row);
  });
}

function renderAll() {
  if (!state) return;
  window.__customSoundAssets = state.soundAssets || {};
  applyTheme();
  syncBaseViewMode();
  renderTopViews();
  renderNotifications();
  renderModes();
  renderShelfAndWebs();
  renderNotesAndTodos();
  renderClipboard();
  renderCalendar();
  renderWatcher();
}

shell.addEventListener('mouseenter', () => {
  clearTimeout(leaveTimer);
  window.kirbyAPI.setIgnoreMouse(false);
  if (uiMode !== 'expanded') {
    hoverTimer = setTimeout(() => setUiMode('expanded'), 110);
  }
});

shell.addEventListener('mouseleave', () => {
  clearTimeout(hoverTimer);
  if (uiMode === 'expanded') {
    leaveTimer = setTimeout(() => {
      openSubview('home');
      setUiMode(shouldShowPill() ? 'pill' : 'collapsed');
      window.kirbyAPI.setIgnoreMouse(true);
    }, 320);
  } else {
    window.kirbyAPI.setIgnoreMouse(true);
  }
});

document.querySelectorAll('[data-subview]').forEach((btn) => {
  btn.addEventListener('click', () => openSubview(btn.dataset.subview));
});

document.getElementById('btn-stop-mode').onclick = () => window.kirbyAPI.stopMode();
document.getElementById('btn-panic').onclick = () => window.kirbyAPI.panicMinimize();
document.getElementById('btn-cancel-sleep').onclick = () => window.kirbyAPI.cancelSleepTimer();

document.getElementById('btn-pomo-start').onclick = () => {
  const raw = document.getElementById('pomo-minutes').value.replace(/\D/g, '');
  const mins = Math.max(1, Math.min(240, Number(raw) || 25));
  document.getElementById('pomo-minutes').value = String(mins);
  if (state?.data?.settings?.soundEnabled) window.playFiumChum(state.data.settings.soundVolume ?? 0.65);
  window.kirbyAPI.startPomodoro(mins);
};

document.getElementById('btn-cycle-audio').onclick = async () => {
  if (cachedAudioDevices.length < 2) return openSubview('audio-apps');
  const idx = cachedAudioDevices.findIndex((d) => d.isDefault);
  const next = cachedAudioDevices[(idx + 1) % cachedAudioDevices.length];
  if (next) {
    await window.kirbyAPI.switchAudioDevice(next.id);
    refreshAudioStatus();
  }
};
document.getElementById('btn-pomo-stop').onclick = () => window.kirbyAPI.stopPomodoro();

document.getElementById('btn-quick-wifi').onclick = async () => {
  await window.kirbyAPI.toggleWifi();
  refreshQuickAndAudio();
};
document.getElementById('btn-quick-bt').onclick = () => window.kirbyAPI.openBluetoothSettings();
document.getElementById('btn-quick-dnd').onclick = async () => {
  const isOn = document.getElementById('btn-quick-dnd').classList.contains('is-on');
  await window.kirbyAPI.toggleDnd(!isOn);
  refreshQuickAndAudio();
};
document.getElementById('btn-quick-dock').onclick = async () => {
  const next = (state?.data?.settings?.dockMode || 'smart') === 'smart' ? 'fixed' : 'smart';
  await window.kirbyAPI.saveSettings({ dockMode: next });
  refreshQuickAndAudio();
};

const brightSlider = document.getElementById('brightness-slider');
brightSlider.oninput = () => (document.getElementById('brightness-val').textContent = `${brightSlider.value}%`);
brightSlider.onchange = () => window.kirbyAPI.setBrightness(Number(brightSlider.value));

document.getElementById('btn-media-prev').onclick = () => window.kirbyAPI.sendMediaKey('prev');
document.getElementById('btn-media-play').onclick = () => window.kirbyAPI.sendMediaKey('playpause');
document.getElementById('btn-media-next').onclick = () => window.kirbyAPI.sendMediaKey('next');
document.getElementById('btn-refresh-audio').onclick = () => refreshAudioStatus();

const masterSlider = document.getElementById('master-vol-slider');
masterSlider.oninput = () => (document.getElementById('master-vol-val').textContent = `${masterSlider.value}%`);
masterSlider.onchange = () => window.kirbyAPI.setMasterVolume(Number(masterSlider.value));
document.getElementById('btn-mic-mute').onclick = async () => {
  const res = await window.kirbyAPI.toggleMicMute();
  document.getElementById('btn-mic-mute').textContent = res.micMuted ? 'Micro: OFF' : 'Micro: ON';
};

const dropZone = document.getElementById('drop-zone');
[shell, dropZone].forEach((t) => {
  t.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
  });
  t.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  t.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    const files = Array.from(e.dataTransfer.files || []).map((f) => ({ name: f.name, path: f.path }));
    if (files.length > 0) {
      await window.kirbyAPI.addShelfFiles(files);
      showToastWithKirby(`${files.length} archivo(s) guardado(s)`, getCurrentKirbyMood());
    }
  });
});

document.getElementById('btn-add-web').onclick = async () => {
  const title = document.getElementById('web-title').value;
  const url = document.getElementById('web-url').value;
  if (!url.trim()) return;
  await window.kirbyAPI.addPinnedWeb(title, url);
  document.getElementById('web-title').value = '';
  document.getElementById('web-url').value = '';
};

let noteTimer = null;
document.getElementById('quick-note-area').addEventListener('input', (e) => {
  document.getElementById('note-saved-badge').textContent = 'Guardando...';
  clearTimeout(noteTimer);
  noteTimer = setTimeout(async () => {
    await window.kirbyAPI.saveQuickNote(e.target.value);
    document.getElementById('note-saved-badge').textContent = 'Guardado';
  }, 400);
});
document.getElementById('btn-add-todo').onclick = async () => {
  const inp = document.getElementById('todo-input');
  if (!inp.value.trim()) return;
  await window.kirbyAPI.addTodo(inp.value);
  inp.value = '';
};

document.getElementById('btn-capture-clip').onclick = async () => {
  await window.kirbyAPI.captureClipboard();
  showToastWithKirby('Guardado en portapapeles', getCurrentKirbyMood());
};
document.getElementById('btn-add-clip').onclick = async () => {
  const text = document.getElementById('clip-text').value;
  const label = document.getElementById('clip-label').value;
  if (!text.trim()) return;
  await window.kirbyAPI.addClipboardItem(text, label);
  document.getElementById('clip-text').value = '';
  document.getElementById('clip-label').value = '';
};

document.getElementById('btn-refresh-cal').onclick = () => window.kirbyAPI.refreshCalendar();
document.getElementById('btn-add-cal').onclick = async () => {
  const title = document.getElementById('cal-title').value.trim();
  const startRaw = document.getElementById('cal-start').value;
  if (!title || !startRaw) return;
  const start = new Date(startRaw);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  await window.kirbyAPI.addLocalEvent({ title, start: start.toISOString(), end: end.toISOString() });
  document.getElementById('cal-title').value = '';
};

document.getElementById('sleep-action').onchange = (e) => {
  document.getElementById('sleep-action-url-wrap').classList.toggle('hidden', e.target.value !== 'open_url');
};
document.getElementById('btn-sleep-cancel-prompt').onclick = () => {
  pendingSleepModeId = null;
  openSubview('home');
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
  openSubview('home');
};

document.getElementById('btn-new-mode').onclick = () => openModeEditor(null);
document.getElementById('btn-cancel-mode').onclick = () => openSubview('modes-view');
document.getElementById('btn-save-mode').onclick = async () => {
  const id = document.getElementById('edit-mode-id').value || `mode_${Date.now()}`;
  const splitCsv = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);
  const splitLines = (v) => v.split('\n').map((s) => s.trim()).filter(Boolean);
  const updated = {
    id,
    name: document.getElementById('edit-mode-name').value.trim() || 'Mi Modo',
    emoji: document.getElementById('edit-mode-emoji').value.trim() || '⚡',
    kirbyMood: document.getElementById('edit-mode-mood').value,
    color: document.getElementById('edit-mode-color').value,
    urls: splitLines(document.getElementById('edit-mode-urls').value),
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
  openSubview('modes-view');
};
document.getElementById('btn-delete-mode').onclick = async () => {
  const id = document.getElementById('edit-mode-id').value;
  if (!id) return;
  await window.kirbyAPI.saveModes(state.data.modes.filter((m) => m.id !== id));
  openSubview('modes-view');
};

document.getElementById('btn-open-kirby-folder').onclick = () => window.kirbyAPI.openKirbyFolder();
document.getElementById('btn-open-sounds-folder').onclick = () => window.kirbyAPI.openSoundsFolder();
document.getElementById('btn-refresh-notifs').onclick = () => window.kirbyAPI.refreshNotifications();
document.getElementById('btn-clear-notifs').onclick = () => window.kirbyAPI.clearNotifications();
document.getElementById('btn-save-settings').onclick = async () => {
  await window.kirbyAPI.saveSettings({
    pillTheme: document.getElementById('set-theme').value,
    pillColor: document.getElementById('set-color').value,
    soundEnabled: document.getElementById('set-sound').checked,
    idleMinutes: Number(document.getElementById('set-idle-min').value) || 60,
    batteryThreshold: Number(document.getElementById('set-battery').value) || 20,
    panicShortcut: document.getElementById('set-panic').value.trim() || 'CommandOrControl+Shift+H',
    googleIcsUrl: document.getElementById('set-ics-url').value.trim()
  });
  showToastWithKirby('Ajustes guardados', getCurrentKirbyMood());
};

window.kirbyAPI.getInitialState().then((initial) => {
  state = initial;
  renderAll();
});

window.kirbyAPI.onStateUpdate((nextState) => {
  state = nextState;
  renderAll();
});

window.kirbyAPI.onAlert((alert) => {
  if (alert?.type === 'reward') {
    if (state?.data?.settings?.soundEnabled) window.playRewardChime(state.data.settings.soundVolume ?? 0.65);
    showToastWithKirby(alert.title || 'Meta conseguida', getCurrentKirbyMood());
  }
});
