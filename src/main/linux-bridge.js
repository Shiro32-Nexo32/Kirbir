const { execFile, spawn } = require('child_process');
const { shell, screen } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

let cachedInstalledApps = null;
let lastMediaTitle = '';

function runCmd(bin, args = [], timeout = 4000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout, windowsHide: true }, (err, stdout) => {
      if (err) return resolve('');
      resolve((stdout || '').trim());
    });
  });
}

function runShell(cmd, timeout = 4000) {
  return runCmd('sh', ['-c', cmd], timeout);
}

// ===== BATTERY & MONITOR SNAPSHOT =====
function readLinuxBattery() {
  try {
    const base = '/sys/class/power_supply';
    if (!fs.existsSync(base)) return { hasBattery: false, percent: 100, charging: true };
    const dirs = fs.readdirSync(base).filter((d) => d.startsWith('BAT'));
    if (!dirs.length) return { hasBattery: false, percent: 100, charging: true };
    const batDir = path.join(base, dirs[0]);
    const cap = Number(fs.readFileSync(path.join(batDir, 'capacity'), 'utf-8').trim());
    const status = fs.readFileSync(path.join(batDir, 'status'), 'utf-8').trim().toLowerCase();
    return {
      hasBattery: true,
      percent: Number.isFinite(cap) ? cap : 100,
      charging: status === 'charging' || status === 'full' || status === 'not charging'
    };
  } catch {
    return { hasBattery: false, percent: 100, charging: true };
  }
}

async function getMonitorSnapshot() {
  const battery = readLinuxBattery();
  let activeProcess = '';
  let activeTitle = '';
  try {
    const winId = await runCmd('xdotool', ['getactivewindow'], 1500);
    if (winId) {
      activeTitle = await runCmd('xdotool', ['getwindowname', winId], 1500);
      const pidStr = await runCmd('xdotool', ['getwindowpid', winId], 1500);
      const pid = Number(pidStr);
      if (pid) {
        activeProcess = await runCmd('ps', ['-p', String(pid), '-o', 'comm='], 1500);
      }
    }
  } catch {}

  let processes = [];
  try {
    const psOut = await runCmd('ps', ['-eo', 'pid=,pcpu=,rss=,comm='], 2500);
    processes = psOut
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const m = line.match(/^(\d+)\s+([\d.]+)\s+(\d+)\s+(.+)$/);
        if (!m) return null;
        return {
          pid: Number(m[1]),
          cpu: Number(m[2]),
          ramMb: Math.round(Number(m[3]) / 1024),
          name: m[4].trim(),
          title: ''
        };
      })
      .filter((p) => p && p.ramMb > 25)
      .sort((a, b) => b.ramMb - a.ramMb)
      .slice(0, 40);
  } catch {}

  return {
    activeProcess,
    activeTitle,
    isFullscreen: false,
    battery,
    processes
  };
}

// ===== AUDIO (PULSEAUDIO / PIPEWIRE via pactl) =====
async function getAudioStatus() {
  let masterVolume = 50;
  let micMuted = false;
  const devices = [];
  let activeDeviceId = '';
  const apps = [];

  try {
    const volOut = await runCmd('pactl', ['get-sink-volume', '@DEFAULT_SINK@'], 2000);
    const m = volOut.match(/(\d+)%/);
    if (m) masterVolume = Math.min(100, Number(m[1]));
  } catch {}

  try {
    const micOut = await runCmd('pactl', ['get-source-mute', '@DEFAULT_SOURCE@'], 2000);
    micMuted = /yes/i.test(micOut);
  } catch {}

  try {
    const defSink = await runCmd('pactl', ['get-default-sink'], 2000);
    activeDeviceId = defSink;
    const sinksRaw = await runCmd('pactl', ['--format=json', 'list', 'sinks'], 2500);
    if (sinksRaw.startsWith('[')) {
      const sinks = JSON.parse(sinksRaw);
      for (const s of sinks) {
        devices.push({ id: s.name, name: s.description || s.name });
      }
    }
  } catch {}

  try {
    const inputsRaw = await runCmd('pactl', ['--format=json', 'list', 'sink-inputs'], 2500);
    if (inputsRaw.startsWith('[')) {
      const inputs = JSON.parse(inputsRaw);
      for (const inp of inputs) {
        const name = inp.properties?.['application.name'] || inp.properties?.['media.name'] || `App ${inp.index}`;
        const volObj = inp.volume ? Object.values(inp.volume)[0] : null;
        const pct = volObj?.value_percent ? parseInt(volObj.value_percent, 10) : 100;
        apps.push({
          pid: inp.index, // sink-input index used by pactl set-sink-input-volume
          name,
          volume: Number.isFinite(pct) ? Math.min(100, pct) : 100,
          muted: Boolean(inp.mute)
        });
      }
    }
  } catch {}

  return { masterVolume, micMuted, devices, activeDeviceId, apps };
}

