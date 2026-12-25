const { execFile, spawn } = require('child_process');
const { shell } = require('electron');
const path = require('path');

function scriptPath(file) {
  const p = path.join(__dirname, file);
  return p.includes('app.asar') ? p.replace('app.asar', 'app.asar.unpacked') : p;
}

const MONITOR_SCRIPT = scriptPath('win-monitor.ps1');
const AUDIO_SCRIPT = scriptPath('win-audio.ps1');
const MEDIA_SCRIPT = scriptPath('win-media.ps1');
const APPS_SCRIPT = scriptPath('win-apps.ps1');
const LAUNCH_SCRIPT = scriptPath('win-launch.ps1');
const STATS_SCRIPT = scriptPath('win-stats.ps1');
const WIN_MOVE_SCRIPT = scriptPath('win-window-move.ps1');
const WIN_INPUT_SCRIPT = scriptPath('win-input.ps1');
const WIN_TWEAK_SCRIPT = scriptPath('win-tweak.ps1');
const WIN_BT_SCRIPT = scriptPath('win-bluetooth.ps1');
const DAEMON_SCRIPT = scriptPath('win-daemon.ps1');
const NOTIFS_SCRIPT = scriptPath('win-notifs.py');
const DOWNLOADS_SCRIPT = scriptPath('win-downloads.py');

let cachedInstalledApps = null;
let lastMediaTitle = '';
let lastMediaThumb = '';

function toArray(val) {
  if (Array.isArray(val)) return val;
  if (val === null || val === undefined) return [];
  return [val];
}

// Persistent PowerShell Native Daemon (compiles C# once, executes commands in ~15-30ms)
let daemonProc = null;
let daemonReady = false;
let daemonReadyWaiters = [];
let daemonLineBuf = '';
let daemonReqSeq = 1;
const daemonPending = new Map(); // id -> { resolve, reject, timer }

function resetDaemon(reason = 'daemon closed') {
  daemonReady = false;
  daemonProc = null;
  daemonLineBuf = '';
  for (const w of daemonReadyWaiters) w.reject(new Error(reason));
  daemonReadyWaiters = [];
  for (const [, p] of daemonPending) {
    clearTimeout(p.timer);
    p.reject(new Error(reason));
  }
  daemonPending.clear();
}

function ensureDaemon() {
  if (daemonProc && !daemonProc.killed && daemonReady) {
    return Promise.resolve();
  }
  if (!daemonProc || daemonProc.killed) {
    daemonReady = false;
    daemonLineBuf = '';
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', DAEMON_SCRIPT],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
    );
    daemonProc = proc;
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      daemonLineBuf += chunk;
      let idx;
      while ((idx = daemonLineBuf.indexOf('\n')) !== -1) {
        const line = daemonLineBuf.slice(0, idx).trim();
        daemonLineBuf = daemonLineBuf.slice(idx + 1);
        if (!line || !line.startsWith('{')) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.ready) {
            daemonReady = true;
            const waiters = daemonReadyWaiters;
            daemonReadyWaiters = [];
            for (const w of waiters) w.resolve();
            continue;
          }
          const entry = daemonPending.get(msg.id);
          if (entry) {
            daemonPending.delete(msg.id);
            clearTimeout(entry.timer);
            if (msg.ok) entry.resolve(msg.data);
            else entry.reject(new Error(msg.error || 'daemon op failed'));
          }
        } catch {}
      }
    });
    proc.on('exit', () => {
      if (daemonProc === proc) resetDaemon('daemon exited');
    });
    proc.on('error', () => {
      if (daemonProc === proc) resetDaemon('daemon spawn error');
    });
  }
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      daemonReadyWaiters = daemonReadyWaiters.filter((w) => w.resolve !== wrappedResolve);
      reject(new Error('daemon ready timeout'));
    }, 10000);
    const wrappedResolve = () => { clearTimeout(t); resolve(); };
    const wrappedReject = (e) => { clearTimeout(t); reject(e); };
    daemonReadyWaiters.push({ resolve: wrappedResolve, reject: wrappedReject });
  });
}

function warmDaemon() {
  ensureDaemon().catch(() => {});
}

