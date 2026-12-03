// Leitura em voz alta usando as vozes do próprio aparelho (Web Speech API).
// Lê frase por frase, avisa qual frase está sendo lida (para destacar no texto)
// e pede a próxima página quando termina a atual.

const MAX_CHUNK = 220; // alguns navegadores cortam falas muito longas

function chunkText(text) {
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
function voiceScore(v) {
  let s = 0;
  if (/^pt/i.test(v.lang)) s += 100;
  if (/pt[-_]br/i.test(v.lang)) s += 20;
  if (/natural|neural|wavenet/i.test(v.name)) s += 60;
  if (/premium|enhanced|aprimorad|melhorad/i.test(v.name)) s += 40;
  if (/online/i.test(v.name)) s += 15;
  if (/google/i.test(v.name)) s += 12;
  if (/compact|eloquence|espeak/i.test(v.name)) s -= 30;
  return s;
}

// Áudio silencioso em loop: faz o celular tratar a página como "tocando mídia",
// o que mostra os controles na tela bloqueada e ajuda a manter a leitura ativa.
function silentWavUrl(seconds = 10, rate = 8000) {
  const n = seconds * rate;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

export class Narrator {
  /**
   * @param {{onSentence(i:number, text:string):void, onPageEnd():Promise<string[]|null>,
   *          onState(state:'playing'|'paused'|'stopped'):void, onError?(msg:string):void}} hooks
   */
  constructor(hooks) {
    this.h = hooks;
    this.synth = window.speechSynthesis;
    this.supported = !!this.synth && typeof SpeechSynthesisUtterance !== 'undefined';
    this.sentences = [];
    this.index = 0;
    this.playing = false;
    this.gen = 0;
    this.voiceName = '';
    this.rate = 1;
    this.errors = 0;
    this.audio = null;
    if (this.supported) this._setupMediaSession();
  }

  voices() {
    if (!this.supported) return [];
    const all = this.synth.getVoices();
    const pt = all.filter(v => /^pt/i.test(v.lang));
    return (pt.length ? pt : all).sort((a, b) => voiceScore(b) - voiceScore(a) || a.name.localeCompare(b.name));
  }

  bestVoice() { return this.voices()[0] || null; }

  onVoicesChanged(cb) {
    if (!this.supported) return;
    this.synth.addEventListener?.('voiceschanged', cb);
    cb();
  }

  get hasContent() { return this.sentences.length > 0; }

  play(sentences, index = 0) {
    if (!this.supported) return;
    this.sentences = sentences;
    this.index = Math.max(0, index);
    this._start();
  }

  resume() { if (this.supported && this.hasContent) this._start(); }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.gen++;
    this.synth.cancel();
    this._keepAlive(false);
    this.h.onState('paused');
  }

  stop() {
    this.playing = false;
    this.gen++;
    if (this.supported) this.synth.cancel();
    this._keepAlive(false);
    this.sentences = [];
    this.index = 0;
    this.h.onState('stopped');
  }

  toggle() { this.playing ? this.pause() : this.resume(); }

  skip(delta) {
    if (!this.hasContent) return;
    this.index = Math.min(Math.max(0, this.index + delta), this.sentences.length);
    if (this.playing) { this.synth.cancel(); this._start(); }
    else if (this.index < this.sentences.length) this.h.onSentence(this.index, this.sentences[this.index]);
  }

  setRate(r) { this.rate = r; if (this.playing) this._restartSentence(); }
  setVoice(name) { this.voiceName = name; if (this.playing) this._restartSentence(); }

  setMetadata({ title, artwork }) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: title || 'Leitura', artist: 'Leitor de PDF',
        artwork: artwork ? [{ src: artwork, sizes: '300x450', type: 'image/jpeg' }] : [],
      });
    } catch { /* navegador sem suporte */ }
  }

  _restartSentence() { this.synth.cancel(); this._start(); }

  _start() {
    this.playing = true;
    this.errors = 0;
    this._keepAlive(true);
    this.h.onState('playing');
    this.synth.cancel();
    // pequeno atraso: alguns navegadores ignoram speak() logo após cancel()
    const gen = ++this.gen;
    setTimeout(() => { if (gen === this.gen) this._loop(gen); }, 60);
  }

  async _loop(gen) {
    while (this.playing && gen === this.gen) {
      while (this.index >= this.sentences.length) {
        const next = await this.h.onPageEnd();
        if (gen !== this.gen) return;
        if (!next) { this.stop(); return; }
        this.sentences = next;
        this.index = 0;
      }
      const text = this.sentences[this.index];
      this.h.onSentence(this.index, text);
      for (const part of chunkText(text)) {
        const err = await this._utter(part);
        if (gen !== this.gen) return;
        if (err && err !== 'interrupted' && err !== 'canceled') {
          if (++this.errors >= 3) {
            this.pause();
            this.h.onError?.('Não foi possível usar a voz do aparelho (' + err + ').');
            return;
          }
        } else this.errors = 0;
      }
      this.index++;
    }
  }

  _utter(text) {
    return new Promise(resolve => {
      const u = new SpeechSynthesisUtterance(text);
      const voice = this.synth.getVoices().find(v => v.name === this.voiceName) || this.bestVoice();
      if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'pt-BR';
      u.rate = this.rate;
      // proteção: se o navegador "esquecer" de avisar o fim da fala
      const guard = setTimeout(() => resolve(null), Math.max(8000, text.length * 180 / this.rate));
      u.onend = () => { clearTimeout(guard); resolve(null); };
      u.onerror = e => { clearTimeout(guard); resolve(e.error || 'erro'); };
      if (this.synth.paused) this.synth.resume();
      this.synth.speak(u);
    });
  }

  _keepAlive(on) {
    if (on) {
      if (!this.audio) {
        this.audio = new Audio(silentWavUrl());
        this.audio.loop = true;
        this.audio.setAttribute('playsinline', '');
      }
      this.audio.play().catch(() => {});
    } else if (this.audio) {
      this.audio.pause();
    }
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = on ? 'playing' : 'paused';
  }

  _setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const set = (action, fn) => { try { navigator.mediaSession.setActionHandler(action, fn); } catch { /* sem suporte */ } };
    set('play', () => this.resume());
    set('pause', () => this.pause());
    set('stop', () => this.pause());
    set('nexttrack', () => this.skip(1));
    set('previoustrack', () => this.skip(-1));
    set('seekforward', () => this.skip(3));
    set('seekbackward', () => this.skip(-3));
  }
}