async function setMasterVolume(val) {
  const v = Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
  await runCmd('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${v}%`], 2000);
}

async function toggleMicMute() {
  await runCmd('pactl', ['set-source-mute', '@DEFAULT_SOURCE@', 'toggle'], 2000);
  const out = await runCmd('pactl', ['get-source-mute', '@DEFAULT_SOURCE@'], 2000);
  return /yes/i.test(out);
}

async function setAppVolume(sinkInputId, val) {
  const v = Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
  await runCmd('pactl', ['set-sink-input-volume', String(sinkInputId), `${v}%`], 2000);
}

async function switchAudioDevice(deviceId) {
  if (!deviceId) return;
  await runCmd('pactl', ['set-default-sink', String(deviceId)], 2500);
}

// ===== MEDIA (MPRIS via playerctl) =====
async function sendMediaKey(key) {
  const map = { playpause: 'play-pause', next: 'next', prev: 'previous' };
  const cmd = map[key];
  if (cmd) await runCmd('playerctl', [cmd], 2000);
}

async function getSpotifyNowPlaying() {
  try {
    const status = await runCmd('playerctl', ['status'], 1500);
    if (!status) return null;
    const playing = status.toLowerCase() === 'playing';
    const meta = await runCmd('playerctl', ['metadata', '--format', '{{playerName}}|||{{title}}|||{{artist}}|||{{mpris:length}}|||{{position}}'], 1800);
    if (!meta) return null;
    const [player, title, artist, lenUs, posUs] = meta.split('|||');
    if (!title) return null;
    lastMediaTitle = title;
    return {
      isPlaying: playing,
      title: title.trim(),
      artist: (artist || player || 'Media').trim(),
      source: player || 'MPRIS',
      positionSec: Math.floor((Number(posUs) || 0) / 1000000),
      durationSec: Math.floor((Number(lenUs) || 0) / 1000000)
    };
  } catch {
    return null;
  }
}

// ===== SYSTEM QUICK CONTROLS =====
async function openExternalTarget(target) {
  if (!target) return false;
  try {
    await shell.openExternal(target);
    return true;
  } catch {
    return false;
  }
}

async function setDoNotDisturb(enabled) {
  // GNOME / Ubuntu Desktop Do Not Disturb
  await runCmd('gsettings', ['set', 'org.gnome.desktop.notifications', 'show-banners', enabled ? 'false' : 'true'], 2000);
}

async function getSystemQuickStatus() {
  let dnd = false;
  let wifi = 'Unknown';
  let bluetooth = 'Unknown';
  let brightness = 80;

  try {
    const banners = await runCmd('gsettings', ['get', 'org.gnome.desktop.notifications', 'show-banners'], 1500);
    if (banners === 'false') dnd = true;
  } catch {}

  try {
    const w = await runCmd('nmcli', ['radio', 'wifi'], 1500);
    if (w) wifi = /enabled/i.test(w) ? 'On' : 'Off';
  } catch {}

  try {
    const bt = await runCmd('bluetoothctl', ['show'], 1500);
    if (bt) bluetooth = /Powered:\s*yes/i.test(bt) ? 'On' : 'Off';
  } catch {}

  try {
    const bOut = await runCmd('brightnessctl', ['get'], 1200);
    const maxOut = await runCmd('brightnessctl', ['max'], 1200);
    if (bOut && maxOut && Number(maxOut) > 0) {
      brightness = Math.round((Number(bOut) / Number(maxOut)) * 100);
    }
  } catch {}

  return { dnd, wifi, bluetooth, brightness };
}

async function toggleWifi() {
  const cur = await runCmd('nmcli', ['radio', 'wifi'], 1500);
  const next = /enabled/i.test(cur) ? 'off' : 'on';
  await runCmd('nmcli', ['radio', 'wifi', next], 2500);
  return next === 'on' ? 'On' : 'Off';
}

async function openBluetoothSettings() {
  await runShell('gnome-control-center bluetooth || blueman-manager || true', 2000);
}

async function openWifiSettings() {
  await runShell('gnome-control-center wifi || nm-connection-editor || true', 2000);
}

async function setScreenBrightness(val) {
  const v = Math.max(5, Math.min(100, Math.round(Number(val) || 50)));
  await runCmd('brightnessctl', ['set', `${v}%`], 2000);
}

async function setPowerPlan(plan) {
  if (!plan || plan === 'keep') return;
  const map = { high: 'performance', balanced: 'balanced', saver: 'power-saver' };
  const target = map[plan];
  if (target) await runCmd('powerprofilesctl', ['set', target], 2500);
}

// ===== DESKTOP TWEAKS (GNOME / UBUNTU) =====
async function getWindowsTweaks() {
  try {
    const scheme = await runCmd('gsettings', ['get', 'org.gnome.desktop.interface', 'color-scheme'], 1500);
    const anim = await runCmd('gsettings', ['get', 'org.gnome.desktop.interface', 'enable-animations'], 1500);
    return {
      darkApps: /dark/i.test(scheme),
      darkSystem: /dark/i.test(scheme),
      transparency: anim !== 'false',
      taskbarCenter: true,
      widgets: false,
      searchBox: 1
    };
  } catch {
    return null;
  }
}

async function setWindowsTweaks(opts = {}) {
  if (typeof opts.darkApps === 'boolean' || typeof opts.darkSystem === 'boolean') {
    const dark = opts.darkApps ?? opts.darkSystem;
    await runCmd('gsettings', ['set', 'org.gnome.desktop.interface', 'color-scheme', dark ? 'prefer-dark' : 'default'], 1500);
  }
  if (typeof opts.transparency === 'boolean') {
    await runCmd('gsettings', ['set', 'org.gnome.desktop.interface', 'enable-animations', opts.transparency ? 'true' : 'false'], 1500);
  }
  return getWindowsTweaks();
}

async function restartExplorer() {
  // No explorer.exe on Linux
  return true;
}

// ===== BLUETOOTH (bluetoothctl) =====
async function listPairedBluetooth() {
  const out = await runCmd('bluetoothctl', ['devices', 'Paired'], 2500);
  const res = [];
  for (const line of out.split('\n')) {
    const m = line.match(/^Device\s+([0-9A-F:]{17})\s+(.+)$/i);
    if (!m) continue;
    const info = await runCmd('bluetoothctl', ['info', m[1]], 1500);
    res.push({
      id: m[1],
      name: m[2].trim(),
      connected: /Connected:\s*yes/i.test(info),
      category: /Audio|Headset|Headphones/i.test(info) ? 'Audio' : 'Bluetooth'
    });
  }
  return res;
}

async function connectBluetoothDevice(id) {
  await runCmd('bluetoothctl', ['connect', String(id)], 8000);
  return { ok: true };
}

async function disconnectBluetoothDevice(id) {
  await runCmd('bluetoothctl', ['disconnect', String(id)], 6000);
  return { ok: true };
}

async function scanNearbyBluetooth() {
  await runCmd('bluetoothctl', ['--timeout', '5', 'scan', 'on'], 7000);
  const out = await runCmd('bluetoothctl', ['devices'], 2000);
  const res = [];
  for (const line of out.split('\n')) {
    const m = line.match(/^Device\s+([0-9A-F:]{17})\s+(.+)$/i);
    if (m) res.push({ id: m[1], name: m[2].trim(), paired: false });
  }
  return res;
}

async function pairBluetoothDevice(id) {
  await runCmd('bluetoothctl', ['pair', String(id)], 10000);
  await runCmd('bluetoothctl', ['connect', String(id)], 6000);
  return { ok: true };
}

// ===== APPS LAUNCH / KILL / WINDOWS =====
async function getInstalledApps(forceRefresh = false) {
  if (cachedInstalledApps && !forceRefresh) return cachedInstalledApps;
  const dirs = ['/usr/share/applications', path.join(os.homedir(), '.local/share/applications')];
  const apps = [];
  const seen = new Set();

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith('.desktop')) continue;
        const txt = fs.readFileSync(path.join(dir, file), 'utf-8');
        if (/^NoDisplay=true/m.test(txt) || /^Hidden=true/m.test(txt)) continue;
        const nameM = txt.match(/^Name=(.+)$/m);
        const execM = txt.match(/^Exec=(.+)$/m);
        if (!nameM || !execM) continue;
        const name = nameM[1].trim();
        const cmd = execM[1].replace(/%[fFuUdDnNickvm]/g, '').trim();
        if (!seen.has(name.toLowerCase())) {
          seen.add(name.toLowerCase());
          apps.push({ name, target: cmd, exePath: cmd.split(' ')[0], process: path.basename(cmd.split(' ')[0]) });
        }
      }
    } catch {}
  }
  cachedInstalledApps = apps.sort((a, b) => a.name.localeCompare(b.name));
  return cachedInstalledApps;
}

