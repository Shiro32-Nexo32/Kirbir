// Procedural Web Audio API sound effects: "fium... chum" and reward chime
let audioCtx = null;

function getCtx() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

window.playCustomOrDefaultSound = function (key, volume = 0.18, fallbackFn) {
  // Keep custom MP3s gentle (max 0.14) so normalized audio files never blast
  const safeVol = Math.max(0.02, Math.min(0.14, (Number(volume) || 0.18) * 0.3));
  try {
    const customUrl = window.__customSoundAssets && window.__customSoundAssets[key];
    if (customUrl) {
      const audio = new Audio(customUrl);
      audio.volume = safeVol;
      audio.play().catch(() => { if (fallbackFn) fallbackFn(safeVol); });
      return;
    }
  } catch {}
  if (fallbackFn) fallbackFn(safeVol);
};

window.playSoftTap = function () {
  try {
    const ctx = getCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.065);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.32, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  } catch {}
};

window.playFiumChum = function (volume = 0.18) {
  window.playCustomOrDefaultSound('mode-change', volume, playProceduralFiumChum);
};

window.playAlertSound = function (volume = 0.18) {
  window.playCustomOrDefaultSound('alert', volume, playProceduralAlert);
};

window.playNotifChime = function (volume = 0.18) {
  window.playCustomOrDefaultSound('alert', Math.min(0.14, (Number(volume) || 0.18) * 0.8), playProceduralNotifChime);
};

function playProceduralNotifChime(volume = 0.1) {
  try {
    const ctx = getCtx();
    const now = ctx.currentTime;
    [659.25, 880.0].forEach((freq, i) => {
      const t = now + i * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(volume * 0.45, t + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  } catch {}
}

function playProceduralAlert(volume = 0.12) {
  try {
    const ctx = getCtx();
    const now = ctx.currentTime;
    [520, 420].forEach((freq, i) => {
      const t = now + i * 0.11;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(volume * 0.5, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.13);
    });
  } catch {}
}

function playProceduralFiumChum(volume = 0.65) {
  try {
    const ctx = getCtx();
    const now = ctx.currentTime;

    // 1. "Fium" - filtered noise + descending/softening whoosh
    const bufferSize = Math.floor(ctx.sampleRate * 0.45);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }

    const whiteNoise = ctx.createBufferSource();
    whiteNoise.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.5, now);
    filter.frequency.setValueAtTime(1800, now);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.42);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.01, now);
    noiseGain.gain.linearRampToValueAtTime(volume * 0.35, now + 0.06);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);

    whiteNoise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    whiteNoise.start(now);
    whiteNoise.stop(now + 0.45);

    // 2. "Chum" - warm harmonic chime right as the whoosh lands
    const chimeTime = now + 0.32;
    const freqs = [523.25, 783.99]; // C5 + G5
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, chimeTime);

      gain.gain.setValueAtTime(0.001, chimeTime);
      gain.gain.linearRampToValueAtTime(volume * (idx === 0 ? 0.28 : 0.16), chimeTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, chimeTime + 0.55);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(chimeTime);
      osc.stop(chimeTime + 0.56);
    });
  } catch {
    // Ignore audio context restrictions
  }
};

window.playRewardChime = function (volume = 0.65) {
  window.playCustomOrDefaultSound('reward', volume, playProceduralRewardChime);
};

function playProceduralRewardChime(volume = 0.65) {
  try {
    const ctx = getCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 739.99, 880.0, 1174.66]; // D5, F#5, A5, D6
    notes.forEach((freq, i) => {
      const t = now + i * 0.08;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(volume * 0.22, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.42);
    });
  } catch {}
};
