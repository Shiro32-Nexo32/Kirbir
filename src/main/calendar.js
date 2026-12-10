const ical = require('node-ical');

async function fetchIcsEvents(icsUrl) {
  if (!icsUrl || !icsUrl.trim()) return [];
  try {
    const data = await ical.async.fromURL(icsUrl.trim());
    const now = new Date();
    const horizon = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const events = [];

    for (const key of Object.keys(data)) {
      const item = data[key];
      if (!item || item.type !== 'VEVENT' || !item.start) continue;
      const start = new Date(item.start);
      const end = item.end ? new Date(item.end) : new Date(start.getTime() + 60 * 60 * 1000);
      if (end < now || start > horizon) continue;

      events.push({
        id: item.uid || key,
        title: item.summary || 'Evento sin título',
        start: start.toISOString(),
        end: end.toISOString(),
        source: 'google'
      });
    }

    events.sort((a, b) => new Date(a.start) - new Date(b.start));
    return events;
  } catch {
    return [];
  }
}

function buildIcsContent(event) {
  const formatIcsDate = (iso) => {
    const d = new Date(iso);
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  };

  const uid = `${event.id || Date.now()}@kirby-island.local`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kirby Island//Personal Assistant//ES',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${formatIcsDate(new Date().toISOString())}`,
    `DTSTART:${formatIcsDate(event.start)}`,
    `DTEND:${formatIcsDate(event.end)}`,
    `SUMMARY:${(event.title || 'Evento').replace(/\n/g, ' ')}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ];
  return lines.join('\r\n');
}

function buildGoogleCalendarTemplateUrl(event) {
  const formatGcalDate = (iso) => {
    const d = new Date(iso);
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  };
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title || 'Evento',
    dates: `${formatGcalDate(event.start)}/${formatGcalDate(event.end)}`
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

module.exports = {
  fetchIcsEvents,
  buildIcsContent,
  buildGoogleCalendarTemplateUrl
};