async function launchAppTarget(target) {
  if (!target) return false;
  const apps = await getInstalledApps();
  const match = apps.find((a) => a.name.toLowerCase() === String(target).toLowerCase());
  const cmd = match ? match.target : String(target);
  try {
    spawn('sh', ['-c', `${cmd} >/dev/null 2>&1 &`], { detached: true, stdio: 'ignore' }).unref();
    return true;
  } catch {
    return false;
  }
}

async function launchAppsBatch(targets = []) {
  for (const t of targets) await launchAppTarget(t);
  return true;
}

async function killProcessByNameOrPid({ pid, name }) {
  if (pid) await runCmd('kill', ['-15', String(pid)], 2000);
  else if (name) await runCmd('pkill', ['-f', String(name)], 2000);
}

async function killProcessesBatch(names = []) {
  for (const n of names) await killProcessByNameOrPid({ name: n });
}

function warmDaemon() {}
function shutdownDaemon() {}

async function minimizeAllWindows() {
  await runCmd('wmctrl', ['-k', 'on'], 2000);
}

async function getOpenWindowsList() {
  const out = await runCmd('wmctrl', ['-lp'], 2500);
  if (!out) return [];
  const activeHex = await runCmd('xdotool', ['getactivewindow'], 1500);
  const activeDec = Number(activeHex) || 0;
  const rows = [];
  for (const line of out.split('\n')) {
    const m = line.match(/^(0x[0-9a-f]+)\s+-?\d+\s+(\d+)\s+\S+\s+(.+)$/i);
    if (!m) continue;
    const hwnd = parseInt(m[1], 16);
    const pid = Number(m[2]);
    const title = m[3].trim();
    if (!title || /kirby/i.test(title)) continue;
    const name = await runCmd('ps', ['-p', String(pid), '-o', 'comm='], 1000);
    rows.push({ hwnd, pid, name: name || 'app', title, isForeground: hwnd === activeDec });
  }
  return rows;
}

