const { execFile, spawn } = require('child_process');
const { shell } = require('electron');
const path = require('path');

const MONITOR_SCRIPT = path.join(__dirname, 'win-monitor.ps1');
const AUDIO_SCRIPT = path.join(__dirname, 'win-audio.ps1');

function runPowerShellFile(scriptPath, args = [], timeout = 8000) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...args],
      { timeout, windowsHide: true },
      (err, stdout) => {
        if (err) return resolve(null);
        resolve((stdout || '').trim());
      }
    );
  });
}

function runPowerShellCmd(cmd, timeout = 5000) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', cmd],
      { timeout, windowsHide: true },
      (err, stdout) => {
        if (err) return resolve(null);
        resolve((stdout || '').trim());
      }
    );
  });
}

async function getMonitorSnapshot() {
  const raw = await runPowerShellFile(MONITOR_SCRIPT);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function getAudioStatus() {
  const raw = await runPowerShellFile(AUDIO_SCRIPT, ['-Action', 'status']);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function setMasterVolume(value) {
  await runPowerShellFile(AUDIO_SCRIPT, ['-Action', 'set_master', '-Value', String(value)]);
}

async function toggleMicMute() {
  const raw = await runPowerShellFile(AUDIO_SCRIPT, ['-Action', 'toggle_mic_mute']);
  try {
    return JSON.parse(raw);
  } catch {
    return { micMuted: false };
  }
}

async function setAppVolume(pid, value) {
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
  await runPowerShellFile(AUDIO_SCRIPT, ['-Action', 'switch_device', '-DeviceId', deviceId]);
}

async function sendMediaKey(key) {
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
  const val = enabled ? 0 : 1;
  const cmd = `
    $path = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings'
    if (-not (Test-Path $path)) { New-Item -Path $path -Force | Out-Null }
    Set-ItemProperty -Path $path -Name 'NOC_GLOBAL_SETTING_TOASTS_ENABLED' -Value ${val} -Type DWord -Force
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
  await runPowerShellCmd(`powercfg /setactive ${guid}`);
}

async function killProcessByNameOrPid({ pid, name }) {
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
  await runPowerShellCmd(`(New-Object -ComObject Shell.Application).MinimizeAll()`);
}

async function getSpotifyNowPlaying() {
  const cmd = `
    $p = Get-Process -Name 'Spotify' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object -First 1
    if ($p) { $p.MainWindowTitle } else { '' }
  `;
  const title = await runPowerShellCmd(cmd);
  if (!title || title === 'Spotify' || title === 'Spotify Free' || title === 'Spotify Premium') {
    return null;
  }
  return title;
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
  setPowerPlan,
  killProcessByNameOrPid,
  minimizeAllWindows,
  getSpotifyNowPlaying,
  executeSleepAction
};
