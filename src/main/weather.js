// Lightweight zero-key weather helper using Open-Meteo (refreshed every 30 min)

let cachedCoords = null;

function mapWmoCode(code, isDay) {
  const c = Number(code);
  if (c === 0) return { emoji: isDay ? '☀️' : '🌙', desc: 'Despejado' };
  if (c === 1 || c === 2) return { emoji: isDay ? '⛅' : '☁️', desc: 'Parcialmente nublado' };
  if (c === 3) return { emoji: '☁️', desc: 'Nublado' };
  if (c === 45 || c === 48) return { emoji: '🌫️', desc: 'Niebla' };
  if ((c >= 51 && c <= 57) || (c >= 80 && c <= 82)) return { emoji: '🌦️', desc: 'Llovizna' };
  if (c >= 61 && c <= 67) return { emoji: '🌧️', desc: 'Lluvia' };
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return { emoji: '❄️', desc: 'Nieve' };
  if (c >= 95) return { emoji: '⛈️', desc: 'Tormenta' };
  return { emoji: isDay ? '🌤️' : '🌙', desc: 'Variable' };
}

async function resolveCoords() {
  if (cachedCoords) return cachedCoords;
  try {
    const res = await fetch('https://get.geojs.io/v1/ip/geo.json', { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const data = await res.json();
      const lat = Number(data.latitude);
      const lon = Number(data.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        cachedCoords = { lat, lon, city: data.city || '' };
        return cachedCoords;
      }
    }
  } catch {}
  try {
    const res = await fetch('http://ip-api.com/json/?fields=lat,lon,city', { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const data = await res.json();
      const lat = Number(data.lat);
      const lon = Number(data.lon);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        cachedCoords = { lat, lon, city: data.city || '' };
        return cachedCoords;
      }
    }
  } catch {}
  return null;
}

async function fetchCurrentWeather() {
  try {
    const coords = await resolveCoords();
    if (!coords) return null;
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lon}&current=temperature_2m,weather_code,is_day&timezone=auto`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const json = await res.json();
    const cur = json?.current;
    if (!cur || typeof cur.temperature_2m !== 'number') return null;
    const info = mapWmoCode(cur.weather_code, cur.is_day !== 0);
    return {
      temp: Math.round(cur.temperature_2m),
      emoji: info.emoji,
      desc: info.desc,
      city: coords.city || '',
      updatedAt: Date.now()
    };
  } catch {
    return null;
  }
}

module.exports = { fetchCurrentWeather };
