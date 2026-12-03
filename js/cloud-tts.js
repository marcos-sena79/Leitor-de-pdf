// Vozes de IA na nuvem: Google (Chirp 3 HD) e ElevenLabs.
//
// Cada frase vira um arquivo de áudio gerado pelo serviço escolhido. As próximas
// frases são baixadas com antecedência (sem buracos entre elas), e tudo fica
// guardado no aparelho: reouvir um trecho não gasta créditos de novo.
//
// As chaves de API ficam SÓ no aparelho (localStorage). Elas nunca vão para o código.

import { db } from './db.js';
import { silentWavUrl } from './tts.js';

const KEY = 'leitor.cloud';
const DEFAULTS = {
  engine: 'device', // 'device' | 'google' | 'eleven'
  google: { key: '', voice: '' },
  eleven: { key: '', voice: '', model: 'eleven_multilingual_v2' },
  usage: { month: '', google: 0, eleven: 0 },
};

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    return {
      ...DEFAULTS, ...saved,
      google: { ...DEFAULTS.google, ...saved.google },
      eleven: { ...DEFAULTS.eleven, ...saved.eleven },
      usage: { ...DEFAULTS.usage, ...saved.usage },
    };
  } catch { return structuredClone(DEFAULTS); }
}

export const cloud = load();
export const saveCloud = () => localStorage.setItem(KEY, JSON.stringify(cloud));

const monthKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
function addUsage(provider, chars) {
  if (cloud.usage.month !== monthKey()) cloud.usage = { month: monthKey(), google: 0, eleven: 0 };
  cloud.usage[provider] += chars;
  saveCloud();
}
export function usageThisMonth(provider) {
  return cloud.usage.month === monthKey() ? cloud.usage[provider] : 0;
}

export const ELEVEN_MODELS = [
  { id: 'eleven_multilingual_v2', label: 'Multilingual v2 — a mais natural para livros' },
  { id: 'eleven_v3', label: 'v3 — mais expressiva e emotiva' },
  { id: 'eleven_flash_v2_5', label: 'Flash v2.5 — metade do preço, um pouco menos natural' },
];

// ---------------------------------------------------------------- erros
class TtsError extends Error {
  constructor(message, fatal = false) { super(message); this.fatal = fatal; }
}

async function httpError(res, service) {
  let detail = '';
  try {
    const body = await res.json();
    detail = body?.error?.message || body?.detail?.message || body?.detail?.status || (typeof body?.detail === 'string' ? body.detail : '');
  } catch { /* sem corpo */ }
  const d = String(detail).toLowerCase();
  if (res.status === 401 || res.status === 403) {
    if (/quota|credit|limit/.test(d)) return new TtsError(`${service}: seus créditos acabaram. ${detail}`.trim(), true);
    return new TtsError(`${service}: a chave de API é inválida ou não tem permissão. Confira em “Vozes de IA”.`, true);
  }
  if (res.status === 429) {
    if (/concurrent/.test(d)) return new TtsError(`${service}: muitas requisições ao mesmo tempo.`);
    return new TtsError(`${service}: limite de uso atingido. ${detail}`.trim(), true);
  }
  if (res.status === 400 && /api key|api_key/.test(d)) return new TtsError(`${service}: a chave de API é inválida.`, true);
  if (res.status === 400 && /billing|enable/.test(d)) return new TtsError(`${service}: ative o faturamento/API no Google Cloud. ${detail}`, true);
  return new TtsError(`${service}: erro ${res.status}. ${detail}`.trim());
}

async function request(url, opts, service) {
  let res;
  try { res = await fetch(url, opts); }
  catch { throw new TtsError(`${service}: sem conexão com a internet.`); }
  if (!res.ok) throw await httpError(res, service);
  return res;
}

