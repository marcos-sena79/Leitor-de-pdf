// Leitura em voz alta.
//
// O "Narrador" lê o livro frase por frase e avisa qual frase está sendo lida
// (para destacar no texto). Ele funciona com dois motores de voz:
//   - WebSpeechEngine: vozes do navegador (versão web);
//   - NativeEngine:    voz do sistema do celular (versão app), que continua
//                      falando com a tela bloqueada.
// No app, várias frases (e as próximas páginas) são enfileiradas de uma vez no
// motor nativo. Assim a leitura não para mesmo que o celular "adormeça" o app.

const MAX_CHUNK = 220; // alguns motores cortam falas muito longas

export function chunkText(text) {
  if (text.length <= MAX_CHUNK) return [text];
  const out = [];
  let rest = text;
  while (rest.length > MAX_CHUNK) {
    let cut = Math.max(rest.lastIndexOf(', ', MAX_CHUNK), rest.lastIndexOf('; ', MAX_CHUNK), rest.lastIndexOf(' — ', MAX_CHUNK));
    if (cut < MAX_CHUNK * 0.4) cut = rest.lastIndexOf(' ', MAX_CHUNK);
    if (cut <= 0) cut = MAX_CHUNK;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1);
  }
  if (rest.trim()) out.push(rest.trim());
  return out;
}

// Pontua as vozes: português do Brasil e vozes "naturais/neurais" primeiro.
export function voiceScore({ name = '', lang = '', id = '' }) {
  const s = `${name} ${id}`;
  let score = 0;
  if (/^pt/i.test(lang)) score += 100;
  if (/pt[-_]br/i.test(lang)) score += 20;
  if (/natural|neural|wavenet/i.test(s)) score += 60;
  if (/premium/i.test(s)) score += 50;
  if (/enhanced|aprimorad|melhorad/i.test(s)) score += 40;
  if (/network|online/i.test(s)) score += 15;
  if (/google/i.test(s)) score += 12;
  if (/compact|eloquence|espeak/i.test(s)) score -= 30;
  return score;
}

// ---------------------------------------------------------------- motor do navegador
export function silentWavUrl(seconds = 10, rate = 8000) {
  const n = Math.round(seconds * rate);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

/**
 * Controles na tela de bloqueio via Media Session + áudio silencioso em loop
 * (faz o sistema tratar a página como "tocando mídia").
 */
export class WebMediaControls {
  constructor() { this.audio = null; this.useSilentAudio = true; this.onAction = () => {}; this._setup(); }
  _setup() {
    if (!('mediaSession' in navigator)) return;
    const set = (action, fn) => { try { navigator.mediaSession.setActionHandler(action, fn); } catch { /* sem suporte */ } };
    set('play', () => this.onAction('play'));
    set('pause', () => this.onAction('pause'));
    set('stop', () => this.onAction('pause'));
    set('nexttrack', () => this.onAction('next'));
    set('previoustrack', () => this.onAction('prev'));
  }
  setMetadata({ title, artwork }) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: title || 'Leitura', artist: 'Leitor de PDF',
        artwork: artwork ? [{ src: artwork, sizes: '360x540', type: 'image/jpeg' }] : [],
      });
    } catch { /* sem suporte */ }
  }
  setActive(on) {
    if (on && !this.useSilentAudio) this.audio?.pause();
    else if (on) {
      if (!this.audio) {
        this.audio = new Audio(silentWavUrl());
        this.audio.loop = true;
        this.audio.setAttribute('playsinline', '');
      }
      this.audio.play().catch(() => {});
    } else this.audio?.pause();
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = on ? 'playing' : 'paused';
  }
  setText() {}
  destroy() {}
}

