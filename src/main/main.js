const { app, BrowserWindow, ipcMain, screen, globalShortcut, clipboard, shell, dialog, Tray, Menu, nativeImage, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const store = require('./store');
const winBridge = process.platform === 'linux' ? require('./linux-bridge') : require('./win-bridge');
const calendar = require('./calendar');
const googleOAuth = require('./google-oauth');
const mobileRemote = require('./mobile-remote');
const weather = require('./weather');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let modeEditorWindow = null;
let statsWindow = null;
let taskWindow = null;
let detailWindow = null;
let pendingDetailItem = null;
let mobileWindow = null;
let settingsWindow = null;
let winLabWindow = null;
let bluetoothWindow = null;
let clipboardWindow = null;
let noteWindow = null;
let pendingNoteId = null;
let onboardingWindow = null;
let tourWindow = null;
let notificationsWindow = null;
let notifDetailWindow = null;
let pendingNotifDetail = null;
let tray = null;
let appData = null;
let currentWindowMode = 'collapsed'; // 'collapsed' | 'pill' | 'expanded'
let isHiddenByFullscreen = false;

const runtime = {
  activeModeId: null,
  modeStartedAt: null,
  elapsedSeconds: 0,
  rewardAchieved: false,
  sleepTimerRemaining: 0,
  sleepTimerTotal: 0,
  sleepTimerAction: null,
  sleepTimerUrl: '',
  pomodoroRemaining: 0,
  pomodoroTotal: 0,
  nowPlaying: null,
  isFullscreen: false,
  inCall: false,
  battery: { hasBattery: false, percent: 100, charging: true },
  processes: [],
  idleAlertApp: null,
  procrastinationAlertApp: null,
  procrastinationKeywordAlert: null,
  upcomingEvent: null,
  googleEvents: [],
  kirbyNotifications: [],
  windowsNotifications: [],
  quickAppIcons: {},
  weather: null,
  activeDownload: null,
  lowPowerActive: false,
  batteryHeavyApps: []
};

let watcherBusy = false;
let watcherTick = 0;
let winNotifsSeeded = false;
const seenWinNotifIds = new Set();
let downloadsSeeded = false;
const seenDownloadFiles = new Set();
let activeDownloadMap = new Map(); // tempFilename -> { cleanName, bytes, sizeMb, totalBytes, checkedAt }

function isOnBattery() {
  return Boolean(runtime.battery?.hasBattery && !runtime.battery?.charging);
}

function isLaptopProfile() {
  return appData?.settings?.deviceProfile === 'laptop';
}

function getHeavyBatteryApps(processes = []) {
  const skip = new Set([
    'explorer', 'electron', 'dwm', 'svchost', 'memory compression',
    'searchhost', 'startmenuexperiencehost', 'shellexperiencehost',
    'textinputhost', 'systemsettings', 'applicationframehost', 'csrss', 'winlogon'
  ]);
  return (processes || [])
    .filter((p) => p && p.name && !skip.has(p.name.toLowerCase()) && (p.ramMb >= 300 || p.cpu >= 8))
    .sort((a, b) => (b.ramMb || 0) - (a.ramMb || 0))
    .slice(0, 3);
}

function activateLaptopLowPower() {
  runtime.lowPowerActive = true;
  mobileRemote.stopMobileServer();
  winBridge.setPowerPlan('saver');
  winBridge.setScreenBrightness(35);
  winBridge.getWindowsTweaks().then((tw) => {
    if (tw && prevTransparencyBeforeBattery === null) prevTransparencyBeforeBattery = tw.transparency;
    winBridge.setWindowsTweaks({ transparency: false });
  }).catch(() => {});

  const heavy = getHeavyBatteryApps(runtime.processes);
  runtime.batteryHeavyApps = heavy;
  const heavyTxt = heavy.length
    ? `Consumo alto: ${heavy.map((a) => `${a.name} (${a.ramMb} MB)`).join(', ')}`
    : 'Sin apps pesadas en segundo plano';
  pushKirbyNotification('Modo Portátil Mínimo', `Sin cargador (${runtime.battery.percent}%) · Brillo 35% + Ahorro`, heavyTxt, 'battery');
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('alert:push', {
      type: 'notif',
      title: `🔋 Modo Mínimo (${runtime.battery.percent}%)`,
      body: heavyTxt,
      mood: 'battery'
    });
  }
}

function getLaptopPluggedPlan() {
  return appData?.settings?.laptopPluggedPlan === 'high' ? 'high' : 'balanced';
}

function deactivateLaptopLowPower() {
  const wasLow = runtime.lowPowerActive;
  runtime.lowPowerActive = false;
  runtime.batteryHeavyApps = [];
  if (!wasLow) return;
  const targetPlan = isLaptopProfile() ? getLaptopPluggedPlan() : 'balanced';
  winBridge.setPowerPlan(targetPlan);
  winBridge.setScreenBrightness(80);
  if (prevTransparencyBeforeBattery !== null) {
    const restore = prevTransparencyBeforeBattery;
    prevTransparencyBeforeBattery = null;
    winBridge.setWindowsTweaks({ transparency: restore });
  }
  ensureMobileServerStarted();
  const planLbl = targetPlan === 'high' ? 'Máximo rendimiento' : 'Equilibrado';
  pushKirbyNotification('Portátil Optimizado', `Cargador conectado (${runtime.battery.percent}%) · ${planLbl}`, '', 'chill');
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('alert:push', { type: 'reward', title: `⚡ Cargador conectado · ${planLbl}` });
  }
}

function applyLaptopPluggedPerformance() {
  if (prevLaptopPluggedPerf) return;
  prevLaptopPluggedPerf = true;
  const targetPlan = getLaptopPluggedPlan();
  winBridge.setPowerPlan(targetPlan);
  const heavy = getHeavyBatteryApps(runtime.processes);
  if (heavy.length) {
    const heavyTxt = `En 2º plano: ${heavy.map((a) => `${a.name} (${a.ramMb} MB)`).join(', ')}`;
    const planLbl = targetPlan === 'high' ? 'Máximo rendimiento activo' : 'Modo Equilibrado activo';
    pushKirbyNotification('Portátil Optimizado', planLbl, heavyTxt, 'chill');
  }
}

const lastSeenActive = new Map(); // processName.toLowerCase() -> timestamp
const ignoredIdleApps = new Set(); // temporary session snooze (resets when app returns to foreground)
const snoozedForbiddenApps = new Set();
const dismissedNotifIds = new Set();
const lastAlertNotifAt = new Map(); // sig -> timestamp (anti-spam cooldown)
const seenWinNotifApps = new Set(); // friendly app names seen from Windows toast DB
const appAliasMap = new Map(); // lowercased name/process -> Set of normalized aliases
let appAliasesLoaded = false;
let prevWinTweaksBeforeMode = null;
let prevTransparencyBeforeBattery = null;
let prevChargingState = null;
let prevLaptopPluggedPerf = false;
let prevAudioDeviceIds = null;
let lastClipSignature = '';

const KIRBY_DIR = path.join(__dirname, '..', '..', 'assets', 'kirby').replace('app.asar', 'app.asar.unpacked');
const SOUNDS_DIR = path.join(__dirname, '..', '..', 'assets', 'sounds').replace('app.asar', 'app.asar.unpacked');
const KIRBY_ICON_PATH = path.join(KIRBY_DIR, 'kirby-icon.png');

function getSoundAssets() {
  const names = ['mode-change', 'reward', 'alert'];
  const exts = ['.mp3', '.wav', '.ogg'];
  const result = {};
  for (const name of names) {
    for (const ext of exts) {
      const candidate = path.join(SOUNDS_DIR, `${name}${ext}`);
      if (fs.existsSync(candidate)) {
        result[name] = `file:///${candidate.replace(/\\/g, '/')}`;
        break;
      }
    }
  }
  return result;
}

function normalizeAppKey(val) {
  return String(val || '').trim().toLowerCase().replace(/\.exe$/i, '');
}

async function ensureAppAliases() {
  if (appAliasesLoaded) return;
  try {
    const apps = await winBridge.getInstalledApps();
    for (const a of (apps || [])) {
      const nKey = normalizeAppKey(a.name);
      const pKey = normalizeAppKey(a.process);
      if (nKey && pKey) {
        if (!appAliasMap.has(nKey)) appAliasMap.set(nKey, new Set());
        if (!appAliasMap.has(pKey)) appAliasMap.set(pKey, new Set());
        appAliasMap.get(nKey).add(pKey);
        appAliasMap.get(pKey).add(nKey);
      }
    }
    appAliasesLoaded = true;
  } catch {}
}

function getAppKeysWithAliases(val) {
  const base = normalizeAppKey(val);
  const out = new Set();
  if (!base) return out;
  out.add(base);
  const mapped = appAliasMap.get(base);
  if (mapped) {
    for (const alias of mapped) out.add(alias);
  }
  return out;
}

function matchesAppRule(target, list, rawAppId = '') {
  if (!Array.isArray(list) || list.length === 0) return false;
  const targetKeys = getAppKeysWithAliases(target);
  const rawLower = String(rawAppId || '').toLowerCase();
  for (const entry of list) {
    const entryKeys = getAppKeysWithAliases(entry);
    for (const ek of entryKeys) {
      if (targetKeys.has(ek)) return true;
      if (rawLower && ek.length >= 4 && rawLower.includes(ek)) return true;
    }
  }
  return false;
}

function evaluateIdleRule(procName, activeMode, settings) {
  const modePolicy = activeMode?.idleNotifyMode || 'inherit';
  const idleEnabledForContext = modePolicy === 'off'
    ? false
    : (modePolicy === 'on' ? true : Boolean(settings?.idleNotifyEnabled));

  if (!idleEnabledForContext) {
    return { notify: false, reason: modePolicy === 'off' ? 'mode_off' : 'global_off' };
  }
  if (activeMode && matchesAppRule(procName, activeMode.idleIgnoredApps)) {
    return { notify: false, reason: 'mode_ignored' };
  }
  if (activeMode && matchesAppRule(procName, activeMode.idleAllowedApps)) {
    return { notify: true, reason: 'mode_allowed' };
  }
  if (settings?.idleFilterMode === 'allowlist') {
    const allowed = matchesAppRule(procName, settings.idleAllowedApps);
    return { notify: allowed, reason: allowed ? 'global_allowed' : 'not_in_allowlist' };
  }
  const ignored = matchesAppRule(procName, settings?.idleIgnoredApps ?? settings?.whitelistedApps);
  return { notify: !ignored, reason: ignored ? 'global_ignored' : 'global_default' };
}

function pushKirbyNotification(appName, title, body = '', mood = 'idle', extra = {}) {
  const dedupKey = extra.sig || `${appName}:${title}:${body}`;
  const cooldownMs = extra.cooldownMs || 60000;
  if (extra.sig) {
    const lastTs = lastAlertNotifAt.get(dedupKey) || 0;
    if (Date.now() - lastTs < cooldownMs) return;
    lastAlertNotifAt.set(dedupKey, Date.now());
  } else {
    const recent = runtime.kirbyNotifications[0];
    if (recent && `${recent.app}:${recent.title}:${recent.body}` === dedupKey && Date.now() - recent.timestamp < cooldownMs) return;
  }
  runtime.kirbyNotifications.unshift({
    id: `k_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    app: appName,
    title,
    body,
    mood,
    ...extra,
    timestamp: Date.now(),
    source: 'kirby'
  });
  if (runtime.kirbyNotifications.length > 25) {
    runtime.kirbyNotifications.length = 25;
  }
}

function filterWindowsNotifications(rawList) {
  const settings = appData?.settings || {};
  if (settings.winNotifsEnabled === false) return [];
  const clearedAt = Number(settings.clearedNotifsAt) || 0;
  const muted = Array.isArray(settings.winNotifsMutedApps) ? settings.winNotifsMutedApps : [];
  for (const n of (rawList || [])) {
    if (n?.app) seenWinNotifApps.add(n.app);
  }
  return (rawList || []).filter((n) => (
    !dismissedNotifIds.has(n.id) &&
    (!n.timestamp || n.timestamp > clearedAt) &&
    !matchesAppRule(n.app || '', muted, n.appId || '')
  ));
}

function getKirbyAssets() {
  const moods = ['idle', 'study', 'sleep', 'angry', 'battery', 'gaming', 'code', 'chill'];
  const exts = ['.png', '.gif', '.webp', '.jpg', '.jpeg'];
  const result = {};

  for (const mood of moods) {
    for (const ext of exts) {
      const candidate = path.join(KIRBY_DIR, `kirby-${mood}${ext}`);
      if (fs.existsSync(candidate)) {
        result[mood] = `file:///${candidate.replace(/\\/g, '/')}`;
        break;
      }
    }
  }
  return result;
}

function getOverlayBounds() {
  const displays = screen.getAllDisplays();
  const idx = Number(appData?.settings?.displayIndex) || 0;
  const display = displays[idx] || screen.getPrimaryDisplay();
  const { x: areaX, y: areaY, width: screenW } = display.workArea;
  const w = 768;
  const h = 276;
  const x = Math.round(areaX + (screenW - w) / 2);
  return { x, y: areaY, width: w, height: h };
}

function applyWindowMode(mode) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  currentWindowMode = mode;
  if (mode === 'expanded') {
    mainWindow.setIgnoreMouseEvents(false);
    mainWindow.focus();
  }
}