function shutdownDaemon() {
  if (daemonProc && !daemonProc.killed) {
    try { daemonProc.stdin.end(); } catch {}
    try { daemonProc.kill(); } catch {}
  }
  resetDaemon('shutdown');
}

async function daemonCall(op, params = {}, timeoutMs = 6000) {
  await ensureDaemon();
  if (!daemonProc || daemonProc.killed || !daemonProc.stdin.writable) {
    throw new Error('daemon unavailable');
  }
  const id = daemonReqSeq++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      daemonPending.delete(id);
      reject(new Error(`daemon timeout: ${op}`));
    }, timeoutMs);
    daemonPending.set(id, { resolve, reject, timer });
    try {
      daemonProc.stdin.write(JSON.stringify({ id, op, params }) + '\n');
    } catch (err) {
      daemonPending.delete(id);
      clearTimeout(timer);
      reject(err);
    }
  });
}

async function getInstalledApps(forceRefresh = false) {
  if (cachedInstalledApps && !forceRefresh) return cachedInstalledApps;
  const raw = await runPowerShellFile(APPS_SCRIPT, [], 8000);
  if (!raw) return cachedInstalledApps || [];
  try {
    const parsed = JSON.parse(raw);
    cachedInstalledApps = Array.isArray(parsed) ? parsed : [parsed];
    return cachedInstalledApps;
  } catch {
    return cachedInstalledApps || [];
  }
}

let lastWinNotifsMeta = { ok: true, error: '', count: 0, checkedAt: 0 };

function getWindowsNotifsMeta() {
  return lastWinNotifsMeta;
}

function getWindowsNotifications() {
  const execOpts = {
    timeout: 4500,
    windowsHide: true,
    encoding: 'utf8',
    maxBuffer: 2 * 1024 * 1024,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
  };

  const runCandidate = (candidates, idx, resolve) => {
    if (idx >= candidates.length) {
      lastWinNotifsMeta = {
        ok: false,
        error: 'python_missing',
        count: 0,
        checkedAt: Date.now()
      };
      return resolve([]);
    }
    const [bin, args] = candidates[idx];
    execFile(bin, args, execOpts, (err, stdout) => {
      if (err) {
        if (err.code === 'ENOENT' || err.code === 'EACCES') {
          return runCandidate(candidates, idx + 1, resolve);
        }
        lastWinNotifsMeta = {
          ok: false,
          error: err.message || 'python_error',
          count: 0,
          checkedAt: Date.now()
        };
        return resolve([]);
      }
      if (!stdout) {
        lastWinNotifsMeta = { ok: true, error: '', count: 0, checkedAt: Date.now() };
        return resolve([]);
      }
      try {
        const parsed = JSON.parse(stdout.trim());
        const items = Array.isArray(parsed) ? parsed : [];
        lastWinNotifsMeta = { ok: true, error: '', count: items.length, checkedAt: Date.now() };
        resolve(items);
      } catch {
        lastWinNotifsMeta = { ok: false, error: 'parse_error', count: 0, checkedAt: Date.now() };
        resolve([]);
      }
    });
  };

  return new Promise((resolve) => {
    runCandidate(
      [
        ['python', [NOTIFS_SCRIPT]],
        ['py', ['-3', NOTIFS_SCRIPT]],
        ['python3', [NOTIFS_SCRIPT]]
      ],
      0,
      resolve
    );
  });
}

function getBrowserDownloadsProgress() {
  return new Promise((resolve) => {
    execFile('python', [DOWNLOADS_SCRIPT], { timeout: 3000, windowsHide: true, encoding: 'utf8' }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      try {
        const parsed = JSON.parse(stdout.trim());
        resolve(Array.isArray(parsed) ? parsed : []);
      } catch {
        resolve([]);
      }
    });
  });
}

function runPowerShellFile(scriptPath, args = [], timeout = 8000) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...args],
      { timeout, windowsHide: true, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return resolve(null);
        resolve((stdout || '').trim());
      }
    );
  });
}