export class WebSpeechEngine {
  constructor() {
    this.synth = window.speechSynthesis;
    this.supported = !!this.synth && typeof SpeechSynthesisUtterance !== 'undefined';
    this.lookahead = 1; // uma frase por vez (filas longas travam alguns navegadores)
  }
  async voices() {
    if (!this.supported) return [];
    let list = this.synth.getVoices();
    if (!list.length) {
      await new Promise(r => { this.synth.addEventListener?.('voiceschanged', r, { once: true }); setTimeout(r, 1500); });
      list = this.synth.getVoices();
    }
    const pt = list.filter(v => /^pt/i.test(v.lang));
    return (pt.length ? pt : list).map(v => ({
      id: v.name, lang: v.lang, name: v.name,
      label: v.name.replace(/^Microsoft\s+/, '').replace(/\s+-\s+.*$/, ''),
      premium: /natural|neural|premium|enhanced|aprimorad/i.test(v.name),
    }));
  }
  onVoicesChanged(cb) { this.synth?.addEventListener?.('voiceschanged', cb); }
  // iPhone/Safari: a voz só é liberada se a primeira fala acontecer dentro do toque do usuário.
  // Retorna true se acabou de "destravar" (nesse caso não convém cancelar logo em seguida).
  unlock() {
    if (!this.supported || this.unlocked) return false;
    try {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      this.synth.speak(u);
      this.unlocked = true;
      return true;
    } catch { return false; }
  }
  speak(text, { voice, rate }) {
    return new Promise(resolve => {
      const u = new SpeechSynthesisUtterance(text);
      const v = this.synth.getVoices().find(x => x.name === voice);
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'pt-BR';
      u.rate = rate;
      const guard = setTimeout(() => resolve(null), Math.max(8000, text.length * 180 / rate));
      u.onend = () => { clearTimeout(guard); resolve(null); };
      u.onerror = e => { clearTimeout(guard); resolve(e.error || 'erro'); };
      if (this.synth.paused) this.synth.resume();
      this.synth.speak(u);
    });
  }
  stop() { this.synth?.cancel(); }
}

// ---------------------------------------------------------------- motor nativo (app)
function prettyNativeVoice(v) {
  const id = v.voiceURI || '';
  // Android: "pt-br-x-afs-network" | iOS: "com.apple.voice.premium.pt-BR.Luciana"
  const ios = id.match(/com\.apple\.(?:voice|ttsbundle)\.(?:(compact|enhanced|premium)\.)?[\w-]+\.(\w+)/i);
  if (ios) {
    const q = { premium: ' (Premium)', enhanced: ' (Aprimorada)' }[(ios[1] || '').toLowerCase()] || '';
    return ios[2] + q;
  }
  const and = id.match(/^([a-z]{2})-([a-z]{2})-x-(\w+)-(network|local)$/i);
  const region = /br/i.test(v.lang) ? 'Brasil' : /pt-pt/i.test(v.lang) ? 'Portugal' : v.lang;
  if (and) return `${region} · voz ${and[3].toUpperCase()}${and[4] === 'network' ? ' · online' : ''}`;
  if (/-language$/.test(id)) return `${region} · padrão`;
  return v.name || id;
}

export class NativeEngine {
  constructor(TextToSpeech) {
    this.tts = TextToSpeech;
    this.supported = true;
    this.lookahead = 30; // enfileira bastante coisa: continua mesmo se o app "dormir"
    this._voices = null;
  }
  async voices() {
    if (this._voices) return this._voices;
    let list = [];
    try { list = (await this.tts.getSupportedVoices()).voices || []; } catch { /* sem vozes */ }
    const mapped = list.map((v, index) => ({
      index, id: v.voiceURI || String(index), lang: v.lang || '', name: v.name || '',
      label: prettyNativeVoice(v),
      premium: /premium|enhanced|network|neural/i.test(v.voiceURI || ''),
    }));
    const pt = mapped.filter(v => /^pt/i.test(v.lang));
    this._voices = pt.length ? pt : mapped;
    return this._voices;
  }
  onVoicesChanged() {}
  speak(text, { voice, rate }) {
    const v = this._voices?.find(x => x.id === voice);
    return this.tts.speak({
      text, rate, lang: v?.lang || 'pt-BR', voice: v ? v.index : -1,
      queueStrategy: 1, // Add: entra na fila do motor nativo
      category: 'playback',
    }).then(() => null, err => String(err?.message || err || 'erro'));
  }
  stop() { this.tts.stop().catch(() => {}); }
  openInstall() { this.tts.openInstall?.().catch(() => {}); }
}

// ---------------------------------------------------------------- narrador
export class Narrator {
  /**
   * @param {{loadPage(n:number):Promise<string[]|null>,
   *          onPosition(p:{page:number, idx:number, text:string}):void,
   *          onState(state:'playing'|'paused'|'stopped'):void,
   *          onFinished?():void, onError?(msg:string):void}} hooks
   */
  constructor(hooks) {
    this.h = hooks;
    this.engine = null;
    this.controls = null;
    this.playing = false;
    this.gen = 0;
    this.pos = null;        // frase sendo lida {page, idx}
    this.cursor = null;     // próxima frase a enfileirar
    this.queue = [];        // partes já entregues ao motor
    this.pendingParts = [];
    this.fillingGen = null;
    this.refill = false;
    this.ended = false;
    this.errors = 0;
    this.voice = '';
    this.rate = 1;
  }

  setEngine(engine, controls) {
    this.engine = engine;
    this.controls = controls;
    if (controls) {
      controls.onAction = a => this.handleAction(a);
      // vozes de IA tocam áudio de verdade: o áudio silencioso não é necessário
      controls.useSilentAudio = !engine.playsAudio;
    }
  }

