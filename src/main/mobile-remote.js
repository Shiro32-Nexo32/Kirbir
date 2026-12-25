const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { generateQrSvg: makePureQrSvg } = require('./qr-svg');

const PORT = 48920;
let server = null;

function getLocalIp() {
  const nets = os.networkInterfaces();
  let fallback = '127.0.0.1';
  for (const name of Object.keys(nets)) {
    const lower = name.toLowerCase();
    const isVirtual = lower.includes('vethernet') || lower.includes('wsl') || lower.includes('vmware') || lower.includes('virtual');
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        if (!isVirtual && (net.address.startsWith('192.168.') || net.address.startsWith('10.') || net.address.startsWith('172.'))) {
          return net.address;
        }
        fallback = net.address;
      }
    }
  }
  return fallback;
}

function generateQrSvg(text) {
  return Promise.resolve(makePureQrSvg(text));
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

async function searchDuckDuckGo(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  try {
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8'
      }
    });
    const html = await res.text();
    const results = [];
    const regex = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = regex.exec(html)) !== null && results.length < 10) {
      let href = decodeHtmlEntities(m[1]);
      if (href.startsWith('//')) href = 'https:' + href;
      try {
        const parsed = new URL(href, 'https://duckduckgo.com');
        const uddg = parsed.searchParams.get('uddg');
        if (uddg) href = uddg;
      } catch {}
      if (!/^https?:\/\//i.test(href)) continue;
      const title = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
      if (title) results.push({ title, url: href });
    }
    return results;
  } catch {
    return [];
  }
}

