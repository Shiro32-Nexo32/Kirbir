const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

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
  return new Promise((resolve) => {
    const py = `import qrcode, qrcode.image.svg, sys; img=qrcode.make(sys.argv[1], image_factory=qrcode.image.svg.SvgPathImage); print(img.to_string().decode('utf-8'))`;
    execFile('python', ['-c', py, text], { timeout: 5000, windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolve('');
      resolve(stdout.trim());
    });
  });
}

function getMobileHtml() {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
  <title>Kirby Remote</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
    body { background: #09090b; color: #fafafa; padding: 18px; display: flex; flex-direction: column; gap: 16px; max-width: 480px; margin: 0 auto; }
    h1 { font-size: 20px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
    .card { background: #141417; border: 1px solid rgba(255,255,255,0.08); border-radius: 18px; padding: 14px; display: flex; flex-direction: column; gap: 12px; }
    .label { font-size: 11.5px; color: #a1a1aa; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600; }
    .row { display: flex; gap: 10px; align-items: center; justify-content: center; flex-wrap: wrap; }
    button { border: none; border-radius: 14px; padding: 12px 16px; font-size: 14px; font-weight: 600; background: #1f1f24; color: #fafafa; cursor: pointer; }
    button:active { transform: scale(0.96); }
    button.accent { background: #38bdf8; color: #000; }
    button.danger { background: rgba(239,68,68,0.2); color: #f87171; }
    input[type="range"] { width: 100%; accent-color: #38bdf8; height: 6px; }
    .file-row { display: flex; justify-content: space-between; align-items: center; background: #1c1c21; padding: 10px 12px; border-radius: 12px; font-size: 13px; }
    a.dl { color: #38bdf8; text-decoration: none; font-weight: 600; }
    .status { font-size: 12px; color: #4ade80; min-height: 16px; }
  </style>
</head>
<body>
  <h1>🌸 Kirby Remote</h1>

  <div class="card">
    <div class="label">Mando Multimedia & Volumen</div>
    <div class="row">
      <button onclick="cmd('media', 'prev')">⏮</button>
      <button class="accent" onclick="cmd('media', 'playpause')" style="padding:14px 26px">⏯ Play / Pausa</button>
      <button onclick="cmd('media', 'next')">⏭</button>
    </div>
    <input id="vol" type="range" min="0" max="100" value="50" onchange="cmd('volume', this.value)" />
    <div class="row">
      <button onclick="cmd('mic')">🎙️ Mute Micro</button>
      <button onclick="cmd('panic')">⚠️ Pánico</button>
      <button class="danger" onclick="if(confirm('¿Suspender PC?')) cmd('sleep')">🌙 Suspender</button>
    </div>
  </div>

  <div class="card">
    <div class="label">Modos rápidos</div>
    <div id="modes-box" class="row"></div>
  </div>

  <div class="card">
    <div class="label">Enviar archivo al PC (Mesita Kirby)</div>
    <input id="file-inp" type="file" multiple />
    <button class="accent" onclick="uploadFiles()">⬆️ Subir al PC</button>
    <div id="up-status" class="status"></div>
  </div>

  <div class="card">
    <div class="label">Archivos en la Mesita del PC</div>
    <div id="shelf-box" style="display:flex;flex-direction:column;gap:8px"></div>
  </div>

  <script>
    async function cmd(action, val) {
      await fetch('/api/cmd', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, value: val })
      });
    }

    async function loadState() {
      const res = await fetch('/api/state');
      const data = await res.json();
      if (typeof data.masterVolume === 'number') {
        document.getElementById('vol').value = data.masterVolume;
      }
      const mBox = document.getElementById('modes-box');
      mBox.innerHTML = '';
      (data.modes || []).forEach((m) => {
        const b = document.createElement('button');
        b.textContent = (m.emoji || '') + ' ' + m.name;
        if (m.id === data.activeModeId) b.className = 'accent';
        b.onclick = () => cmd('mode', m.id).then(loadState);
        mBox.appendChild(b);
      });

      const sBox = document.getElementById('shelf-box');
      sBox.innerHTML = '';
      if (!data.fileShelf || data.fileShelf.length === 0) {
        sBox.innerHTML = '<div style="color:#71717a;font-size:13px">No hay archivos en la mesita</div>';
      } else {
        data.fileShelf.forEach((f) => {
          const r = document.createElement('div');
          r.className = 'file-row';
          r.innerHTML = '<span>📄 ' + f.name + '</span><a class="dl" href="/api/download?id=' + encodeURIComponent(f.id) + '">Descargar</a>';
          sBox.appendChild(r);
        });
      }
    }

    async function uploadFiles() {
      const inp = document.getElementById('file-inp');
      const st = document.getElementById('up-status');
      if (!inp.files.length) return;
      st.textContent = 'Subiendo...';
      for (const file of inp.files) {
        const buf = await file.arrayBuffer();
        await fetch('/api/upload?name=' + encodeURIComponent(file.name), {
          method: 'POST',
          body: buf
        });
      }
      inp.value = '';
      st.textContent = '✓ ¡Enviado a la Mesita de Kirby!';
      loadState();
    }

    loadState();
  </script>
</body>
</html>`;
}

function startMobileServer(handlers) {
  if (server) return getServerUrl();

  server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(getMobileHtml());
    }

    if (req.method === 'GET' && url.pathname === '/api/state') {
      const data = await handlers.getState();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(data));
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

function getServerUrl() {
  return `http://${getLocalIp()}:${PORT}`;
}

module.exports = {
  startMobileServer,
  getServerUrl,
  generateQrSvg
};
