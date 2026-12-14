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
  <title>Kirby Remote</title>
  <link rel="icon" type="image/png" href="/icon.png" />
  <link rel="apple-touch-icon" href="/icon.png" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
    body { background: #09090b; color: #fafafa; padding: 14px; display: flex; flex-direction: column; gap: 12px; max-width: 520px; margin: 0 auto; padding-bottom: 36px; }
    h1 { font-size: 18px; font-weight: 700; display: flex; align-items: center; justify-content: space-between; }
    .badge { font-size: 11px; background: rgba(74,222,128,0.15); color: #4ade80; padding: 4px 9px; border-radius: 999px; font-weight: 600; }
    .tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; background: #141417; padding: 5px; border-radius: 16px; border: 1px solid rgba(255,255,255,0.08); position: sticky; top: 8px; z-index: 20; }
    .tab-btn { background: transparent; color: #a1a1aa; border-radius: 12px; padding: 9px 4px; font-size: 11.5px; font-weight: 600; display: flex; flex-direction: column; align-items: center; gap: 3px; }
    .tab-btn.active { background: #272730; color: #fff; box-shadow: 0 2px 8px rgba(0,0,0,0.35); }
    .tab-pane { display: none; flex-direction: column; gap: 12px; }
    .tab-pane.active { display: flex; }
    .card { background: #141417; border: 1px solid rgba(255,255,255,0.08); border-radius: 18px; padding: 13px; display: flex; flex-direction: column; gap: 10px; }
    .label { font-size: 11px; color: #a1a1aa; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 700; display: flex; justify-content: space-between; align-items: center; }
    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    button { border: none; border-radius: 12px; padding: 10px 12px; font-size: 13px; font-weight: 600; background: #1f1f24; color: #fafafa; cursor: pointer; }
    button:active { transform: scale(0.96); }
    button.accent { background: #38bdf8; color: #000; }
    button.pink { background: #ff5da2; color: #fff; }
    button.danger { background: rgba(239,68,68,0.2); color: #f87171; }
    button.warn { background: rgba(250,204,21,0.2); color: #facc15; }
    button.mini { padding: 6px 9px; font-size: 11.5px; border-radius: 9px; }
    input[type="text"], input[type="search"] { width: 100%; background: #1c1c22; border: 1px solid rgba(255,255,255,0.1); border-radius: 11px; padding: 10px 12px; color: #fff; font-size: 14px; outline: none; }
    input[type="text"]:focus, input[type="search"]:focus { border-color: #38bdf8; }
    input[type="range"] { width: 100%; accent-color: #38bdf8; height: 6px; }
    .item-row { display: flex; flex-direction: column; gap: 7px; background: #1b1b20; padding: 10px 11px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.05); }
    .item-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .item-title { font-size: 13px; font-weight: 600; color: #f4f4f5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .item-sub { font-size: 11px; color: #71717a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .file-row { display: flex; justify-content: space-between; align-items: center; background: #1c1c21; padding: 10px 12px; border-radius: 12px; font-size: 13px; gap: 8px; }
    a.dl { color: #38bdf8; text-decoration: none; font-weight: 600; }
    .status { font-size: 12px; color: #4ade80; min-height: 16px; }
    .scroll-box { display: flex; flex-direction: column; gap: 8px; max-height: 270px; overflow-y: auto; }
    .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; }
    .screen-preview { width: 100%; border-radius: 12px; border: 1px solid rgba(255,255,255,0.1); background: #000; display: block; object-fit: contain; min-height: 140px; }
  </style>
</head>
<body>
  <h1><span style="display:flex;align-items:center;gap:8px"><img src="/icon.png" alt="Kirby" style="width:24px;height:24px;image-rendering:pixelated" /> Kirby Remote</span><span id="conn-badge" class="badge">En línea</span></h1>

  <div class="tabs">
    <button class="tab-btn active" onclick="switchTab('audio', this)"><span>🔊</span><span>Audio</span></button>
    <button class="tab-btn" onclick="switchTab('apps', this)"><span>🪟</span><span>Apps</span></button>
    <button class="tab-btn" onclick="switchTab('browser', this)"><span>🌐</span><span>Navegador</span></button>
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

  <!-- TAB 3: NAVEGADOR & YOUTUBE -->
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

    async function cmd(action, val) {
      await fetch('/api/cmd', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, value: val })
      });
    }

    async function loadState() {
      const badge = document.getElementById('conn-badge');
      try {
        const res = await fetch('/api/state?t=' + Date.now(), { cache: 'no-store' });
        const data = await res.json();
        badge.textContent = 'En línea';
        badge.style.background = 'rgba(74,222,128,0.15)';
        badge.style.color = '#4ade80';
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
        badge.textContent = 'PC desconectado';
        badge.style.background = 'rgba(239,68,68,0.2)';
        badge.style.color = '#f87171';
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
        const req = indexedDB.open('kirby_mobile_queue', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('files', { keyPath: 'id', autoIncrement: true });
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

    async function renderQueue() {
      const box = document.getElementById('queue-box');
      if (!box) return;
      try {
        const db = await openQueueDb();
        const items = await new Promise((resolve) => {
          const tx = db.transaction('files', 'readonly');
          const req = tx.objectStore('files').getAll();
          req.onsuccess = () => resolve(req.result || []);
        });
        box.innerHTML = '';
        items.forEach((it) => {
          const d = document.createElement('div');
          d.className = 'item-sub';
          d.textContent = '⏳ En cola: ' + it.name;
          box.appendChild(d);
        });
      } catch {}
    }

    let flushing = false;
    async function flushOfflineQueue() {
      if (flushing) return;
      flushing = true;
      try {
        const db = await openQueueDb();
        const items = await new Promise((resolve) => {
          const tx = db.transaction('files', 'readonly');
          const req = tx.objectStore('files').getAll();
          req.onsuccess = () => resolve(req.result || []);
        });
        for (const it of items) {
          const r = await fetch('/api/upload?name=' + encodeURIComponent(it.name), { method: 'POST', body: it.buf });
          if (r.ok) {
            await new Promise((resolve) => {
              const tx = db.transaction('files', 'readwrite');
              tx.objectStore('files').delete(it.id);
              tx.oncomplete = () => resolve();
            });
          }
        }
        renderQueue();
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
