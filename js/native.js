// Ponte com os recursos nativos do celular quando o leitor roda como app (Capacitor).
// Na versão web tudo aqui fica desligado e o app usa os recursos do navegador.

import { NativeEngine, WebSpeechEngine, WebMediaControls } from './tts.js';
import { dayKey, formatDuration } from './habit.js';

const Cap = window.Capacitor;
const exportsCap = window.capacitorExports; // injetado por scripts/build-web.mjs na versão app
export const isNative = !!Cap?.isNativePlatform?.() && !!exportsCap?.registerPlugin;
export const platform = isNative ? Cap.getPlatform() : 'web';

const plugin = name => (isNative ? exportsCap.registerPlugin(name) : null);
const TextToSpeech = plugin('TextToSpeech');
const LocalNotifications = plugin('LocalNotifications');
const App = plugin('App');
const ReaderService = platform === 'android' ? plugin('ReaderService') : null;

if (isNative) document.documentElement.classList.add('native', `native-${platform}`);

// ---------------------------------------------------------------- voz
/** Controles de mídia do Android: notificação "Lendo agora" + botões do fone. */
class AndroidMediaControls {
  constructor() {
    this.onAction = () => {};
    this.meta = { title: 'Leitura' };
    this.started = false;
    ReaderService.addListener('action', e => this.onAction(e.action));
  }
  setMetadata(meta) { this.meta = meta; if (this.started) this._update(); }
  setActive(on) {
    if (on && !this.started) {
      this.started = true;
      this._askNotificationPermission();
      ReaderService.start({ title: this.meta.title, playing: true }).catch(err => console.warn('ReaderService', err));
    } else if (this.started) this._update(on);
  }
  // Android 13+: sem essa permissão os controles não aparecem na notificação/tela de bloqueio
  async _askNotificationPermission() {
    if (this.asked) return;
    this.asked = true;
    try {
      const p = await LocalNotifications.checkPermissions();
      if (p.display !== 'granted' && p.display !== 'denied') await LocalNotifications.requestPermissions();
    } catch { /* ignora */ }
  }
  setText(text) { if (this.started) ReaderService.update({ text }).catch(() => {}); }
  _update(playing) {
    const opts = { title: this.meta.title };
    if (playing !== undefined) opts.playing = playing;
    ReaderService.update(opts).catch(() => {});
  }
  destroy() {
    if (this.started) ReaderService.stop().catch(() => {});
    this.started = false;
  }
}

export function createSpeech() {
  if (isNative) {
    const engine = new NativeEngine(TextToSpeech);
    // Android: serviço nativo com controles; iOS: Media Session do WebView
    const controls = ReaderService ? new AndroidMediaControls() : new WebMediaControls();
    return { engine, controls };
  }
  return { engine: new WebSpeechEngine(), controls: new WebMediaControls() };
}

// ---------------------------------------------------------------- lembretes
const CHANNEL = 'lembretes-leitura';
const DAYS_AHEAD = 14;
let channelReady = false;

export async function notificationsAllowed() {
  if (!LocalNotifications) return false;
  try { return (await LocalNotifications.checkPermissions()).display === 'granted'; } catch { return false; }
}

export async function requestNotificationPermission() {
  if (!LocalNotifications) return false;
  try {
    const res = await LocalNotifications.requestPermissions();
    return res.display === 'granted';
  } catch { return false; }
}

/** Android 12+: alarmes exatos precisam de permissão especial. */
export async function exactAlarmStatus() {
  if (platform !== 'android') return 'granted';
  try { return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm; } catch { return 'granted'; }
}
export async function openExactAlarmSettings() {
  try { await LocalNotifications.changeExactNotificationSetting(); } catch { /* sem suporte */ }
}

const reminderId = (key, slot) => Number(key.replace(/-/g, '')) * 10 + slot; // ex.: 202612031

function messageFor(at, habit, isToday) {
  const midnight = new Date(at); midnight.setHours(24, 0, 0, 0);
  const left = Math.round((midnight - at) / 60000);
  const missing = isToday ? Math.max(1, Math.ceil((habit.goalSeconds() - habit.today()) / 60)) : habit.state.goalMin;
  const streak = habit.streak();
  let body = `Faltam ${formatDuration(left)} para o dia acabar. Não esqueça de ler seu livro hoje! ` +
    (isToday && missing < habit.state.goalMin ? `Faltam só ${missing} min para a sua meta.` : `Sua meta é de ${missing} min.`);
  if (isToday && streak > 0) body += ` Não perca sua sequência de ${streak} ${streak === 1 ? 'dia' : 'dias'} 🔥`;
  return body;
}

/**
 * Agenda os lembretes dos próximos dias no sistema: eles chegam mesmo com o app fechado.
 * O lembrete de hoje é cancelado assim que a meta é batida.
 */
export async function scheduleReminders(habit) {
  if (!LocalNotifications) return;
  try {
    const pending = (await LocalNotifications.getPending()).notifications || [];
    const ours = pending.filter(n => n.id >= 200000000);
    if (ours.length) await LocalNotifications.cancel({ notifications: ours.map(n => ({ id: n.id })) });
    if (!habit.state.notify || !(await notificationsAllowed())) return;

    if (platform === 'android' && !channelReady) {
      await LocalNotifications.createChannel({
        id: CHANNEL, name: 'Lembretes de leitura', description: 'Aviso para não esquecer da meta diária',
        importance: 4, visibility: 1, vibration: true,
      }).catch(() => {});
      channelReady = true;
    }

    const [h, m] = habit.state.reminder.split(':').map(Number);
    const slots = [[1, h, m]];
    if (h * 60 + m < 23 * 60) slots.push([2, 23, 0]);
    const now = Date.now();
    const notifications = [];
    for (let d = 0; d < DAYS_AHEAD; d++) {
      const day = new Date(); day.setDate(day.getDate() + d);
      const key = dayKey(day);
      if (d === 0 && habit.metToday()) continue;
      for (const [slot, hh, mm] of slots) {
        const at = new Date(day); at.setHours(hh, mm, 0, 0);
        if (at.getTime() < now + 30000) continue;
        notifications.push({
          id: reminderId(key, slot),
          title: '📖 Hora de ler',
          body: messageFor(at, habit, d === 0),
          schedule: { at, allowWhileIdle: true },
          channelId: CHANNEL,
          smallIcon: 'ic_stat_book',
          iconColor: '#b4621a',
        });
      }
    }
    if (notifications.length) await LocalNotifications.schedule({ notifications });
  } catch (err) {
    console.warn('Falha ao agendar lembretes', err);
  }
}

/** Mostra um aviso em alguns segundos (para testar). */
export async function testNotification(title, body, seconds = 5) {
  if (!LocalNotifications) return false;
  if (!(await notificationsAllowed()) && !(await requestNotificationPermission())) return false;
  await LocalNotifications.schedule({
    notifications: [{
      id: 99, title, body, schedule: { at: new Date(Date.now() + seconds * 1000), allowWhileIdle: true },
      channelId: platform === 'android' ? CHANNEL : undefined, smallIcon: 'ic_stat_book', iconColor: '#b4621a',
    }],
  });
  return true;
}

// ---------------------------------------------------------------- ciclo de vida do app
export function onBackButton(handler) {
  App?.addListener('backButton', handler);
}
export function exitApp() { App?.exitApp(); }
export function onAppPause(handler) { App?.addListener('pause', handler); }
export function onAppResume(handler) { App?.addListener('resume', handler); }