  get supported() { return !!this.engine?.supported; }
  get hasPosition() { return !!this.pos; }

  handleAction(a) {
    if (a === 'play') this.resume();
    else if (a === 'pause') this.pause();
    else if (a === 'toggle') this.toggle();
    else if (a === 'next') this.skip(1);
    else if (a === 'prev') this.skip(-1);
    else if (a === 'stop') this.stop();
  }

  play(page, idx = 0) {
    if (!this.supported) return;
    const gen = ++this.gen;
    if (!this.engine.unlock?.()) this.engine.stop();
    this.queue = [];
    this.pendingParts = [];
    this.cursor = { page, idx: Math.max(0, idx) };
    this.pos = { ...this.cursor };
    this.ended = false;
    this.errors = 0;
    this.playing = true;
    this.controls?.setActive(true);
    this.h.onState('playing');
    // pequeno atraso: alguns motores ignoram fala logo após stop()
    setTimeout(() => this._fill(gen), 80);
  }

  resume() { if (this.pos && !this.playing) this.play(this.pos.page, this.pos.idx); }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.gen++;
    this.engine.stop();
    this.queue = [];
    this.controls?.setActive(false);
    this.h.onState('paused');
  }

  stop() {
    this.playing = false;
    this.gen++;
    this.engine?.stop();
    this.queue = [];
    this.pos = null;
    this.controls?.setActive(false);
    this.h.onState('stopped');
  }

  toggle() { this.playing ? this.pause() : this.resume(); }

  skip(delta) {
    if (!this.pos) return;
    const idx = Math.max(0, this.pos.idx + delta);
    if (this.playing) this.play(this.pos.page, idx);
    else this.pos = { page: this.pos.page, idx };
  }

  setRate(r) { this.rate = r; if (this.playing) this.play(this.pos.page, this.pos.idx); }
  setVoice(v) {
    const changed = v !== this.voice;
    this.voice = v;
    if (changed && this.playing) this.play(this.pos.page, this.pos.idx);
  }

  async _nextPart() {
    if (this.pendingParts.length) return this.pendingParts.shift();
    for (;;) {
      const sentences = await this.h.loadPage(this.cursor.page);
      if (sentences == null) return null; // fim do livro
      if (this.cursor.idx < sentences.length) {
        const { page, idx } = this.cursor;
        this.cursor = { page, idx: idx + 1 };
        const full = sentences[idx];
        const parts = chunkText(full).map((text, k) => ({ page, idx, text, full, first: k === 0 }));
        this.pendingParts = parts.slice(1);
        return parts[0];
      }
      this.cursor = { page: this.cursor.page + 1, idx: 0 }; // página sem (mais) texto
    }
  }

  async _fill(gen) {
    if (gen !== this.gen) return;
    if (this.fillingGen === gen) { this.refill = true; return; }
    this.fillingGen = gen;
    try {
      do {
        this.refill = false;
        while (gen === this.gen && this.queue.length < this.engine.lookahead) {
          const part = await this._nextPart();
          if (gen !== this.gen) return;
          if (!part) { this.ended = true; break; }
          this.queue.push(part);
          if (this.queue.length === 1) this._announce(part);
          this.engine.speak(part.text, { voice: this.voice, rate: this.rate })
            .then(err => this._done(part, gen, err));
        }
      } while (this.refill && gen === this.gen);
      if (gen === this.gen && this.ended && !this.queue.length) {
        this.stop();
        this.h.onFinished?.();
      }
    } finally {
      if (this.fillingGen === gen) this.fillingGen = null;
    }
  }

  _done(part, gen, err) {
    if (gen !== this.gen) return;
    const i = this.queue.indexOf(part);
    if (i >= 0) this.queue.splice(0, i + 1);
    if (err && err.startsWith('fatal:')) {
      this.pause();
      this.h.onError?.(err.slice(6));
      return;
    }
    if (err && !/interrupted|cancel/i.test(err)) {
      if (++this.errors >= 3) {
        this.pause();
        this.h.onError?.(/^[A-Z]/.test(err) ? err : `Não foi possível usar a voz (${err}).`);
        return;
      }
    } else this.errors = 0;
    if (this.queue.length) this._announce(this.queue[0]);
    this._fill(gen);
  }

  _announce(part) {
    if (!part.first) return;
    this.pos = { page: part.page, idx: part.idx };
    this.h.onPosition({ page: part.page, idx: part.idx, text: part.full });
    this.controls?.setText?.(part.full);
  }
}
