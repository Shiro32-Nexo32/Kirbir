let state = null;
let uiMode = 'collapsed'; // 'collapsed' | 'pill' | 'expanded'
let hoverTimer = null;
let leaveTimer = null;
let pendingSleepModeId = null;

const root = document.getElementById('island-root');
const viewCollapsed = document.getElementById('view-collapsed');
const viewPill = document.getElementById('view-pill');
const viewExpanded = document.getElementById('view-expanded');

function getKirbySvg(mood) {
  // Crisp 24x24 Nintendo DS / Stardew-style pixel art sprite fallback
  // Palette: o=dark outline, p=base pink, l=highlight pink, s=shadow pink,
  // c=cheek rose, e=eye navy, w=white shine, r=red shoe/accent, g=gold/yellow, b=blue cap/glasses
  const pal = {
    '.': null,
    'o': '#2d162c',
    'p': '#ff9ebb',
    'l': '#ffc7da',
    's': '#e86a92',
    'c': '#ff5c8a',
    'e': '#1a1c36',
    'w': '#ffffff',
    'r': '#d9385a',
    'g': '#fde047',
    'b': '#60a5fa',
    'd': '#3b82f6',
    'n': '#93c5fd',
    'k': '#f8fafc'
  };

  const base = [
    '........oooooooo........',
    '......ooppppppppoo......',
    '....ooppllllppppppoo....',
    '...oppllllppppppppppo...',
    '..oppllppppppppppppppo..',
    '.opplpppppppppppppppppo.',
    '.oppppppppppppppppppppo.',
    'oppppppppppppppppppppppo',
    'oppppppppppppppppppppppo',
    'oppppppppppppppppppppppo',
    'oppppppppppppppppppppppo',
    'oppppppppppppppppppppppo',
    'oppppppppppppppppppppppo',
    '.oppppppppppppppppppppo.',
    '.oppppppppppppppppppsso.',
    '..oppppppppppppppppsso..',
    '...oppppppppppppppsso...',
    '....ooppppppppppssoo....',
    '......oooooooooooo......',
    '.....orrrro..orrrro.....',
    '....orrrrrroorrrrrro....',
    '....oooooooooooooooo....',
    '........................',
    '........................'
  ].map((row) => row.split(''));

  const setPx = (x, y, ch) => {
    if (y >= 0 && y < 24 && x >= 0 && x < 24) base[y][x] = ch;
  };
  const rect = (x, y, w, h, ch) => {
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) setPx(x + dx, y + dy, ch);
  };

  // Cheeks
  rect(4, 11, 3, 2, 'c');
  rect(17, 11, 3, 2, 'c');

  if (mood === 'sleep') {
    // Cozy blue nightcap
    rect(7, 0, 9, 2, 'd');
    rect(5, 2, 13, 2, 'b');
    rect(18, 1, 3, 2, 'd');
    rect(20, 2, 2, 2, 'g'); // star pom-pom
    // Closed sleepy eyes
    rect(7, 9, 3, 1, 'e');
    rect(14, 9, 3, 1, 'e');
    // Tiny 'o' mouth
    rect(11, 12, 2, 2, 'r');
    // Pixel Z
    setPx(20, 4, 'n'); setPx(21, 4, 'n'); setPx(22, 4, 'n');
    setPx(21, 5, 'n');
    setPx(20, 6, 'n'); setPx(21, 6, 'n'); setPx(22, 6, 'n');
  } else {
    // Eyes
    rect(8, 7, 2, 4, 'e');
    rect(14, 7, 2, 4, 'e');
    setPx(8, 7, 'w');
    setPx(14, 7, 'w');

    if (mood === 'study') {
      // Round glasses
      rect(7, 6, 4, 1, 'e'); rect(7, 11, 4, 1, 'e');
      rect(6, 7, 1, 4, 'e'); rect(11, 7, 1, 4, 'e');
      rect(13, 6, 4, 1, 'e'); rect(13, 11, 4, 1, 'e');
      rect(12, 7, 1, 4, 'e'); rect(17, 7, 1, 4, 'e');
      setPx(11, 8, 'e'); setPx(12, 8, 'e');
      // Focused little mouth
      rect(11, 13, 2, 1, 'r');
      // Tiny book at bottom right
      rect(16, 15, 6, 5, 'k');
      rect(16, 15, 6, 1, 'd');
      rect(16, 19, 6, 1, 'd');
      rect(18, 16, 1, 3, 'b');
    } else if (mood === 'angry') {
      // Furrowed brows
      setPx(7, 6, 'e'); setPx(8, 6, 'e'); setPx(9, 7, 'e');
      setPx(16, 6, 'e'); setPx(15, 6, 'e'); setPx(14, 7, 'e');
      // Grumpy mouth
      rect(10, 13, 4, 1, 'r');
      setPx(10, 14, 'r'); setPx(13, 14, 'r');
    } else if (mood === 'battery') {
      // Worried mouth
      rect(11, 12, 2, 2, 'r');
      // Yellow lightning bolt
      setPx(20, 2, 'g'); setPx(21, 2, 'g');
      setPx(19, 3, 'g'); setPx(20, 3, 'g');
      setPx(19, 4, 'g'); setPx(20, 4, 'g'); setPx(21, 4, 'g');
      setPx(20, 5, 'g');
      setPx(19, 6, 'g');
    } else {
      // Happy smile
      setPx(10, 12, 'r'); setPx(13, 12, 'r');
      rect(11, 13, 2, 1, 'r');
    }
  }

  let rects = '';
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 24; x++) {
      const color = pal[base[y][x]];
      if (color) {
        rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="${color}"/>`;
      }
    }
  }

  return `<svg viewBox="0 0 24 24" width="100%" height="100%" shape-rendering="crispEdges">${rects}</svg>`;
}

function renderKirbyInto(el, mood) {
  if (!el) return;
  const assets = state?.kirbyAssets || {};
  const url = assets[mood] || assets.idle;
  if (url) {
    el.innerHTML = `<img src="${url}" alt="Kirby" />`;
  } else {
    el.innerHTML = getKirbySvg(mood);
  }
}

function getCurrentKirbyMood() {
  if (!state) return 'idle';
  const { runtime, data } = state;
  if (runtime.procrastinationAlertApp) return 'angry';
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
  window.kirbyAPI.setWindowMode(next);

  viewCollapsed.classList.toggle('hidden', next !== 'collapsed');
  viewPill.classList.toggle('hidden', next !== 'pill');
  viewExpanded.classList.toggle('hidden', next !== 'expanded');
}

function syncBaseViewMode() {
  if (uiMode === 'expanded') return;
  setUiMode(shouldShowPill() ? 'pill' : 'collapsed');
}

function applyTheme() {
  if (!state) return;
  const { settings } = state.data;
  const activeMode = state.runtime.activeModeId
    ? state.data.modes.find((m) => m.id === state.runtime.activeModeId)
    : null;
  const accent = activeMode?.color || settings.pillColor || '#ff4ecd';
  document.documentElement.style.setProperty('--accent', accent);
  root.classList.remove('theme-neon', 'theme-glass', 'theme-solid');
  root.classList.add(`theme-${settings.pillTheme || 'neon'}`);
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
      ? '🍅 Pomodoro'
      : runtime.sleepTimerRemaining > 0
        ? '🌙 Dormir'
        : 'Kirby';

  const timerEl = document.getElementById('pill-timer');
  if (runtime.sleepTimerRemaining > 0) {
    timerEl.textContent = formatSeconds(runtime.sleepTimerRemaining);
  } else if (runtime.pomodoroRemaining > 0) {
    timerEl.textContent = formatSeconds(runtime.pomodoroRemaining);
  } else if (activeMode) {
    timerEl.textContent = formatSeconds(runtime.elapsedSeconds);
  } else {
    const nowClock = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    timerEl.textContent = nowClock;
  }

  const subEl = document.getElementById('pill-subtext');
  if (runtime.upcomingEvent) {
    subEl.textContent = `📅 ${runtime.upcomingEvent.title}`;
  } else if (runtime.nowPlaying) {
    subEl.textContent = `🎵 ${runtime.nowPlaying}`;
  } else {
    subEl.textContent = '';
  }

  const rewardEl = document.getElementById('pill-reward');
  if (activeMode && runtime.rewardAchieved && activeMode.rewardLabel) {
    rewardEl.textContent = `${activeMode.rewardEmoji || '🎉'} ${activeMode.rewardLabel}`;
    rewardEl.classList.remove('hidden');
  } else {
    rewardEl.classList.add('hidden');
  }

  const batEl = document.getElementById('pill-battery');
  if (runtime.battery?.hasBattery && !runtime.battery.charging && runtime.battery.percent <= (data.settings.batteryThreshold || 20)) {
    batEl.textContent = `🔋 ${runtime.battery.percent}%`;
    batEl.classList.remove('hidden');
  } else {
    batEl.classList.add('hidden');
  }

  const alertDot = document.getElementById('pill-alert-dot');
  const hasAlert = Boolean(runtime.procrastinationAlertApp || runtime.idleAlertApp);
  alertDot.classList.toggle('hidden', !hasAlert);

  // Header
  document.getElementById('header-status').textContent = activeMode
    ? `${activeMode.emoji} ${activeMode.name} · ${formatSeconds(runtime.elapsedSeconds)}`
    : 'En reposo';
  document.getElementById('btn-stop-mode').classList.toggle('hidden', !activeMode);

  // Sleep active bar
  const sleepBar = document.getElementById('sleep-active-bar');
  if (runtime.sleepTimerRemaining > 0) {
    sleepBar.classList.remove('hidden');
    document.getElementById('sleep-countdown-text').textContent = formatSeconds(runtime.sleepTimerRemaining);
  } else {
    sleepBar.classList.add('hidden');
  }

  // Pomodoro bar
  const pomoText = document.getElementById('pomo-status-text');
  const pomoStart = document.getElementById('btn-pomo-start');
  const pomoStop = document.getElementById('btn-pomo-stop');
  if (runtime.pomodoroRemaining > 0) {
    pomoText.textContent = `${formatSeconds(runtime.pomodoroRemaining)} restantes`;
    pomoStart.classList.add('hidden');
    pomoStop.classList.remove('hidden');
  } else {
    pomoText.textContent = `${document.getElementById('pomo-minutes').value || 25}:00 listo`;
    pomoStart.classList.remove('hidden');
    pomoStop.classList.add('hidden');
  }

  renderAlertBanner();
}

function showToastWithKirby(message, mood = 'idle') {
  const toast = document.getElementById('toast-banner');
  const textEl = document.getElementById('toast-banner-text');
  const slot = document.getElementById('kirby-toast-slot');
  if (!toast || !textEl) return;
  renderKirbyInto(slot, mood);
  textEl.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(window.__kirbyToastTimer);
  window.__kirbyToastTimer = setTimeout(() => {
    toast.classList.add('hidden');
  }, 5000);
}

function renderAlertBanner() {
  const banner = document.getElementById('alert-banner');
  const textEl = document.getElementById('alert-banner-text');
  const actionsEl = document.getElementById('alert-banner-actions');
  const alertSlot = document.getElementById('kirby-alert-slot');
  const { procrastinationAlertApp, idleAlertApp } = state.runtime;

  if (procrastinationAlertApp) {
    renderKirbyInto(alertSlot, 'angry');
    banner.classList.remove('hidden');
    textEl.textContent = `Te recuerdo que estás en modo activo (${procrastinationAlertApp.name}). ¿Seguro que quieres seguir procrastinando?`;
    actionsEl.innerHTML = '';
    const killBtn = document.createElement('button');
    killBtn.className = 'btn-small danger';
    killBtn.textContent = 'Cerrar';
    killBtn.onclick = () => window.kirbyAPI.killApp({ pid: procrastinationAlertApp.pid });

    const snoozeBtn = document.createElement('button');
    snoozeBtn.className = 'btn-small';
    snoozeBtn.textContent = 'Seguir igual';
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
    killBtn.className = 'btn-small danger';
    killBtn.textContent = 'Cerrar app';
    killBtn.onclick = () => window.kirbyAPI.killApp({ pid: idleAlertApp.pid });

    const ignoreBtn = document.createElement('button');
    ignoreBtn.className = 'btn-small';
    ignoreBtn.textContent = 'Ignorar';
    ignoreBtn.onclick = () => window.kirbyAPI.ignoreIdleApp(idleAlertApp.name);

    actionsEl.append(killBtn, ignoreBtn);
    return;
  }

  banner.classList.add('hidden');
}

function renderModes() {
  const grid = document.getElementById('modes-grid');
  grid.innerHTML = '';
  state.data.modes.forEach((mode) => {
    const card = document.createElement('div');
    card.className = `mode-card ${state.runtime.activeModeId === mode.id ? 'is-active' : ''}`;

    const left = document.createElement('div');
    left.className = 'mode-card-left';
    left.innerHTML = `
      <span class="mode-emoji">${mode.emoji || '✨'}</span>
      <div>
        <div class="mode-name">${mode.name}</div>
        <div class="mode-meta">${mode.rewardMinutes > 0 ? `Meta: ${mode.rewardMinutes}m ${mode.rewardEmoji || ''}` : 'Personalizable'}</div>
      </div>
    `;

    const editBtn = document.createElement('button');
    editBtn.className = 'btn-icon';
    editBtn.textContent = '✎';
    editBtn.title = 'Editar modo';
    editBtn.onclick = (e) => {
      e.stopPropagation();
      openModeEditor(mode);
    };

    card.onclick = () => handleModeClick(mode);
    card.append(left, editBtn);
    grid.appendChild(card);
  });
}

async function handleModeClick(mode) {
  if (mode.isSleepMode) {
    pendingSleepModeId = mode.id;
    document.getElementById('sleep-immediate-url').value = mode.sleepDefaultUrl || '';
    document.getElementById('sleep-minutes').value = mode.sleepDefaultMinutes ?? 45;
    document.getElementById('sleep-action').value = mode.sleepDefaultAction || 'shutdown';
    document.getElementById('sleep-prompt').classList.remove('hidden');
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
  document.getElementById('edit-mode-reward-min').value = mode?.rewardMinutes || 0;
  document.getElementById('edit-mode-reward-emoji').value = mode?.rewardEmoji || '';
  document.getElementById('edit-mode-reward-label').value = mode?.rewardLabel || '';
  document.getElementById('btn-delete-mode').classList.toggle('hidden', isNew);
  document.getElementById('mode-editor').classList.remove('hidden');
}

function renderClipboard() {
  const list = document.getElementById('clipboard-list');
  list.innerHTML = '';
  const items = state.data.clipboardVault || [];
  if (items.length === 0) {
    list.innerHTML = '<div class="muted">Tu caja fuerte está vacía. Guarda prompts, textos o webs aquí.</div>';
    return;
  }
  items.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'list-item';
    const isUrl = /^https?:\/\//i.test(item.text);
    row.innerHTML = `
      <div class="list-item-main">
        <div class="list-item-title">${item.label}</div>
        <div class="list-item-sub">${item.text}</div>
      </div>
    `;
    const actions = document.createElement('div');
    actions.className = 'list-item-actions';

    const copyBtn = document.createElement('button');
    copyBtn.className = 'btn-small';
    copyBtn.textContent = 'Copiar';
    copyBtn.onclick = () => {
      window.kirbyAPI.copyClipboardItem(item.text);
      copyBtn.textContent = '✓';
      setTimeout(() => (copyBtn.textContent = 'Copiar'), 900);
    };
    actions.appendChild(copyBtn);

    if (isUrl) {
      const openBtn = document.createElement('button');
      openBtn.className = 'btn-small';
      openBtn.textContent = 'Abrir';
      openBtn.onclick = () => window.kirbyAPI.openUrl(item.text);
      actions.appendChild(openBtn);
    }

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-small danger';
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

  if (all.length === 0) {
    list.innerHTML = '<div class="muted">Sin eventos próximos. Pega tu enlace .ics en Ajustes o añade uno arriba.</div>';
    return;
  }

  all.slice(0, 15).forEach((ev) => {
    const row = document.createElement('div');
    row.className = 'list-item';
    const d = new Date(ev.start);
    const when = d.toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    row.innerHTML = `
      <div class="list-item-main">
        <div class="list-item-title">${ev.source === 'google' ? '📅' : '📌'} ${ev.title}</div>
        <div class="list-item-sub">${when}</div>
      </div>
    `;
    const actions = document.createElement('div');
    actions.className = 'list-item-actions';

    if (ev.source === 'local') {
      const gcalBtn = document.createElement('button');
      gcalBtn.className = 'btn-small';
      gcalBtn.textContent = '→ Google';
      gcalBtn.onclick = () => window.kirbyAPI.openEventInGoogle(ev);

      const icsBtn = document.createElement('button');
      icsBtn.className = 'btn-small';
      icsBtn.textContent = '.ics';
      icsBtn.onclick = () => window.kirbyAPI.exportEventIcs(ev);

      const delBtn = document.createElement('button');
      delBtn.className = 'btn-small danger';
      delBtn.textContent = '✕';
      delBtn.onclick = () => window.kirbyAPI.deleteLocalEvent(ev.id);

      actions.append(gcalBtn, icsBtn, delBtn);
    }

    row.appendChild(actions);
    list.appendChild(row);
  });
}

function renderWatcher() {
  const list = document.getElementById('watcher-list');
  list.innerHTML = '';
  const procs = [...(state.runtime.processes || [])].sort((a, b) => b.ramMb - a.ramMb);
  if (procs.length === 0) {
    list.innerHTML = '<div class="muted">No hay ventanas detectadas ahora mismo.</div>';
    return;
  }
  procs.forEach((p) => {
    const row = document.createElement('div');
    row.className = 'list-item';
    row.innerHTML = `
      <div class="list-item-main">
        <div class="list-item-title">${p.name}</div>
        <div class="list-item-sub">${p.ramMb} MB RAM · ${p.title}</div>
      </div>
    `;
    const killBtn = document.createElement('button');
    killBtn.className = 'btn-small danger';
    killBtn.textContent = 'Cerrar';
    killBtn.onclick = () => window.kirbyAPI.killApp({ pid: p.pid });
    row.appendChild(killBtn);
    list.appendChild(row);
  });
}

async function refreshAudioTab() {
  document.getElementById('audio-now-playing').textContent = state?.runtime?.nowPlaying || 'Nada sonando en Spotify';
  const status = await window.kirbyAPI.getAudioStatus();
  if (!status) return;

  document.getElementById('master-vol-slider').value = status.masterVolume;
  document.getElementById('master-vol-val').textContent = `${status.masterVolume}%`;
  document.getElementById('btn-mic-mute').textContent = status.micMuted ? '🔇 Micro silenciado' : '🎙️ Micro activo';

  const devList = document.getElementById('audio-devices-list');
  devList.innerHTML = '';
  (status.devices || []).forEach((dev) => {
    const btn = document.createElement('button');
    btn.className = `device-pill ${dev.isDefault ? 'active' : ''}`;
    btn.textContent = dev.name;
    btn.onclick = async () => {
      await window.kirbyAPI.switchAudioDevice(dev.id);
      refreshAudioTab();
    };
    devList.appendChild(btn);
  });

  const sessList = document.getElementById('app-sessions-list');
  sessList.innerHTML = '';
  (status.appSessions || []).forEach((s) => {
    const row = document.createElement('div');
    row.className = 'app-vol-row';
    row.innerHTML = `
      <span class="list-item-title">${s.name}</span>
      <input type="range" min="0" max="100" value="${s.volume}" />
      <span class="muted">${s.volume}%</span>
    `;
    const slider = row.querySelector('input');
    const valSpan = row.querySelector('span.muted');
    slider.oninput = () => {
      valSpan.textContent = `${slider.value}%`;
    };
    slider.onchange = () => {
      window.kirbyAPI.setAppVolume(s.pid, Number(slider.value));
    };
    sessList.appendChild(row);
  });
}

function populateSettings() {
  const s = state.data.settings;
  document.getElementById('set-theme').value = s.pillTheme || 'neon';
  document.getElementById('set-color').value = s.pillColor || '#ff4ecd';
  document.getElementById('set-sound').checked = Boolean(s.soundEnabled);
  document.getElementById('set-idle-min').value = s.idleMinutes || 60;
  document.getElementById('set-battery').value = s.batteryThreshold || 20;
  document.getElementById('set-panic').value = s.panicShortcut || 'CommandOrControl+Shift+H';
  document.getElementById('set-ics-url').value = s.googleIcsUrl || '';
}

function renderShelfAndWebs() {
  const shelfList = document.getElementById('shelf-list');
  shelfList.innerHTML = '';
  const files = state.data.fileShelf || [];
  files.forEach((f) => {
    const row = document.createElement('div');
    row.className = 'list-item';
    row.innerHTML = `
      <div class="list-item-main">
        <div class="list-item-title">📄 ${f.name}</div>
        <div class="list-item-sub">${f.path}</div>
      </div>
    `;
    const actions = document.createElement('div');
    actions.className = 'list-item-actions';

    const openBtn = document.createElement('button');
    openBtn.className = 'btn-small';
    openBtn.textContent = 'Abrir';
    openBtn.onclick = () => window.kirbyAPI.openShelfFile(f.path);

    const revBtn = document.createElement('button');
    revBtn.className = 'btn-small';
    revBtn.textContent = 'Carpeta';
    revBtn.onclick = () => window.kirbyAPI.revealShelfFile(f.path);

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-small danger';
    delBtn.textContent = '✕';
    delBtn.onclick = () => window.kirbyAPI.removeShelfFile(f.id);

    actions.append(openBtn, revBtn, delBtn);
    row.appendChild(actions);
    shelfList.appendChild(row);
  });

  const websList = document.getElementById('webs-list');
  websList.innerHTML = '';
  (state.data.pinnedWebs || []).forEach((w) => {
    const row = document.createElement('div');
    row.className = 'list-item';
    row.innerHTML = `
      <div class="list-item-main">
        <div class="list-item-title">🌐 ${w.title}</div>
        <div class="list-item-sub">${w.url}</div>
      </div>
    `;
    const actions = document.createElement('div');
    actions.className = 'list-item-actions';

    const openBtn = document.createElement('button');
    openBtn.className = 'btn-small';
    openBtn.textContent = 'Abrir';
    openBtn.onclick = () => window.kirbyAPI.openUrl(w.url);

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-small danger';
    delBtn.textContent = '✕';
    delBtn.onclick = () => window.kirbyAPI.removePinnedWeb(w.id);

    actions.append(openBtn, delBtn);
    row.appendChild(actions);
    websList.appendChild(row);
  });
}

function renderNotesAndTodos() {
  const noteArea = document.getElementById('quick-note-area');
  if (document.activeElement !== noteArea) {
    noteArea.value = state.data.quickNote || '';
  }

  const list = document.getElementById('todos-list');
  list.innerHTML = '';
  (state.data.todos || []).forEach((t) => {
    const row = document.createElement('div');
    row.className = 'list-item';
    const left = document.createElement('label');
    left.className = `list-item-main ${t.done ? 'todo-done' : ''}`;
    left.style.display = 'flex';
    left.style.alignItems = 'center';
    left.style.gap = '8px';
    left.style.cursor = 'pointer';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = Boolean(t.done);
    cb.onchange = () => window.kirbyAPI.toggleTodo(t.id);

    const span = document.createElement('span');
    span.className = 'list-item-title';
    span.textContent = t.text;
    left.append(cb, span);

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-small danger';
    delBtn.textContent = '✕';
    delBtn.onclick = () => window.kirbyAPI.deleteTodo(t.id);

    row.append(left, delBtn);
    list.appendChild(row);
  });
}

async function refreshControlTab() {
  refreshAudioTab();
  const dockMode = state?.data?.settings?.dockMode || 'smart';
  document.getElementById('quick-dock-state').textContent = dockMode === 'fixed' ? 'Fixed Pill' : 'Smart (Kirby)';
  document.getElementById('btn-quick-dock').classList.toggle('is-on', dockMode === 'fixed');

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

function renderAll() {
  if (!state) return;
  applyTheme();
  syncBaseViewMode();
  renderTopViews();
  renderModes();
  renderShelfAndWebs();
  renderNotesAndTodos();
  renderClipboard();
  renderCalendar();
  renderWatcher();
}

// HOVER & COLLAPSE INTERACTIONS
root.addEventListener('mouseenter', () => {
  clearTimeout(leaveTimer);
  if (uiMode !== 'expanded') {
    hoverTimer = setTimeout(() => setUiMode('expanded'), 160);
  }
});

root.addEventListener('mouseleave', () => {
  clearTimeout(hoverTimer);
  if (uiMode === 'expanded') {
    leaveTimer = setTimeout(() => {
      setUiMode(shouldShowPill() ? 'pill' : 'collapsed');
    }, 350);
  }
});

viewCollapsed.addEventListener('click', () => setUiMode('expanded'));
viewPill.addEventListener('click', () => setUiMode('expanded'));
document.getElementById('btn-collapse').addEventListener('click', () => {
  setUiMode(shouldShowPill() ? 'pill' : 'collapsed');
});

// TABS
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    if (btn.dataset.tab === 'control') refreshControlTab();
    if (btn.dataset.tab === 'settings') populateSettings();
  });
});

// POMODORO
document.getElementById('btn-pomo-start').onclick = () => {
  const mins = Number(document.getElementById('pomo-minutes').value) || 25;
  if (state?.data?.settings?.soundEnabled) {
    window.playFiumChum(state.data.settings.soundVolume ?? 0.65);
  }
  window.kirbyAPI.startPomodoro(mins);
};
document.getElementById('btn-pomo-stop').onclick = () => window.kirbyAPI.stopPomodoro();

// BLOOM QUICK CONTROLS
document.getElementById('btn-quick-wifi').onclick = async () => {
  await window.kirbyAPI.toggleWifi();
  refreshControlTab();
};
document.getElementById('btn-quick-bt').onclick = () => window.kirbyAPI.openBluetoothSettings();
document.getElementById('btn-quick-dnd').onclick = async () => {
  const isCurrentlyOn = document.getElementById('btn-quick-dnd').classList.contains('is-on');
  await window.kirbyAPI.toggleDnd(!isCurrentlyOn);
  refreshControlTab();
};
document.getElementById('btn-quick-dock').onclick = async () => {
  const current = state?.data?.settings?.dockMode || 'smart';
  const next = current === 'smart' ? 'fixed' : 'smart';
  await window.kirbyAPI.saveSettings({ dockMode: next });
  refreshControlTab();
};

const brightSlider = document.getElementById('brightness-slider');
brightSlider.oninput = () => {
  document.getElementById('brightness-val').textContent = `${brightSlider.value}%`;
};
brightSlider.onchange = () => window.kirbyAPI.setBrightness(Number(brightSlider.value));

// FILE SHELF DRAG & DROP + PINNED WEBS
const dropZone = document.getElementById('drop-zone');
[root, dropZone].forEach((target) => {
  target.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
  });
  target.addEventListener('dragleave', () => {
    dropZone.classList.remove('drag-over');
  });
  target.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    const files = Array.from(e.dataTransfer.files || []).map((f) => ({ name: f.name, path: f.path }));
    if (files.length > 0) {
      await window.kirbyAPI.addShelfFiles(files);
      showToastWithKirby(`📁 ${files.length} archivo(s) guardado(s) en tu bandeja`, getCurrentKirbyMood());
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

// QUICK NOTES & TODOS
let noteTimer = null;
document.getElementById('quick-note-area').addEventListener('input', (e) => {
  document.getElementById('note-saved-badge').textContent = 'Guardando...';
  clearTimeout(noteTimer);
  noteTimer = setTimeout(async () => {
    await window.kirbyAPI.saveQuickNote(e.target.value);
    document.getElementById('note-saved-badge').textContent = '✓ Guardado';
  }, 400);
});

document.getElementById('btn-add-todo').onclick = async () => {
  const input = document.getElementById('todo-input');
  if (!input.value.trim()) return;
  await window.kirbyAPI.addTodo(input.value);
  input.value = '';
};

// HEADER ACTIONS
document.getElementById('btn-stop-mode').onclick = () => window.kirbyAPI.stopMode();
document.getElementById('btn-panic').onclick = () => window.kirbyAPI.panicMinimize();
document.getElementById('btn-cancel-sleep').onclick = () => window.kirbyAPI.cancelSleepTimer();

// SLEEP PROMPT
document.getElementById('sleep-action').onchange = (e) => {
  document.getElementById('sleep-action-url-wrap').classList.toggle('hidden', e.target.value !== 'open_url');
};
document.getElementById('btn-sleep-cancel-prompt').onclick = () => {
  document.getElementById('sleep-prompt').classList.add('hidden');
  pendingSleepModeId = null;
};
document.getElementById('btn-sleep-confirm').onclick = async () => {
  if (!pendingSleepModeId) return;
  if (state.data.settings.soundEnabled) {
    window.playFiumChum(state.data.settings.soundVolume ?? 0.65);
  }
  await window.kirbyAPI.activateMode(pendingSleepModeId, {
    immediateUrl: document.getElementById('sleep-immediate-url').value.trim(),
    minutes: Number(document.getElementById('sleep-minutes').value) || 0,
    action: document.getElementById('sleep-action').value,
    actionUrl: document.getElementById('sleep-action-url').value.trim()
  });
  document.getElementById('sleep-prompt').classList.add('hidden');
  pendingSleepModeId = null;
};

// MODE EDITOR
document.getElementById('btn-new-mode').onclick = () => openModeEditor(null);
document.getElementById('btn-cancel-mode').onclick = () => {
  document.getElementById('mode-editor').classList.add('hidden');
};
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
    rewardMinutes: Number(document.getElementById('edit-mode-reward-min').value) || 0,
    rewardEmoji: document.getElementById('edit-mode-reward-emoji').value.trim(),
    rewardLabel: document.getElementById('edit-mode-reward-label').value.trim()
  };

  const modes = [...state.data.modes];
  const idx = modes.findIndex((m) => m.id === id);
  if (idx >= 0) modes[idx] = { ...modes[idx], ...updated };
  else modes.push(updated);

  await window.kirbyAPI.saveModes(modes);
  document.getElementById('mode-editor').classList.add('hidden');
};

document.getElementById('btn-delete-mode').onclick = async () => {
  const id = document.getElementById('edit-mode-id').value;
  if (!id) return;
  const modes = state.data.modes.filter((m) => m.id !== id);
  await window.kirbyAPI.saveModes(modes);
  document.getElementById('mode-editor').classList.add('hidden');
};

// AUDIO CONTROLS
document.getElementById('btn-media-prev').onclick = () => window.kirbyAPI.sendMediaKey('prev');
document.getElementById('btn-media-play').onclick = () => window.kirbyAPI.sendMediaKey('playpause');
document.getElementById('btn-media-next').onclick = () => window.kirbyAPI.sendMediaKey('next');
document.getElementById('btn-refresh-audio').onclick = () => refreshAudioTab();

const masterSlider = document.getElementById('master-vol-slider');
masterSlider.oninput = () => {
  document.getElementById('master-vol-val').textContent = `${masterSlider.value}%`;
};
masterSlider.onchange = () => window.kirbyAPI.setMasterVolume(Number(masterSlider.value));
document.getElementById('btn-mic-mute').onclick = async () => {
  const res = await window.kirbyAPI.toggleMicMute();
  document.getElementById('btn-mic-mute').textContent = res.micMuted ? '🔇 Micro silenciado' : '🎙️ Micro activo';
};

// CLIPBOARD
document.getElementById('btn-capture-clip').onclick = () => window.kirbyAPI.captureClipboard();
document.getElementById('btn-add-clip').onclick = async () => {
  const text = document.getElementById('clip-text').value;
  const label = document.getElementById('clip-label').value;
  if (!text.trim()) return;
  await window.kirbyAPI.addClipboardItem(text, label);
  document.getElementById('clip-text').value = '';
  document.getElementById('clip-label').value = '';
};

// CALENDAR
document.getElementById('btn-refresh-cal').onclick = () => window.kirbyAPI.refreshCalendar();
document.getElementById('btn-add-cal').onclick = async () => {
  const title = document.getElementById('cal-title').value.trim();
  const startRaw = document.getElementById('cal-start').value;
  if (!title || !startRaw) return;
  const start = new Date(startRaw);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  await window.kirbyAPI.addLocalEvent({
    title,
    start: start.toISOString(),
    end: end.toISOString()
  });
  document.getElementById('cal-title').value = '';
};

// SETTINGS
document.getElementById('btn-open-kirby-folder').onclick = () => window.kirbyAPI.openKirbyFolder();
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
  const btn = document.getElementById('btn-save-settings');
  btn.textContent = '✓ Guardado';
  setTimeout(() => (btn.textContent = 'Guardar ajustes'), 1000);
};

// BOOTSTRAP & LIVE UPDATES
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
    if (state?.data?.settings?.soundEnabled) {
      window.playRewardChime(state.data.settings.soundVolume ?? 0.65);
    }
    showToastWithKirby(alert.title || '¡Meta conseguida!', getCurrentKirbyMood());
  }
});
