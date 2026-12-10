const http = require('http');
const fs = require('fs');
const path = require('path');
const { app, shell } = require('electron');

const REDIRECT_PORT = 48912;
const REDIRECT_URI = `http://127.0.0.1:${REDIRECT_PORT}/oauth2callback`;
const SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly'
].join(' ');

function getCredsPath() {
  return path.join(app.getPath('userData'), 'google-credentials.json');
}

function getTokensPath() {
  return path.join(app.getPath('userData'), 'google-tokens.json');
}

function readCredentials() {
  try {
    const raw = JSON.parse(fs.readFileSync(getCredsPath(), 'utf-8'));
    const cfg = raw.installed || raw.web || raw;
    if (!cfg?.client_id || !cfg?.client_secret) return null;
    return cfg;
  } catch {
    return null;
  }
}

function readTokens() {
  try {
    return JSON.parse(fs.readFileSync(getTokensPath(), 'utf-8'));
  } catch {
    return null;
  }
}

function saveTokens(tokens) {
  fs.writeFileSync(getTokensPath(), JSON.stringify(tokens, null, 2), 'utf-8');
}

function hasCredentials() {
  return Boolean(readCredentials());
}

function isConnected() {
  const t = readTokens();
  return Boolean(t && (t.access_token || t.refresh_token));
}

function saveCredentialsFromFile(srcPath) {
  const raw = fs.readFileSync(srcPath, 'utf-8');
  const parsed = JSON.parse(raw);
  const cfg = parsed.installed || parsed.web || parsed;
  if (!cfg?.client_id || !cfg?.client_secret) {
    throw new Error('Archivo credentials.json inválido');
  }
  fs.writeFileSync(getCredsPath(), raw, 'utf-8');
  return true;
}

function logout() {
  try { fs.unlinkSync(getTokensPath()); } catch {}
}

async function getValidAccessToken() {
  const creds = readCredentials();
  const tokens = readTokens();
  if (!creds || !tokens) return null;

  if (tokens.access_token && tokens.expiry_date && Date.now() < tokens.expiry_date - 60000) {
    return tokens.access_token;
  }

  if (!tokens.refresh_token) return null;

  const body = new URLSearchParams({
    client_id: creds.client_id,
    client_secret: creds.client_secret,
    refresh_token: tokens.refresh_token,
    grant_type: 'refresh_token'
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  if (!res.ok) return null;
  const data = await res.json();
  const updated = {
    ...tokens,
    access_token: data.access_token,
    expiry_date: Date.now() + (data.expires_in || 3600) * 1000
  };
  saveTokens(updated);
  return updated.access_token;
}

function startLogin() {
  const creds = readCredentials();
  if (!creds) return Promise.reject(new Error('Falta credentials.json'));

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url, `http://127.0.0.1:${REDIRECT_PORT}`);
        if (url.pathname !== '/oauth2callback') {
          res.writeHead(404);
          return res.end();
        }
        const code = url.searchParams.get('code');
        const err = url.searchParams.get('error');
        if (err || !code) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<h2>Error al conectar con Google. Puedes cerrar esta pestaña.</h2>');
          server.close();
          return reject(new Error(err || 'Cancelado'));
        }

        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code,
            client_id: creds.client_id,
            client_secret: creds.client_secret,
            redirect_uri: REDIRECT_URI,
            grant_type: 'authorization_code'
          })
        });
        const tokenData = await tokenRes.json();
        if (!tokenRes.ok || !tokenData.access_token) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<h2>No se pudo obtener el token de Google.</h2>');
          server.close();
          return reject(new Error('Token error'));
        }

        saveTokens({
          access_token: tokenData.access_token,
          refresh_token: tokenData.refresh_token,
          expiry_date: Date.now() + (tokenData.expires_in || 3600) * 1000
        });

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h2>¡Kirby Island conectado a Google! Ya puedes cerrar esta pestaña.</h2>');
        server.close();
        resolve(true);
      } catch (e) {
        server.close();
        reject(e);
      }
    });

    server.listen(REDIRECT_PORT, '127.0.0.1', () => {
      const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authUrl.searchParams.set('client_id', creds.client_id);
      authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('scope', SCOPES);
      authUrl.searchParams.set('access_type', 'offline');
      authUrl.searchParams.set('prompt', 'consent');
      shell.openExternal(authUrl.toString());
    });
  });
}