function broadcastTimerTick() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('state:tick', {
    elapsedSeconds: runtime.elapsedSeconds,
    sleepTimerRemaining: runtime.sleepTimerRemaining,
    sleepTimerTotal: runtime.sleepTimerTotal,
    pomodoroRemaining: runtime.pomodoroRemaining,
    pomodoroTotal: runtime.pomodoroTotal,
    rewardAchieved: runtime.rewardAchieved
  });
}

function broadcastState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('state:update', {
    data: appData,
    runtime,
    kirbyAssets: getKirbyAssets(),
    soundAssets: getSoundAssets(),
    googleStatus: {
      hasCreds: googleOAuth.hasCredentials(),
      connected: googleOAuth.isConnected()
    }
  });
}

function applyAutoStart(enabled) {
  try {
    if (process.platform === 'linux') {
      const os = require('os');
      const autoDir = path.join(os.homedir(), '.config', 'autostart');
      const desktopFile = path.join(autoDir, 'kirby-island.desktop');
      if (enabled) {
        fs.mkdirSync(autoDir, { recursive: true });
        const execCmd = app.isPackaged ? process.execPath : `${process.execPath} ${app.getAppPath()}`;
        fs.writeFileSync(
          desktopFile,
          `[Desktop Entry]\nType=Application\nName=Kirby Island\nExec=${execCmd}\nX-GNOME-Autostart-enabled=true\n`,
          'utf-8'
        );
      } else if (fs.existsSync(desktopFile)) {
        fs.unlinkSync(desktopFile);
      }
      return;
    }
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      path: process.execPath,
      args: [app.getAppPath()]
    });
  } catch {}
}

function registerPanicShortcut() {
  globalShortcut.unregisterAll();
  const panic = appData.settings.panicShortcut || 'CommandOrControl+Shift+H';
  const toggle = appData.settings.toggleShortcut || 'CommandOrControl+Shift+Space';
  try {
    globalShortcut.register(panic, () => {
      winBridge.minimizeAllWindows();
    });
  } catch {}
  try {
    globalShortcut.register(toggle, () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('window:toggle-expand');
      }
    });
  } catch {}
}

async function runWatcherTick() {
  if (watcherBusy) return;
  watcherBusy = true;
  watcherTick += 1;
  try {
  const snap = await winBridge.getMonitorSnapshot();
  if (!snap) return;

  runtime.isFullscreen = Boolean(snap.isFullscreen);
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
    mainWindow.showInactive();
  }

  runtime.battery = snap.battery || runtime.battery;
  runtime.processes = snap.processes || [];

  // Laptop profile: High Performance when plugged, Minimal Offline Saver when unplugged (if enabled)
  if (isLaptopProfile()) {
    const unplugSaverOn = appData?.settings?.laptopAutoSaverOnUnplug !== false;
    if (runtime.battery?.hasBattery && !runtime.battery.charging && unplugSaverOn) {
      prevLaptopPluggedPerf = false;
      if (!runtime.lowPowerActive) {
        activateLaptopLowPower();
      } else {
        runtime.batteryHeavyApps = getHeavyBatteryApps(runtime.processes);
      }
    } else {
      if (runtime.lowPowerActive) deactivateLaptopLowPower();
      applyLaptopPluggedPerformance();
    }
    if (runtime.battery?.hasBattery) prevChargingState = runtime.battery.charging;
  } else {
    prevLaptopPluggedPerf = false;
    if (runtime.lowPowerActive) deactivateLaptopLowPower();
  }

  const now = Date.now();

  // Skip heavy background polling when Laptop Low-Power Offline Mode is active
  if (runtime.lowPowerActive) {
    runtime.nowPlaying = null;
    runtime.activeDownload = null;
    runtime.idleAlertApp = null;
    runtime.procrastinationAlertApp = null;
    runtime.procrastinationKeywordAlert = null;
    const allEvents = [...runtime.googleEvents, ...(appData.localEvents || [])];
    const alertWindowMs = (Number(appData.settings.calendarAlertMinutes) || 10) * 60 * 1000;
    runtime.upcomingEvent = allEvents.find((ev) => {
      const diff = new Date(ev.start).getTime() - now;
      return diff > -60000 && diff <= alertWindowMs;
    }) || null;
    broadcastState();
    return;
  }

  // Active call detection (Discord voice, Zoom, Teams, Meet)
  const callRegex = /discord.*voice|zoom meeting|microsoft teams|meet\.google|llamada/i;
  runtime.inCall = runtime.processes.some((p) => callRegex.test(p.title || ''));

  // Audio device connect/disconnect detection (throttled: every 4 ticks to save CPU/battery)
  if (watcherTick === 1 || watcherTick % 4 === 0) {
    try {
      const audioSt = await winBridge.getAudioStatus();
      if (audioSt && Array.isArray(audioSt.devices)) {
        const curIds = new Set(audioSt.devices.map((d) => d.id));
        if (prevAudioDeviceIds) {
          for (const d of audioSt.devices) {
            if (!prevAudioDeviceIds.has(d.id)) {
              pushKirbyNotification('Audio', `Conectado: ${d.name.split('(')[0].trim()}`, '', 'chill');
              if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('alert:push', { type: 'reward', title: `🎧 Conectado: ${d.name.split('(')[0].trim()}` });
              }
            }
          }
          for (const oldId of prevAudioDeviceIds) {
            if (!curIds.has(oldId)) {
              pushKirbyNotification('Audio', 'Dispositivo de audio desconectado', '', 'idle');
            }
          }
        }
        prevAudioDeviceIds = curIds;
      }
    } catch {}
  }

  const fgLower = normalizeAppKey(snap.foregroundName || '');
  if (fgLower) {
    lastSeenActive.set(fgLower, now);
    ignoredIdleApps.delete(fgLower);
    lastAlertNotifAt.delete(`idle:${fgLower}`);
  }

  // Track running windowed processes with opt-in global + per-mode idle rules
  const activeMode = runtime.activeModeId
    ? appData.modes.find((m) => m.id === runtime.activeModeId)
    : null;
  const idleThresholdMs = Math.max(1, Number(appData.settings.idleMinutes) || 60) * 60 * 1000;
  const minRamMb = Math.max(0, Number(appData.settings.idleMinRamMb ?? 40));
  let foundIdle = null;

  for (const proc of runtime.processes) {
    const key = normalizeAppKey(proc.name);
    if (!lastSeenActive.has(key)) {
      lastSeenActive.set(key, now);
    }
    if (ignoredIdleApps.has(key)) continue;
    const rule = evaluateIdleRule(proc.name, activeMode, appData.settings);
    if (!rule.notify) continue;
    const elapsed = now - lastSeenActive.get(key);
    if (elapsed >= idleThresholdMs && (proc.ramMb || 0) >= minRamMb) {
      foundIdle = { ...proc, idleMinutes: Math.floor(elapsed / 60000) };
      break;
    }
  }
  runtime.idleAlertApp = foundIdle;

  // Anti-procrastination check (apps + window titles like Instagram/TikTok)
  let foundForbidden = null;
  let foundKeyword = null;
  if (activeMode) {
    if (Array.isArray(activeMode.forbiddenApps) && activeMode.forbiddenApps.length > 0) {
      const forbiddenSet = new Set(activeMode.forbiddenApps.map((s) => s.toLowerCase()));
      for (const proc of runtime.processes) {
        const key = proc.name.toLowerCase();
        if (forbiddenSet.has(key) && !snoozedForbiddenApps.has(key)) {
          foundForbidden = proc;
          break;
        }
      }
    }
    if (Array.isArray(activeMode.forbiddenKeywords) && activeMode.forbiddenKeywords.length > 0) {
      const titlesToCheck = [
        snap.foregroundTitle || '',
        ...runtime.processes.map((p) => p.title || '')
      ].filter(Boolean);
      for (const kw of activeMode.forbiddenKeywords) {
        const kwLower = kw.toLowerCase();
        if (snoozedForbiddenApps.has(`kw:${kwLower}`)) continue;
        const matchedTitle = titlesToCheck.find((t) => t.toLowerCase().includes(kwLower));
        if (matchedTitle) {
          foundKeyword = { keyword: kw, title: matchedTitle };
          break;
        }
      }
    }
  }
  runtime.procrastinationAlertApp = foundForbidden;
  runtime.procrastinationKeywordAlert = foundKeyword;
  if (foundKeyword) {
    pushKirbyNotification('Kirby Estudio', '¡Tienes que estudiar!', `${foundKeyword.keyword} detectado`, 'angry', {
      sig: `kw:${foundKeyword.keyword.toLowerCase()}`,
      cooldownMs: 10 * 60 * 1000
    });
  } else if (foundForbidden) {
    pushKirbyNotification('Kirby Escudo', `${foundForbidden.name} abierto`, 'Modo activo en curso', 'angry', {
      sig: `app:${normalizeAppKey(foundForbidden.name)}`,
      cooldownMs: 10 * 60 * 1000
    });
  }
  if (foundIdle) {
    pushKirbyNotification(
      'Apps sin uso',
      `${foundIdle.name} sin uso`,
      `${foundIdle.idleMinutes} min · ${foundIdle.ramMb} MB RAM`,
      'idle',
      {
        sig: `idle:${normalizeAppKey(foundIdle.name)}`,
        cooldownMs: 30 * 60 * 1000
      }
    );
  }

  // Trigger alert sound + activity pill once when a new alert state appears
  const alertSig = foundKeyword
    ? `kw:${foundKeyword.keyword}`
    : foundForbidden
      ? `app:${foundForbidden.name}`
      : foundIdle
        ? `idle:${foundIdle.name}`
        : '';
  if (alertSig && alertSig !== runtime.__lastAlertSig && mainWindow && !mainWindow.isDestroyed()) {
    if (foundKeyword) {
      mainWindow.webContents.send('alert:push', {
        type: 'alert',
        kind: 'keyword',
        title: `¡Concentración! ${foundKeyword.keyword}`,
        body: 'Distracción detectada',
        mood: 'angry',
        sig: alertSig
      });
    } else if (foundForbidden) {
      mainWindow.webContents.send('alert:push', {
        type: 'alert',
        kind: 'forbidden',
        title: `${foundForbidden.name} abierto`,
        body: activeMode ? `Modo ${activeMode.name}` : 'Modo activo',
        mood: 'angry',
        sig: alertSig
      });
    } else if (foundIdle) {
      mainWindow.webContents.send('alert:push', {
        type: 'alert',
        kind: 'idle',
        title: `${foundIdle.name} sin uso`,
        body: `${foundIdle.idleMinutes}m · ${foundIdle.ramMb} MB`,
        app: foundIdle.name,
        pid: foundIdle.pid,
        idleMinutes: foundIdle.idleMinutes,
        ramMb: foundIdle.ramMb,
        mood: 'chill',
        sig: alertSig
      });
    }
  }
  runtime.__lastAlertSig = alertSig;

  // Refresh Windows Toast Notifications every 2 ticks (skip completely when disabled)
  if (appData.settings.winNotifsEnabled === false) {
    runtime.windowsNotifications = [];
  } else if (watcherTick === 1 || watcherTick % 2 === 0) {
    const rawWinNotifs = await winBridge.getWindowsNotifications();
    const filteredNotifs = filterWindowsNotifications(rawWinNotifs);
    if (!winNotifsSeeded) {
      for (const n of filteredNotifs) seenWinNotifIds.add(n.id);
      winNotifsSeeded = true;
    } else {
      const freshList = filteredNotifs.filter((n) => !seenWinNotifIds.has(n.id));
      for (const n of filteredNotifs) seenWinNotifIds.add(n.id);
      if (freshList.length > 0 && mainWindow && !mainWindow.isDestroyed()) {
        const fresh = freshList[0];
        const textJoin = `${fresh.app || ''} ${fresh.title || ''} ${fresh.body || ''}`.toLowerCase();
        const isBtIncoming = /bluetooth|emparejar|pair|solicitud de conexi|device to pair|add a device/.test(textJoin);
        const label = fresh.app ? `${fresh.app}: ${fresh.title}` : fresh.title;
        const extra = freshList.length > 1 ? ` (+${freshList.length - 1} más)` : '';
        mainWindow.webContents.send('alert:push', {
          type: isBtIncoming ? 'bt-incoming' : 'notif',
          title: `${label}${extra}`,
          body: fresh.body || '',
          mood: isBtIncoming ? 'chill' : 'auch'
        });
      }
    }
    runtime.windowsNotifications = filteredNotifs;
  }

  // Media now playing (skip polling when hidden in fullscreen & collapsed)
  if (!runtime.isFullscreen || currentWindowMode === 'expanded') {
    runtime.nowPlaying = await winBridge.getSpotifyNowPlaying();
  }

  // Upcoming calendar alert
  const allEvents = [...runtime.googleEvents, ...(appData.localEvents || [])];
  const alertWindowMs = (Number(appData.settings.calendarAlertMinutes) || 10) * 60 * 1000;
  runtime.upcomingEvent = allEvents.find((ev) => {
    const diff = new Date(ev.start).getTime() - now;
    return diff > -60000 && diff <= alertWindowMs;
  }) || null;

  broadcastState();
  } finally {
    watcherBusy = false;
  }
}

