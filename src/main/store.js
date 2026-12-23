const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULT_DATA = {
  settings: {
    pillTheme: 'neon', // 'neon' | 'glass' | 'solid'
    pillColor: '#ff4ecd',
    dockMode: 'smart', // 'smart' (Kirby) | 'hairline' (5px bar) | 'fixed' (always pill)
    displayIndex: 0,
    soundEnabled: true,
    soundVolume: 0.18,
    openAtLogin: true,
    onboardingCompleted: false,
    deviceProfile: 'desktop', // 'desktop' | 'laptop'
    laptopPluggedPlan: 'balanced', // 'balanced' | 'high'
    laptopAutoSaverOnUnplug: true,
    idleMinutes: 60,
    idleNotifyEnabled: false,
    idleMinRamMb: 40,
    idleFilterMode: 'blacklist', // 'blacklist' | 'allowlist'
    idleAllowedApps: [],
    idleIgnoredApps: ['Spotify', 'Discord', 'Opera', 'chrome', 'msedge', 'Code'],
    winNotifsEnabled: true,
    winNotifsMutedApps: [],
    dismissedWinNotifIds: [],
    batteryThreshold: 20,
    panicShortcut: 'CommandOrControl+Shift+H',
    toggleShortcut: 'CommandOrControl+Shift+Space',
    googleIcsUrl: '',
    calendarAlertMinutes: 10,
    pinnedFolderPath: '',
    clearedNotifsAt: 0,
    whitelistedApps: ['Spotify', 'Discord', 'Opera', 'chrome', 'msedge', 'Code']
  },
  quickLaunchApps: ['WhatsApp', 'Visual Studio Code', 'Antigravity'],
  modes: [
    {
      id: 'study',
      name: 'Estudio',
      emoji: '📚',
      kirbyMood: 'study',
      color: '#38bdf8',
      urls: ['https://scholar.google.com'],
      spotifyUri: 'spotify:playlist:37i9dQZF1DX8Uebhn9wzrS',
      doNotDisturb: true,
      powerPlan: 'keep',
      openApps: ['Antigravity'],
      closeApps: [],
      forbiddenApps: ['LeagueClient', 'League of Legends', 'VALORANT', 'VALORANT-Win64-Shipping', 'Steam'],
      forbiddenKeywords: ['Instagram', 'TikTok'],
      rewardMinutes: 120,
      rewardEmoji: '🥤',
      rewardLabel: 'Monster',
      idleNotifyMode: 'inherit', // 'inherit' | 'on' | 'off'
      idleIgnoredApps: [],
      idleAllowedApps: [],
      isSleepMode: false
    },
    {
      id: 'gaming',
      name: 'Gaming Turbo',
      emoji: '🎮',
      kirbyMood: 'gaming',
      color: '#f43f5e',
      urls: [],
      spotifyUri: '',
      doNotDisturb: true,
      powerPlan: 'keep',
      closeApps: ['opera', 'chrome', 'msedge'],
      forbiddenApps: [],
      rewardMinutes: 0,
      rewardEmoji: '',
      rewardLabel: '',
      isSleepMode: false
    },
    {
      id: 'code',
      name: 'Programar',
      emoji: '💻',
      kirbyMood: 'code',
      color: '#a855f7',
      urls: ['https://github.com'],
      spotifyUri: 'spotify:playlist:37i9dQZF1DX5trt9iNuWmX',
      doNotDisturb: true,
      powerPlan: 'keep',
      openApps: ['Antigravity'],
      closeApps: [],
      forbiddenApps: ['LeagueClient', 'VALORANT'],
      rewardMinutes: 90,
      rewardEmoji: '☕',
      rewardLabel: 'Café',
      isSleepMode: false
    },
    {
      id: 'chill',
      name: 'Chill',
      emoji: '🎧',
      kirbyMood: 'chill',
      color: '#34d399',
      urls: [],
      spotifyUri: 'spotify:playlist:37i9dQZF1DX4WYpdgoIcn6',
      doNotDisturb: false,
      powerPlan: 'keep',
      closeApps: [],
      forbiddenApps: [],
      rewardMinutes: 0,
      rewardEmoji: '',
      rewardLabel: '',
      isSleepMode: false
    },
    {
      id: 'sleep',
      name: 'Dormir',
      emoji: '🌙',
      kirbyMood: 'sleep',
      color: '#818cf8',
      urls: [],
      spotifyUri: '',
      doNotDisturb: true,
      powerPlan: 'saver',
      closeApps: [],
      forbiddenApps: [],
      rewardMinutes: 0,
      rewardEmoji: '',
      rewardLabel: '',
      isSleepMode: true,
      sleepDefaultMinutes: 45,
      sleepDefaultAction: 'shutdown',
      sleepDefaultUrl: 'https://www.youtube.com/watch?v=L_LUpnjgPso'
    }
  ],
  clipboardVault: [],
  localEvents: [],
  fileShelf: [],
  pinnedWebs: [
    { id: 'w1', title: 'ChatGPT', url: 'https://chatgpt.com' },
    { id: 'w2', title: 'YouTube', url: 'https://youtube.com' }
  ],
  todos: [],
  reminders: [],
  mobileOutbox: [],
  notes: [],
  quickNote: ''
};

function getDataPath() {
  return path.join(app.getPath('userData'), 'kirby-island-data.json');
}

function getBackupPath() {
  return path.join(app.getPath('userData'), 'kirby-island-data.json.bak');
}