function getMobileHtml() {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>CONTROL KIRBY</title>
  <link rel="manifest" href="/manifest.json" />
  <meta name="theme-color" content="#0c0812" />
  <link rel="icon" type="image/png" href="/icon.png" />
  <link rel="apple-touch-icon" href="/icon.png" />
  <style>
    :root {
      --bg: #101116;
      --surface: #171920;
      --surface-2: #20232d;
      --pink: #f43f8e;
      --pink-hot: #db2777;
      --cyan: #38bdf8;
      --text: #f3f4f6;
      --muted: #9ca3af;
      --border: rgba(255, 255, 255, 0.09);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI Variable', 'Segoe UI', sans-serif; -webkit-tap-highlight-color: transparent; }
    body {
      background: var(--bg);
      color: var(--text);
      padding: 16px 14px 96px;
      display: flex;
      flex-direction: column;
      gap: 13px;
      max-width: 540px;
      margin: 0 auto;
      min-height: 100vh;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 2px 6px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .brand-icon {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      background: linear-gradient(135deg, rgba(255, 79, 168, 0.25), rgba(223, 7, 183, 0.18));
      border: 1px solid rgba(255, 79, 168, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 5px;
      box-shadow: 0 0 18px rgba(255, 79, 168, 0.22);
    }
    .brand-icon img { width: 100%; height: 100%; image-rendering: pixelated; }
    .brand-title { font-size: 17px; font-weight: 900; letter-spacing: 0.04em; background: linear-gradient(90deg, #fff, #ff8ac7); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
    .brand-sub { font-size: 10.5px; color: var(--muted); letter-spacing: 0.04em; }
    .badge {
      font-size: 11px;
      background: rgba(74, 222, 128, 0.14);
      border: 1px solid rgba(74, 222, 128, 0.3);
      color: #4ade80;
      padding: 5px 10px;
      border-radius: 999px;
      font-weight: 700;
    }

    /* NATIVE FLOATING BOTTOM BAR */
    .tabs {
      position: fixed;
      bottom: 12px;
      left: 50%;
      transform: translateX(-50%);
      width: calc(100% - 24px);
      max-width: 496px;
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 4px;
      background: rgba(22, 16, 31, 0.9);
      backdrop-filter: blur(18px);
      padding: 6px;
      border-radius: 22px;
      border: 1px solid rgba(255, 93, 162, 0.28);
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.65);
      z-index: 40;
    }
    .tab-btn {
      background: transparent;
      color: var(--muted);
      border-radius: 16px;
      padding: 8px 4px;
      font-size: 11px;
      font-weight: 700;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
      transition: background 0.18s ease, color 0.18s ease, transform 0.12s ease;
    }
    .tab-btn span:first-child { font-size: 16px; line-height: 1; }
    .tab-btn.active {
      background: linear-gradient(135deg, var(--pink), var(--pink-hot));
      color: #fff;
      box-shadow: 0 6px 16px rgba(223, 7, 183, 0.35);
    }

    .tab-pane { display: none; flex-direction: column; gap: 14px; animation: fadeIn 0.2s ease; }
    .tab-pane.active { display: flex; }
    @keyframes fadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }

    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 11px;
      box-shadow: 0 8px 22px rgba(0, 0, 0, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.05);
    }
    .label {
      font-size: 11px;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.07em;
      font-weight: 700;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    button {
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 10px;
      padding: 10px 13px;
      font-size: 13px;
      font-weight: 600;
      background: var(--surface-2);
      box-shadow: 0 1.5px 0 rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06);
      color: var(--text);
      cursor: pointer;
      transition: transform 60ms ease, background 0.14s ease, box-shadow 60ms ease;
    }
    button:active { transform: translateY(1px); box-shadow: none; }
    button.accent {
      background: var(--pink);
      color: #fff;
      border-color: transparent;
      box-shadow: 0 1.5px 0 rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.18);
    }
    button.pink { background: rgba(56, 189, 248, 0.2); color: #7dd3fc; border-color: rgba(56, 189, 248, 0.35); }
    button.danger { background: rgba(239, 68, 68, 0.18); color: #fca5a5; border-color: rgba(239, 68, 68, 0.3); }
    button.warn { background: rgba(250, 204, 21, 0.18); color: #fde047; border-color: rgba(250, 204, 21, 0.3); }
    button.mini { padding: 6px 10px; font-size: 11.5px; border-radius: 10px; }

    input[type="text"], input[type="search"] {
      width: 100%;
      background: #120d1a;
      border: 1px solid rgba(255, 93, 162, 0.22);
      border-radius: 13px;
      padding: 11px 13px;
      color: #fff;
      font-size: 14px;
      outline: none;
    }
    input[type="text"]:focus, input[type="search"]:focus { border-color: var(--pink); box-shadow: 0 0 0 3px rgba(255, 79, 168, 0.18); }

    input[type="range"] {
      -webkit-appearance: none;
      width: 100%;
      height: 8px;
      border-radius: 999px;
      background: #2b1f3a;
      outline: none;
    }
    input[type="range"]::-webkit-slider-thumb {
      -webkit-appearance: none;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: linear-gradient(135deg, #ff7ac6, #df07b7);
      border: 2px solid #fff;
      box-shadow: 0 2px 10px rgba(223, 7, 183, 0.5);
      cursor: pointer;
    }

    .item-row {
      display: flex;
      flex-direction: column;
      gap: 8px;
      background: rgba(15, 10, 22, 0.72);
      padding: 11px 12px;
      border-radius: 15px;
      border: 1px solid rgba(255, 255, 255, 0.06);
    }
    .item-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .item-title { font-size: 13.5px; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .item-sub { font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .file-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: rgba(15, 10, 22, 0.72);
      padding: 11px 12px;
      border-radius: 14px;
      border: 1px solid rgba(255, 255, 255, 0.06);
      font-size: 13px;
      gap: 8px;
    }
    a.dl { color: #ff8ac7; text-decoration: none; font-weight: 700; }
    .status { font-size: 12px; color: #4ade80; min-height: 16px; font-weight: 600; }
    .scroll-box { display: flex; flex-direction: column; gap: 9px; max-height: 280px; overflow-y: auto; }
    .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
    .kbd-live-btn {
      width: 100%;
      padding: 13px 16px;
      font-size: 14px;
      border-radius: 15px;
      border: 1px solid rgba(255, 93, 162, 0.35);
      background: var(--surface-2);
      color: var(--text);
    }
    .kbd-live-btn.active {
      background: linear-gradient(135deg, #22c55e, #16a34a);
      color: #fff;
      border-color: transparent;
      box-shadow: 0 6px 18px rgba(34, 197, 94, 0.35);
    }
    .mod-key {
      flex: 1;
      padding: 9px 6px;
      font-size: 12px;
      border-radius: 12px;
    }
    .mod-key.held {
      background: linear-gradient(135deg, var(--pink), var(--pink-hot));
      color: #fff;
      border-color: transparent;
      box-shadow: 0 0 14px rgba(223, 7, 183, 0.45);
    }
    .screen-preview {
      width: 100%;
      border-radius: 15px;
      border: 1px solid rgba(255, 93, 162, 0.3);
      background: #050308;
      display: block;
      object-fit: contain;
      min-height: 150px;
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <div class="brand-icon"><img src="/icon.png" alt="Kirby" /></div>
      <div>
        <div class="brand-title">CONTROL KIRBY</div>
        <div class="brand-sub">Mando remoto Wi-Fi</div>
      </div>
    </div>
    <span id="conn-badge" class="badge">● En línea</span>
  </header>

  <div class="tabs">
    <button class="tab-btn active" onclick="switchTab('audio', this)"><span>🔊</span><span>Audio</span></button>
    <button class="tab-btn" onclick="switchTab('apps', this)"><span>🪟</span><span>Apps</span></button>
    <button class="tab-btn" onclick="switchTab('keyboard', this)"><span>⌨️</span><span>Teclado</span></button>
    <button class="tab-btn" onclick="switchTab('browser', this)"><span>🌐</span><span>Web</span></button>
    <button class="tab-btn" onclick="switchTab('docs', this)"><span>📁</span><span>Docs</span></button>
  </div>

  <!-- TAB 1: AUDIO -->
  <div id="tab-audio" class="tab-pane active">
    <div class="card">
      <div class="label"><span>Reproductor &amp; Volumen General</span><span id="vol-lbl" style="color:#38bdf8">50%</span></div>
      <div class="row" style="justify-content:center">
        <button onclick="cmd('media', 'prev')">⏮</button>
        <button class="accent" onclick="cmd('media', 'playpause')" style="padding:12px 26px">⏯ Play / Pausa</button>
        <button onclick="cmd('media', 'next')">⏭</button>
      </div>
      <input id="vol" type="range" min="0" max="100" value="50" oninput="document.getElementById('vol-lbl').textContent=this.value+'%'" onchange="cmd('volume', this.value)" />
      <div class="row" style="justify-content:center">
        <button id="btn-mic" onclick="cmd('mic').then(loadState)">🎙️ Mute Micro</button>
      </div>
    </div>

    <div class="card">
      <div class="label"><span>Dispositivos de Salida</span><button class="mini" onclick="loadState()">↻</button></div>
      <div id="audio-devices-box" class="row"></div>
    </div>

    <div class="card">
      <div class="label"><span>Volumen por Aplicación</span><button class="mini" onclick="loadState()">↻</button></div>
      <div id="audio-apps-box" style="display:flex;flex-direction:column;gap:10px"></div>
    </div>
  </div>

  <!-- TAB 2: APPS & VENTANAS -->
  <div id="tab-apps" class="tab-pane">
    <div class="card">
      <div class="label">Modos Kirby &amp; Energía</div>
      <div id="modes-box" class="row"></div>
      <div class="row" style="justify-content:center;padding-top:4px">
        <button onclick="cmd('panic')">⚠️ Pánico</button>
        <button class="danger" onclick="if(confirm('¿Suspender PC?')) cmd('sleep')">🌙 Suspender</button>
        <button class="danger" onclick="if(confirm('¿APAGAR el PC ahora?')) cmd('shutdown')">⏻ Apagar</button>
      </div>
    </div>

    <div class="card">
      <div class="label"><span>Ventanas Abiertas (Traer / Atrás / Monitor)</span><button class="mini" onclick="loadWindows()">↻</button></div>
      <div id="win-box" class="scroll-box"></div>
    </div>

    <div class="card">
      <div class="label"><span>Abrir / Traer Apps</span><button class="mini" onclick="loadApps()">↻</button></div>
      <div id="quick-apps-box" class="row"></div>
      <input id="app-filter" type="search" placeholder="Buscar app instalada (Opera GX, Spotify...)..." oninput="renderFilteredApps()" />
      <div id="apps-box" class="scroll-box" style="max-height:180px"></div>
    </div>
  </div>

  <!-- TAB 3: TECLADO EN VIVO & ATAJOS -->
  <div id="tab-keyboard" class="tab-pane">
    <div class="card">
      <div class="label"><span>⌨️ Teclado en Vivo (desde portátil)</span><span id="kbd-live-pill" style="color:var(--muted)">Apagado</span></div>
      <button id="btn-live-kbd" class="kbd-live-btn" onclick="toggleLiveKeyboard()">⌨️ Activar captura de teclado</button>
      <div class="item-sub" style="white-space:normal;line-height:1.4">
        Al activarlo, todo lo que escribas en el teclado de tu portátil se envía en directo al PC. Usa los modificadores de abajo para mantener <b>Alt</b> o <b>Win</b> pulsados en el PC.
      </div>
      <div class="row">
        <button id="mod-alt" class="mod-key" onclick="toggleHoldMod('alt')">Alt</button>
        <button id="mod-ctrl" class="mod-key" onclick="toggleHoldMod('ctrl')">Ctrl</button>
        <button id="mod-shift" class="mod-key" onclick="toggleHoldMod('shift')">Shift</button>
        <button id="mod-win" class="mod-key" onclick="toggleHoldMod('win')">Win</button>
        <button class="mini danger" onclick="releaseAllMods()" title="Soltar todas las teclas mantenidas">Soltar</button>
      </div>
      <div id="kbd-status" class="status"></div>
    </div>

    <div class="card">
      <div class="label">
        <span>Alt + Tab rápido (cambiar ventana)</span>
        <button id="btn-kbd-peek" class="mini" onclick="toggleKbdScreenPeek()">Ver pantalla</button>
      </div>
      <img id="kbd-screen-img" class="screen-preview" style="display:none;min-height:110px" alt="Vista rápida PC" />
      <div class="grid-4">
        <button class="accent" onclick="sendCombo(['alt'], 'tab', 1)">Alt+Tab ×1</button>
        <button class="accent" onclick="sendCombo(['alt'], 'tab', 2)">Alt+Tab ×2</button>
        <button class="accent" onclick="sendCombo(['alt'], 'tab', 3)">Alt+Tab ×3</button>
        <button class="accent" onclick="sendCombo(['alt'], 'tab', 4)">Alt+Tab ×4</button>
      </div>
      <div class="row">
        <button id="btn-alttab-hold" class="pink" style="flex:1" onclick="startAltTabStepper()">Mantener Alt</button>
        <button style="flex:1" onclick="sendCombo([], 'tab', 1)">+ Tab →</button>
        <button style="flex:1" onclick="sendCombo(['shift'], 'tab', 1)">← Shift+Tab</button>
        <button class="danger" onclick="releaseAllMods()">Soltar Alt</button>
      </div>
    </div>

    <div class="card">
      <div class="label"><span>Atajos Windows &amp; Flechas</span></div>
      <div class="grid-4">
        <button class="mini" onclick="sendCombo(['win'], 'd', 1)">Win+D</button>
        <button class="mini" onclick="sendCombo(['win'], 'tab', 1)">Win+Tab</button>
        <button class="mini" onclick="sendCombo(['ctrl'], 'c', 1)">Ctrl+C</button>
        <button class="mini" onclick="sendCombo(['ctrl'], 'v', 1)">Ctrl+V</button>
        <button class="mini" onclick="sendCombo(['ctrl'], 'z', 1)">Ctrl+Z</button>
        <button class="mini" onclick="sendCombo(['ctrl'], 'a', 1)">Ctrl+A</button>
        <button class="mini" onclick="sendCombo([], 'backspace', 1)">⌫ Borrar</button>
        <button class="mini danger" onclick="sendCombo(['alt'], 'f4', 1)">Alt+F4</button>
      </div>
      <div class="grid-4">
        <button class="mini" onclick="sendCombo([], 'left', 1)">◀</button>
        <button class="mini" onclick="sendCombo([], 'up', 1)">▲</button>
        <button class="mini" onclick="sendCombo([], 'down', 1)">▼</button>
        <button class="mini" onclick="sendCombo([], 'right', 1)">▶</button>
        <button class="mini" onclick="sendCombo([], 'escape', 1)">Esc</button>
        <button class="mini" onclick="sendCombo([], 'space', 1)">Espacio</button>
        <button class="mini" onclick="sendCombo([], 'delete', 1)">Supr</button>
        <button class="mini accent" onclick="sendCombo([], 'enter', 1)">Enter ↵</button>
      </div>
    </div>

    <div class="card">
      <div class="label"><span>Escribir texto en el PC (sin tocar portapapeles)</span></div>
      <input id="kbd-text-inp" type="text" placeholder="Escribe una frase para escribirla en el PC..." onkeydown="if(event.key==='Enter'){event.preventDefault();sendKbdText(true);}" />
      <div class="row">
        <button style="flex:1" onclick="sendKbdText(false)">Escribir</button>
        <button class="accent" style="flex:1" onclick="sendKbdText(true)">Escribir + Enter ↵</button>
      </div>
    </div>
  </div>

  <!-- TAB 4: NAVEGADOR & YOUTUBE -->
  <div id="tab-browser" class="tab-pane">
    <div class="card">
      <div class="label"><span>Buscador Web &amp; URL Directa</span></div>
      <input id="web-inp" type="text" placeholder="Busca (ej. illojuan youtube) o pega URL..." />
      <div class="row">
        <button class="accent" style="flex:1" onclick="doSearch()">🔍 Buscar enlaces</button>
        <button class="pink" style="flex:1" onclick="openDirectUrl()">🌐 Abrir URL</button>
      </div>
      <div id="search-results" class="scroll-box"></div>
    </div>

    <div class="card">
      <div class="label"><span>Control YouTube / Vídeo</span></div>
      <div class="grid-3">
        <button class="accent" onclick="cmd('remote_key', 'f')">⛶ Grande (F)</button>
        <button onclick="cmd('remote_key', 'k')">⏯ Play/Pausa</button>
        <button onclick="cmd('remote_key', 'm')">🔇 Mute (M)</button>
        <button onclick="cmd('remote_key', 'j')">⏪ -10s</button>
        <button onclick="cmd('remote_key', 'l')">⏩ +10s</button>
        <button onclick="cmd('remote_key', 'c')">💬 Subs (C)</button>
      </div>
    </div>

    <div class="card">
      <div class="label"><span>📽️ Control Presentaciones</span></div>
      <div class="row">
        <button style="flex:1;padding:12px" onclick="cmd('remote_key', 'left')">◀ Anterior</button>
        <button class="accent" style="flex:1;padding:12px" onclick="cmd('remote_key', 'right')">Siguiente ▶</button>
      </div>
      <div class="grid-3">
        <button onclick="cmd('remote_key', 'f5')">▶ F5</button>
        <button onclick="cmd('remote_key', 'b')">⬛ Negro (B)</button>
        <button class="danger" onclick="cmd('remote_key', 'escape')">✕ Esc</button>
      </div>
    </div>

    <div class="card">
      <div class="label"><span>Navegación &amp; Pestañas</span></div>
      <div class="grid-3">
        <button onclick="cmd('remote_key', 'alt_left')">⬅️ Atrás</button>
        <button onclick="cmd('remote_key', 'ctrl_r')">↻ Recargar</button>
        <button onclick="cmd('remote_key', 'alt_right')">➡️ Adelante</button>
        <button onclick="cmd('remote_key', 'ctrl_t')">➕ Pestaña</button>
        <button onclick="cmd('remote_key', 'ctrl_tab')">📑 Sig. Tab</button>
        <button class="danger" onclick="cmd('remote_key', 'ctrl_w')">❌ Cerrar</button>
      </div>
    </div>

    <div class="card">
      <div class="label">
        <span>Ver Pantalla (Solo lectura)</span>
        <div style="display:flex;gap:5px">
          <button id="btn-live-screen" class="mini" onclick="toggleLiveScreen()">▶ Auto</button>
          <button class="mini" onclick="refreshScreen()">↻</button>
        </div>
      </div>
      <div id="screen-monitors" class="row"></div>
      <img id="screen-img" class="screen-preview" alt="Vista de pantalla" />
    </div>

    <div class="card">
      <div class="label"><span>Escribir en el PC</span></div>
      <div class="row">
        <input id="type-inp" type="text" placeholder="Escribir texto en el PC..." style="flex:1" />
        <button class="accent" onclick="sendTypeText()">Enviar ↵</button>
      </div>
    </div>
  </div>

  <!-- TAB 4: DOCUMENTOS -->
  <div id="tab-docs" class="tab-pane">
    <div class="card">
      <div class="label"><span>📝 Enviar Nota o Enlace al PC</span></div>
      <textarea id="note-inp" rows="2" placeholder="Escribe una nota rápida o pega un enlace para el PC..." style="width:100%;background:var(--surface-2);border:1px solid rgba(255,93,162,0.22);border-radius:14px;padding:10px 12px;color:var(--text);font-size:13.5px;outline:none;resize:none"></textarea>
      <div class="row">
        <button class="accent" style="flex:1" onclick="sendNoteOrClip('add_note')">📝 Guardar en Notas</button>
        <button class="pink" style="flex:1" onclick="sendNoteOrClip('add_clip')">📋 Guardar en Clips</button>
      </div>
      <div id="note-status" class="status"></div>
    </div>

    <div class="card">
      <div class="label"><span>Archivos enviados desde Ordenador</span><button class="mini" onclick="loadState()">↻</button></div>
      <div id="outbox-box" style="display:flex;flex-direction:column;gap:8px"></div>
    </div>

    <div class="card">
      <div class="label">Enviar archivo al PC (Mesita Kirby)</div>
      <input id="file-inp" type="file" multiple />
      <button class="accent" onclick="uploadFiles()">⬆️ Subir al PC (o guardar en cola)</button>
      <div id="up-status" class="status"></div>
      <div id="queue-box" style="display:flex;flex-direction:column;gap:6px"></div>
    </div>

    <div class="card">
      <div class="label"><span>⏳ Lista de espera para el PC</span><button class="mini" onclick="renderQueue()">↻</button></div>
      <div id="actions-queue-box" style="display:flex;flex-direction:column;gap:6px"></div>
    </div>

    <div class="card">
      <div class="label"><span>Archivos en la Mesita del PC</span><button class="mini" onclick="loadState()">↻</button></div>
      <div id="shelf-box" style="display:flex;flex-direction:column;gap:8px"></div>
    </div>
  </div>

  <script>
    let allMonitors = [];
    let allApps = [];
    let selectedMonitor = 0;
    let liveScreenTimer = null;

    function switchTab(name, btn) {
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.getElementById('tab-' + name).classList.add('active');
      if (btn) btn.classList.add('active');
      if (name === 'browser') refreshScreen();
    }

    const QUEUEABLE_CMDS = { open_url: '🌐 Abrir web', mode: '⚡ Activar modo', launch_app: '🚀 Abrir app', add_note: '📝 Nota', add_clip: '📋 Clip', remote_type: '⌨️ Texto' };

    async function cmd(action, val, label) {
      try {
        const res = await fetch('/api/cmd', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, value: val })
        });
        if (!res.ok) throw new Error('offline');
        return true;
      } catch {
        if (QUEUEABLE_CMDS[action]) {
          const pretty = label || (QUEUEABLE_CMDS[action] + ': ' + (typeof val === 'string' ? val.slice(0, 36) : 'pendiente'));
          await queueActionOffline(action, val, pretty);
          renderQueue();
          updateOfflineBadgeCount();
          return false;
        }
        return false;
      }
    }

    async function sendNoteOrClip(kind) {
      const inp = document.getElementById('note-inp');
      const st = document.getElementById('note-status');
      const txt = (inp.value || '').trim();
      if (!txt) return;
      const ok = await cmd(kind, txt, (kind === 'add_note' ? '📝 Nota: ' : '📋 Clip: ') + txt.slice(0, 32));
      inp.value = '';
      st.textContent = ok
        ? '✓ ¡Enviado al ordenador!'
        : '⏳ PC apagado: guardado en lista de espera';
      setTimeout(() => { if (st) st.textContent = ''; }, 3500);
    }

    async function loadState() {
      const badge = document.getElementById('conn-badge');
      try {
        const res = await fetch('/api/state?t=' + Date.now(), { cache: 'no-store' });
        const data = await res.json();
        badge.textContent = 'En línea';
        badge.style.background = 'rgba(74,222,128,0.15)';
        badge.style.color = '#4ade80';
        try { localStorage.setItem('kirby_cached_meta', JSON.stringify({ modes: data.modes || [], quickApps: data.quickApps || [] })); } catch {}
        flushOfflineQueue();

        allMonitors = data.monitors || [{ index: 0, label: 'Pantalla 1' }];
        renderScreenMonitors();
        if (typeof data.masterVolume === 'number') {
          document.getElementById('vol').value = data.masterVolume;
          document.getElementById('vol-lbl').textContent = data.masterVolume + '%';
        }
        const micBtn = document.getElementById('btn-mic');
        if (micBtn) micBtn.textContent = data.micMuted ? '🔇 Micro Silenciado' : '🎙️ Mute Micro';

        // Audio devices
        const devBox = document.getElementById('audio-devices-box');
        devBox.innerHTML = '';
        (data.audioDevices || []).forEach((d) => {
          const b = document.createElement('button');
          b.className = 'mini' + (d.id === data.activeAudioDeviceId ? ' accent' : '');
          b.textContent = d.name;
          b.onclick = () => cmd('audio_device', d.id).then(loadState);
          devBox.appendChild(b);
        });

        // Per-app volume
        const aaBox = document.getElementById('audio-apps-box');
        aaBox.innerHTML = '';
        if (!data.audioApps || !data.audioApps.length) {
          aaBox.innerHTML = '<div class="item-sub">No hay apps reproduciendo audio</div>';
        } else {
          data.audioApps.forEach((a) => {
            const wrap = document.createElement('div');
            wrap.className = 'item-row';
            const top = document.createElement('div');
            top.className = 'item-top';
            top.innerHTML = '<span class="item-title">' + esc(a.name) + '</span><span style="font-size:12px;color:#38bdf8">' + a.volume + '%</span>';
            const rng = document.createElement('input');
            rng.type = 'range';
            rng.min = 0;
            rng.max = 100;
            rng.value = a.volume;
            rng.oninput = () => { top.lastChild.textContent = rng.value + '%'; };
            rng.onchange = () => cmd('app_volume', { pid: a.pid, volume: Number(rng.value) });
            wrap.append(top, rng);
            aaBox.appendChild(wrap);
          });
        }

        // Modes
        const mBox = document.getElementById('modes-box');
        mBox.innerHTML = '';
        (data.modes || []).forEach((m) => {
          const b = document.createElement('button');
          b.textContent = (m.emoji || '') + ' ' + m.name;
          if (m.id === data.activeModeId) b.className = 'accent';
          b.onclick = () => cmd('mode', m.id).then(loadState);
          mBox.appendChild(b);
        });

        // Quick apps
        const qBox = document.getElementById('quick-apps-box');
        qBox.innerHTML = '';
        (data.quickApps || []).forEach((name) => {
          const b = document.createElement('button');
          b.className = 'mini';
          b.textContent = '🚀 ' + name;
          b.onclick = () => cmd('launch_app', name).then(() => setTimeout(loadWindows, 700));
          qBox.appendChild(b);
        });

        // Mobile outbox
        const oBox = document.getElementById('outbox-box');
        oBox.innerHTML = '';
        if (!data.mobileOutbox || data.mobileOutbox.length === 0) {
          oBox.innerHTML = '<div style="color:#71717a;font-size:13px">Sin archivos enviados todavía</div>';
        } else {
          data.mobileOutbox.forEach((f) => {
            const r = document.createElement('div');
            r.className = 'file-row';
            r.innerHTML = '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">📄 ' + esc(f.name) + '</span>' +
              '<div style="display:flex;gap:6px;flex-shrink:0">' +
              '<a class="dl" target="_blank" href="/api/view?id=' + encodeURIComponent(f.id) + '">👁️ Ver</a>' +
              '<a class="dl" href="/api/download?id=' + encodeURIComponent(f.id) + '">⬇️</a>' +
              '<button class="mini danger" onclick="delOutbox(\\'' + esc(f.id) + '\\')">🗑</button>' +
              '</div>';
            oBox.appendChild(r);
          });
        }

        // Shelf
        const sBox = document.getElementById('shelf-box');
        sBox.innerHTML = '';
        if (!data.fileShelf || data.fileShelf.length === 0) {
          sBox.innerHTML = '<div style="color:#71717a;font-size:13px">No hay archivos en la mesita</div>';
        } else {
          data.fileShelf.forEach((f) => {
            const r = document.createElement('div');
            r.className = 'file-row';
            r.innerHTML = '<span>📄 ' + esc(f.name) + '</span><a class="dl" href="/api/download?id=' + encodeURIComponent(f.id) + '">Descargar</a>';
            sBox.appendChild(r);
          });
        }
      } catch {
        updateOfflineBadgeCount();
        try {
          const cached = JSON.parse(localStorage.getItem('kirby_cached_meta') || 'null');
          if (cached && !document.getElementById('modes-box').children.length) {
            const mBox = document.getElementById('modes-box');
            (cached.modes || []).forEach((m) => {
              const b = document.createElement('button');
              b.className = 'mini';
              b.textContent = (m.emoji || '') + ' ' + m.name;
              b.onclick = () => cmd('mode', m.id, '⚡ Modo ' + m.name);
              mBox.appendChild(b);
            });
          }
        } catch {}
      }
    }

    async function delOutbox(id) {
      await fetch('/api/outbox-delete?id=' + encodeURIComponent(id), { method: 'POST' });
      loadState();
    }

    async function loadWindows() {
      const box = document.getElementById('win-box');
      box.innerHTML = '<div class="item-sub">Cargando ventanas...</div>';
      try {
        const res = await fetch('/api/windows?t=' + Date.now(), { cache: 'no-store' });
        const data = await res.json();
        const wins = data.windows || [];
        box.innerHTML = '';
        if (!wins.length) {
          box.innerHTML = '<div class="item-sub">No hay ventanas visibles</div>';
          return;
        }
        wins.forEach((w) => {
          const row = document.createElement('div');
          row.className = 'item-row';
          const top = document.createElement('div');
          top.className = 'item-top';
          const info = document.createElement('div');
          info.style.minWidth = '0';
          info.innerHTML = '<div class="item-title">' + (w.isForeground ? '🟢 ' : '') + esc(w.title) + '</div><div class="item-sub">' + esc(w.name) + '</div>';
          top.appendChild(info);

          const btns = document.createElement('div');
          btns.className = 'row';
          const toggleBtn = document.createElement('button');
          if (w.isForeground) {
            toggleBtn.className = 'mini warn';
            toggleBtn.textContent = 'Mandar atrás';
            toggleBtn.onclick = () => cmd('back_win', w.hwnd).then(() => setTimeout(loadWindows, 250));
          } else {
            toggleBtn.className = 'mini accent';
            toggleBtn.textContent = 'Traer';
            toggleBtn.onclick = () => cmd('focus_win', w.hwnd).then(() => setTimeout(loadWindows, 250));
          }
          btns.appendChild(toggleBtn);

          allMonitors.forEach((mon, idx) => {
            const mBtn = document.createElement('button');
            mBtn.className = 'mini';
            mBtn.textContent = 'P' + (idx + 1);
            mBtn.onclick = () => cmd('move_win', { hwnd: w.hwnd, monitorIndex: idx }).then(() => setTimeout(loadWindows, 300));
            btns.appendChild(mBtn);
          });

          row.append(top, btns);
          box.appendChild(row);
        });
      } catch {
        box.innerHTML = '<div class="item-sub">Sin conexión con el PC</div>';
      }
    }

    async function loadApps() {
      try {
        const res = await fetch('/api/apps?t=' + Date.now(), { cache: 'no-store' });
        const data = await res.json();
        allApps = data.apps || [];
        renderFilteredApps();
      } catch {}
    }

    function renderFilteredApps() {
      const q = (document.getElementById('app-filter').value || '').trim().toLowerCase();
      const box = document.getElementById('apps-box');
      box.innerHTML = '';
      if (!q && !allApps.length) return;
      const list = (q ? allApps.filter((a) => a.name.toLowerCase().includes(q) || (a.process || '').toLowerCase().includes(q)) : allApps).slice(0, 18);
      list.forEach((a) => {
        const r = document.createElement('div');
        r.className = 'file-row';
        const span = document.createElement('span');
        span.textContent = a.name;
        const b = document.createElement('button');
        b.className = 'mini accent';
        b.textContent = 'Abrir';
        b.onclick = () => cmd('launch_app', a.target || a.name).then(() => setTimeout(loadWindows, 800));
        r.append(span, b);
        box.appendChild(r);
      });
    }

    function openDirectUrl() {
      let val = (document.getElementById('web-inp').value || '').trim();
      if (!val) return;
      if (!/^https?:\\/\\//i.test(val)) val = 'https://' + val;
      cmd('open_url', val);
    }

    async function doSearch() {
      const q = (document.getElementById('web-inp').value || '').trim();
      if (!q) return;
      const box = document.getElementById('search-results');
      box.innerHTML = '<div class="item-sub">Buscando en la web...</div>';
      const res = await fetch('/api/search?q=' + encodeURIComponent(q));
      const data = await res.json();
      box.innerHTML = '';
      if (!data.results || !data.results.length) {
        box.innerHTML = '<div class="item-sub">Sin resultados. Prueba con URL directa.</div>';
        return;
      }
      data.results.forEach((item) => {
        const row = document.createElement('div');
        row.className = 'item-row';
        row.style.cursor = 'pointer';
        row.innerHTML = '<div class="item-title" style="color:#38bdf8">' + esc(item.title) + '</div><div class="item-sub">' + esc(item.url) + '</div>';
        row.onclick = () => cmd('open_url', item.url);
        box.appendChild(row);
      });
    }

    let liveKbdActive = false;
    const heldMods = { alt: false, ctrl: false, shift: false, win: false };
    let heldSafetyTimer = null;

    function setKbdStatus(msg) {
      const el = document.getElementById('kbd-status');
      if (el) el.textContent = msg;
    }

    function updateModButtons() {
      ['alt', 'ctrl', 'shift', 'win'].forEach((m) => {
        const b = document.getElementById('mod-' + m);
        if (b) b.classList.toggle('held', Boolean(heldMods[m]));
      });
      const atBtn = document.getElementById('btn-alttab-hold');
      if (atBtn) atBtn.classList.toggle('held', Boolean(heldMods.alt));
    }

    function bumpHeldSafety() {
      clearTimeout(heldSafetyTimer);
      if (heldMods.alt || heldMods.ctrl || heldMods.shift || heldMods.win) {
        heldSafetyTimer = setTimeout(() => {
          releaseAllMods();
          setKbdStatus('Auto-soltado por seguridad (25s sin uso)');
        }, 25000);
      }
    }

    async function toggleHoldMod(mod) {
      const next = !heldMods[mod];
      heldMods[mod] = next;
      updateModButtons();
      await cmd('remote_hold', { key: mod, down: next });
      setKbdStatus(next ? (mod.toUpperCase() + ' mantenido en el PC') : (mod.toUpperCase() + ' soltado'));
      bumpHeldSafety();
    }

    let kbdPeekTimer = null;
    function toggleKbdScreenPeek() {
      const img = document.getElementById('kbd-screen-img');
      const btn = document.getElementById('btn-kbd-peek');
      if (!img || !btn) return;
      if (kbdPeekTimer) {
        clearInterval(kbdPeekTimer);
        kbdPeekTimer = null;
        img.style.display = 'none';
        btn.className = 'mini';
        btn.textContent = 'Ver pantalla';
      } else {
        const tick = () => { img.src = '/api/screen?monitor=' + selectedMonitor + '&t=' + Date.now(); };
        img.style.display = 'block';
        tick();
        kbdPeekTimer = setInterval(tick, 1400);
        btn.className = 'mini accent';
        btn.textContent = 'Ocultar';
      }
    }

    async function startAltTabStepper() {
      if (!heldMods.alt) {
        heldMods.alt = true;
        updateModButtons();
        await cmd('remote_hold', { key: 'alt', down: true });
      }
      await cmd('remote_combo', { modifiers: [], key: 'tab', repeat: 1 });
      setKbdStatus('Alt mantenido · +Tab enviado (pulsa +Tab o Soltar Alt)');
      bumpHeldSafety();
    }

    async function releaseAllMods() {
      clearTimeout(heldSafetyTimer);
      heldMods.alt = false;
      heldMods.ctrl = false;
      heldMods.shift = false;
      heldMods.win = false;
      updateModButtons();
      await cmd('remote_hold', { key: 'release_all', down: false });
      setKbdStatus('Todas las teclas soltadas');
    }

    async function sendCombo(modifiers, key, repeat = 1) {
      await cmd('remote_combo', { modifiers, key, repeat });
      const parts = [...modifiers.map((m) => m.toUpperCase()), key.toUpperCase()].join(' + ');
      setKbdStatus('Enviado: ' + parts + (repeat > 1 ? ' ×' + repeat : ''));
      bumpHeldSafety();
    }

    function sendKbdText(withEnter) {
      const inp = document.getElementById('kbd-text-inp');
      const txt = inp.value;
      if (!txt) return;
      cmd('remote_type', { text: txt, enter: Boolean(withEnter) });
      setKbdStatus('Texto enviado (' + txt.length + ' car.)');
      inp.value = '';
    }

    function toggleLiveKeyboard() {
      liveKbdActive = !liveKbdActive;
      const btn = document.getElementById('btn-live-kbd');
      const pill = document.getElementById('kbd-live-pill');
      if (btn) {
        btn.classList.toggle('active', liveKbdActive);
        btn.textContent = liveKbdActive ? '🟢 Teclado en Vivo ACTIVO (clic para pausar)' : '⌨️ Activar captura de teclado';
      }
      if (pill) {
        pill.textContent = liveKbdActive ? '● ACTIVO' : 'Apagado';
        pill.style.color = liveKbdActive ? '#4ade80' : 'var(--muted)';
      }
      if (!liveKbdActive) {
        releaseAllMods();
      } else {
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        setKbdStatus('Listo: escribe en tu portátil y aparecerá en el PC');
      }
    }

    const SPECIAL_KEYS = {
      Enter: 'enter', Tab: 'tab', Backspace: 'backspace', Delete: 'delete',
      Escape: 'escape', ' ': 'space', ArrowUp: 'up', ArrowDown: 'down',
      ArrowLeft: 'left', ArrowRight: 'right', Home: 'home', End: 'end',
      PageUp: 'pgup', PageDown: 'pgdn', Insert: 'insert',
      F1: 'f1', F2: 'f2', F3: 'f3', F4: 'f4', F5: 'f5', F6: 'f6',
      F7: 'f7', F8: 'f8', F9: 'f9', F10: 'f10', F11: 'f11', F12: 'f12'
    };

    window.addEventListener('keydown', (e) => {
      if (!liveKbdActive) return;
      const tag = (e.target && e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return;

      e.preventDefault();
      e.stopPropagation();

      const physMods = [];
      if (e.ctrlKey && !heldMods.ctrl) physMods.push('ctrl');
      if (e.altKey && !heldMods.alt) physMods.push('alt');
      if (e.shiftKey && !heldMods.shift) physMods.push('shift');
      if (e.metaKey && !heldMods.win) physMods.push('win');

      const mappedSpecial = SPECIAL_KEYS[e.key];
      if (mappedSpecial) {
        cmd('remote_combo', { modifiers: physMods, key: mappedSpecial, repeat: 1 });
        setKbdStatus('Tecla: ' + (physMods.length ? physMods.join('+').toUpperCase() + '+' : '') + mappedSpecial.toUpperCase());
        if ((mappedSpecial === 'enter' || mappedSpecial === 'escape') && heldMods.alt) {
          releaseAllMods();
        } else {
          bumpHeldSafety();
        }
        return;
      }

      if (e.key && e.key.length === 1) {
        const hasCommandMod = e.ctrlKey || e.altKey || e.metaKey || heldMods.ctrl || heldMods.alt || heldMods.win;
        if (hasCommandMod) {
          cmd('remote_combo', { modifiers: physMods, key: e.key.toLowerCase(), repeat: 1 });
          setKbdStatus('Atajo: ' + (physMods.length ? physMods.join('+').toUpperCase() + '+' : '') + e.key.toUpperCase());
        } else {
          cmd('remote_char', e.key);
          setKbdStatus('Escribiendo: ' + e.key);
        }
        bumpHeldSafety();
      }
    });

    window.addEventListener('blur', () => {
      if (heldMods.alt || heldMods.ctrl || heldMods.shift || heldMods.win) {
        releaseAllMods();
      }
    });

    function sendTypeText() {
      const inp = document.getElementById('type-inp');
      const txt = inp.value;
      if (!txt) return;
      cmd('remote_type', { text: txt, enter: true });
      inp.value = '';
    }

    function renderScreenMonitors() {
      const box = document.getElementById('screen-monitors');
      if (!box) return;
      box.innerHTML = '';
      allMonitors.forEach((m, idx) => {
        const b = document.createElement('button');
        b.className = 'mini' + (idx === selectedMonitor ? ' accent' : '');
        b.textContent = 'Pantalla ' + (idx + 1);
        b.onclick = () => {
          selectedMonitor = idx;
          renderScreenMonitors();
          refreshScreen();
        };
        box.appendChild(b);
      });
    }

    function refreshScreen() {
      const img = document.getElementById('screen-img');
      if (!img) return;
      img.src = '/api/screen?monitor=' + selectedMonitor + '&t=' + Date.now();
    }

    function toggleLiveScreen() {
      const btn = document.getElementById('btn-live-screen');
      if (liveScreenTimer) {
        clearInterval(liveScreenTimer);
        liveScreenTimer = null;
        btn.className = 'mini';
        btn.textContent = '▶ Auto';
      } else {
        refreshScreen();
        liveScreenTimer = setInterval(refreshScreen, 2000);
        btn.className = 'mini accent';
        btn.textContent = '⏸ Live';
      }
    }

    function openQueueDb() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open('kirby_mobile_queue', 2);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id', autoIncrement: true });
          if (!db.objectStoreNames.contains('actions')) db.createObjectStore('actions', { keyPath: 'id', autoIncrement: true });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }

    async function queueFileOffline(name, buf) {
      const db = await openQueueDb();
      return new Promise((resolve) => {
        const tx = db.transaction('files', 'readwrite');
        tx.objectStore('files').add({ name, buf });
        tx.oncomplete = () => resolve();
      });
    }

    async function queueActionOffline(action, value, label) {
      const db = await openQueueDb();
      return new Promise((resolve) => {
        const tx = db.transaction('actions', 'readwrite');
        tx.objectStore('actions').add({ action, value, label, createdAt: Date.now() });
        tx.oncomplete = () => resolve();
      });
    }

    async function removeQueuedItem(storeName, id) {
      const db = await openQueueDb();
      await new Promise((resolve) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(id);
        tx.oncomplete = () => resolve();
      });
      renderQueue();
      updateOfflineBadgeCount();
    }

    async function updateOfflineBadgeCount() {
      const badge = document.getElementById('conn-badge');
      if (!badge) return;
      let total = 0;
      try {
        const db = await openQueueDb();
        for (const s of ['files', 'actions']) {
          const arr = await new Promise((r) => {
            const req = db.transaction(s, 'readonly').objectStore(s).getAll();
            req.onsuccess = () => r(req.result || []);
            req.onerror = () => r([]);
          });
          total += arr.length;
        }
      } catch {}
      badge.textContent = total > 0 ? 'PC Apagado · ' + total + ' en cola' : 'PC Apagado (Modo Cola)';
      badge.style.background = 'rgba(245,158,11,0.18)';
      badge.style.color = '#fcd34d';
      badge.style.borderColor = 'rgba(245,158,11,0.35)';
    }

    async function renderQueue() {
      const box = document.getElementById('queue-box');
      const actBox = document.getElementById('actions-queue-box');
      try {
        const db = await openQueueDb();
        if (box) {
          const files = await new Promise((resolve) => {
            const req = db.transaction('files', 'readonly').objectStore('files').getAll();
            req.onsuccess = () => resolve(req.result || []);
          });
          box.innerHTML = '';
          files.forEach((it) => {
            const row = document.createElement('div');
            row.className = 'file-row';
            row.innerHTML = '<span>⏳ ' + esc(it.name) + '</span>';
            const del = document.createElement('button');
            del.className = 'mini danger';
            del.textContent = '✕';
            del.onclick = () => removeQueuedItem('files', it.id);
            row.appendChild(del);
            box.appendChild(row);
          });
        }
        if (actBox) {
          const actions = await new Promise((resolve) => {
            const req = db.transaction('actions', 'readonly').objectStore('actions').getAll();
            req.onsuccess = () => resolve(req.result || []);
          });
          actBox.innerHTML = '';
          if (!actions.length) {
            actBox.innerHTML = '<div style="color:#71717a;font-size:12.5px">Sin notas, enlaces ni comandos en espera</div>';
          } else {
            actions.forEach((it) => {
              const row = document.createElement('div');
              row.className = 'file-row';
              row.innerHTML = '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">⏳ ' + esc(it.label || it.action) + '</span>';
              const del = document.createElement('button');
              del.className = 'mini danger';
              del.textContent = '✕';
              del.onclick = () => removeQueuedItem('actions', it.id);
              row.appendChild(del);
              actBox.appendChild(row);
            });
          }
        }
      } catch {}
    }

    let flushing = false;
    async function flushOfflineQueue() {
      if (flushing) return;
      flushing = true;
      let sentAny = false;
      try {
        const db = await openQueueDb();
        const files = await new Promise((resolve) => {
          const req = db.transaction('files', 'readonly').objectStore('files').getAll();
          req.onsuccess = () => resolve(req.result || []);
        });
        for (const it of files) {
          const r = await fetch('/api/upload?name=' + encodeURIComponent(it.name), { method: 'POST', body: it.buf });
          if (r.ok) {
            sentAny = true;
            await new Promise((resolve) => {
              const tx = db.transaction('files', 'readwrite');
              tx.objectStore('files').delete(it.id);
              tx.oncomplete = () => resolve();
            });
          }
        }

        const actions = await new Promise((resolve) => {
          const req = db.transaction('actions', 'readonly').objectStore('actions').getAll();
          req.onsuccess = () => resolve(req.result || []);
        });
        for (const act of actions) {
          const r = await fetch('/api/cmd', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: act.action, value: act.value })
          });
          if (r.ok) {
            sentAny = true;
            await new Promise((resolve) => {
              const tx = db.transaction('actions', 'readwrite');
              tx.objectStore('actions').delete(act.id);
              tx.oncomplete = () => resolve();
            });
          }
        }
        renderQueue();
        if (sentAny) {
          const st = document.getElementById('note-status');
          if (st) {
            st.textContent = '✓ ¡Lista de espera sincronizada con tu PC!';
            setTimeout(() => { if (st) st.textContent = ''; }, 4000);
          }
        }
      } catch {}
      flushing = false;
    }

    async function uploadFiles() {
      const inp = document.getElementById('file-inp');
      const st = document.getElementById('up-status');
      if (!inp.files.length) return;
      st.textContent = 'Subiendo...';
      let queued = 0;
      for (const file of inp.files) {
        const buf = await file.arrayBuffer();
        try {
          const r = await fetch('/api/upload?name=' + encodeURIComponent(file.name), {
            method: 'POST',
            body: buf
          });
          if (!r.ok) throw new Error('offline');
        } catch {
          await queueFileOffline(file.name, buf);
          queued++;
        }
      }
      inp.value = '';
      st.textContent = queued > 0
        ? '⏳ PC desconectado: ' + queued + ' archivo(s) en cola (se enviarán al conectar)'
        : '✓ ¡Enviado a la Mesita de Kirby!';
      renderQueue();
      loadState();
    }

    function esc(s) {
      return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    loadState().then(() => { loadWindows(); loadApps(); renderQueue(); });
    setInterval(loadState, 4000);
  </script>
</body>
</html>`;
}

function startMobileServer(handlers) {
  if (server) return getServerUrl();

  server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(getMobileHtml());
    }

    if (req.method === 'GET' && url.pathname === '/manifest.json') {
      res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({
        name: 'Control Kirby',
        short_name: 'Kirby',
        start_url: '/',
        display: 'standalone',
        background_color: '#0c0812',
        theme_color: '#ff4fa8',
        icons: [{ src: '/icon.png', sizes: '256x256', type: 'image/png' }]
      }));
    }

    if (req.method === 'GET' && url.pathname === '/sw.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(`
const CACHE = 'kirby-mobile-v1';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/icon.png'])));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request).then((resp) => {
      const copy = resp.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return resp;
    }).catch(() => caches.match(e.request))
  );
});
      `.trim());
    }

    if (req.method === 'GET' && (url.pathname === '/icon.png' || url.pathname === '/favicon.ico')) {
      const iconPath = path.join(__dirname, '..', '..', 'assets', 'kirby', 'kirby-icon.png').replace('app.asar', 'app.asar.unpacked');
      if (fs.existsSync(iconPath)) {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
        return fs.createReadStream(iconPath).pipe(res);
      }
      res.writeHead(404);
      return res.end();
    }

    if (req.method === 'GET' && url.pathname === '/api/state') {
      const data = await handlers.getState();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(data));
    }

    if (req.method === 'GET' && url.pathname === '/api/windows') {
      const windows = handlers.getWindows ? await handlers.getWindows() : [];
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ windows }));
    }

    if (req.method === 'GET' && url.pathname === '/api/apps') {
      const apps = handlers.getApps ? await handlers.getApps() : [];
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ apps }));
    }

    if (req.method === 'GET' && url.pathname === '/api/screen') {
      const monitorIdx = Number(url.searchParams.get('monitor') || 0);
      const buf = handlers.captureScreen ? await handlers.captureScreen(monitorIdx) : null;
      if (!buf) {
        res.writeHead(404);
        return res.end('No screen');
      }
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
      return res.end(buf);
    }

    if (req.method === 'GET' && url.pathname === '/api/search') {
      const q = url.searchParams.get('q') || '';
      const results = await searchDuckDuckGo(q);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ results }));
    }

    if (req.method === 'GET' && url.pathname === '/api/view') {
      const id = url.searchParams.get('id');
      const file = handlers.getShelfFile(id);
      if (!file || !fs.existsSync(file.path)) {
        res.writeHead(404);
        return res.end('Not found');
      }
      const ext = path.extname(file.name).toLowerCase();
      const mimeMap = {
        '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
        '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
        '.json': 'application/json; charset=utf-8', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg'
      };
      res.writeHead(200, {
        'Content-Disposition': `inline; filename="${encodeURIComponent(file.name)}"`,
        'Content-Type': mimeMap[ext] || 'application/octet-stream'
      });
      return fs.createReadStream(file.path).pipe(res);
    }

    if (req.method === 'POST' && url.pathname === '/api/outbox-delete') {
      const id = url.searchParams.get('id');
      if (handlers.deleteOutboxFile) handlers.deleteOutboxFile(id);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }

    if (req.method === 'GET' && url.pathname === '/api/download') {
      const id = url.searchParams.get('id');
      const file = handlers.getShelfFile(id);
      if (!file || !fs.existsSync(file.path)) {
        res.writeHead(404);
        return res.end('Not found');
      }
      res.writeHead(200, {
        'Content-Disposition': `attachment; filename="${encodeURIComponent(file.name)}"`,
        'Content-Type': 'application/octet-stream'
      });
      return fs.createReadStream(file.path).pipe(res);
    }

    if (req.method === 'POST' && url.pathname === '/api/upload') {
      const name = path.basename(url.searchParams.get('name') || `movil_${Date.now()}`);
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const buf = Buffer.concat(chunks);
        handlers.saveUploadedFile(name, buf);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/cmd') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', async () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf-8'));
          await handlers.handleCommand(body);
        } catch {}
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  server.listen(PORT, '0.0.0.0');
  return getServerUrl();
}

function stopMobileServer() {
  if (server) {
    try { server.close(); } catch {}
    server = null;
  }
}

function getServerUrl() {
  return `http://${getLocalIp()}:${PORT}`;
}

module.exports = {
  startMobileServer,
  stopMobileServer,
  getServerUrl,
  generateQrSvg
};