function runPowerShellCmd(cmd, timeout = 5000) {
  return new Promise((resolve) => {
    const utf8Cmd = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ${cmd}`;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', utf8Cmd],
      { timeout, windowsHide: true, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return resolve(null);
        resolve((stdout || '').trim());
      }
    );
  });
}

async function getMonitorSnapshot() {
  try {
    const data = await daemonCall('monitor_snapshot', {}, 6000);
    if (data) {
      data.processes = toArray(data.processes);
      return data;
    }
  } catch {}
  const raw = await runPowerShellFile(MONITOR_SCRIPT);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed) parsed.processes = toArray(parsed.processes);
    return parsed;
  } catch {
    return null;
  }
}

async function getAudioStatus() {
  try {
    const data = await daemonCall('audio_status', {}, 5000);
    if (data) {
      data.devices = toArray(data.devices);
      data.appSessions = toArray(data.appSessions);
      return data;
    }
  } catch {}
  const raw = await runPowerShellFile(AUDIO_SCRIPT, ['-Action', 'status']);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed) {
      parsed.devices = toArray(parsed.devices);
      parsed.appSessions = toArray(parsed.appSessions);
    }
    return parsed;
  } catch {
    return null;
  }
}

async function setMasterVolume(value) {
  try {
    await daemonCall('audio_set_master', { value: Number(value) || 0 }, 3000);
    return;
  } catch {}
  await runPowerShellFile(AUDIO_SCRIPT, ['-Action', 'set_master', '-Value', String(value)]);
}

async function toggleMicMute() {
  try {
    const data = await daemonCall('audio_toggle_mic', {}, 3000);
    if (data) return data;
  } catch {}
  const raw = await runPowerShellFile(AUDIO_SCRIPT, ['-Action', 'toggle_mic_mute']);
  try {
    return JSON.parse(raw);
  } catch {
    return { micMuted: false };
  }
}

async function setAppVolume(pid, value) {
  try {
    await daemonCall('audio_set_app', { pid: Number(pid) || 0, value: Number(value) || 0 }, 3000);
    return;
  } catch {}
  await runPowerShellFile(AUDIO_SCRIPT, [
    '-Action',
    'set_app_volume',
    '-TargetPid',
    String(pid),
    '-Value',
    String(value)
  ]);
}

async function switchAudioDevice(deviceId) {
  try {
    await daemonCall('audio_switch_device', { deviceId: String(deviceId || '') }, 3000);
    return;
  } catch {}
  await runPowerShellFile(AUDIO_SCRIPT, ['-Action', 'switch_device', '-DeviceId', deviceId]);
}

async function sendMediaKey(key) {
  try {
    await daemonCall('audio_media_key', { key: String(key || '') }, 3000);
    return;
  } catch {}
  await runPowerShellFile(AUDIO_SCRIPT, ['-Action', 'media_key', '-Key', key]);
}

async function openExternalTarget(target) {
  if (!target || typeof target !== 'string') return false;
  const trimmed = target.trim();
  if (!trimmed) return false;
  try {
    await shell.openExternal(trimmed);
    return true;
  } catch {
    return false;
  }
}

async function setDoNotDisturb(enabled) {
  try {
    await daemonCall('set_dnd', { enabled: Boolean(enabled) }, 3000);
    return;
  } catch {}
  const val = enabled ? 0 : 1;
  const cmd = `
    $path = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings'
    if (-not (Test-Path $path)) { New-Item -Path $path -Force | Out-Null }
    Set-ItemProperty -Path $path -Name 'NOC_GLOBAL_SETTING_TOASTS_ENABLED' -Value ${val} -Type DWord -Force
  `;
  await runPowerShellCmd(cmd);
}

async function getSystemQuickStatus() {
  const cmd = `
    $dndPath = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings'
    $toast = 1
    try { $toast = (Get-ItemProperty -Path $dndPath -Name 'NOC_GLOBAL_SETTING_TOASTS_ENABLED' -ErrorAction Stop).NOC_GLOBAL_SETTING_TOASTS_ENABLED } catch {}
    $wifi = 'Unknown'
    try {
      $adapter = Get-NetAdapter | Where-Object { $_.InterfaceDescription -match 'Wi-Fi|Wireless|802.11' -or $_.Name -match 'Wi-Fi' } | Select-Object -First 1
      if ($adapter) { $wifi = if ($adapter.Status -eq 'Up') { 'On' } else { 'Off' } }
    } catch {}
    $bt = 'Off'
    try {
      $btDev = Get-PnpDevice -Class Bluetooth -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'OK' } | Select-Object -First 1
      if ($btDev) { $bt = 'On' }
    } catch {}
    $brightness = -1
    try {
      $b = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1
      if ($b) { $brightness = [int]$b.CurrentBrightness }
    } catch {}
    [PSCustomObject]@{ dnd = ($toast -eq 0); wifi = $wifi; bluetooth = $bt; brightness = $brightness } | ConvertTo-Json -Compress
  `;
  const raw = await runPowerShellCmd(cmd, 6000);
  try {
    return JSON.parse(raw);
  } catch {
    return { dnd: false, wifi: 'Unknown', bluetooth: 'Unknown', brightness: -1 };
  }
}

async function toggleWifi() {
  const cmd = `
    $adapter = Get-NetAdapter | Where-Object { $_.InterfaceDescription -match 'Wi-Fi|Wireless|802.11' -or $_.Name -match 'Wi-Fi' } | Select-Object -First 1
    if ($adapter) {
      if ($adapter.Status -eq 'Up') { Disable-NetAdapter -Name $adapter.Name -Confirm:$false -ErrorAction SilentlyContinue }
      else { Enable-NetAdapter -Name $adapter.Name -Confirm:$false -ErrorAction SilentlyContinue }
    }
  `;
  await runPowerShellCmd(cmd);
}

async function openBluetoothSettings() {
  await openExternalTarget('ms-settings:bluetooth');
}

async function openWifiSettings() {
  await openExternalTarget('ms-settings:network-wifi');
}

async function setScreenBrightness(percent) {
  const val = Math.max(5, Math.min(100, Number(percent) || 50));
  try {
    await daemonCall('set_brightness', { value: val }, 3000);
    return;
  } catch {}
  const cmd = `
    try {
      $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1
      if ($m) { Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = ${val} } | Out-Null }
    } catch {}
  `;
  await runPowerShellCmd(cmd);
}

async function setPowerPlan(plan) {
  if (!plan || plan === 'keep') return;
  const guids = {
    high: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c',
    balanced: '381b4222-f694-41f0-9685-ff5bb260df2e',
    saver: 'a1841308-3541-4fab-bc81-f71556f20b4a'
  };
  const guid = guids[plan];
  if (!guid) return;
  try {
    await daemonCall('set_power_plan', { plan, guid }, 4000);
    return;
  } catch {}
  await runPowerShellCmd(`powercfg /setactive ${guid}`);
}

async function getWindowsTweaks() {
  const raw = await runPowerShellFile(WIN_TWEAK_SCRIPT, ['-Action', 'get'], 8000);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function setWindowsTweaks(payload = {}) {
  const raw = await runPowerShellFile(WIN_TWEAK_SCRIPT, ['-Action', 'set', '-PayloadJson', JSON.stringify(payload)], 8000);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function restartExplorer() {
  const raw = await runPowerShellFile(WIN_TWEAK_SCRIPT, ['-Action', 'restart_explorer'], 8000);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function listPairedBluetooth() {
  const raw = await runPowerShellFile(WIN_BT_SCRIPT, ['-Action', 'list_paired'], 10000);
  if (!raw) return [];
  try { return toArray(JSON.parse(raw)); } catch { return []; }
}

async function connectBluetoothDevice(address) {
  const raw = await runPowerShellFile(WIN_BT_SCRIPT, ['-Action', 'connect', '-Address', String(address || '')], 10000);
  let ok = false;
  try { ok = Boolean(JSON.parse(raw)?.ok); } catch {}
  if (!ok) await openBluetoothSettings();
  return { ok };
}

async function disconnectBluetoothDevice(address) {
  const raw = await runPowerShellFile(WIN_BT_SCRIPT, ['-Action', 'disconnect', '-Address', String(address || '')], 10000);
  let ok = false;
  try { ok = Boolean(JSON.parse(raw)?.ok); } catch {}
  if (!ok) await openBluetoothSettings();
  return { ok };
}

async function scanNearbyBluetooth() {
  const raw = await runPowerShellFile(WIN_BT_SCRIPT, ['-Action', 'scan_nearby'], 14000);
  if (!raw) return [];
  try { return toArray(JSON.parse(raw)); } catch { return []; }
}

async function pairBluetoothDevice(deviceId) {
  const raw = await runPowerShellFile(WIN_BT_SCRIPT, ['-Action', 'pair', '-DeviceId', String(deviceId || '')], 15000);
  let ok = false;
  try { ok = Boolean(JSON.parse(raw)?.ok); } catch {}
  if (!ok) await openBluetoothSettings();
  return { ok };
}

async function launchAppsBatch(appTargets) {
  const list = (Array.isArray(appTargets) ? appTargets : [appTargets])
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  if (list.length === 0) return false;

  const apps = await getInstalledApps();
  const payload = list.map((name) => {
    const lower = name.toLowerCase();
    const match = apps.find((a) => a.name.toLowerCase() === lower || a.process.toLowerCase() === lower);
    return {
      name,
      process: match ? match.process : name,
      target: match ? match.target : name
    };
  });

  try {
    await daemonCall('launch_batch', { items: payload }, 5000);
    return true;
  } catch {}
  await runPowerShellFile(LAUNCH_SCRIPT, ['-TargetsJson', JSON.stringify(payload)], 6000);
  return true;
}

async function launchAppTarget(appTarget) {
  return launchAppsBatch([appTarget]);
}

async function killProcessesBatch(targets) {
  const list = Array.isArray(targets) ? targets.filter(Boolean) : [];
  if (list.length === 0) return false;
  try {
    await daemonCall('kill_batch', { targets: list }, 4000);
    return true;
  } catch {}
  for (const t of list) {
    await killProcessByNameOrPid(t);
  }
  return true;
}

async function killProcessByNameOrPid({ pid, name }) {
  try {
    await daemonCall('kill_batch', { targets: [{ pid, name }] }, 3000);
    return true;
  } catch {}
  if (pid) {
    await runPowerShellCmd(`Stop-Process -Id ${Number(pid)} -Force -ErrorAction SilentlyContinue`);
    return true;
  }
  if (name) {
    const safe = String(name).replace(/[^a-zA-Z0-9._-]/g, '');
    if (safe) {
      await runPowerShellCmd(`Get-Process -Name '${safe}' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue`);
      return true;
    }
  }
  return false;
}

async function minimizeAllWindows() {
  try {
    await daemonCall('minimize_all', {}, 3000);
    return;
  } catch {}
  await runPowerShellCmd(`(New-Object -ComObject Shell.Application).MinimizeAll()`);
}

async function getSpotifyNowPlaying() {
  const args = lastMediaTitle ? ['-LastTitle', lastMediaTitle] : [];
  const raw = await runPowerShellFile(MEDIA_SCRIPT, args, 5000);
  if (!raw) {
    lastMediaTitle = '';
    lastMediaThumb = '';
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed.thumbnail === '__KEEP__') {
      parsed.thumbnail = lastMediaThumb;
    } else {
      lastMediaTitle = parsed.title || '';
      lastMediaThumb = parsed.thumbnail || '';
    }
    return parsed;
  } catch {
    return { title: raw, artist: '', isPlaying: true, posSec: 0, durSec: 0, thumbnail: '', isSpotify: true };
  }
}

async function getOpenWindowsList() {
  try {
    const data = await daemonCall('windows_list', {}, 4000);
    if (Array.isArray(data)) return data;
    if (data) return [data];
  } catch {}
  const raw = await runPowerShellFile(WIN_MOVE_SCRIPT, ['-Action', 'list'], 6000);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

async function focusWindowHandle(hwnd) {
  try {
    await daemonCall('window_focus', { hwnd: Number(hwnd) || 0 }, 3000);
    return;
  } catch {}
  await runPowerShellFile(WIN_MOVE_SCRIPT, ['-Action', 'focus', '-Hwnd', String(hwnd)], 4000);
}

async function sendBackWindowHandle(hwnd) {
  try {
    await daemonCall('window_back', { hwnd: Number(hwnd) || 0 }, 3000);
    return;
  } catch {}
  await runPowerShellFile(WIN_MOVE_SCRIPT, ['-Action', 'back', '-Hwnd', String(hwnd)], 4000);
}

async function moveWindowToMonitor(hwnd, monitorIndex) {
  try {
    await daemonCall('window_move', { hwnd: Number(hwnd) || 0, monitorIndex: Number(monitorIndex) || 0 }, 3000);
    return;
  } catch {}
  await runPowerShellFile(WIN_MOVE_SCRIPT, ['-Action', 'move', '-Hwnd', String(hwnd), '-MonitorIndex', String(monitorIndex)], 5000);
}

async function sendRemoteKey(key) {
  try {
    await daemonCall('input_sendkey', { key: String(key || '') }, 3000);
    return;
  } catch {}
  await runPowerShellFile(WIN_INPUT_SCRIPT, ['-Action', 'sendkey', '-Key', String(key || '')], 4000);
}

async function typeRemoteText(text, pressEnter = true) {
  try {
    await daemonCall('input_type', { text: String(text || ''), pressEnter: Boolean(pressEnter) }, 3000);
    return;
  } catch {}
  await runPowerShellFile(WIN_INPUT_SCRIPT, ['-Action', 'type', '-Text', String(text || ''), '-PressEnter', pressEnter ? '$true' : '$false'], 4000);
}

async function sendRemoteUnicode(text) {
  const str = String(text || '');
  if (!str) return;
  try {
    await daemonCall('input_char', { text: str }, 2500);
    return;
  } catch {}
  await typeRemoteText(str, false);
}

async function sendRemoteCombo(payload = {}) {
  const modifiers = Array.isArray(payload.modifiers) ? payload.modifiers.map(String) : [];
  const key = String(payload.key || '');
  const repeat = Math.max(1, Math.min(12, Number(payload.repeat) || 1));
  try {
    await daemonCall('input_combo', { modifiers, key, repeat }, 3500);
    return;
  } catch {}
  if (key && modifiers.length === 0) {
    await sendRemoteKey(key);
  }
}

async function setRemoteKeyHold(payload = {}) {
  const key = String(payload.key || 'release_all');
  const down = Boolean(payload.down);
  try {
    await daemonCall('input_hold', { key, down }, 2500);
  } catch {}
}

async function moveRemoteMouse(dx, dy) {
  await runPowerShellFile(WIN_INPUT_SCRIPT, ['-Action', 'mouse_move', '-Dx', String(Math.round(dx || 0)), '-Dy', String(Math.round(dy || 0))], 3000);
}

async function clickRemoteMouse(button = 'left') {
  await runPowerShellFile(WIN_INPUT_SCRIPT, ['-Action', 'mouse_click', '-Button', String(button)], 3000);
}

async function scrollRemoteMouse(delta = -240) {
  await runPowerShellFile(WIN_INPUT_SCRIPT, ['-Action', 'mouse_scroll', '-Delta', String(Math.round(delta))], 3000);
}

async function getSystemStats() {
  const raw = await runPowerShellFile(STATS_SCRIPT, [], 6000);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function executeSleepAction(action, customUrl) {
  if (action === 'shutdown') {
    spawn('shutdown', ['/s', '/t', '5'], { detached: true, stdio: 'ignore' }).unref();
  } else if (action === 'sleep') {
    await runPowerShellCmd(`rundll32.exe powrprof.dll,SetSuspendState 0,1,0`);
  } else if (action === 'close_apps') {
    const cmd = `
      $skip = @('explorer','TextInputHost','ApplicationFrameHost','ShellExperienceHost','SystemSettings','SearchHost','StartMenuExperienceHost','electron','kirby-island','WindowsTerminal','pwsh','powershell')
      Get-Process | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero -and $skip -notcontains $_.ProcessName } | Stop-Process -Force -ErrorAction SilentlyContinue
    `;
    await runPowerShellCmd(cmd);
  } else if (action === 'open_url' && customUrl) {
    await openExternalTarget(customUrl);
  }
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
  sendRemoteUnicode,
  sendRemoteCombo,
  setRemoteKeyHold,
  moveRemoteMouse,
  clickRemoteMouse,
  scrollRemoteMouse,
  executeSleepAction,
  getWindowsNotifications,
  getWindowsNotifsMeta,
  getBrowserDownloadsProgress,
  getInstalledApps
};