function startTimers() {
  setInterval(() => {
    let changed = false;

    if (runtime.activeModeId && runtime.modeStartedAt) {
      runtime.elapsedSeconds = Math.floor((Date.now() - runtime.modeStartedAt) / 1000);
      const mode = appData.modes.find((m) => m.id === runtime.activeModeId);
      if (mode && mode.rewardMinutes > 0 && !runtime.rewardAchieved) {
        if (runtime.elapsedSeconds >= mode.rewardMinutes * 60) {
          runtime.rewardAchieved = true;
          mainWindow.webContents.send('alert:push', {
            type: 'reward',
            title: `¡Meta conseguida! ${mode.rewardEmoji || '🎉'} ${mode.rewardLabel || ''}`
          });
        }
      }
      changed = true;
    }

    if (runtime.sleepTimerRemaining > 0) {
      runtime.sleepTimerRemaining -= 1;
      changed = true;
      if (runtime.sleepTimerRemaining === 0) {
        const action = runtime.sleepTimerAction;
        const url = runtime.sleepTimerUrl;
        runtime.sleepTimerTotal = 0;
        runtime.sleepTimerAction = null;
        runtime.sleepTimerUrl = '';
        winBridge.executeSleepAction(action, url);
      }
    }

    if (runtime.pomodoroRemaining > 0) {
      runtime.pomodoroRemaining -= 1;
      changed = true;
      if (runtime.pomodoroRemaining === 0) {
        mainWindow.webContents.send('alert:push', {
          type: 'reward',
          title: '🍅 ¡Pomodoro completado! Hora de un respiro.'
        });
      }
    }

    // Check Reminders / Alarms
    const nowTs = Date.now();
    if (Array.isArray(appData.reminders)) {
      for (const rem of appData.reminders) {
        if (!rem.fired && new Date(rem.triggerAt).getTime() <= nowTs) {
          rem.fired = true;
          changed = true;
          store.saveData(appData);
          pushKirbyNotification('⏰ Alarma', rem.title, 'Recordatorio activado', 'angry');
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('alert:push', { type: 'alarm', title: `⏰ ${rem.title}` });
          }
        }
      }
    }

    if (changed) {
      broadcastTimerTick();
    }
  }, 1000);

  // Smart Clipboard History Watcher (texts & images, zero-waste PNG check + battery-aware interval)
  function checkClipboardTick() {
    try {
      const formats = clipboard.availableFormats();
      const hasImage = formats.some((f) => f.startsWith('image/'));
      if (hasImage) {
        const img = clipboard.readImage();
        if (img && !img.isEmpty()) {
          const sz = img.getSize();
          const bmp = img.toBitmap();
          const mid = Math.floor(bmp.length / 2);
          const sig = `img:${sz.width}x${sz.height}:${bmp.length}:${bmp.subarray(0, 16).toString('hex')}:${bmp.subarray(mid, mid + 16).toString('hex')}`;
          if (sig !== lastClipSignature) {
            lastClipSignature = sig;
            const pngBuf = img.toPNG();
            const clipsDir = path.join(app.getPath('userData'), 'clips');
            fs.mkdirSync(clipsDir, { recursive: true });
            const imgPath = path.join(clipsDir, `clip_${Date.now()}.png`);
            fs.writeFileSync(imgPath, pngBuf);
            appData.clipboardVault.unshift({
              id: String(Date.now()),
              type: 'image',
              label: `Imagen (${sz.width}×${sz.height})`,
              text: '',
              imagePath: imgPath,
              pinned: false,
              createdAt: new Date().toISOString()
            });
            trimUnpinnedClipboard();
            store.saveData(appData);
            broadcastState();
          }
          return;
        }
      }

      const text = (clipboard.readText() || '').trim();
      if (text) {
        const sig = `txt:${text.slice(0, 80)}:${text.length}`;
        if (sig !== lastClipSignature) {
          lastClipSignature = sig;
          if (!appData.clipboardVault.some((c) => c.type !== 'image' && c.text === text)) {
            appData.clipboardVault.unshift({
              id: String(Date.now()),
              type: 'text',
              label: text.slice(0, 42),
              text,
              pinned: false,
              createdAt: new Date().toISOString()
            });
            trimUnpinnedClipboard();
            store.saveData(appData);
            broadcastState();
          }
        }
      }
    } catch {}
  }

  function scheduleNextClipboard() {
    setTimeout(() => {
      checkClipboardTick();
      scheduleNextClipboard();
    }, isOnBattery() ? 3000 : 1500);
  }
  scheduleNextClipboard();

  // Lightweight pure-Node Downloads Watcher (+ browser History total_bytes only while actively downloading)
  async function checkDownloadsTick() {
    if (runtime.lowPowerActive) return;
    try {
      const dlDir = app.getPath('downloads');
      if (!dlDir || !fs.existsSync(dlDir)) return;
      const entries = fs.readdirSync(dlDir);
      const tempRe = /\.(crdownload|part|opdownload)$/i;
      const ignoreRe = /^(desktop\.ini|\..*|\.tmp)$/i;
      const currentTemps = new Map();
      const nowMs = Date.now();

      for (const name of entries) {
        if (ignoreRe.test(name)) continue;
        if (tempRe.test(name)) {
          let bytes = 0;
          try { bytes = fs.statSync(path.join(dlDir, name)).size; } catch {}
          const sizeMb = Number((bytes / (1024 * 1024)).toFixed(1));
          const cleanName = name.replace(tempRe, '').replace(/^Unconfirmed \d+$/i, 'Archivo');
          currentTemps.set(name, { cleanName, bytes, sizeMb, totalBytes: 0, checkedAt: nowMs });
        }
      }

      if (!downloadsSeeded) {
        for (const name of entries) seenDownloadFiles.add(name);
        activeDownloadMap = currentTemps;
        downloadsSeeded = true;
        return;
      }

      let stateChanged = false;

      // Only query browser History DB while an active temp download exists (0 cost when idle)
      if (currentTemps.size > 0) {
        const browserDls = await winBridge.getBrowserDownloadsProgress();
        for (const [tmpName, info] of currentTemps.entries()) {
          const prev = activeDownloadMap.get(tmpName);
          if (prev?.totalBytes > 0) info.totalBytes = prev.totalBytes;
          const match = browserDls.find((d) =>
            (d.currentName && d.currentName.toLowerCase() === tmpName.toLowerCase()) ||
            (d.name && d.name.toLowerCase() === info.cleanName.toLowerCase())
          ) || browserDls[0];
          if (match) {
            if (match.totalBytes > 0) info.totalBytes = match.totalBytes;
            if (match.name && info.cleanName === 'Archivo') info.cleanName = match.name;
            if (match.receivedBytes > info.bytes) {
              info.bytes = match.receivedBytes;
              info.sizeMb = Number((info.bytes / (1024 * 1024)).toFixed(1));
            }
          }
        }
      }

      // Detect newly started active downloads
      for (const [tmpName, info] of currentTemps.entries()) {
        if (!activeDownloadMap.has(tmpName)) {
          stateChanged = true;
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('alert:push', {
              type: 'download-start',
              title: info.cleanName,
              sizeMb: info.sizeMb
            });
          }
        }
      }

      // Detect finished temp downloads (temp file disappeared)
      let completedName = null;
      for (const [tmpName, prevInfo] of activeDownloadMap.entries()) {
        if (!currentTemps.has(tmpName)) {
          completedName = prevInfo.cleanName;
          stateChanged = true;
        }
      }

      // Detect brand-new finished files that appeared fast (without catching a temp file)
      if (!completedName && currentTemps.size === 0) {
        for (const name of entries) {
          if (ignoreRe.test(name) || tempRe.test(name) || /\.tmp$/i.test(name)) continue;
          if (!seenDownloadFiles.has(name)) {
            completedName = name;
            stateChanged = true;
            break;
          }
        }
      }

      for (const name of entries) {
        if (!tempRe.test(name)) seenDownloadFiles.add(name);
      }

      // Update activeDownload runtime object (percent FIRST, then live speed)
      if (currentTemps.size > 0) {
        const [firstKey, first] = [...currentTemps.entries()][0];
        const prev = activeDownloadMap.get(firstKey);
        let speedMb = 0;
        if (prev && prev.checkedAt && first.checkedAt > prev.checkedAt && first.bytes >= prev.bytes) {
          const dtSec = (first.checkedAt - prev.checkedAt) / 1000;
          if (dtSec > 0.2) {
            speedMb = Number((((first.bytes - prev.bytes) / dtSec) / (1024 * 1024)).toFixed(1));
          }
        }
        const percent = first.totalBytes > 0
          ? Math.min(99, Math.max(0, Math.round((first.bytes / first.totalBytes) * 100)))
          : -1;
        if (
          !runtime.activeDownload ||
          runtime.activeDownload.name !== first.cleanName ||
          runtime.activeDownload.percent !== percent ||
          runtime.activeDownload.speedMb !== speedMb ||
          runtime.activeDownload.sizeMb !== first.sizeMb
        ) {
          runtime.activeDownload = {
            name: first.cleanName,
            percent,
            speedMb,
            sizeMb: first.sizeMb,
            count: currentTemps.size
          };
          stateChanged = true;
        }
      } else if (runtime.activeDownload) {
        runtime.activeDownload = null;
        stateChanged = true;
      }

      activeDownloadMap = currentTemps;

      if (completedName) {
        const candidatePath = path.join(dlDir, completedName);
        const filePath = fs.existsSync(candidatePath) ? candidatePath : dlDir;
        pushKirbyNotification('Descargas', 'Descarga completada', completedName, 'chill', { filePath });
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('alert:push', {
            type: 'download-done',
            title: completedName,
            filePath
          });
        }
      }

      if (stateChanged) broadcastState();
    } catch {}
  }

  function scheduleNextDownloads() {
    setTimeout(async () => {
      await checkDownloadsTick();
      scheduleNextDownloads();
    }, runtime.lowPowerActive ? 30000 : (isOnBattery() ? 5000 : 2500));
  }
  checkDownloadsTick();
  scheduleNextDownloads();

  function scheduleNextWatcher() {
    setTimeout(async () => {
      await runWatcherTick();
      scheduleNextWatcher();
    }, runtime.lowPowerActive ? 30000 : (isOnBattery() ? 15000 : 8000));
  }
  setTimeout(async () => {
    await runWatcherTick();
    scheduleNextWatcher();
  }, 1500);

  // Refresh Google Calendar every 5 minutes (skip when offline low-power)
  setInterval(async () => {
    if (runtime.lowPowerActive) return;
    await syncGoogleCalendarEvents();
    broadcastState();
  }, 5 * 60 * 1000);

  // Refresh local weather every 30 minutes (skip when offline low-power)
  setInterval(async () => {
    if (runtime.lowPowerActive) return;
    await syncWeather();
    broadcastState();
  }, 30 * 60 * 1000);
}

async function syncWeather() {
  const w = await weather.fetchCurrentWeather();
  if (w) runtime.weather = w;
}

async function syncGoogleCalendarEvents() {
  if (googleOAuth.isConnected()) {
    runtime.googleEvents = await googleOAuth.listCalendarEvents();
  } else if (appData.settings.googleIcsUrl) {
    runtime.googleEvents = await calendar.fetchIcsEvents(appData.settings.googleIcsUrl);
  }
}

function getAppIconPath() {
  if (fs.existsSync(KIRBY_ICON_PATH)) return KIRBY_ICON_PATH;
  const fallback = path.join(KIRBY_DIR, 'kirby-idle.gif');
  return fs.existsSync(fallback) ? fallback : undefined;
}

function createWindow() {
  const bounds = getOverlayBounds();
  mainWindow = new BrowserWindow({
    ...bounds,
    icon: getAppIconPath(),
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  const ensureInteractiveOverlay = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setBounds(getOverlayBounds());
    mainWindow.showInactive();
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    // Toggle ignore-mouse AFTER the HWND is visible so Electron 41 properly attaches the Windows forward hook at 150% DPI
    mainWindow.setIgnoreMouseEvents(false);
    setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (currentWindowMode !== 'expanded') {
        mainWindow.setIgnoreMouseEvents(true, { forward: true });
      }
      mainWindow.setAlwaysOnTop(true, 'screen-saver');
    }, 120);
  };

  mainWindow.once('ready-to-show', ensureInteractiveOverlay);
  mainWindow.webContents.once('did-finish-load', () => {
    setTimeout(ensureInteractiveOverlay, 250);
  });
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

function createTray() {
  if (tray) return;
  const iconPath = getAppIconPath();
  let icon = nativeImage.createEmpty();
  if (iconPath) {
    icon = nativeImage.createFromPath(iconPath).resize({ width: 32, height: 32 });
  }
  tray = new Tray(icon);
  tray.setToolTip('Kirby Island');
  const menu = Menu.buildFromTemplate([
    {
      label: 'Abrir / Recoger isla',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('window:toggle-expand');
        }
      }
    },
    {
      label: 'Reiniciar',
      click: () => {
        globalShortcut.unregisterAll();
        winBridge.shutdownDaemon();
        app.releaseSingleInstanceLock();
        app.relaunch({ args: [app.getAppPath()] });
        app.exit(0);
      }
    },
    { type: 'separator' },
    {
      label: 'Cerrar Kirby Island',
      click: () => app.quit()
    }
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:toggle-expand');
    }
  });
}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.showInactive();
    mainWindow.webContents.send('window:toggle-expand');
  }
});