async function focusWindowHandle(hwnd) {
  const hex = '0x' + Number(hwnd).toString(16);
  await runCmd('wmctrl', ['-i', '-a', hex], 2000);
}

async function sendBackWindowHandle(hwnd) {
  await runCmd('xdotool', ['windowminimize', String(hwnd)], 2000);
}

async function moveWindowToMonitor(hwnd, monitorIndex) {
  const displays = screen.getAllDisplays();
  const d = displays[monitorIndex];
  if (!d) return;
  const hex = '0x' + Number(hwnd).toString(16);
  const { x, y, width, height } = d.workArea;
  await runCmd('wmctrl', ['-i', '-r', hex, '-b', 'remove,maximized_vert,maximized_horz'], 1500);
  await runCmd('wmctrl', ['-i', '-r', hex, '-e', `0,${x + 20},${y + 20},${Math.min(1280, width - 40)},${Math.min(800, height - 40)}`], 1500);
  await runCmd('wmctrl', ['-i', '-r', hex, '-b', 'add,maximized_vert,maximized_horz'], 1500);
}

async function sendRemoteKey(key) {
  const map = {
    f: 'f', k: 'k', j: 'j', l: 'l', m: 'm', c: 'c',
    space: 'space', enter: 'Return', escape: 'Escape', tab: 'Tab',
    up: 'Up', down: 'Down', left: 'Left', right: 'Right',
    pgup: 'Prior', pgdn: 'Next',
    alt_left: 'alt+Left', alt_right: 'alt+Right',
    ctrl_w: 'ctrl+w', ctrl_t: 'ctrl+t', ctrl_r: 'ctrl+r', ctrl_tab: 'ctrl+Tab'
  };
  const xkey = map[key];
  if (xkey) await runCmd('xdotool', ['key', xkey], 2000);
}

