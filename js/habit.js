// Meta diária de leitura: tempo lido por dia, sequência de dias e lembretes.

const KEY = 'leitor.habit';
const DEFAULTS = { goalMin: 15, reminder: '20:00', notify: false, days: {}, notified: {}, celebrated: '' };

export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function load() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return { ...DEFAULTS }; }
}

export const habit = {
  state: load(),

  save() { localStorage.setItem(KEY, JSON.stringify(this.state)); },

  goalSeconds() { return this.state.goalMin * 60; },
  secondsOn(key) { return this.state.days[key] || 0; },
  today() { return this.secondsOn(dayKey()); },
  metOn(key) { return this.secondsOn(key) >= this.goalSeconds(); },
  metToday() { return this.metOn(dayKey()); },

  /** Soma tempo de leitura. Retorna true se a meta acabou de ser batida. */
  add(seconds) {
    if (seconds <= 0) return false;
    const k = dayKey();
    const before = this.metToday();
    this.state.days[k] = Math.round((this.state.days[k] || 0) + seconds);
    // guarda só os últimos ~400 dias
    const keys = Object.keys(this.state.days);
    if (keys.length > 400) keys.sort().slice(0, keys.length - 400).forEach(x => delete this.state.days[x]);
    this.save();
    if (!before && this.metToday() && this.state.celebrated !== k) {
      this.state.celebrated = k;
      this.save();
      return true;
    }
    return false;
  },

  /** Dias seguidos batendo a meta (hoje conta se já bateu; se não, a sequência continua viva até meia-noite). */
  streak() {
    const d = new Date();
    if (!this.metOn(dayKey(d))) d.setDate(d.getDate() - 1);
    let n = 0;
    while (this.metOn(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  },

  /** Últimos 7 dias (do mais antigo para hoje). */
  week() {
    const out = [];
    const names = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const k = dayKey(d);
      out.push({ key: k, label: names[d.getDay()], ratio: Math.min(1, this.secondsOn(k) / this.goalSeconds()), today: i === 0 });
    }
    return out;
  },

  /** Verifica se é hora de lembrar. Retorna a mensagem ou null. */
  dueReminder(now = new Date()) {
    if (!this.state.notify || this.metToday()) return null;
    const k = dayKey(now);
    const [h, m] = this.state.reminder.split(':').map(Number);
    const mins = now.getHours() * 60 + now.getMinutes();
    const sent = this.state.notified[k] || [];
    let slot = null;
    if (mins >= 23 * 60 && !sent.includes('last') && h * 60 + m < 23 * 60) slot = 'last';
    else if (mins >= h * 60 + m && !sent.includes('first')) slot = 'first';
    if (!slot) return null;
    this.state.notified = { [k]: [...sent, slot] }; // mantém só o dia atual
    this.save();
    return reminderMessage(now, this);
  },
};

export function formatDuration(totalMin) {
  const h = Math.floor(totalMin / 60), m = totalMin % 60;
  if (h && m) return `${h}h ${m}min`;
  if (h) return `${h}h`;
  return `${m} min`;
}

export function reminderMessage(now, hb = habit) {
  const midnight = new Date(now); midnight.setHours(24, 0, 0, 0);
  const left = Math.max(1, Math.round((midnight - now) / 60000));
  const missing = Math.max(1, Math.ceil((hb.goalSeconds() - hb.today()) / 60));
  const streak = hb.streak();
  let body = `Faltam ${formatDuration(left)} para o dia acabar. Não esqueça de ler seu livro hoje! ` +
    `Faltam ${missing} min para a sua meta.`;
  if (streak > 0) body += ` Não perca sua sequência de ${streak} ${streak === 1 ? 'dia' : 'dias'} 🔥`;
  return { title: '📖 Hora de ler', body };
}

// ---------- Lembrete na agenda do celular (funciona com o app fechado) ----------
function nextOccurrence(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(); d.setHours(h, m, 0, 0);
  if (d < new Date()) d.setDate(d.getDate() + 1);
  return d;
}
const icsDate = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}00`;

export function googleCalendarUrl(hb = habit) {
  const start = nextOccurrence(hb.state.reminder);
  const end = new Date(start.getTime() + hb.state.goalMin * 60000);
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: `📖 Ler meu livro (${hb.state.goalMin} min)`,
    details: 'Lembrete da meta diária de leitura. Abra o Leitor de PDF e leia um pouco hoje!',
    dates: `${icsDate(start)}/${icsDate(end)}`,
    recur: 'RRULE:FREQ=DAILY',
    ctz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}

export function icsFile(hb = habit) {
  const start = nextOccurrence(hb.state.reminder);
  const end = new Date(start.getTime() + hb.state.goalMin * 60000);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Leitor de PDF//Meta diaria//PT', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:meta-leitura-${Date.now()}@leitor-pdf`,
    `DTSTAMP:${stamp}`,
    `DTSTART;TZID=${tz}:${icsDate(start)}`,
    `DTEND;TZID=${tz}:${icsDate(end)}`,
    'RRULE:FREQ=DAILY',
    `SUMMARY:📖 Ler meu livro (${hb.state.goalMin} min)`,
    'DESCRIPTION:Lembrete da meta diária de leitura. Não esqueça de ler seu livro hoje!',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Não esqueça de ler seu livro hoje!', 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
}