function resolveUwpAppIconDataUrl(appIdOrName) {
  return new Promise((resolve) => {
    const { execFile } = require('child_process');
    const clean = String(appIdOrName || '').replace(/^shell:AppsFolder\\/i, '').split('!')[0].replace(/'/g, '');
    if (!clean) return resolve(null);
    const ps = `
      $p = Get-AppxPackage | Where-Object { $_.PackageFamilyName -eq '${clean}' -or $_.Name -like '*${clean}*' } | Select-Object -First 1
      if ($p -and $p.InstallLocation -and (Test-Path $p.InstallLocation)) {
        $f = Get-ChildItem -Path $p.InstallLocation -Recurse -Include '*Square44x44Logo*targetsize-48*.png','*AppList*targetsize-48*.png','*Square44x44Logo*.png','*AppList*.png','*Logo*.png' -ErrorAction SilentlyContinue |
             Where-Object { $_.Name -notmatch 'contrast|unplated_alt' } | Select-Object -First 1
        if ($f) { [Convert]::ToBase64String([IO.File]::ReadAllBytes($f.FullName)) }
      }
    `;
    execFile('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], { timeout: 4500, windowsHide: true }, (err, stdout) => {
      if (err || !stdout || !stdout.trim()) return resolve(null);
      resolve(`data:image/png;base64,${stdout.trim()}`);
    });
  });
}

async function refreshQuickAppIcons() {
  const apps = await winBridge.getInstalledApps();
  const icons = {};
  const sysFallbacks = {
    'administrador de tareas': 'C:\\Windows\\System32\\Taskmgr.exe',
    'task manager': 'C:\\Windows\\System32\\Taskmgr.exe',
    'spotify': path.join(process.env.APPDATA || '', 'Spotify', 'Spotify.exe')
  };
  for (const name of (appData.quickLaunchApps || [])) {
    const lower = name.toLowerCase();
    const match = apps.find((a) => a.name.toLowerCase() === lower || a.process.toLowerCase() === lower);
    let iconTarget = match?.exePath && match.exePath.toLowerCase().endsWith('.exe') ? match.exePath : null;
    if ((!iconTarget || !fs.existsSync(iconTarget)) && sysFallbacks[lower] && fs.existsSync(sysFallbacks[lower])) {
      iconTarget = sysFallbacks[lower];
    }
    if (!iconTarget && match?.target && match.target.toLowerCase().endsWith('.lnk') && fs.existsSync(match.target)) {
      iconTarget = match.target;
    }
    if (iconTarget && fs.existsSync(iconTarget)) {
      try {
        const img = await app.getFileIcon(iconTarget, { size: 'normal' });
        if (!img.isEmpty()) {
          icons[name] = img.toDataURL();
          continue;
        }
      } catch {}
    }
    if (process.platform === 'win32') {
      const uwpKey = match?.target && /^shell:AppsFolder\\/i.test(match.target) ? match.target : name;
      const dataUrl = await resolveUwpAppIconDataUrl(uwpKey);
      if (dataUrl) icons[name] = dataUrl;
    }
  }
  runtime.quickAppIcons = icons;
}

app.whenReady().then(() => {
  if (!gotLock) return;
  appData = store.loadData();
  for (const id of (appData.settings.dismissedWinNotifIds || [])) {
    dismissedNotifIds.add(id);
  }
  winBridge.warmDaemon();
  applyAutoStart(appData.settings.openAtLogin !== false);
  createWindow();
  createTray();
  registerPanicShortcut();
  startTimers();
  ensureMobileServerStarted();

  syncGoogleCalendarEvents().then(() => broadcastState());
  syncWeather().then(() => broadcastState());
  // Pre-warm installed apps cache, aliases & icons in background
  setTimeout(async () => {
    await ensureAppAliases();
    await refreshQuickAppIcons();
    broadcastState();
  }, 1500);

  // Auto-update from GitHub Releases when running as packaged .exe
  if (app.isPackaged) {
    setTimeout(() => {
      if (runtime.lowPowerActive) return;
      try {
        const { autoUpdater } = require('electron-updater');
        autoUpdater.autoDownload = true;
        autoUpdater.autoInstallOnAppQuit = true;
        autoUpdater.on('update-downloaded', (info) => {
          pushKirbyNotification(
            'Actualización lista',
            `Kirby v${info?.version || 'nueva'} lista`,
            'Se instalará al cerrar o reiniciar',
            'chill'
          );
          broadcastState();
        });
        autoUpdater.checkForUpdatesAndNotify().catch(() => {});
      } catch {}
    }, 8000);
  }

  // First-run onboarding wizard for new installs
  if (!appData.settings.onboardingCompleted) {
    setTimeout(() => openOnboardingPopup(), 1200);
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  winBridge.shutdownDaemon();
});

// IPC Handlers
ipcMain.handle('app:get-state', () => ({
  data: appData,
  runtime,
  kirbyAssets: getKirbyAssets(),
  soundAssets: getSoundAssets(),
  googleStatus: {
    hasCreds: googleOAuth.hasCredentials(),
    connected: googleOAuth.isConnected()
  },
  displays: screen.getAllDisplays().map((d, i) => ({
    index: i,
    label: `Monitor ${i + 1} (${d.size.width}×${d.size.height})`
  }))
}));

ipcMain.on('window:set-mode', (_e, mode) => {
  applyWindowMode(mode);
});

ipcMain.on('window:ignore-mouse', (_e, ignore) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (ignore) {
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  } else {
    mainWindow.setIgnoreMouseEvents(false);
  }
});

ipcMain.handle('settings:save', async (_e, newSettings) => {
  const prevIcs = appData.settings.googleIcsUrl;
  const prevDisplay = appData.settings.displayIndex;
  appData.settings = { ...appData.settings, ...newSettings };
  store.saveData(appData);
  applyAutoStart(appData.settings.openAtLogin !== false);
  registerPanicShortcut();
  if (appData.settings.displayIndex !== prevDisplay && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setBounds(getOverlayBounds());
  }
  if (isLaptopProfile() && isOnBattery() && appData?.settings?.laptopAutoSaverOnUnplug !== false && !runtime.lowPowerActive) {
    prevLaptopPluggedPerf = false;
    activateLaptopLowPower();
  } else if (isLaptopProfile() && !isOnBattery()) {
    if (runtime.lowPowerActive) deactivateLaptopLowPower();
    prevLaptopPluggedPerf = false;
    applyLaptopPluggedPerformance();
  } else if (!isLaptopProfile()) {
    prevLaptopPluggedPerf = false;
    if (runtime.lowPowerActive) deactivateLaptopLowPower();
  }
  if (appData.settings.googleIcsUrl && appData.settings.googleIcsUrl !== prevIcs) {
    runtime.googleEvents = await calendar.fetchIcsEvents(appData.settings.googleIcsUrl);
  }
  broadcastState();
  return appData.settings;
});