// ---------------------------------------------------------------- serviços
const GOOGLE = 'https://texttospeech.googleapis.com/v1';
const ELEVEN = 'https://api.elevenlabs.io/v1';

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const providers = {
  google: {
    name: 'Google',
    async voices(cfg) {
      const res = await request(`${GOOGLE}/voices?languageCode=pt-BR&key=${encodeURIComponent(cfg.key)}`, {}, 'Google');
      const { voices = [] } = await res.json();
      const tier = n => (/Chirp3-HD/i.test(n) ? 0 : /Chirp-HD|Studio/i.test(n) ? 1 : /Neural2/i.test(n) ? 2 : /Wavenet/i.test(n) ? 3 : 4);
      return voices
        .filter(v => v.languageCodes?.some(l => /^pt-BR$/i.test(l)) && tier(v.name) < 4)
        .map(v => {
          const short = v.name.replace(/^pt-BR-/, '');
          const gender = v.ssmlGender === 'FEMALE' ? 'feminina' : v.ssmlGender === 'MALE' ? 'masculina' : '';
          const m = short.match(/^Chirp3-HD-(\w+)$/);
          const label = m ? `${m[1]} · ${gender} · Chirp 3 HD` : `${short.replace(/-/g, ' ')} · ${gender}`;
          return { id: v.name, lang: 'pt-BR', label, premium: tier(v.name) === 0, tier: tier(v.name) };
        })
        .sort((a, b) => a.tier - b.tier || a.label.localeCompare(b.label));
    },
    async synth(text, cfg) {
      const voice = cfg.voice || 'pt-BR-Chirp3-HD-Aoede';
      const res = await request(`${GOOGLE}/text:synthesize?key=${encodeURIComponent(cfg.key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode: 'pt-BR', name: voice },
          audioConfig: { audioEncoding: 'MP3' },
        }),
      }, 'Google');
      const { audioContent } = await res.json();
      return new Blob([base64ToBytes(audioContent)], { type: 'audio/mpeg' });
    },
    cacheId: cfg => `google|${cfg.voice || 'pt-BR-Chirp3-HD-Aoede'}`,
  },

  eleven: {
    name: 'ElevenLabs',
    async voices(cfg) {
      const res = await request(`${ELEVEN}/voices`, { headers: { 'xi-api-key': cfg.key } }, 'ElevenLabs');
      const { voices = [] } = await res.json();
      const isPt = v => /portug|brazil|pt/i.test(`${v.labels?.language || ''} ${v.labels?.accent || ''} ${v.name}`);
      return voices
        .map(v => {
          const l = v.labels || {};
          const gender = l.gender === 'female' ? 'feminina' : l.gender === 'male' ? 'masculina' : '';
          const extra = [gender, isPt(v) ? 'português' : l.accent].filter(Boolean).join(' · ');
          return { id: v.voice_id, lang: 'pt-BR', label: extra ? `${v.name} · ${extra}` : v.name, premium: isPt(v), pt: isPt(v) };
        })
        .sort((a, b) => (b.pt - a.pt) || a.label.localeCompare(b.label));
    },
    async synth(text, cfg) {
      if (!cfg.voice) throw new TtsError('ElevenLabs: escolha uma voz no player.', true);
      const res = await request(`${ELEVEN}/text-to-speech/${encodeURIComponent(cfg.voice)}?output_format=mp3_44100_64`, {
        method: 'POST',
        headers: { 'xi-api-key': cfg.key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({ text, model_id: cfg.model || 'eleven_multilingual_v2' }),
      }, 'ElevenLabs');
      return new Blob([await res.arrayBuffer()], { type: 'audio/mpeg' });
    },
    cacheId: cfg => `eleven|${cfg.voice}|${cfg.model}`,
  },
};

export const isConfigured = id => id === 'device' || !!cloud[id]?.key;

async function hash(text) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  } catch {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    return 'h' + (h >>> 0).toString(16) + text.length;
  }
}

/** Gera (ou pega do cache) o áudio de um trecho. */
export async function synthesize(id, text) {
  const p = providers[id];
  const cfg = cloud[id];
  if (!cfg?.key) throw new TtsError(`${p.name}: cole sua chave de API em “Vozes de IA”.`, true);
  const key = await hash(`${p.cacheId(cfg)}|${text}`);
  try {
    const hit = await db.getAudio(key);
    if (hit) {
      db.putAudio({ ...hit, at: Date.now() }).catch(() => {});
      return new Blob([hit.data], { type: hit.type });
    }
  } catch { /* sem cache */ }
  const blob = await p.synth(text, cfg);
  addUsage(id, text.length);
  blob.arrayBuffer()
    .then(data => db.putAudio({ key, data, type: blob.type, at: Date.now() }))
    .then(() => db.pruneAudio())
    .catch(() => {});
  return blob;
}

// ---------------------------------------------------------------- motor para o Narrador
export class CloudEngine {
  constructor(id) {
    this.id = id;
    this.supported = true;
    this.playsAudio = true; // toca áudio de verdade: dispensa o "áudio silencioso"
    this.lookahead = 6;     // frases baixadas com antecedência
    this.maxParallel = 2;   // ElevenLabs limita requisições simultâneas
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.setAttribute('playsinline', '');
    this.items = [];
    this.current = null;
    this.active = 0;
    this.waiting = [];
    this._voices = null;
    this._voicesKey = '';
  }

  get configured() { return isConfigured(this.id); }

  async voices() {
    const cfg = cloud[this.id];
    if (!cfg.key) return [];
    if (this._voices && this._voicesKey === cfg.key) return this._voices;
    this._voices = await providers[this.id].voices(cfg);
    this._voicesKey = cfg.key;
    return this._voices;
  }
  resetVoices() { this._voices = null; }
  onVoicesChanged() {}

  // iPhone/Safari: o áudio só pode começar dentro do toque do usuário. Tocar um
  // trecho silencioso nesse momento "libera" o elemento para as próximas frases.
  unlock() {
    if (this.unlocked) return false;
    this.unlocked = true;
    try { this.audio.src = silentWavUrl(0.2); this.audio.play().catch(() => {}); } catch { /* ignora */ }
    return false;
  }

  speak(text, { rate = 1 } = {}) {
    return new Promise(resolve => {
      const item = { text, rate, resolve, url: null, error: null };
      item.ready = this._download(item);
      this.items.push(item);
      this._pump();
    });
  }

  async _slot() {
    if (this.active < this.maxParallel) { this.active++; return; }
    await new Promise(r => this.waiting.push(r));
    this.active++;
  }
  _release() {
    this.active--;
    this.waiting.shift()?.();
  }

  async _download(item) {
    await this._slot();
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const blob = await synthesize(this.id, item.text);
          if (!item.cancelled) item.url = URL.createObjectURL(blob);
          return;
        } catch (err) {
          // excesso de requisições simultâneas ou falha momentânea: tenta de novo
          if (!err.fatal && attempt < 2 && !item.cancelled) { await new Promise(r => setTimeout(r, 800 * (attempt + 1))); continue; }
          item.error = err.fatal ? `fatal:${err.message}` : err.message;
          return;
        }
      }
    } finally { this._release(); }
  }

  async _pump() {
    if (this.current || !this.items.length) return;
    const item = this.items[0];
    this.current = item;
    await item.ready;
    if (this.current !== item) return; // parado enquanto baixava
    if (item.error) return this._finish(item, item.error);
    const a = this.audio;
    a.onended = () => this._finish(item, null);
    a.onerror = () => this._finish(item, 'não foi possível tocar o áudio');
    a.src = item.url;
    a.defaultPlaybackRate = item.rate;
    a.playbackRate = item.rate;
    try { await a.play(); }
    catch (err) {
      if (this.current === item) this._finish(item, err?.name === 'NotAllowedError'
        ? 'fatal:O aparelho bloqueou o áudio. Toque em ▶ para continuar.'
        : 'não foi possível tocar o áudio');
    }
  }

  _finish(item, err) {
    if (this.current !== item) return;
    this.current = null;
    this.items.shift();
    if (item.url) URL.revokeObjectURL(item.url);
    item.resolve(err);
    this._pump();
  }

  stop() {
    const a = this.audio;
    a.onended = a.onerror = null;
    a.pause();
    for (const item of this.items) {
      item.cancelled = true;
      if (item.url) URL.revokeObjectURL(item.url);
      item.resolve('interrupted');
    }
    this.items = [];
    this.current = null;
  }
}

/** Toca uma amostra curta com a voz configurada. */
/** Elemento de áudio "liberado": chame dentro do toque do usuário (exigência do iPhone). */
export function unlockedAudio() {
  const a = new Audio(silentWavUrl(0.1));
  a.play().catch(() => {});
  return a;
}

export async function playSample(id, audio = unlockedAudio(), text = 'Olá! Eu vou ler os seus livros para você. Vamos começar?') {
  const a = audio;
  const blob = await synthesize(id, text);
  a.src = URL.createObjectURL(blob);
  await a.play();
  return a;
}