async function typeRemoteText(text, pressEnter = true) {
  if (text) await runCmd('xdotool', ['type', '--delay', '12', String(text)], 3000);
  if (pressEnter) await runCmd('xdotool', ['key', 'Return'], 1500);
}

async function moveRemoteMouse() {}
async function clickRemoteMouse() {}
async function scrollRemoteMouse() {}

// ===== STATS & SLEEP ACTIONS =====
async function getSystemStats() {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const ramUsedGb = ((totalMem - freeMem) / (1024 ** 3)).toFixed(1);
  const ramTotalGb = (totalMem / (1024 ** 3)).toFixed(1);
  const ramPercent = Math.round(((totalMem - freeMem) / totalMem) * 100);
  const cpuLoad = Math.min(100, Math.round((os.loadavg()[0] / Math.max(1, os.cpus().length)) * 100));
  return {
    cpuPercent: cpuLoad,
    ramPercent,
    ramUsedGb: Number(ramUsedGb),
    ramTotalGb: Number(ramTotalGb),
    gpuPercent: 0,
    tempC: null,
    uptimeHours: Number((os.uptime() / 3600).toFixed(1))
  };
}

async function executeSleepAction(action, customUrl) {
  if (action === 'shutdown') {
    await runCmd('systemctl', ['poweroff'], 3000);
  } else if (action === 'sleep') {
    await runCmd('systemctl', ['suspend'], 3000);
  } else if (action === 'open_url' && customUrl) {
    await openExternalTarget(customUrl);
  }
}

async function getWindowsNotifications() {
  return [];
}

async function getBrowserDownloadsProgress() {
  return [];
}

module.exports = {
  getMonitorSnapshot,
  getAudioStatus,
  setMasterVolume,
  toggleMicMute,
  setAppVolume,
  switchAudioDevice,
  sendMediaKey,
  openExternalTarget,
  setDoNotDisturb,
  getSystemQuickStatus,
  toggleWifi,
  openBluetoothSettings,
  openWifiSettings,
  setScreenBrightness,
  setPowerPlan,
  getWindowsTweaks,
  setWindowsTweaks,
  restartExplorer,
  listPairedBluetooth,
  connectBluetoothDevice,
  disconnectBluetoothDevice,
  scanNearbyBluetooth,
  pairBluetoothDevice,
  launchAppTarget,
  launchAppsBatch,
  killProcessByNameOrPid,
  killProcessesBatch,
  warmDaemon,
  shutdownDaemon,
  minimizeAllWindows,
  getSpotifyNowPlaying,
  getSystemStats,
  getOpenWindowsList,
  focusWindowHandle,
  sendBackWindowHandle,
  moveWindowToMonitor,
  sendRemoteKey,
  typeRemoteText,
  moveRemoteMouse,
  clickRemoteMouse,
  scrollRemoteMouse,
  executeSleepAction,
  getWindowsNotifications,
  getBrowserDownloadsProgress,
  getInstalledApps
};
