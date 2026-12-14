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

function loadData() {
  const filePath = getDataPath();
  try {
    if (!fs.existsSync(filePath)) {
      saveData(DEFAULT_DATA);
      return structuredClone(DEFAULT_DATA);
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    const modes = Array.isArray(parsed.modes) && parsed.modes.length > 0
      ? parsed.modes.map((m) => {
          let next = m;
          if (next.id === 'study' && next.forbiddenKeywords === undefined) {
            next = { ...next, forbiddenKeywords: ['Instagram', 'TikTok'] };
          }
          if (next.id === 'code' && next.openApps === undefined) {
            next = { ...next, openApps: ['Antigravity'] };
          }
          return next;
        })
      : structuredClone(DEFAULT_DATA.modes);
    return {
      settings: {
        ...DEFAULT_DATA.settings,
        ...(parsed.settings || {}),
        deviceProfile: parsed.settings?.deviceProfile === 'laptop' ? 'laptop' : 'desktop',
        laptopPluggedPlan: parsed.settings?.laptopPluggedPlan === 'high' ? 'high' : 'balanced',
        laptopAutoSaverOnUnplug: parsed.settings?.laptopAutoSaverOnUnplug !== false,
        onboardingCompleted: parsed.settings?.onboardingCompleted !== undefined ? Boolean(parsed.settings.onboardingCompleted) : true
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
  } catch {
    return structuredClone(DEFAULT_DATA);
  }
}

function saveData(data) {
  const filePath = getDataPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

module.exports = {
  loadData,
  saveData,
  DEFAULT_DATA
};