function hydrateData(parsed) {
  const modes = Array.isArray(parsed.modes) && parsed.modes.length > 0
    ? parsed.modes.map((m) => {
        let next = m;
        if (next.id === 'study' && next.forbiddenKeywords === undefined) {
          next = { ...next, forbiddenKeywords: ['Instagram', 'TikTok'] };
        }
        if (next.id === 'code' && next.openApps === undefined) {
          next = { ...next, openApps: ['Antigravity'] };
        }
        if (next.idleNotifyMode === undefined) {
          next = { ...next, idleNotifyMode: 'inherit' };
        }
        if (!Array.isArray(next.idleIgnoredApps)) {
          next = { ...next, idleIgnoredApps: [] };
        }
        if (!Array.isArray(next.idleAllowedApps)) {
          next = { ...next, idleAllowedApps: [] };
        }
        return next;
      })
    : structuredClone(DEFAULT_DATA.modes);
  const parsedSettings = parsed.settings || {};
  const migratedIgnored = Array.isArray(parsedSettings.idleIgnoredApps)
    ? parsedSettings.idleIgnoredApps
    : (Array.isArray(parsedSettings.whitelistedApps)
        ? parsedSettings.whitelistedApps
        : structuredClone(DEFAULT_DATA.settings.idleIgnoredApps));
  return {
    settings: {
      ...DEFAULT_DATA.settings,
      ...parsedSettings,
      deviceProfile: parsedSettings.deviceProfile === 'laptop' ? 'laptop' : 'desktop',
      laptopPluggedPlan: parsedSettings.laptopPluggedPlan === 'high' ? 'high' : 'balanced',
      laptopAutoSaverOnUnplug: parsedSettings.laptopAutoSaverOnUnplug !== false,
      idleNotifyEnabled: Boolean(parsedSettings.idleNotifyEnabled),
      idleMinRamMb: Number.isFinite(Number(parsedSettings.idleMinRamMb)) ? Math.max(0, Number(parsedSettings.idleMinRamMb)) : 40,
      idleFilterMode: parsedSettings.idleFilterMode === 'allowlist' ? 'allowlist' : 'blacklist',
      idleAllowedApps: Array.isArray(parsedSettings.idleAllowedApps) ? parsedSettings.idleAllowedApps : [],
      idleIgnoredApps: migratedIgnored,
      whitelistedApps: migratedIgnored,
      winNotifsEnabled: parsedSettings.winNotifsEnabled !== false,
      winNotifsMutedApps: Array.isArray(parsedSettings.winNotifsMutedApps) ? parsedSettings.winNotifsMutedApps : [],
      dismissedWinNotifIds: Array.isArray(parsedSettings.dismissedWinNotifIds) ? parsedSettings.dismissedWinNotifIds.slice(-100) : [],
      onboardingCompleted: parsedSettings.onboardingCompleted !== undefined ? Boolean(parsedSettings.onboardingCompleted) : true
    },
    modes,
    clipboardVault: Array.isArray(parsed.clipboardVault) ? parsed.clipboardVault : [],
    localEvents: Array.isArray(parsed.localEvents) ? parsed.localEvents : [],
    fileShelf: Array.isArray(parsed.fileShelf) ? parsed.fileShelf : [],
    mobileOutbox: Array.isArray(parsed.mobileOutbox) ? parsed.mobileOutbox : [],
    pinnedWebs: Array.isArray(parsed.pinnedWebs) ? parsed.pinnedWebs : structuredClone(DEFAULT_DATA.pinnedWebs),
    todos: Array.isArray(parsed.todos) ? parsed.todos : [],
    reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
    notes: Array.isArray(parsed.notes)
      ? parsed.notes
      : (typeof parsed.quickNote === 'string' && parsed.quickNote.trim()
          ? [{ id: 'migrated_1', title: 'Nota rápida', body: parsed.quickNote.trim(), eventRef: null, updatedAt: Date.now() }]
          : []),
    quickNote: typeof parsed.quickNote === 'string' ? parsed.quickNote : '',
    quickLaunchApps: Array.isArray(parsed.quickLaunchApps) ? parsed.quickLaunchApps : structuredClone(DEFAULT_DATA.quickLaunchApps)
  };
}

function loadData() {
  const filePath = getDataPath();
  const bakPath = getBackupPath();
  try {
    if (!fs.existsSync(filePath)) {
      if (fs.existsSync(bakPath)) {
        const bakParsed = JSON.parse(fs.readFileSync(bakPath, 'utf-8'));
        const recovered = hydrateData(bakParsed);
        saveData(recovered);
        return recovered;
      }
      saveData(DEFAULT_DATA);
      return structuredClone(DEFAULT_DATA);
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    return hydrateData(JSON.parse(raw));
  } catch {
    try {
      if (fs.existsSync(bakPath)) {
        const bakParsed = JSON.parse(fs.readFileSync(bakPath, 'utf-8'));
        return hydrateData(bakParsed);
      }
    } catch {}
    return structuredClone(DEFAULT_DATA);
  }
}

function saveData(data) {
  const filePath = getDataPath();
  const bakPath = getBackupPath();
  const tmpPath = `${filePath}.tmp`;
  const json = JSON.stringify(data, null, 2);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(tmpPath, json, 'utf-8');
  if (fs.existsSync(filePath)) {
    try { fs.copyFileSync(filePath, bakPath); } catch {}
  }
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    fs.writeFileSync(filePath, json, 'utf-8');
    try { fs.unlinkSync(tmpPath); } catch {}
  }
}

module.exports = {
  loadData,
  saveData,
  hydrateData,
  DEFAULT_DATA
};