async function googleFetch(url, options = {}) {
  const token = await getValidAccessToken();
  if (!token) return null;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {})
    }
  });
  if (!res.ok) return null;
  if (res.status === 204) return true;
  return res.json();
}

const GCAL_COLORS = {
  '1': '#7986cb', '2': '#33b679', '3': '#8e24aa', '4': '#e67c73',
  '5': '#f6bf26', '6': '#f4511e', '7': '#039be5', '8': '#616161',
  '9': '#3f51b5', '10': '#0b8043', '11': '#d50000'
};

function normalizeGCalDate(startObj) {
  if (!startObj) return new Date().toISOString();
  if (startObj.dateTime) return startObj.dateTime;
  // All-day event YYYY-MM-DD -> local midnight so it never shifts day
  const [y, m, d] = String(startObj.date).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0).toISOString();
}

// CALENDAR API (ALL CALENDARS: primary + secondary calendars like Entregas/Universidad/Festivos)
async function listCalendarEvents() {
  const min = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const max = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();

  const calList = await googleFetch('https://www.googleapis.com/calendar/v3/users/me/calendarList');
  const calendars = calList?.items?.length
    ? calList.items
    : [{ id: 'primary', backgroundColor: '#3b82f6' }];

  const allEvents = [];
  await Promise.allSettled(calendars.map(async (cal) => {
    const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events?timeMin=${encodeURIComponent(min)}&timeMax=${encodeURIComponent(max)}&singleEvents=true&orderBy=startTime&maxResults=120`;
    const data = await googleFetch(url);
    if (!data?.items) return;
    for (const item of data.items) {
      const title = item.summary || 'Sin título';
      let color = GCAL_COLORS[item.colorId] || cal.backgroundColor || '#3b82f6';
      if (!item.colorId && !cal.backgroundColor && /entrega|test|examen|pec/i.test(title)) color = '#ef4444';
      allEvents.push({
        id: item.id,
        title,
        start: normalizeGCalDate(item.start),
        end: normalizeGCalDate(item.end),
        allDay: Boolean(item.start?.date && !item.start?.dateTime),
        color,
        source: 'google_api'
      });
    }
  }));

  allEvents.sort((a, b) => new Date(a.start) - new Date(b.start));
  return allEvents;
}

async function createCalendarEvent({ title, start, end }) {
  const url = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  return googleFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      summary: title,
      start: { dateTime: start },
      end: { dateTime: end }
    })
  });
}

async function deleteCalendarEvent(eventId) {
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`;
  return googleFetch(url, { method: 'DELETE' });
}

// DRIVE API
async function listDriveFiles(folderId = 'root') {
  const q = `'${folderId}' in parents and trashed = false`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,webViewLink)&orderBy=folder,name&pageSize=50`;
  const data = await googleFetch(url);
  if (!data?.files) return [];
  return data.files.map((f) => ({
    id: f.id,
    name: f.name,
    isDir: f.mimeType === 'application/vnd.google-apps.folder',
    webViewLink: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`,
    ext: f.mimeType === 'application/vnd.google-apps.folder' ? '' : path.extname(f.name).replace('.', '').toUpperCase()
  }));
}

async function uploadFileToDrive(localPath, parentId = 'root') {
  const token = await getValidAccessToken();
  if (!token || !fs.existsSync(localPath)) return null;

  const fileName = path.basename(localPath);
  const fileBuffer = fs.readFileSync(localPath);
  const boundary = `kirby_boundary_${Date.now()}`;

  const metadata = JSON.stringify({
    name: fileName,
    parents: [parentId || 'root']
  });

  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
    'utf-8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf-8');
  const body = Buffer.concat([head, fileBuffer, tail]);

  const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`
    },
    body
  });
  if (!res.ok) return null;
  return res.json();
}

module.exports = {
  hasCredentials,
  isConnected,
  saveCredentialsFromFile,
  startLogin,
  logout,
  listCalendarEvents,
  createCalendarEvent,
  deleteCalendarEvent,
  listDriveFiles,
  uploadFileToDrive
};