ipcMain.handle('settings:export-profile', async () => {
  const res = await dialog.showSaveDialog({
    title: 'Exportar perfil de Kirby Island',
    defaultPath: path.join(app.getPath('downloads'), `kirby-perfil-${new Date().toISOString().slice(0, 10)}.json`),
    filters: [{ name: 'Perfil Kirby JSON', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  const payload = {
    version: 3,
    exportedAt: new Date().toISOString(),
    settings: {
      ...appData.settings,
      pinnedFolderPath: '' // keep machine-specific folder path local
    },
    modes: appData.modes,
    quickLaunchApps: appData.quickLaunchApps,
    pinnedWebs: appData.pinnedWebs,
    notes: appData.notes,
    todos: appData.todos,
    localEvents: appData.localEvents
  };
  fs.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), 'utf-8');
  return { ok: true, path: res.filePath };
});

ipcMain.handle('settings:import-profile', async () => {
  const res = await dialog.showOpenDialog({
    title: 'Importar perfil de Kirby Island',
    filters: [{ name: 'Perfil Kirby JSON', extensions: ['json'] }],
    properties: ['openFile']
  });
  if (res.canceled || !res.filePaths?.[0]) return { ok: false, canceled: true };
  try {
    const raw = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf-8'));
    if (!raw || typeof raw !== 'object' || (!raw.settings && !raw.modes)) {
      return { ok: false, error: 'El archivo no parece un perfil válido de Kirby Island.' };
    }
    const merged = store.hydrateData({
      ...appData,
      ...raw,
      settings: {
        ...appData.settings,
        ...(raw.settings || {}),
        pinnedFolderPath: appData.settings.pinnedFolderPath || raw.settings?.pinnedFolderPath || ''
      },
      fileShelf: appData.fileShelf,
      mobileOutbox: appData.mobileOutbox,
      clipboardVault: appData.clipboardVault
    });
    appData = merged;
    store.saveData(appData);
    applyAutoStart(appData.settings.openAtLogin !== false);
    registerPanicShortcut();
    await refreshQuickAppIcons();
    broadcastState();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'Error leyendo el JSON' };
  }
});

ipcMain.handle('settings:open-popup', () => {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return true;
  }
  settingsWindow = new BrowserWindow({
    width: 640,
    height: 690,
    icon: getAppIconPath(),
    center: true,
    frame: false,
    resizable: true,
    autoHideMenuBar: true,
    backgroundColor: '#06070a',
    title: 'Ajustes · Kirby Island',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  settingsWindow.loadFile(path.join(__dirname, '..', 'renderer', 'settings-popup.html'));
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
  return true;
});

ipcMain.handle('winlab:open-popup', () => {
  if (winLabWindow && !winLabWindow.isDestroyed()) {
    winLabWindow.focus();
    return true;
  }
  winLabWindow = new BrowserWindow({
    width: 650,
    height: 700,
    icon: getAppIconPath(),
    center: true,
    frame: false,
    resizable: true,
    autoHideMenuBar: true,
    backgroundColor: '#06070a',
    title: 'Windows Lab · Kirby Island',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  winLabWindow.loadFile(path.join(__dirname, '..', 'renderer', 'winlab-popup.html'));
  winLabWindow.on('closed', () => {
    winLabWindow = null;
  });
  return true;
});

ipcMain.handle('winlab:get', () => winBridge.getWindowsTweaks());
ipcMain.handle('winlab:set', (_e, payload) => winBridge.setWindowsTweaks(payload));
ipcMain.handle('winlab:restart-explorer', () => winBridge.restartExplorer());

ipcMain.handle('bt:open-popup', () => {
  if (bluetoothWindow && !bluetoothWindow.isDestroyed()) {
    bluetoothWindow.focus();
    return true;
  }
  bluetoothWindow = new BrowserWindow({
    width: 560,
    height: 610,
    icon: getAppIconPath(),
    center: true,
    frame: false,
    resizable: true,
    autoHideMenuBar: true,
    backgroundColor: '#121318',
    title: 'Bluetooth · Kirby Island',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  bluetoothWindow.loadFile(path.join(__dirname, '..', 'renderer', 'bluetooth-popup.html'));
  bluetoothWindow.on('closed', () => {
    bluetoothWindow = null;
  });
  return true;
});

ipcMain.handle('bt:list-paired', () => winBridge.listPairedBluetooth());
ipcMain.handle('bt:connect', (_e, address) => winBridge.connectBluetoothDevice(address));
ipcMain.handle('bt:disconnect', (_e, address) => winBridge.disconnectBluetoothDevice(address));
ipcMain.handle('bt:scan-nearby', () => winBridge.scanNearbyBluetooth());
ipcMain.handle('bt:pair', (_e, deviceId) => winBridge.pairBluetoothDevice(deviceId));

ipcMain.handle('modes:save', (_e, newModes) => {
  appData.modes = newModes;
  store.saveData(appData);
  broadcastState();
  return appData.modes;
});

ipcMain.handle('modes:open-editor', (_e, modeId) => {
  if (modeEditorWindow && !modeEditorWindow.isDestroyed()) {
    modeEditorWindow.focus();
    modeEditorWindow.loadFile(path.join(__dirname, '..', 'renderer', 'mode-editor.html'), {
      query: modeId ? { id: modeId } : {}
    });
    return true;
  }
  modeEditorWindow = new BrowserWindow({
    width: 580,
    height: 720,
    icon: getAppIconPath(),
    center: true,
    frame: false,
    resizable: true,
    autoHideMenuBar: true,
    backgroundColor: '#06070a',
    title: 'Editar Modo · Kirby Island',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  modeEditorWindow.loadFile(path.join(__dirname, '..', 'renderer', 'mode-editor.html'), {
    query: modeId ? { id: modeId } : {}
  });
  modeEditorWindow.on('closed', () => {
    modeEditorWindow = null;
  });
  return true;
});

ipcMain.handle('mode:activate', async (_e, modeId, sleepOptions) => {
  const mode = appData.modes.find((m) => m.id === modeId);
  if (!mode) return false;

  snoozedForbiddenApps.clear();
  runtime.activeModeId = mode.id;
  runtime.modeStartedAt = Date.now();
  runtime.elapsedSeconds = 0;
  runtime.rewardAchieved = false;

  broadcastState();

  // Fire everything in parallel so switching modes feels instantaneous
  const tasks = [];
  if (Array.isArray(mode.openApps) && mode.openApps.length > 0) {
    tasks.push(winBridge.launchAppsBatch(mode.openApps));
  }
  if (Array.isArray(mode.urls)) {
    for (const url of mode.urls) {
      tasks.push(winBridge.openExternalTarget(url));
    }
  }
  if (mode.spotifyUri) {
    tasks.push(winBridge.openExternalTarget(mode.spotifyUri));
  }
  tasks.push(winBridge.setDoNotDisturb(Boolean(mode.doNotDisturb)));
  if (mode.powerPlan && mode.powerPlan !== 'keep') {
    tasks.push(winBridge.setPowerPlan(mode.powerPlan));
  }
  if (Array.isArray(mode.closeApps) && mode.closeApps.length > 0) {
    tasks.push(winBridge.killProcessesBatch(mode.closeApps.map((name) => ({ name }))));
  }

  // Optional per-mode Windows 11 visual overrides (transparency, animations, taskbar auto-hide)
  const winOverride = {};
  if (mode.winTransparency === 'on') winOverride.transparency = true;
  else if (mode.winTransparency === 'off') winOverride.transparency = false;
  if (mode.winAnimations === 'on') winOverride.animations = true;
  else if (mode.winAnimations === 'off') winOverride.animations = false;
  if (mode.winAutoHideBar === 'on') winOverride.taskbarAutoHide = true;
  else if (mode.winAutoHideBar === 'off') winOverride.taskbarAutoHide = false;

  if (Object.keys(winOverride).length > 0) {
    tasks.push((async () => {
      if (!prevWinTweaksBeforeMode) {
        const cur = await winBridge.getWindowsTweaks();
        if (cur) prevWinTweaksBeforeMode = cur;
      }
      await winBridge.setWindowsTweaks(winOverride);
    })());
  } else if (prevWinTweaksBeforeMode) {
    const restore = {
      transparency: prevWinTweaksBeforeMode.transparency,
      animations: prevWinTweaksBeforeMode.animations,
      taskbarAutoHide: prevWinTweaksBeforeMode.taskbarAutoHide
    };
    prevWinTweaksBeforeMode = null;
    tasks.push(winBridge.setWindowsTweaks(restore));
  }

  if (mode.isSleepMode && sleepOptions) {
    if (sleepOptions.immediateUrl) {
      tasks.push(winBridge.openExternalTarget(sleepOptions.immediateUrl));
    }
    if (sleepOptions.minutes > 0 && sleepOptions.action && sleepOptions.action !== 'none') {
      runtime.sleepTimerTotal = sleepOptions.minutes * 60;
      runtime.sleepTimerRemaining = sleepOptions.minutes * 60;
      runtime.sleepTimerAction = sleepOptions.action;
      runtime.sleepTimerUrl = sleepOptions.actionUrl || '';
      broadcastState();
    }
  }

  runtime.__lastAlertSig = '';
  Promise.allSettled(tasks);
  setTimeout(() => runWatcherTick(), 250);
  return true;
});

ipcMain.handle('mode:stop', async () => {
  runtime.activeModeId = null;
  runtime.modeStartedAt = null;
  runtime.elapsedSeconds = 0;
  runtime.rewardAchieved = false;
  runtime.procrastinationAlertApp = null;
  snoozedForbiddenApps.clear();
  runtime.__lastAlertSig = '';
  await winBridge.setDoNotDisturb(false);
  if (prevWinTweaksBeforeMode) {
    const restore = {
      transparency: prevWinTweaksBeforeMode.transparency,
      animations: prevWinTweaksBeforeMode.animations,
      taskbarAutoHide: prevWinTweaksBeforeMode.taskbarAutoHide
    };
    prevWinTweaksBeforeMode = null;
    winBridge.setWindowsTweaks(restore).catch(() => {});
  }
  broadcastState();
  setTimeout(() => runWatcherTick(), 200);
  return true;
});

ipcMain.handle('sleep:cancel', () => {
  runtime.sleepTimerRemaining = 0;
  runtime.sleepTimerTotal = 0;
  runtime.sleepTimerAction = null;
  runtime.sleepTimerUrl = '';
  broadcastState();
  return true;
});

ipcMain.handle('system:open-url', (_e, url) => winBridge.openExternalTarget(url));
ipcMain.handle('weather:refresh', async () => {
  await syncWeather();
  broadcastState();
  return runtime.weather;
});
ipcMain.handle('system:installed-apps', () => winBridge.getInstalledApps());
ipcMain.handle('system:panic', () => winBridge.minimizeAllWindows());
ipcMain.handle('app:relaunch', () => {
  globalShortcut.unregisterAll();
  winBridge.shutdownDaemon();
  app.releaseSingleInstanceLock();
  app.relaunch({ args: [app.getAppPath()] });
  app.exit(0);
});
ipcMain.handle('app:quit', () => {
  app.quit();
});

ipcMain.handle('watcher:kill-app', async (_e, target) => {
  await winBridge.killProcessByNameOrPid(target);
  runtime.idleAlertApp = null;
  runtime.procrastinationAlertApp = null;
  await runWatcherTick();
  return true;
});

ipcMain.handle('watcher:ignore-idle', (_e, name) => {
  if (name) ignoredIdleApps.add(normalizeAppKey(name));
  runtime.idleAlertApp = null;
  runtime.__lastAlertSig = '';
  broadcastState();
  return true;
});

ipcMain.handle('watcher:ignore-idle-scope', async (_e, payload) => {
  const name = String(payload?.name || '').trim();
  const scope = payload?.scope || 'session';
  const modeId = payload?.modeId || runtime.activeModeId;
  if (!name) return false;
  const key = normalizeAppKey(name);

  if (scope === 'global') {
    const ignored = new Set((appData.settings.idleIgnoredApps || []).map((s) => String(s)));
    if (![...ignored].some((x) => normalizeAppKey(x) === key)) {
      ignored.add(name);
    }
    appData.settings.idleIgnoredApps = [...ignored];
    appData.settings.whitelistedApps = [...ignored];
    appData.settings.idleAllowedApps = (appData.settings.idleAllowedApps || []).filter((x) => normalizeAppKey(x) !== key);
    store.saveData(appData);
    pushKirbyNotification('Apps sin uso', `${name} silenciada (global)`, 'Puedes cambiarlo en Ajustes → Notificaciones', 'chill');
  } else if (scope === 'mode' && modeId) {
    const mode = appData.modes.find((m) => m.id === modeId);
    if (mode) {
      if (!Array.isArray(mode.idleIgnoredApps)) mode.idleIgnoredApps = [];
      if (!Array.isArray(mode.idleAllowedApps)) mode.idleAllowedApps = [];
      if (!mode.idleIgnoredApps.some((x) => normalizeAppKey(x) === key)) {
        mode.idleIgnoredApps.push(name);
      }
      mode.idleAllowedApps = mode.idleAllowedApps.filter((x) => normalizeAppKey(x) !== key);
      store.saveData(appData);
      pushKirbyNotification('Apps sin uso', `${name} silenciada en ${mode.name}`, 'Solo mientras esté activo ese modo', 'chill');
    } else {
      ignoredIdleApps.add(key);
    }
  } else {
    ignoredIdleApps.add(key);
  }

  runtime.idleAlertApp = null;
  runtime.__lastAlertSig = '';
  lastAlertNotifAt.delete(`idle:${key}`);
  await runWatcherTick();
  broadcastState();
  return true;
});

ipcMain.handle('watcher:snooze-forbidden', (_e, name) => {
  if (name) snoozedForbiddenApps.add(name.toLowerCase());
  runtime.procrastinationAlertApp = null;
  runtime.procrastinationKeywordAlert = null;
  broadcastState();
  return true;
});

ipcMain.handle('audio:status', () => winBridge.getAudioStatus());
ipcMain.handle('audio:set-master', (_e, val) => winBridge.setMasterVolume(val));
ipcMain.handle('audio:toggle-mic', () => winBridge.toggleMicMute());
ipcMain.handle('audio:set-app', (_e, pid, val) => winBridge.setAppVolume(pid, val));
ipcMain.handle('audio:switch-device', (_e, id) => winBridge.switchAudioDevice(id));
ipcMain.handle('audio:media-key', (_e, key) => winBridge.sendMediaKey(key));

function trimUnpinnedClipboard() {
  const pinned = appData.clipboardVault.filter((c) => c.pinned);
  const unpinned = appData.clipboardVault.filter((c) => !c.pinned).slice(0, 35);
  appData.clipboardVault = [...pinned, ...unpinned];
}

ipcMain.handle('clipboard:capture', () => {
  const text = clipboard.readText();
  if (!text || !text.trim()) return appData.clipboardVault;
  appData.clipboardVault.unshift({
    id: String(Date.now()),
    type: 'text',
    label: text.trim().slice(0, 42),
    text: text.trim(),
    pinned: false,
    createdAt: new Date().toISOString()
  });
  trimUnpinnedClipboard();
  store.saveData(appData);
  broadcastState();
  return appData.clipboardVault;
});

ipcMain.handle('clipboard:add', (_e, text, label) => {
  if (!text || !text.trim()) return appData.clipboardVault;
  appData.clipboardVault.unshift({
    id: String(Date.now()),
    type: 'text',
    label: (label && label.trim()) || text.trim().slice(0, 42),
    text: text.trim(),
    pinned: false,
    createdAt: new Date().toISOString()
  });
  trimUnpinnedClipboard();
  store.saveData(appData);
  broadcastState();
  return appData.clipboardVault;
});

ipcMain.handle('clipboard:copy', (_e, item) => {
  if (typeof item === 'string') {
    clipboard.writeText(item);
    return true;
  }
  if (item?.type === 'image' && item.imagePath && fs.existsSync(item.imagePath)) {
    clipboard.writeImage(nativeImage.createFromPath(item.imagePath));
    return true;
  }
  clipboard.writeText(item?.text || '');
  return true;
});

ipcMain.handle('clipboard:pin', (_e, id) => {
  const item = appData.clipboardVault.find((i) => i.id === id);
  if (item) item.pinned = !item.pinned;
  appData.clipboardVault.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  store.saveData(appData);
  broadcastState();
  return appData.clipboardVault;
});

ipcMain.handle('clipboard:clear-unpinned', () => {
  appData.clipboardVault = appData.clipboardVault.filter((i) => i.pinned);
  store.saveData(appData);
  broadcastState();
  return appData.clipboardVault;
});

ipcMain.handle('clipboard:delete', (_e, id) => {
  appData.clipboardVault = appData.clipboardVault.filter((i) => i.id !== id);
  store.saveData(appData);
  broadcastState();
  return appData.clipboardVault;
});

ipcMain.handle('clipboard:reorder', (_e, orderedIds) => {
  if (!Array.isArray(orderedIds) || !orderedIds.length) return appData.clipboardVault;
  const byId = new Map(appData.clipboardVault.map((i) => [i.id, i]));
  const reordered = [];
  const used = new Set();
  for (const id of orderedIds) {
    const it = byId.get(id);
    if (it && !used.has(id)) {
      reordered.push(it);
      used.add(id);
    }
  }
  for (const it of appData.clipboardVault) {
    if (!used.has(it.id)) reordered.push(it);
  }
  appData.clipboardVault = reordered;
  store.saveData(appData);
  broadcastState();
  return appData.clipboardVault;
});

ipcMain.handle('reminders:add', (_e, rem) => {
  if (!rem?.title || !rem?.triggerAt) return appData.reminders;
  appData.reminders.push({
    id: String(Date.now()),
    title: rem.title.trim(),
    triggerAt: rem.triggerAt,
    fired: false
  });
  appData.reminders.sort((a, b) => new Date(a.triggerAt) - new Date(b.triggerAt));
  store.saveData(appData);
  broadcastState();
  return appData.reminders;
});

ipcMain.handle('reminders:delete', (_e, id) => {
  appData.reminders = appData.reminders.filter((r) => r.id !== id);
  store.saveData(appData);
  broadcastState();
  return appData.reminders;
});

ipcMain.handle('stats:get', () => winBridge.getSystemStats());

ipcMain.handle('stats:open-popup', () => {
  if (statsWindow && !statsWindow.isDestroyed()) {
    statsWindow.focus();
    return true;
  }
  statsWindow = new BrowserWindow({
    width: 470,
    height: 440,
    icon: getAppIconPath(),
    center: true,
    frame: false,
    resizable: false,
    autoHideMenuBar: true,
    backgroundColor: '#06070a',
    title: 'Estadísticas del PC · Kirby Island',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  statsWindow.loadFile(path.join(__dirname, '..', 'renderer', 'stats-popup.html'));
  statsWindow.on('closed', () => { statsWindow = null; });
  return true;
});

ipcMain.handle('tasks:open-popup', () => {
  if (taskWindow && !taskWindow.isDestroyed()) {
    taskWindow.focus();
    return true;
  }
  taskWindow = new BrowserWindow({
    width: 460,
    height: 410,
    icon: getAppIconPath(),
    center: true,
    frame: false,
    resizable: false,
    autoHideMenuBar: true,
    backgroundColor: '#06070a',
    title: 'Añadir · Kirby Island',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  taskWindow.loadFile(path.join(__dirname, '..', 'renderer', 'task-popup.html'));
  taskWindow.on('closed', () => { taskWindow = null; });
  return true;
});

ipcMain.handle('detail:open-popup', (_e, payload) => {
  pendingDetailItem = payload;
  if (detailWindow && !detailWindow.isDestroyed()) {
    detailWindow.webContents.send('detail:update', payload);
    detailWindow.focus();
    return true;
  }
  detailWindow = new BrowserWindow({
    width: 480,
    height: 450,
    icon: getAppIconPath(),
    center: true,
    frame: false,
    resizable: true,
    autoHideMenuBar: true,
    backgroundColor: '#121318',
    title: 'Detalle · Kirby Island',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  detailWindow.loadFile(path.join(__dirname, '..', 'renderer', 'detail-popup.html'));
  detailWindow.on('closed', () => { detailWindow = null; });
  return true;
});

ipcMain.handle('detail:get-item', () => pendingDetailItem);

ipcMain.handle('clipboard:open-popup', () => {
  if (clipboardWindow && !clipboardWindow.isDestroyed()) {
    clipboardWindow.focus();
    return true;
  }
  clipboardWindow = new BrowserWindow({
    width: 500,
    height: 540,
    icon: getAppIconPath(),
    center: true,
    frame: false,
    resizable: true,
    autoHideMenuBar: true,
    backgroundColor: '#06070a',
    title: 'Historial Portapapeles · Kirby Island',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  clipboardWindow.loadFile(path.join(__dirname, '..', 'renderer', 'clipboard-popup.html'));
  clipboardWindow.on('closed', () => { clipboardWindow = null; });
  return true;
});

ipcMain.handle('notes:open-popup', (_e, noteId = null) => {
  pendingNoteId = noteId;
  if (noteWindow && !noteWindow.isDestroyed()) {
    noteWindow.webContents.send('notes:load-id', noteId);
    noteWindow.focus();
    return true;
  }
  noteWindow = new BrowserWindow({
    width: 500,
    height: 530,
    icon: getAppIconPath(),
    center: true,
    frame: false,
    resizable: true,
    autoHideMenuBar: true,
    backgroundColor: '#06070a',
    title: 'Nota Rápida · Kirby Island',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  noteWindow.loadFile(path.join(__dirname, '..', 'renderer', 'note-popup.html'));
  noteWindow.on('closed', () => { noteWindow = null; });
  return true;
});

ipcMain.handle('notes:get-pending-id', () => pendingNoteId);

ipcMain.handle('notes:save-item', (_e, note) => {
  if (!note) return null;
  const idx = appData.notes.findIndex((n) => n.id === note.id);
  const item = {
    id: note.id || `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: String(note.title || '').trim() || 'Sin título',
    body: String(note.body || ''),
    eventRef: note.eventRef || null,
    updatedAt: Date.now()
  };
  if (idx >= 0) appData.notes[idx] = item;
  else appData.notes.unshift(item);
  store.saveData(appData);
  broadcastState();
  return item;
});

ipcMain.handle('notes:delete-item', (_e, id) => {
  appData.notes = appData.notes.filter((n) => n.id !== id);
  store.saveData(appData);
  broadcastState();
  return appData.notes;
});

function formatNoteTxt(note) {
  const title = String(note?.title || 'Sin título').trim() || 'Sin título';
  const body = String(note?.body || '');
  let header = `${title}\r\n${'='.repeat(Math.min(48, title.length))}\r\n`;
  if (note?.eventRef?.title) {
    const d = note.eventRef.start ? new Date(note.eventRef.start).toLocaleString('es-ES') : '';
    header += `Evento: ${note.eventRef.title}${d ? ` (${d})` : ''}\r\n`;
  }
  return `${header}\r\n${body}\r\n`;
}

function sanitizeTxtFilename(title) {
  const clean = String(title || 'nota_kirby').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().slice(0, 60);
  return `${clean || 'nota_kirby'}.txt`;
}

ipcMain.handle('notes:export-txt', async (_e, note) => {
  const fileName = sanitizeTxtFilename(note?.title);
  const res = await dialog.showSaveDialog({
    title: 'Guardar nota como .txt',
    defaultPath: path.join(app.getPath('downloads'), fileName),
    filters: [{ name: 'Archivo de texto', extensions: ['txt'] }]
  });
  if (res.canceled || !res.filePath) return false;
  fs.writeFileSync(res.filePath, formatNoteTxt(note), 'utf-8');
  return true;
});

ipcMain.handle('notes:send-to-mobile', (_e, note) => {
  const outboxDir = path.join(app.getPath('userData'), 'mobile-outbox');
  fs.mkdirSync(outboxDir, { recursive: true });
  const base = sanitizeTxtFilename(note?.title);
  let dest = path.join(outboxDir, base);
  if (fs.existsSync(dest)) {
    const stem = path.basename(base, '.txt');
    dest = path.join(outboxDir, `${stem}_${Date.now()}.txt`);
  }
  fs.writeFileSync(dest, formatNoteTxt(note), 'utf-8');
  appData.mobileOutbox.unshift({
    id: `mob_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: path.basename(dest),
    path: dest,
    sentAt: Date.now()
  });
  store.saveData(appData);
  broadcastState();
  pushKirbyNotification('📱 Nota enviada al móvil', path.basename(dest), 'Disponible en Control Kirby', 'chill');
  return true;
});

ipcMain.handle('notes:jump-to-date', (_e, isoDate) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('ui:jump-date', isoDate);
    mainWindow.show();
    mainWindow.focus();
  }
  return true;
});

function openOnboardingPopup() {
  if (onboardingWindow && !onboardingWindow.isDestroyed()) {
    onboardingWindow.focus();
    return true;
  }
  onboardingWindow = new BrowserWindow({
    width: 630,
    height: 575,
    icon: getAppIconPath(),
    center: true,
    frame: false,
    resizable: false,
    autoHideMenuBar: true,
    backgroundColor: '#121318',
    title: 'Bienvenido · Kirby Island',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  onboardingWindow.loadFile(path.join(__dirname, '..', 'renderer', 'onboarding-popup.html'));
  onboardingWindow.on('closed', () => { onboardingWindow = null; });
  return true;
}

ipcMain.handle('onboarding:open-popup', () => openOnboardingPopup());

ipcMain.handle('onboarding:start-tour', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    applyWindowMode('expanded');
    mainWindow.setIgnoreMouseEvents(false);
    mainWindow.show();
  }
  if (tourWindow && !tourWindow.isDestroyed()) {
    tourWindow.focus();
    return true;
  }
  const displays = screen.getAllDisplays();
  const idx = Number(appData?.settings?.displayIndex) || 0;
  const display = displays[idx] || screen.getPrimaryDisplay();
  const { x: areaX, y: areaY, width: screenW } = display.workArea;
  const w = 720;
  const h = 114;
  tourWindow = new BrowserWindow({
    width: w,
    height: h,
    x: Math.round(areaX + (screenW - w) / 2),
    y: areaY + 236,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  tourWindow.setAlwaysOnTop(true, 'screen-saver');
  tourWindow.loadFile(path.join(__dirname, '..', 'renderer', 'tour-popup.html'));
  tourWindow.on('closed', () => { tourWindow = null; });
  return true;
});

ipcMain.handle('tour:go-step', (_e, stepInfo) => {
  if (modeEditorWindow && !modeEditorWindow.isDestroyed()) modeEditorWindow.close();
  if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close();

  const displays = screen.getAllDisplays();
  const idx = Number(appData?.settings?.displayIndex) || 0;
  const display = displays[idx] || screen.getPrimaryDisplay();
  const { x: areaX, y: areaY, width: screenW } = display.workArea;

  if (stepInfo?.openPopup) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      applyWindowMode('collapsed');
      mainWindow.webContents.send('ui:tour-subview', {
        active: true,
        subview: stepInfo.subview || 'today',
        title: stepInfo.title || 'Today'
      });
    }
    if (tourWindow && !tourWindow.isDestroyed()) {
      tourWindow.setPosition(Math.round(areaX + (screenW - 720) / 2), areaY + 10);
    }
    if (stepInfo.openPopup === 'mode-editor') {
      const firstId = appData?.modes?.[0]?.id || 'study';
      pendingEditModeId = firstId;
      modeEditorWindow = new BrowserWindow({
        width: 560,
        height: 600,
        x: Math.round(areaX + (screenW - 560) / 2),
        y: areaY + 132,
        icon: getAppIconPath(),
        resizable: true,
        autoHideMenuBar: true,
        backgroundColor: '#09090b',
        title: 'Editar Modo · Kirby Island',
        webPreferences: {
          preload: path.join(__dirname, 'preload.js'),
          contextIsolation: true,
          nodeIntegration: false
        }
      });
      modeEditorWindow.loadFile(path.join(__dirname, '..', 'renderer', 'mode-editor.html'));
      modeEditorWindow.on('closed', () => { modeEditorWindow = null; });
    } else if (stepInfo.openPopup === 'settings') {
      settingsWindow = new BrowserWindow({
        width: 620,
        height: 660,
        x: Math.round(areaX + (screenW - 620) / 2),
        y: areaY + 132,
        icon: getAppIconPath(),
        resizable: true,
        autoHideMenuBar: true,
        backgroundColor: '#09090b',
        title: 'Ajustes · Kirby Island',
        webPreferences: {
          preload: path.join(__dirname, 'preload.js'),
          contextIsolation: true,
          nodeIntegration: false
        }
      });
      settingsWindow.loadFile(path.join(__dirname, '..', 'renderer', 'settings-popup.html'));
      settingsWindow.on('closed', () => { settingsWindow = null; });
    }
    if (tourWindow && !tourWindow.isDestroyed()) tourWindow.focus();
  } else {
    if (tourWindow && !tourWindow.isDestroyed()) {
      tourWindow.setPosition(Math.round(areaX + (screenW - 720) / 2), areaY + 236);
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      applyWindowMode('expanded');
      mainWindow.setIgnoreMouseEvents(false);
      mainWindow.webContents.send('ui:tour-subview', {
        active: true,
        subview: stepInfo?.subview || 'today',
        title: stepInfo?.title || 'Today'
      });
    }
  }
  return true;
});

ipcMain.handle('tour:end', () => {
  if (modeEditorWindow && !modeEditorWindow.isDestroyed()) modeEditorWindow.close();
  if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('ui:tour-subview', { active: false, subview: 'today', title: 'Today' });
  }
  return true;
});

function openMobilePopupWindow() {
  ensureMobileServerStarted();
  if (mobileWindow && !mobileWindow.isDestroyed()) {
    mobileWindow.focus();
    return true;
  }
  mobileWindow = new BrowserWindow({
    width: 420,
    height: 455,
    icon: getAppIconPath(),
    center: true,
    frame: false,
    resizable: false,
    autoHideMenuBar: true,
    backgroundColor: '#121318',
    title: 'Móvil & QR · Kirby Island',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  mobileWindow.loadFile(path.join(__dirname, '..', 'renderer', 'mobile-popup.html'));
  mobileWindow.on('closed', () => { mobileWindow = null; });
  return true;
}

ipcMain.handle('mobile:send-file-to-phone', async (_e, filePath) => {
  let paths = [];
  if (filePath && fs.existsSync(filePath)) {
    paths = [filePath];
  } else {
    const res = await dialog.showOpenDialog({
      title: 'Enviar archivo al móvil',
      properties: ['openFile', 'multiSelections']
    });
    if (res.canceled || !res.filePaths.length) return false;
    paths = res.filePaths;
  }

  const outboxDir = path.join(app.getPath('userData'), 'mobile-outbox');
  fs.mkdirSync(outboxDir, { recursive: true });
  const addedNames = [];
  for (const src of paths) {
    if (!fs.existsSync(src)) continue;
    const base = path.basename(src);
    let dest = path.join(outboxDir, base);
    if (fs.existsSync(dest)) {
      const ext = path.extname(base);
      const stem = path.basename(base, ext);
      dest = path.join(outboxDir, `${stem}_${Date.now()}${ext}`);
    }
    fs.copyFileSync(src, dest);
    appData.mobileOutbox.unshift({
      id: `mob_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: base,
      path: dest,
      sentAt: Date.now()
    });
    addedNames.push(base);
  }
  if (addedNames.length > 0) {
    store.saveData(appData);
    broadcastState();
    pushKirbyNotification('📱 Enviado al móvil', addedNames.join(', '), 'Disponible en Kirby Mobile', 'auch');
  }
  return addedNames.length > 0;
});

function ensureMobileServerStarted() {
  return mobileRemote.startMobileServer({
    getState: async () => {
      const audio = await winBridge.getAudioStatus();
      const displays = screen.getAllDisplays();
      return {
        modes: appData.modes.map((m) => ({ id: m.id, name: m.name, emoji: m.emoji })),
        activeModeId: runtime.activeModeId,
        masterVolume: audio?.masterVolume ?? 50,
        micMuted: Boolean(audio?.micMuted),
        audioApps: audio?.apps || [],
        audioDevices: audio?.devices || [],
        activeAudioDeviceId: audio?.activeDeviceId || '',
        quickApps: appData.quickApps || [],
        monitors: displays.map((d, i) => ({ index: i, label: `Pantalla ${i + 1} (${d.size.width}x${d.size.height})` })),
        mobileOutbox: appData.mobileOutbox || [],
        fileShelf: appData.fileShelf || []
      };
    },
    getWindows: () => winBridge.getOpenWindowsList(),
    getApps: () => winBridge.getInstalledApps(),
    captureScreen: async (monitorIndex = 0) => {
      try {
        const displays = screen.getAllDisplays();
        const targetDisplay = displays[monitorIndex] || displays[0];
        const sources = await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: 960, height: 540 }
        });
        if (!sources.length) return null;
        const match = targetDisplay
          ? sources.find((s) => s.display_id === String(targetDisplay.id))
          : null;
        const chosen = match || sources[monitorIndex] || sources[0];
        return chosen.thumbnail.toJPEG(72);
      } catch {
        return null;
      }
    },
    getShelfFile: (id) => (appData.mobileOutbox || []).find((f) => f.id === id) || (appData.fileShelf || []).find((f) => f.id === id),
    deleteOutboxFile: (id) => {
      const target = (appData.mobileOutbox || []).find((f) => f.id === id);
      appData.mobileOutbox = (appData.mobileOutbox || []).filter((f) => f.id !== id);
      if (target?.path && fs.existsSync(target.path)) {
        try { fs.unlinkSync(target.path); } catch {}
      }
      store.saveData(appData);
      broadcastState();
    },
    saveUploadedFile: (name, buf) => {
      const shelfDir = getShelfDir();
      let dest = path.join(shelfDir, name);
      if (fs.existsSync(dest)) {
        const ext = path.extname(name);
        const stem = path.basename(name, ext);
        dest = path.join(shelfDir, `${stem}_${Date.now()}${ext}`);
      }
      fs.writeFileSync(dest, buf);
      appData.fileShelf.unshift({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        path: dest
      });
      store.saveData(appData);
      pushKirbyNotification('📱 Móvil', `Recibido: ${name}`, 'Guardado en Mesita', 'chill');
      broadcastState();
    },
    handleCommand: async ({ action, value }) => {
      if (action === 'media') await winBridge.sendMediaKey(value);
      else if (action === 'volume') await winBridge.setMasterVolume(Number(value));
      else if (action === 'mic') await winBridge.toggleMicMute();
      else if (action === 'panic') await winBridge.minimizeAllWindows();
      else if (action === 'sleep') await winBridge.executeSleepAction('sleep');
      else if (action === 'shutdown') await winBridge.executeSleepAction('shutdown');
      else if (action === 'focus_win') await winBridge.focusWindowHandle(value);
      else if (action === 'back_win') await winBridge.sendBackWindowHandle(value);
      else if (action === 'move_win' && value) await winBridge.moveWindowToMonitor(value.hwnd, value.monitorIndex);
      else if (action === 'app_volume' && value) await winBridge.setAppVolume(value.pid, Number(value.volume));
      else if (action === 'audio_device' && value) await winBridge.switchAudioDevice(value);
      else if (action === 'remote_key' && value) await winBridge.sendRemoteKey(value);
      else if (action === 'remote_type' && value) await winBridge.typeRemoteText(value.text, value.enter !== false);
      else if (action === 'remote_char' && value) await winBridge.sendRemoteUnicode(value);
      else if (action === 'remote_combo' && value) await winBridge.sendRemoteCombo(value);
      else if (action === 'remote_hold' && value) await winBridge.setRemoteKeyHold(value);
      else if (action === 'launch_app' && value) await winBridge.launchAppsBatch([value]);
      else if (action === 'open_url' && value) await winBridge.openExternalTarget(value);
      else if (action === 'add_note' && value) {
        const text = String(value.text || value || '').trim();
        if (text) {
          if (!Array.isArray(appData.notes)) appData.notes = [];
          const firstLine = text.split('\n')[0].slice(0, 32) || 'Desde Móvil';
          appData.notes.unshift({
            id: `note_${Date.now()}`,
            title: String(value.title || '').trim() || firstLine,
            body: text,
            color: '#ff4fa8',
            updatedAt: new Date().toISOString()
          });
          store.saveData(appData);
          pushKirbyNotification('Control Kirby', 'Nota recibida del móvil', firstLine, 'chill');
          broadcastState();
        }
      } else if (action === 'add_clip' && value) {
        const text = String(value || '').trim();
        if (text) {
          appData.clipboardVault.unshift({
            id: String(Date.now()),
            type: 'text',
            label: text.slice(0, 42),
            text,
            pinned: false,
            createdAt: new Date().toISOString()
          });
          trimUnpinnedClipboard();
          store.saveData(appData);
          pushKirbyNotification('Control Kirby', 'Texto/Enlace guardado del móvil', text.slice(0, 42), 'chill');
          broadcastState();
        }
      }
      else if (action === 'mode') {
        const m = appData.modes.find((x) => x.id === value);
        if (m) {
          runtime.activeModeId = m.id;
          runtime.modeStartedAt = Date.now();
          runtime.elapsedSeconds = 0;
          broadcastState();
        }
      }
    }
  });
}

ipcMain.handle('mobile:open-popup', () => openMobilePopupWindow());

ipcMain.handle('mobile:get-qr', async () => {
  const url = ensureMobileServerStarted();
  const svg = await mobileRemote.generateQrSvg(url);
  return { url, svg };
});

ipcMain.handle('calendar:refresh', async () => {
  await syncGoogleCalendarEvents();
  broadcastState();
  return { googleEvents: runtime.googleEvents, localEvents: appData.localEvents };
});

ipcMain.handle('calendar:add-local', async (_e, ev) => {
  if (googleOAuth.isConnected()) {
    await googleOAuth.createCalendarEvent({
      title: ev.title || 'Evento',
      start: ev.start,
      end: ev.end
    });
    await syncGoogleCalendarEvents();
    broadcastState();
    return appData.localEvents;
  }
  const item = {
    id: String(Date.now()),
    title: ev.title || 'Evento',
    start: ev.start,
    end: ev.end,
    source: 'local'
  };
  appData.localEvents.push(item);
  appData.localEvents.sort((a, b) => new Date(a.start) - new Date(b.start));
  store.saveData(appData);
  broadcastState();
  return appData.localEvents;
});

ipcMain.handle('calendar:delete-local', async (_e, id, source) => {
  if (source === 'google_api' && googleOAuth.isConnected()) {
    await googleOAuth.deleteCalendarEvent(id);
    await syncGoogleCalendarEvents();
    broadcastState();
    return appData.localEvents;
  }
  appData.localEvents = appData.localEvents.filter((e) => e.id !== id);
  store.saveData(appData);
  broadcastState();
  return appData.localEvents;
});

// GOOGLE OAUTH & DRIVE
ipcMain.handle('google:pick-creds', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Seleccionar credentials.json de Google Cloud',
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile']
  });
  if (canceled || !filePaths?.[0]) return false;
  try {
    googleOAuth.saveCredentialsFromFile(filePaths[0]);
    broadcastState();
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('google:login', async () => {
  try {
    await googleOAuth.startLogin();
    await syncGoogleCalendarEvents();
    broadcastState();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'Error OAuth' };
  }
});

ipcMain.handle('google:logout', async () => {
  googleOAuth.logout();
  await syncGoogleCalendarEvents();
  broadcastState();
  return true;
});

ipcMain.handle('drive:list', (_e, folderId) => {
  if (!googleOAuth.isConnected()) return [];
  return googleOAuth.listDriveFiles(folderId || 'root');
});

ipcMain.handle('drive:upload', async (_e, shelfId, localPath, folderId) => {
  if (!googleOAuth.isConnected()) return null;
  const uploaded = await googleOAuth.uploadFileToDrive(localPath, folderId || 'root');
  if (uploaded) {
    appData.fileShelf = appData.fileShelf.filter((f) => f.id !== shelfId);
    store.saveData(appData);
    broadcastState();
  }
  return uploaded;
});

ipcMain.handle('calendar:export-ics', async (_e, ev) => {
  const content = calendar.buildIcsContent(ev);
  const { filePath } = await dialog.showSaveDialog({
    title: 'Exportar evento (.ics)',
    defaultPath: `${(ev.title || 'evento').replace(/[^a-zA-Z0-9_-]/g, '_')}.ics`,
    filters: [{ name: 'Calendario ICS', extensions: ['ics'] }]
  });
  if (filePath) {
    fs.writeFileSync(filePath, content, 'utf-8');
    return true;
  }
  return false;
});

ipcMain.handle('calendar:open-google', (_e, ev) => {
  const url = calendar.buildGoogleCalendarTemplateUrl(ev);
  return winBridge.openExternalTarget(url);
});

ipcMain.handle('assets:open-kirby-folder', () => {
  fs.mkdirSync(KIRBY_DIR, { recursive: true });
  return shell.openPath(KIRBY_DIR);
});

ipcMain.handle('assets:list-kirby', () => getKirbyAssets());

ipcMain.handle('assets:open-sounds-folder', () => {
  fs.mkdirSync(SOUNDS_DIR, { recursive: true });
  return shell.openPath(SOUNDS_DIR);
});

ipcMain.handle('notifications:refresh', async () => {
  if (appData.settings.winNotifsEnabled === false) {
    runtime.windowsNotifications = [];
    broadcastState();
    return { ok: true, count: 0, meta: winBridge.getWindowsNotifsMeta() };
  }
  const rawWinNotifs = await winBridge.getWindowsNotifications();
  runtime.windowsNotifications = filterWindowsNotifications(rawWinNotifs);
  broadcastState();
  return { ok: true, count: runtime.windowsNotifications.length, meta: winBridge.getWindowsNotifsMeta() };
});

ipcMain.handle('notifications:clear', () => {
  appData.settings.clearedNotifsAt = Date.now();
  appData.settings.dismissedWinNotifIds = [];
  dismissedNotifIds.clear();
  lastAlertNotifAt.clear();
  store.saveData(appData);
  runtime.kirbyNotifications = [];
  runtime.windowsNotifications = [];
  broadcastState();
  return true;
});

ipcMain.handle('notifications:dismiss', (_e, id) => {
  if (id) {
    dismissedNotifIds.add(id);
    if (id.startsWith('win_')) {
      const list = Array.isArray(appData.settings.dismissedWinNotifIds) ? appData.settings.dismissedWinNotifIds : [];
      if (!list.includes(id)) list.push(id);
      appData.settings.dismissedWinNotifIds = list.slice(-100);
      store.saveData(appData);
    }
  }
  runtime.kirbyNotifications = runtime.kirbyNotifications.filter((n) => n.id !== id);
  runtime.windowsNotifications = runtime.windowsNotifications.filter((n) => n.id !== id);
  broadcastState();
  return true;
});

ipcMain.handle('notifications:mute-win-app', async (_e, appName) => {
  const clean = String(appName || '').trim();
  if (!clean) return false;
  const muted = Array.isArray(appData.settings.winNotifsMutedApps) ? [...appData.settings.winNotifsMutedApps] : [];
  if (!muted.some((x) => normalizeAppKey(x) === normalizeAppKey(clean))) {
    muted.push(clean);
  }
  appData.settings.winNotifsMutedApps = muted;
  store.saveData(appData);
  const rawWinNotifs = await winBridge.getWindowsNotifications();
  runtime.windowsNotifications = filterWindowsNotifications(rawWinNotifs);
  broadcastState();
  return true;
});

ipcMain.handle('notif-detail:open', (_e, payload) => {
  pendingNotifDetail = payload || null;
  const winW = 396;
  const winH = 248;

  const displays = screen.getAllDisplays();
  const idx = Number(appData?.settings?.displayIndex) || 0;
  const display = displays[idx] || screen.getPrimaryDisplay();
  const area = display.workArea;

  let x = Math.round(payload?.anchor?.x ?? (area.x + (area.width - winW) / 2));
  let y = Math.round(payload?.anchor?.y ?? (area.y + 56));
  x = Math.max(area.x + 8, Math.min(area.x + area.width - winW - 8, x - 8));
  y = Math.max(area.y + 8, Math.min(area.y + area.height - winH - 8, y - 8));

  if (notifDetailWindow && !notifDetailWindow.isDestroyed()) {
    notifDetailWindow.setBounds({ x, y, width: winW, height: winH });
    notifDetailWindow.webContents.send('notif-detail:update', pendingNotifDetail);
    notifDetailWindow.show();
    notifDetailWindow.focus();
    return true;
  }

  const openedAt = Date.now();
  notifDetailWindow = new BrowserWindow({
    width: winW,
    height: winH,
    x,
    y,
    icon: getAppIconPath(),
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  notifDetailWindow.setAlwaysOnTop(true, 'screen-saver');
  notifDetailWindow.loadFile(path.join(__dirname, '..', 'renderer', 'notif-detail-popup.html'));
  notifDetailWindow.on('blur', () => {
    if (Date.now() - openedAt < 180) return;
    if (notifDetailWindow && !notifDetailWindow.isDestroyed()) {
      notifDetailWindow.close();
    }
  });
  notifDetailWindow.on('closed', () => {
    notifDetailWindow = null;
  });
  return true;
});

ipcMain.handle('notif-detail:get', () => pendingNotifDetail);

ipcMain.handle('notifications:open-popup', (_e, opts = {}) => {
  const query = {};
  if (opts?.tab) query.tab = String(opts.tab);
  if (opts?.modeId) query.modeId = String(opts.modeId);
  if (notificationsWindow && !notificationsWindow.isDestroyed()) {
    notificationsWindow.focus();
    if (Object.keys(query).length > 0) {
      notificationsWindow.loadFile(path.join(__dirname, '..', 'renderer', 'notifications-popup.html'), { query });
    }
    return true;
  }
  notificationsWindow = new BrowserWindow({
    width: 680,
    height: 710,
    icon: getAppIconPath(),
    center: true,
    frame: false,
    resizable: true,
    autoHideMenuBar: true,
    backgroundColor: '#06070a',
    title: 'Notificaciones y Apps sin uso · Kirby Island',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  notificationsWindow.loadFile(path.join(__dirname, '..', 'renderer', 'notifications-popup.html'), { query });
  notificationsWindow.on('closed', () => {
    notificationsWindow = null;
  });
  return true;
});

ipcMain.handle('notifications:get-data', async () => {
  await ensureAppAliases();
  const installedApps = await winBridge.getInstalledApps();
  const nowTs = Date.now();
  const runningProcesses = (runtime.processes || []).map((p) => {
    const key = normalizeAppKey(p.name);
    const seenAt = lastSeenActive.get(key) || nowTs;
    return {
      pid: p.pid,
      name: p.name,
      title: p.title || '',
      ramMb: p.ramMb || 0,
      idleMinutes: Math.max(0, Math.floor((nowTs - seenAt) / 60000))
    };
  });
  const winApps = [...seenWinNotifApps];
  for (const n of (runtime.windowsNotifications || [])) {
    if (n?.app && !winApps.includes(n.app)) winApps.push(n.app);
  }
  return {
    settings: {
      pillColor: appData.settings.pillColor || '#df07b7',
      idleNotifyEnabled: Boolean(appData.settings.idleNotifyEnabled),
      idleMinutes: Number(appData.settings.idleMinutes) || 60,
      idleMinRamMb: Math.max(0, Number(appData.settings.idleMinRamMb ?? 40)),
      idleFilterMode: appData.settings.idleFilterMode === 'allowlist' ? 'allowlist' : 'blacklist',
      idleIgnoredApps: Array.isArray(appData.settings.idleIgnoredApps) ? appData.settings.idleIgnoredApps : [],
      idleAllowedApps: Array.isArray(appData.settings.idleAllowedApps) ? appData.settings.idleAllowedApps : [],
      winNotifsEnabled: appData.settings.winNotifsEnabled !== false,
      winNotifsMutedApps: Array.isArray(appData.settings.winNotifsMutedApps) ? appData.settings.winNotifsMutedApps : []
    },
    modes: (appData.modes || []).map((m) => ({
      id: m.id,
      name: m.name,
      emoji: m.emoji || '⚡',
      color: m.color || '#38bdf8',
      idleNotifyMode: m.idleNotifyMode || 'inherit',
      idleIgnoredApps: Array.isArray(m.idleIgnoredApps) ? m.idleIgnoredApps : [],
      idleAllowedApps: Array.isArray(m.idleAllowedApps) ? m.idleAllowedApps : []
    })),
    activeModeId: runtime.activeModeId,
    runningProcesses,
    installedApps: (installedApps || []).map((a) => ({
      name: a.name,
      process: a.process || a.name
    })),
    seenWinApps: winApps.sort((a, b) => a.localeCompare(b)),
    winNotifsPreview: (runtime.windowsNotifications || []).slice(0, 5),
    winNotifsMeta: winBridge.getWindowsNotifsMeta()
  };
});

ipcMain.handle('notifications:save-config', async (_e, payload) => {
  if (!payload) return false;
  const s = payload.settings || {};
  const dedupeList = (arr) => {
    const out = [];
    const seen = new Set();
    for (const raw of (Array.isArray(arr) ? arr : [])) {
      const clean = String(raw || '').trim();
      const k = normalizeAppKey(clean);
      if (clean && k && !seen.has(k)) {
        seen.add(k);
        out.push(clean);
      }
    }
    return out;
  };

  if (s.idleNotifyEnabled !== undefined) appData.settings.idleNotifyEnabled = Boolean(s.idleNotifyEnabled);
  if (s.idleMinutes !== undefined) appData.settings.idleMinutes = Math.max(1, Math.min(720, Number(s.idleMinutes) || 60));
  if (s.idleMinRamMb !== undefined) appData.settings.idleMinRamMb = Math.max(0, Math.min(8192, Number(s.idleMinRamMb) || 0));
  if (s.idleFilterMode !== undefined) appData.settings.idleFilterMode = s.idleFilterMode === 'allowlist' ? 'allowlist' : 'blacklist';
  if (Array.isArray(s.idleIgnoredApps)) {
    const clean = dedupeList(s.idleIgnoredApps);
    appData.settings.idleIgnoredApps = clean;
    appData.settings.whitelistedApps = clean;
  }
  if (Array.isArray(s.idleAllowedApps)) {
    appData.settings.idleAllowedApps = dedupeList(s.idleAllowedApps);
  }
  if (s.winNotifsEnabled !== undefined) appData.settings.winNotifsEnabled = Boolean(s.winNotifsEnabled);
  if (Array.isArray(s.winNotifsMutedApps)) {
    appData.settings.winNotifsMutedApps = dedupeList(s.winNotifsMutedApps);
  }

  if (Array.isArray(payload.modes)) {
    for (const upd of payload.modes) {
      const target = appData.modes.find((m) => m.id === upd.id);
      if (!target) continue;
      if (['inherit', 'on', 'off'].includes(upd.idleNotifyMode)) {
        target.idleNotifyMode = upd.idleNotifyMode;
      }
      if (Array.isArray(upd.idleIgnoredApps)) target.idleIgnoredApps = dedupeList(upd.idleIgnoredApps);
      if (Array.isArray(upd.idleAllowedApps)) target.idleAllowedApps = dedupeList(upd.idleAllowedApps);
    }
  }

  store.saveData(appData);
  // Reset transient alert signature and clear stale idle alert immediately if rule disabled it
  runtime.__lastAlertSig = '';
  if (runtime.idleAlertApp) {
    const activeMode = runtime.activeModeId
      ? appData.modes.find((m) => m.id === runtime.activeModeId)
      : null;
    const rule = evaluateIdleRule(runtime.idleAlertApp.name, activeMode, appData.settings);
    const minRam = Math.max(0, Number(appData.settings.idleMinRamMb ?? 40));
    const minMins = Math.max(1, Number(appData.settings.idleMinutes) || 60);
    if (!rule.notify || (runtime.idleAlertApp.ramMb || 0) < minRam || (runtime.idleAlertApp.idleMinutes || 0) < minMins) {
      runtime.idleAlertApp = null;
    }
  }
  if (appData.settings.winNotifsEnabled === false) {
    runtime.windowsNotifications = [];
  } else {
    const rawWinNotifs = await winBridge.getWindowsNotifications();
    runtime.windowsNotifications = filterWindowsNotifications(rawWinNotifs);
  }
  await runWatcherTick();
  broadcastState();
  return true;
});

ipcMain.handle('quick-apps:save', async (_e, list) => {
  appData.quickLaunchApps = Array.isArray(list) ? list : [];
  store.saveData(appData);
  await refreshQuickAppIcons();
  broadcastState();
  return appData.quickLaunchApps;
});

ipcMain.handle('quick-apps:launch', (_e, name) => {
  if (name) winBridge.launchAppsBatch([name]);
  return true;
});

// BLOOM QUICK CONTROLS
ipcMain.handle('quick:status', () => winBridge.getSystemQuickStatus());
ipcMain.handle('quick:toggle-dnd', async (_e, enabled) => {
  await winBridge.setDoNotDisturb(Boolean(enabled));
  return winBridge.getSystemQuickStatus();
});
ipcMain.handle('quick:toggle-wifi', async () => {
  await winBridge.toggleWifi();
  return winBridge.getSystemQuickStatus();
});
ipcMain.handle('quick:open-wifi', () => winBridge.openWifiSettings());
ipcMain.handle('quick:open-bluetooth', () => winBridge.openBluetoothSettings());
ipcMain.handle('quick:set-brightness', (_e, val) => winBridge.setScreenBrightness(val));

// FILE SHELF (REAL STAGING DESK)
function getShelfDir() {
  const dir = path.join(app.getPath('userData'), 'shelf');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function moveFileToShelf(srcPath, originalName) {
  const shelfDir = getShelfDir();
  const base = originalName || path.basename(srcPath);
  let dest = path.join(shelfDir, base);
  if (fs.existsSync(dest)) {
    const ext = path.extname(base);
    const stem = path.basename(base, ext);
    dest = path.join(shelfDir, `${stem}_${Date.now()}${ext}`);
  }
  try {
    fs.renameSync(srcPath, dest);
  } catch {
    fs.copyFileSync(srcPath, dest);
    try { fs.unlinkSync(srcPath); } catch {}
  }
  return dest;
}

ipcMain.handle('shelf:add', (_e, files) => {
  const list = Array.isArray(files) ? files : [];
  for (const f of list) {
    if (!f?.path || !fs.existsSync(f.path)) continue;
    const shelfDir = getShelfDir();
    const alreadyInShelf = path.dirname(f.path) === shelfDir;
    const finalPath = alreadyInShelf ? f.path : moveFileToShelf(f.path, f.name);

    if (!appData.fileShelf.some((x) => x.path === finalPath)) {
      appData.fileShelf.unshift({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: f.name || path.basename(finalPath),
        path: finalPath
      });
    }
  }
  store.saveData(appData);
  broadcastState();
  return appData.fileShelf;
});

ipcMain.handle('shelf:open', (_e, filePath) => shell.openPath(filePath));
ipcMain.handle('shelf:reveal', (_e, filePath) => shell.showItemInFolder(filePath));
ipcMain.on('shelf:start-drag', (event, filePath) => {
  if (!filePath || !fs.existsSync(filePath)) return;
  const dragPng = path.join(KIRBY_DIR, 'drag-icon.png');
  let icon = fs.existsSync(dragPng) ? nativeImage.createFromPath(dragPng) : nativeImage.createEmpty();
  if (icon.isEmpty()) {
    // 16x16 pink pixel fallback PNG so Windows DoDragDrop never aborts
    icon = nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAHklEQVQ4T2P8z8Dwn4EIwDiqYVQDDQ0Y1TB0DAgAAH4PAwF7f4hKAAAAAElFTkSuQmCC');
  }
  event.sender.startDrag({ file: filePath, icon });

  // startDrag blocks until the drop finishes; remove the tile from the desk afterwards
  appData.fileShelf = appData.fileShelf.filter((f) => f.path !== filePath);
  store.saveData(appData);
  broadcastState();
});
ipcMain.handle('shelf:remove', (_e, id) => {
  appData.fileShelf = appData.fileShelf.filter((f) => f.id !== id);
  store.saveData(appData);
  broadcastState();
  return appData.fileShelf;
});

// MINI FOLDER EXPLORER IN BANDEJA
function readDirEntries(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return { path: '', entries: [] };
  try {
    const raw = fs.readdirSync(dirPath, { withFileTypes: true });
    const entries = raw
      .filter((d) => !d.name.startsWith('.'))
      .map((d) => ({
        name: d.name,
        path: path.join(dirPath, d.name),
        isDir: d.isDirectory(),
        ext: d.isDirectory() ? '' : path.extname(d.name).replace('.', '').toUpperCase()
      }))
      .sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
    return { path: dirPath, entries: entries.slice(0, 80) };
  } catch {
    return { path: dirPath, entries: [] };
  }
}

ipcMain.handle('folder:pick', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Elegir carpeta para Bandeja',
    properties: ['openDirectory']
  });
  if (canceled || !filePaths?.[0]) return null;
  appData.settings.pinnedFolderPath = filePaths[0];
  store.saveData(appData);
  broadcastState();
  return readDirEntries(filePaths[0]);
});

ipcMain.handle('folder:list', (_e, dirPath) => {
  const target = dirPath || appData.settings.pinnedFolderPath;
  return readDirEntries(target);
});

ipcMain.handle('folder:move-from-shelf', (_e, id, srcPath, destDir) => {
  if (!srcPath || !destDir || !fs.existsSync(srcPath) || !fs.existsSync(destDir)) return false;
  const base = path.basename(srcPath);
  let dest = path.join(destDir, base);
  if (fs.existsSync(dest)) {
    const ext = path.extname(base);
    const stem = path.basename(base, ext);
    dest = path.join(destDir, `${stem}_${Date.now()}${ext}`);
  }
  try {
    fs.renameSync(srcPath, dest);
  } catch {
    fs.copyFileSync(srcPath, dest);
    try { fs.unlinkSync(srcPath); } catch {}
  }
  appData.fileShelf = appData.fileShelf.filter((f) => f.id !== id);
  store.saveData(appData);
  broadcastState();
  return readDirEntries(destDir);
});

// PINNED WEBS
ipcMain.handle('webs:add', (_e, title, url) => {
  if (!url || !url.trim()) return appData.pinnedWebs;
  const cleanUrl = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  appData.pinnedWebs.unshift({
    id: String(Date.now()),
    title: (title && title.trim()) || cleanUrl.replace(/^https?:\/\//, '').split('/')[0],
    url: cleanUrl
  });
  store.saveData(appData);
  broadcastState();
  return appData.pinnedWebs;
});

ipcMain.handle('webs:remove', (_e, id) => {
  appData.pinnedWebs = appData.pinnedWebs.filter((w) => w.id !== id);
  store.saveData(appData);
  broadcastState();
  return appData.pinnedWebs;
});

// QUICK NOTES & TODOS
ipcMain.handle('notes:save', (_e, text) => {
  appData.quickNote = String(text || '');
  store.saveData(appData);
  return true;
});

ipcMain.handle('todos:add', (_e, payload) => {
  const text = typeof payload === 'string' ? payload : payload?.text;
  const dueDate = typeof payload === 'object' ? payload?.dueDate || '' : '';
  if (!text || !text.trim()) return appData.todos;
  appData.todos.push({ id: String(Date.now()), text: text.trim(), dueDate, done: false });
  store.saveData(appData);
  broadcastState();
  return appData.todos;
});

ipcMain.handle('todos:toggle', (_e, id) => {
  const item = appData.todos.find((t) => t.id === id);
  if (item) item.done = !item.done;
  store.saveData(appData);
  broadcastState();
  return appData.todos;
});

ipcMain.handle('todos:delete', (_e, id) => {
  appData.todos = appData.todos.filter((t) => t.id !== id);
  store.saveData(appData);
  broadcastState();
  return appData.todos;
});

ipcMain.handle('todos:clear-done', () => {
  appData.todos = appData.todos.filter((t) => !t.done);
  store.saveData(appData);
  broadcastState();
  return appData.todos;
});

// POMODORO
ipcMain.handle('pomodoro:start', (_e, minutes) => {
  const mins = Math.max(1, Number(minutes) || 25);
  runtime.pomodoroTotal = mins * 60;
  runtime.pomodoroRemaining = mins * 60;
  broadcastState();
  return true;
});

ipcMain.handle('pomodoro:stop', () => {
  runtime.pomodoroRemaining = 0;
  runtime.pomodoroTotal = 0;
  broadcastState();
  return true;
});
