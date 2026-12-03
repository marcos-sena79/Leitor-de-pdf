import * as pdfjsLib from '../vendor/pdfjs/pdf.min.mjs';
import { db, requestPersistence } from './db.js';
import { blocksFromTextContent, splitSentences, fold } from './text.js';
import { Narrator, voiceScore } from './tts.js';
import {
  isNative, createSpeech, scheduleReminders, notificationsAllowed, requestNotificationPermission,
  exactAlarmStatus, openExactAlarmSettings, testNotification, onBackButton, exitApp, onAppPause, onAppResume,
} from './native.js';
import { CloudEngine, cloud, saveCloud, isConfigured, ELEVEN_MODELS, usageThisMonth, playSample, unlockedAudio } from './cloud-tts.js';
import { habit, googleCalendarUrl, icsFile, reminderMessage, formatDuration } from './habit.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
const DOC_OPTS = {
  cMapUrl: new URL('../vendor/pdfjs/cmaps/', import.meta.url).href,
  cMapPacked: true,
  standardFontDataUrl: new URL('../vendor/pdfjs/standard_fonts/', import.meta.url).href,
};

const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICON_X = '<svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>';

// ---------------------------------------------------------------- configurações
const settings = Object.assign({
  mode: 'page', theme: 'light', fit: 'page', fontSize: 20, fontFamily: 'serif',
  lineHeight: '1.6', margin: '40', voice: '', rate: '1',
}, JSON.parse(localStorage.getItem('leitor.settings') || '{}'));
const saveSettings = () => localStorage.setItem('leitor.settings', JSON.stringify(settings));

// ---------------------------------------------------------------- estado do leitor
const state = {
  book: null, pdf: null, page: 1, screen: 0, screens: 1, pitch: 1,
  renderToken: 0, renderTask: null, textCache: new Map(), outlineFor: null,
  lastActivity: Date.now(), lastTick: Date.now(), suppressClick: 0, spoken: -1,
};

// ================================================================ util UI
let toastTimer;
function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}
function showView(id) {
  $$('.view').forEach(v => v.classList.toggle('active', v.id === id));
}
function setLoading(on) { $('#loading').hidden = !on; }

// ================================================================ biblioteca
async function renderLibrary() {
  const books = (await db.allBooks()).sort((a, b) => (b.lastOpened || b.addedAt) - (a.lastOpened || a.addedAt));
  const grid = $('#book-grid');
  grid.innerHTML = '';
  $('#lib-empty').hidden = books.length > 0;
  for (const b of books) {
    const pct = Math.round(b.percent || 0);
    const li = document.createElement('li');
    li.className = 'book';
    li.tabIndex = 0;
    li.innerHTML = `
      <div class="cover">${b.cover ? `<img src="${b.cover}" alt="">` : ''}</div>
      <button class="remove" title="Remover da biblioteca">${ICON_X}</button>
      <div class="title">${esc(b.title)}</div>
      <div class="meta"><div class="bar"><i style="width:${pct}%"></i></div><span>${b.lastOpened ? pct + '%' : 'Novo'}</span></div>`;
    li.addEventListener('click', e => {
      if (e.target.closest('.remove')) return removeBook(b);
      openBook(b.id);
    });
    li.addEventListener('keydown', e => { if (e.key === 'Enter') openBook(b.id); });
    grid.appendChild(li);
  }
  renderHabit();
}

async function removeBook(b) {
  if (!confirm(`Remover "${b.title}" da biblioteca?`)) return;
  await db.deleteBook(b.id);
  renderLibrary();
}

async function bookId(file, buf) {
  try {
    const head = buf.slice(0, Math.min(buf.byteLength, 1 << 20));
    const hash = await crypto.subtle.digest('SHA-1', head);
    return [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('') + '-' + buf.byteLength;
  } catch {
    return `${file.name}-${file.size}-${file.lastModified}`;
  }
}

async function renderCover(doc) {
  const page = await doc.getPage(1);
  const vp1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: 360 / vp1.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return canvas.toDataURL('image/jpeg', 0.8);
}

async function addFiles(files) {
  let added = 0;
  for (const file of files) {
    if (!(file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) { toast(`"${file.name}" não é um PDF`); continue; }
    toast(`Adicionando "${file.name}"…`, 60000);
    try {
      const buf = await file.arrayBuffer();
      const id = await bookId(file, buf);
      if (await db.getBook(id)) { toast(`"${file.name}" já está na biblioteca`); continue; }
      const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf.slice(0)), ...DOC_OPTS }).promise;
      let title = file.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ');
      try {
        const meta = await doc.getMetadata();
        const t = meta?.info?.Title?.trim();
        if (t && t.length > 2 && !/^(untitled|sem título|microsoft word|document\d*)/i.test(t) && !/\.(docx?|pdf)$/i.test(t)) title = t;
      } catch { /* sem metadados */ }
      const cover = await renderCover(doc).catch(() => null);
      await db.putFile(id, buf);
      await db.putBook({
        id, title, cover, fileName: file.name, size: file.size, numPages: doc.numPages,
        addedAt: Date.now(), lastOpened: 0, percent: 0, position: { page: 1, frac: 0 }, bookmarks: [],
      });
      doc.destroy();
      added++;
    } catch (err) {
      console.error(err);
      toast(`Não consegui abrir "${file.name}". O arquivo pode estar corrompido ou protegido por senha.`, 5000);
    }
  }
  if (added) { toast(added === 1 ? 'Livro adicionado 📚' : `${added} livros adicionados 📚`); requestPersistence(); }
  renderLibrary();
}

// ================================================================ abrir / fechar livro
async function openBook(id) {
  setLoading(true);
  showView('reader');
  try {
    const book = await db.getBook(id);
    const data = await db.getFile(id);
    state.pdf?.destroy();
    state.pdf = await pdfjsLib.getDocument({ data: new Uint8Array(data), ...DOC_OPTS }).promise;
    state.book = book;
    state.textCache.clear();
    state.outlineFor = null;
    book.numPages = state.pdf.numPages;
    book.lastOpened = Date.now();
    state.page = clamp(book.position?.page || 1, 1, state.pdf.numPages);
    $('#book-title').textContent = book.title;
    $('#progress-slider').max = state.pdf.numPages;
    $('#goto-input').max = state.pdf.numPages;
    $('#search-results').innerHTML = '';
    $('#search-status').textContent = '';
    speech.controls?.setMetadata({ title: book.title, artwork: book.cover });
    applySettings();
    setChrome(false);
    await render({ frac: book.position?.frac || 0 });
    db.putBook(book);
    state.lastActivity = state.lastTick = Date.now();
    if (!habit.metToday()) {
      const missing = Math.ceil((habit.goalSeconds() - habit.today()) / 60);
      toast(`Meta de hoje: faltam ${missing} min de leitura 📖`);
    }
  } catch (err) {
    console.error(err);
    toast('Não foi possível abrir este livro.');
    closeBook();
  } finally {
    setLoading(false);
  }
}

function closeBook() {
  closePlayer();
  closeOverlays();
  savePosition(true);
  state.book = null;
  state.pdf?.destroy();
  state.pdf = null;
  showView('library');
  renderLibrary();
}

// ================================================================ renderização
function stageSize() {
  const s = $('#stage');
  return { w: s.clientWidth, h: s.clientHeight };
}

async function render(opts = {}) {
  if (!state.pdf) return;
  const token = ++state.renderToken;
  if (settings.mode === 'text') await renderText(token, opts);
  else await renderPage(token);
  if (token === state.renderToken) updateStatus();
}

async function renderPage(token) {
  $('#text-view').hidden = true;
  $('#page-view').hidden = false;
  const page = await state.pdf.getPage(state.page);
  if (token !== state.renderToken) return;
  state.renderTask?.cancel();

  const { w, h } = stageSize();
  const pad = w < 600 ? 4 : 16;
  const vp1 = page.getViewport({ scale: 1 });
  const topSpace = 28, bottomSpace = 30; // espaço para a linha de status
  let scale = settings.fit === 'width'
    ? (w - pad * 2) / vp1.width
    : Math.min((w - pad * 2) / vp1.width, (h - topSpace - bottomSpace) / vp1.height);
  let dpr = Math.min(window.devicePixelRatio || 1, 3);
  while ((vp1.width * scale * dpr) * (vp1.height * scale * dpr) > 16e6 && dpr > 1) dpr -= 0.5;
  const vp = page.getViewport({ scale: scale * dpr });

  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  canvas.style.width = Math.floor(vp.width / dpr) + 'px';
  canvas.style.height = Math.floor(vp.height / dpr) + 'px';
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const task = page.render({ canvasContext: ctx, viewport: vp });
  state.renderTask = task;
  try { await task.promise; } catch (e) { if (e?.name === 'RenderingCancelledException') return; throw e; }
  if (token !== state.renderToken) return;
  const pv = $('#page-view');
  pv.classList.toggle('fit-width', settings.fit === 'width');
  pv.replaceChildren(canvas);
  pv.scrollTop = 0;
  state.screen = 0; state.screens = 1;
}

async function getPageText(n) {
  if (state.textCache.has(n)) return state.textCache.get(n);
  const page = await state.pdf.getPage(n);
  const tc = await page.getTextContent();
  const blocks = blocksFromTextContent(tc).map(b => ({ ...b, sentences: splitSentences(b.text) }));
  const sentences = blocks.flatMap(b => b.sentences);
  const entry = { blocks, sentences, plain: blocks.map(b => b.text).join('\n') };
  state.textCache.set(n, entry);
  if (state.textCache.size > 60) state.textCache.delete(state.textCache.keys().next().value);
  return entry;
}

async function renderText(token, { frac = 0, sentence = null } = {}) {
  const data = await getPageText(state.page);
  if (token !== state.renderToken) return;
  $('#page-view').hidden = true;
  $('#text-view').hidden = false;
  const flow = $('#text-flow');
  flow.replaceChildren();
  if (!data.blocks.length) {
    flow.innerHTML = `<p class="empty-page">Esta página não tem texto selecionável (pode ser uma imagem ou digitalização).<br>
      Mude para <strong>Página original</strong> em <strong>Aa</strong> para vê-la.</p>`;
  }
  let i = 0;
  data.blocks.forEach((b, bi) => {
    const el = document.createElement(b.type === 'h' ? 'h2' : 'p');
    if (bi === 0) el.classList.add('first');
    for (const s of b.sentences) {
      const span = document.createElement('span');
      span.className = 's';
      span.dataset.i = i++;
      span.textContent = s + ' ';
      el.appendChild(span);
    }
    flow.appendChild(el);
  });
  layoutText();
  if (sentence != null) state.screen = screenOfSentence(sentence);
  else state.screen = clamp(Math.floor(frac * state.screens + 1e-6), 0, state.screens - 1);
  applyScreen();
  if (narrator.playing && state.spoken >= 0) markSpoken(state.spoken);
}

function layoutText() {
  const tv = $('#text-view');
  const flow = $('#text-flow');
  const w = tv.clientWidth;
  const m = Math.round(Math.min(+settings.margin, w * 0.12));
  flow.style.fontSize = settings.fontSize + 'px';
  flow.style.lineHeight = settings.lineHeight;
  flow.style.width = (w - 2 * m) + 'px';
  flow.style.marginLeft = m + 'px';
  flow.style.columnWidth = (w - 2 * m) + 'px';
  flow.style.columnGap = (2 * m) + 'px';
  flow.style.transform = 'none';
  state.pitch = w;
  state.screens = Math.max(1, Math.round((flow.scrollWidth + 2 * m) / w));
}

function applyScreen() {
  $('#text-flow').style.transform = `translateX(${-state.screen * state.pitch}px)`;
}

function screenOfSentence(i) {
  const flow = $('#text-flow');
  const el = flow.querySelector(`.s[data-i="${i}"]`);
  if (!el) return 0;
  const r = el.getClientRects()[0] || el.getBoundingClientRect();
  const fr = flow.getBoundingClientRect();
  return clamp(Math.floor((r.left - fr.left + 4) / state.pitch), 0, state.screens - 1);
}

function firstSentenceOnScreen() {
  if (settings.mode !== 'text') return 0;
  const spans = $$('#text-flow .s');
  for (const s of spans) if (screenOfSentence(+s.dataset.i) >= state.screen) return +s.dataset.i;
  return 0;
}

// mantém a posição ao mudar fonte/margens/tamanho da janela
async function relayoutKeepingPlace() {
  if (!state.pdf) return;
  if (settings.mode === 'text' && !$('#text-view').hidden) {
    const anchor = state.spoken >= 0 && narrator.playing ? state.spoken : firstSentenceOnScreen();
    layoutText();
    state.screen = screenOfSentence(anchor);
    applyScreen();
    updateStatus();
  } else {
    render({ frac: currentFrac() });
  }
}

// ================================================================ navegação
function currentFrac() { return settings.mode === 'text' ? state.screen / state.screens : 0; }

async function next() {
  if (!state.pdf) return;
  if (settings.mode === 'text' && state.screen < state.screens - 1) {
    state.screen++; applyScreen(); afterMove();
  } else if (state.page < state.pdf.numPages) {
    state.page++; await render({ frac: 0 }); afterMove();
  } else {
    toast('Você chegou ao fim do livro 🎉');
  }
}

async function prev() {
  if (!state.pdf) return;
  if (settings.mode === 'text' && state.screen > 0) {
    state.screen--; applyScreen(); afterMove();
  } else if (state.page > 1) {
    state.page--; await render({ frac: 1 }); afterMove();
  }
}

async function goTo(page, opts = {}) {
  if (!state.pdf) return;
  state.page = clamp(page, 1, state.pdf.numPages);
  await render({ frac: 0, ...opts });
  afterMove();
}

// pular a partir do sumário/marcadores/busca: fecha painéis e menus, como no Kindle
function jump(page) {
  closeOverlays();
  setChrome(false);
  return goTo(page);
}

function afterMove() {
  markActivity();
  updateStatus();
  savePosition();
  if (narrator.playing) restartNarrationHere();
}

let saveTimer;
function savePosition(now = false) {
  const book = state.book;
  if (!book || !state.pdf) return;
  book.position = { page: state.page, frac: currentFrac() };
  book.percent = percent();
  clearTimeout(saveTimer);
  if (now) db.putBook(book);
  else saveTimer = setTimeout(() => db.putBook(book), 400);
}

function percent() {
  const n = state.pdf?.numPages || 1;
  const done = (state.page - 1 + (settings.mode === 'text' ? (state.screen + 1) / state.screens : 1)) / n;
  return clamp(done * 100, 0, 100);
}

function updateStatus() {
  if (!state.pdf) return;
  const n = state.pdf.numPages;
  const pct = Math.floor(percent());
  let line = `Página ${state.page} de ${n} · ${pct}%`;
  if (settings.mode === 'text' && state.screens > 1) line = `Página ${state.page} de ${n} (${state.screen + 1}/${state.screens}) · ${pct}%`;
  $('#status-line').textContent = line;
  $('#slider-label').textContent = `Página ${state.page} de ${n} · ${pct}% lido`;
  $('#progress-slider').value = state.page;
  const marked = isBookmarked(state.page);
  $('#btn-bookmark').classList.toggle('active', marked);
  $('#dog-ear').hidden = !marked;
}

// ================================================================ barras / painéis
function setChrome(on) { $('#reader').classList.toggle('chrome-on', on); }
function toggleChrome() { setChrome(!$('#reader').classList.contains('chrome-on')); }

function closeOverlays() {
  $('#panel').hidden = true;
  $('#settings').hidden = true;
  $('#scrim').hidden = true;
}

function openPanel(tab = 'toc') {
  $('#settings').hidden = true;
  $('#panel').hidden = false;
  $('#scrim').hidden = false;
  selectTab(tab);
}

function selectTab(tab) {
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  $$('.pane').forEach(p => p.classList.toggle('active', p.dataset.pane === tab));
  if (tab === 'toc') loadToc();
  if (tab === 'marks') renderMarks();
  if (tab === 'search') setTimeout(() => $('#search-input').focus(), 50);
  $('#goto-input').value = state.page;
}

// ---------- sumário
async function resolveDest(dest) {
  try {
    if (typeof dest === 'string') dest = await state.pdf.getDestination(dest);
    if (!Array.isArray(dest)) return null;
    const ref = dest[0];
    if (ref && typeof ref === 'object') return (await state.pdf.getPageIndex(ref)) + 1;
    if (Number.isInteger(ref)) return ref + 1;
  } catch { /* destino inválido */ }
  return null;
}

async function loadToc() {
  const box = $('#toc-list');
  if (state.outlineFor === state.book.id) return markCurrentToc();
  state.outlineFor = state.book.id;
  box.innerHTML = '<p class="muted">Carregando…</p>';
  const outline = await state.pdf.getOutline().catch(() => null);
  if (!outline?.length) {
    box.innerHTML = '<p class="muted small">Este PDF não tem sumário. Use “Ir para a página” acima ou a barra de progresso.</p>';
    return;
  }
  const build = async items => {
    const ul = document.createElement('ul');
    for (const it of items) {
      const li = document.createElement('li');
      const pg = await resolveDest(it.dest);
      const btn = document.createElement('button');
      btn.className = 'toc-item';
      btn.dataset.page = pg || '';
      btn.innerHTML = `<span>${esc(it.title || '—')}</span><span class="pg">${pg || ''}</span>`;
      btn.addEventListener('click', () => { if (pg) { jump(pg); } });
      li.appendChild(btn);
      if (it.items?.length) li.appendChild(await build(it.items));
      ul.appendChild(li);
    }
    return ul;
  };
  const tree = await build(outline);
  tree.classList.add('toc');
  box.replaceChildren(tree);
  markCurrentToc();
}

function markCurrentToc() {
  let current = null;
  $$('.toc-item').forEach(b => {
    b.classList.remove('current');
    const pg = +b.dataset.page;
    if (pg && pg <= state.page && (!current || pg >= +current.dataset.page)) current = b;
  });
  current?.classList.add('current');
  current?.scrollIntoView({ block: 'center' });
}

// ---------- marcadores
function isBookmarked(page) { return !!state.book?.bookmarks?.some(b => b.page === page); }

async function toggleBookmark() {
  const book = state.book;
  if (!book) return;
  book.bookmarks ||= [];
  if (isBookmarked(state.page)) {
    book.bookmarks = book.bookmarks.filter(b => b.page !== state.page);
    toast('Marcador removido');
  } else {
    const text = (await getPageText(state.page)).plain.replace(/\s+/g, ' ').slice(0, 110);
    book.bookmarks.push({ page: state.page, label: text || `Página ${state.page}`, at: Date.now() });
    book.bookmarks.sort((a, b) => a.page - b.page);
    toast('Página marcada 🔖');
  }
  db.putBook(book);
  updateStatus();
  if (!$('#panel').hidden) renderMarks();
}

function renderMarks() {
  const ul = $('#marks-list');
  const marks = state.book?.bookmarks || [];
  if (!marks.length) {
    ul.innerHTML = '<p class="muted small">Nenhum marcador ainda. Toque no ícone 🔖 no topo (ou tecla B) para marcar a página atual.</p>';
    return;
  }
  ul.innerHTML = '';
  for (const m of marks) {
    const li = document.createElement('li');
    li.innerHTML = `<button class="go"><span class="pg">Página ${m.page} · ${new Date(m.at).toLocaleDateString('pt-BR')}</span>
      <span class="snippet">${esc(m.label)}…</span></button><button class="icon-btn small del" title="Remover">${ICON_X}</button>`;
    li.querySelector('.go').addEventListener('click', () => { jump(m.page); });
    li.querySelector('.del').addEventListener('click', () => {
      state.book.bookmarks = state.book.bookmarks.filter(b => b !== m);
      db.putBook(state.book); renderMarks(); updateStatus();
    });
    ul.appendChild(li);
  }
}

// ---------- busca
let searchToken = 0;
async function search(query) {
  const q = fold(query.trim());
  const ul = $('#search-results');
  const status = $('#search-status');
  ul.innerHTML = '';
  if (q.length < 2) { status.textContent = 'Digite pelo menos 2 letras.'; return; }
  const token = ++searchToken;
  const n = state.pdf.numPages;
  let count = 0;
  for (let p = 1; p <= n && count < 300; p++) {
    if (token !== searchToken || !state.pdf) return;
    if (p % 10 === 1) status.textContent = `Buscando… página ${p} de ${n}`;
    const { plain } = await getPageText(p);
    const flat = plain.replace(/\s+/g, ' ');
    const folded = fold(flat);
    let idx = folded.indexOf(q), perPage = 0;
    while (idx >= 0 && perPage < 5) {
      const a = Math.max(0, idx - 50), b = Math.min(flat.length, idx + q.length + 60);
      const li = document.createElement('li');
      li.innerHTML = `<button><span class="pg">Página ${p}</span><span class="snippet">${a > 0 ? '…' : ''}${esc(flat.slice(a, idx))}<mark>${esc(flat.slice(idx, idx + q.length))}</mark>${esc(flat.slice(idx + q.length, b))}…</span></button>`;
      const page = p;
      li.querySelector('button').addEventListener('click', () => openSearchResult(page, q));
      ul.appendChild(li);
      count++; perPage++;
      idx = folded.indexOf(q, idx + q.length);
    }
  }
  status.textContent = count ? `${count}${count >= 300 ? '+' : ''} resultado(s)` : 'Nada encontrado.';
}

async function openSearchResult(page, q) {
  await jump(page);
  if (settings.mode !== 'text') return;
  const span = $$('#text-flow .s').find(s => fold(s.textContent).includes(q));
  if (span) {
    state.screen = screenOfSentence(+span.dataset.i);
    applyScreen(); updateStatus(); savePosition();
    span.classList.add('found');
    setTimeout(() => span.classList.remove('found'), 2500);
  }
}

// ================================================================ aparência
function applySettings() {
  document.body.dataset.theme = settings.theme;
  document.body.classList.toggle('mode-text', settings.mode === 'text');
  document.body.classList.toggle('font-sans', settings.fontFamily === 'sans');
  $$('.segmented').forEach(seg => {
    const key = seg.dataset.setting;
    seg.querySelectorAll('button').forEach(b => b.classList.toggle('active', String(settings[key]) === b.dataset.value));
  });
  $('#font-size-value').textContent = settings.fontSize + ' px';
  const meta = document.querySelector('meta[name="theme-color"]');
  meta.content = getComputedStyle(document.body).getPropertyValue('--bg').trim() || '#fbfaf7';
}

function bindSettings() {
  $$('.segmented').forEach(seg => seg.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const key = seg.dataset.setting;
    const before = settings[key];
    settings[key] = btn.dataset.value;
    saveSettings();
    applySettings();
    if (before === settings[key] || !state.pdf) return;
    if (key === 'mode') {
      render({ frac: 0 }).then(() => { savePosition(); if (narrator.playing) restartNarrationHere(); });
    } else if (key === 'fit') render();
    else if (key !== 'theme') relayoutKeepingPlace();
  }));
  $$('.stepper button').forEach(b => b.addEventListener('click', () => {
    settings.fontSize = clamp(settings.fontSize + 2 * +b.dataset.delta, 12, 40);
    saveSettings(); applySettings(); relayoutKeepingPlace();
  }));
}

// ================================================================ leitura em voz alta
const speech = createSpeech();
const narrator = new Narrator({
  async loadPage(n) {
    if (!state.pdf || n > state.pdf.numPages) return null;
    return (await getPageText(n)).sentences;
  },
  onPosition({ page, idx, text }) {
    state.spoken = idx;
    $('#tts-now').textContent = text;
    markActivity();
    if (page !== state.page) followNarration(page, idx);
    else markSpoken(idx);
  },
  onState(s) {
    document.body.classList.toggle('narrating', s === 'playing');
    $('#btn-listen').classList.toggle('active', s === 'playing');
    if (s === 'stopped') {
      state.spoken = -1;
      $$('#text-flow .speaking').forEach(e => e.classList.remove('speaking'));
    }
  },
  onFinished() { toast('Fim do livro 🎉'); },
  onError(msg) { toast(msg, 5000); },
});

// motores de voz: o do aparelho e os de IA (Google, ElevenLabs)
const engines = { device: speech.engine, google: new CloudEngine('google'), eleven: new CloudEngine('eleven') };
let engineId = isConfigured(cloud.engine) ? cloud.engine : 'device';
narrator.setEngine(engines[engineId], speech.controls);

const voiceOf = id => (id === 'device' ? settings.voice : cloud[id].voice);
function setVoiceOf(id, v) {
  if (id === 'device') { settings.voice = v; saveSettings(); }
  else { cloud[id].voice = v; saveCloud(); }
}

// a voz passou para outra página: o leitor acompanha
async function followNarration(page, idx) {
  if (!state.pdf) return;
  state.page = clamp(page, 1, state.pdf.numPages);
  await render({ sentence: idx });
  markSpoken(idx);
  updateStatus();
  savePosition();
}

function markSpoken(i) {
  $$('#text-flow .speaking').forEach(e => e.classList.remove('speaking'));
  if (settings.mode !== 'text') return;
  const el = $(`#text-flow .s[data-i="${i}"]`);
  if (!el) return;
  el.classList.add('speaking');
  const scr = screenOfSentence(i);
  if (scr !== state.screen) { state.screen = scr; applyScreen(); updateStatus(); savePosition(); }
}

function startNarration() {
  if (!narrator.supported) { toast('Este navegador não tem leitura em voz alta. Tente Chrome, Edge ou Safari.', 5000); return; }
  if (!isConfigured(engineId)) { openAiDialog(engineId); return; }
  narrator.voice = voiceOf(engineId);
  narrator.rate = +settings.rate;
  narrator.play(state.page, firstSentenceOnScreen());
}

function restartNarrationHere() {
  narrator.play(state.page, firstSentenceOnScreen());
}

async function fillVoices() {
  const id = engineId;
  const sel = $('#tts-voice');
  $('#tts-engine').value = id;
  let voices = [];
  try { voices = await engines[id].voices(); }
  catch (err) { toast(err.message, 6000); }
  if (id !== engineId) return; // trocou de motor enquanto carregava
  if (!voices.length) {
    sel.innerHTML = `<option value="">${id === 'device' ? 'Voz padrão' : 'Sem vozes'}</option>`;
    return;
  }
  if (id === 'device') voices.sort((a, b) => voiceScore(b) - voiceScore(a) || a.label.localeCompare(b.label));
  sel.innerHTML = voices.map(v => `<option value="${esc(v.id)}">${esc(v.label)}${v.premium ? ' ★' : ''}</option>`).join('');
  let v = voiceOf(id);
  if (!voices.some(x => x.id === v)) { v = voices[0].id; setVoiceOf(id, v); }
  sel.value = v;
  narrator.setVoice(v);
}

// troca entre voz do aparelho e vozes de IA (inclusive no meio da leitura)
async function useEngine(id) {
  if (!isConfigured(id)) { $('#tts-engine').value = engineId; openAiDialog(id); return; }
  engines[id].unlock?.(); // ainda dentro do toque (iPhone)
  const wasPlaying = narrator.playing;
  if (wasPlaying) narrator.pause();
  engineId = id;
  cloud.engine = id;
  saveCloud();
  narrator.setEngine(engines[id], speech.controls);
  await fillVoices();
  if (wasPlaying) narrator.resume();
}

// ---------- configuração das vozes de IA
function aiUsageText() {
  const fmt = n => (n >= 1000 ? `${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : String(n));
  const g = usageThisMonth('google'), e = usageThisMonth('eleven');
  return `Uso neste mês (contado neste aparelho): Google ${fmt(g)} caracteres (≈ ${Math.round(g / 1000)} min) · ` +
    `ElevenLabs ${fmt(e)} caracteres (≈ ${Math.round(e / 1000)} min).`;
}

function setAiStatus(id, text, kind = '') {
  const el = $(`#${id}-status`);
  el.textContent = text;
  el.className = `ai-status small ${kind}`;
}

function openAiDialog(focusId) {
  const dlg = $('#ai-dialog');
  for (const id of ['google', 'eleven']) {
    $(`#${id}-key`).value = cloud[id].key;
    setAiStatus(id, cloud[id].key ? '✓ Chave salva neste aparelho.' : '', cloud[id].key ? 'ok' : '');
  }
  $('#eleven-model').value = cloud.eleven.model;
  $('#ai-usage').textContent = aiUsageText();
  if (!dlg.open) dlg.showModal();
  if (focusId && focusId !== 'device') {
    $(`#${focusId}-key`).focus();
    if (!cloud[focusId].key) setAiStatus(focusId, 'Cole a chave para usar esta voz.', 'err');
  }
}

function bindAiDialog() {
  $('#eleven-model').innerHTML = ELEVEN_MODELS.map(m => `<option value="${m.id}">${esc(m.label)}</option>`).join('');
  $('#tts-ai').addEventListener('click', () => openAiDialog());
  $('#eleven-model').addEventListener('change', e => {
    cloud.eleven.model = e.target.value;
    saveCloud();
    if (engineId === 'eleven' && narrator.playing) narrator.play(narrator.pos.page, narrator.pos.idx);
  });
  $$('[data-test]').forEach(btn => btn.addEventListener('click', async () => {
    const id = btn.dataset.test;
    const audio = unlockedAudio(); // dentro do toque (iPhone)
    const key = $(`#${id}-key`).value.trim();
    cloud[id].key = key;
    saveCloud();
    engines[id].resetVoices();
    if (!key) {
      setAiStatus(id, 'Chave removida.');
      if (engineId === id) useEngine('device');
      return;
    }
    setAiStatus(id, 'Testando a chave…');
    btn.disabled = true;
    try {
      const voices = await engines[id].voices();
      if (!voices.length) throw new Error('A chave funciona, mas nenhuma voz foi encontrada.');
      if (!voices.some(v => v.id === cloud[id].voice)) { cloud[id].voice = voices[0].id; saveCloud(); }
      setAiStatus(id, `✓ Funcionando! ${voices.length} vozes disponíveis. Tocando uma amostra…`, 'ok');
      await playSample(id, audio);
      $('#ai-usage').textContent = aiUsageText();
      await useEngine(id);
    } catch (err) {
      setAiStatus(id, err.message || String(err), 'err');
    } finally {
      btn.disabled = false;
    }
  }));
  $('#ai-clear-cache').addEventListener('click', async () => {
    await db.clearAudio().catch(() => {});
    toast('Áudios guardados apagados');
  });
}

let sleepTimer = null, sleepStep = 0;
const SLEEP_STEPS = [0, 15, 30, 45, 60];
function cycleSleepTimer() {
  sleepStep = (sleepStep + 1) % SLEEP_STEPS.length;
  clearTimeout(sleepTimer);
  const min = SLEEP_STEPS[sleepStep];
  const chip = $('#tts-timer');
  chip.classList.toggle('on', min > 0);
  chip.textContent = min ? `⏱ ${min} min` : '⏱ Timer';
  if (min) {
    toast(`A leitura vai parar em ${min} minutos`);
    sleepTimer = setTimeout(() => {
      narrator.pause();
      sleepStep = 0; chip.classList.remove('on'); chip.textContent = '⏱ Timer';
    }, min * 60000);
  }
}

function closePlayer() {
  narrator.stop();
  speech.controls?.destroy?.();
  $('#player').hidden = true;
}

function bindPlayer() {
  $('#btn-listen').addEventListener('click', () => {
    const player = $('#player');
    if (player.hidden) {
      player.hidden = false;
      setChrome(false);
      startNarration();
    } else narrator.toggle();
  });
  $('#tts-play').addEventListener('click', () => {
    if (narrator.playing) narrator.pause();
    else if (narrator.hasPosition) narrator.resume();
    else startNarration();
  });
  $('#tts-close').addEventListener('click', closePlayer);
  $('#tts-back').addEventListener('click', () => narrator.skip(-1));
  $('#tts-fwd').addEventListener('click', () => narrator.skip(1));
  $('#tts-timer').addEventListener('click', cycleSleepTimer);
  $('#tts-voice').addEventListener('change', e => {
    engines[engineId].unlock?.();
    setVoiceOf(engineId, e.target.value);
    narrator.setVoice(e.target.value);
  });
  $('#tts-engine').addEventListener('change', e => useEngine(e.target.value));
  const rate = $('#tts-rate');
  rate.value = settings.rate;
  rate.addEventListener('change', () => { settings.rate = rate.value; saveSettings(); narrator.setRate(+rate.value); });
  speech.engine.onVoicesChanged?.(fillVoices);
  fillVoices();
}

// ================================================================ meta diária
function renderHabit() {
  const goal = habit.state.goalMin;
  const doneMin = Math.floor(habit.today() / 60);
  const ratio = Math.min(1, habit.today() / habit.goalSeconds());
  $('#habit-ring-fg').setAttribute('stroke-dasharray', `${(ratio * 100).toFixed(1)} 100`);
  $('#habit-ring-text').textContent = ratio >= 1 ? '✓' : `${Math.round(ratio * 100)}%`;
  $('#habit-title').textContent = ratio >= 1 ? 'Meta de hoje concluída! 🎉' : 'Meta de hoje';
  $('#habit-sub').textContent = ratio >= 1
    ? `Você leu ${formatDuration(doneMin)} hoje. Volte amanhã para manter a sequência.`
    : `${doneMin} de ${goal} min lidos · faltam ${Math.max(1, Math.ceil(goal - habit.today() / 60))} min`;
  $('#habit-streak').textContent = habit.streak();
  $('#habit-week').innerHTML = habit.week().map(d => `
    <div class="day ${d.today ? 'today' : ''}" title="${d.key}">
      <div class="dot ${d.ratio >= 1 ? 'done' : d.ratio > 0 ? 'partial' : ''}">${d.ratio >= 1 ? '✓' : ''}</div>${d.label}
    </div>`).join('');
}

function markActivity() { state.lastActivity = Date.now(); }

// Conta o tempo de leitura: livro aberto + (tela visível e uso recente, ou ouvindo).
function tickReading() {
  const now = Date.now();
  // ouvindo com a tela bloqueada os timers podem atrasar: aceita intervalos maiores
  const cap = narrator.playing ? 10 * 60000 : 60000;
  const delta = Math.min(now - state.lastTick, cap) / 1000;
  state.lastTick = now;
  if (!state.book) return;
  const active = narrator.playing ||
    (document.visibilityState === 'visible' && now - state.lastActivity < 3 * 60000);
  if (active && habit.add(delta)) {
    toast(`🎉 Meta de hoje concluída! Sequência: ${habit.streak()} ${habit.streak() === 1 ? 'dia' : 'dias'} 🔥`, 5000);
    if (isNative) scheduleReminders(habit); // cancela o lembrete de hoje
    else notify({ title: 'Meta concluída! 🎉', body: `Você leu ${habit.state.goalMin} min hoje. Continue assim!` });
  }
}

// notificação imediata (versão web)
async function notify({ title, body }) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  const opts = { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'leitor-lembrete' };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) { await reg.showNotification(title, opts); return true; }
    new Notification(title, opts);
    return true;
  } catch { return false; }
}

// lembrete enquanto o leitor está aberto (no app, os lembretes já estão agendados no sistema)
function checkReminder() {
  const msg = habit.dueReminder();
  if (!msg) return;
  if (!isNative) notify(msg);
  toast(msg.body, 8000);
  if ($('#library').classList.contains('active')) renderHabit();
}

async function notificationsEnabled() {
  if (isNative) return notificationsAllowed();
  return ('Notification' in window) && Notification.permission === 'granted';
}

async function askNotificationPermission() {
  if (isNative) {
    const ok = await requestNotificationPermission();
    if (!ok) toast('Permissão negada. Libere as notificações do app nas configurações do celular.', 6000);
    return ok;
  }
  if (!('Notification' in window)) { toast('Este navegador não suporta notificações.'); return false; }
  const ok = (await Notification.requestPermission()) === 'granted';
  if (!ok) toast('Permissão de notificação negada. Libere nas configurações do navegador.', 5000);
  return ok;
}

async function refreshExactAlarmHint() {
  const box = $('#exact-alarm');
  if (!box) return;
  box.hidden = !(isNative && habit.state.notify && (await exactAlarmStatus()) !== 'granted');
}

function bindHabitDialog() {
  const dlg = $('#habit-dialog');
  const goal = $('#goal-select'), time = $('#reminder-time'), toggle = $('#notify-toggle');
  const refreshLinks = () => { $('#gcal-link').href = googleCalendarUrl(); };
  const changed = () => { if (isNative) scheduleReminders(habit); };
  $('#btn-habit').addEventListener('click', async () => {
    goal.value = habit.state.goalMin;
    time.value = habit.state.reminder;
    toggle.checked = habit.state.notify && await notificationsEnabled();
    refreshLinks();
    refreshExactAlarmHint();
    dlg.showModal();
  });
  goal.addEventListener('change', () => { habit.state.goalMin = +goal.value; habit.save(); refreshLinks(); renderHabit(); changed(); });
  time.addEventListener('change', () => {
    habit.state.reminder = time.value || '20:00';
    habit.state.notified = {};
    habit.save(); refreshLinks(); changed();
  });
  toggle.addEventListener('change', async () => {
    if (toggle.checked && !(await askNotificationPermission())) toggle.checked = false;
    habit.state.notify = toggle.checked;
    habit.save();
    changed();
    refreshExactAlarmHint();
  });
  $('#exact-alarm-btn')?.addEventListener('click', async () => {
    await openExactAlarmSettings();
    setTimeout(() => { refreshExactAlarmHint(); changed(); }, 1500);
  });
  $('#ics-btn').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(icsFile());
    a.download = 'lembrete-leitura.ics';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $('#test-notify').addEventListener('click', async () => {
    const msg = reminderMessage(new Date());
    if (isNative) {
      const ok = await testNotification(msg.title, msg.body, 5);
      toast(ok ? 'O aviso chega em 5 segundos — pode até bloquear a tela 🔒' : 'Libere as notificações do app nas configurações do celular.', 6000);
      return;
    }
    const ok = await notify(msg);
    toast(ok ? 'Aviso enviado! Veja na barra de notificações.' : msg.body, 6000);
  });
  dlg.addEventListener('close', () => { renderHabit(); changed(); });
}

// ================================================================ eventos gerais
function bindReader() {
  const stage = $('#stage');
  stage.addEventListener('click', e => {
    if (Date.now() < state.suppressClick) return;
    if (window.getSelection()?.toString()) return;
    if ($('#reader').classList.contains('chrome-on')) { setChrome(false); return; }
    const x = e.clientX / stage.clientWidth;
    if (x < 0.3) prev();
    else if (x > 0.7) next();
    else toggleChrome();
  });

  let sx = 0, sy = 0, st = 0;
  stage.addEventListener('touchstart', e => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = Date.now(); }, { passive: true });
  stage.addEventListener('touchend', e => {
    const t = e.changedTouches[0];
    const dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - st < 800) {
      state.suppressClick = Date.now() + 500;
      if (settings.mode === 'page' && settings.fit === 'width') {
        const pv = $('#page-view');
        if (pv.scrollWidth > pv.clientWidth + 2) return; // página com zoom: deixa rolar
      }
      dx < 0 ? next() : prev();
    }
  }, { passive: true });
  $('#page-view').addEventListener('scroll', markActivity, { passive: true });

  $('#btn-back').addEventListener('click', closeBook);
  $('#btn-panel').addEventListener('click', () => openPanel('toc'));
  $('#btn-close-panel').addEventListener('click', closeOverlays);
  $('#scrim').addEventListener('click', closeOverlays);
  $('#btn-settings').addEventListener('click', () => {
    const s = $('#settings');
    $('#panel').hidden = true;
    s.hidden = !s.hidden;
    $('#scrim').hidden = s.hidden;
  });
  $('#btn-bookmark').addEventListener('click', toggleBookmark);
  $('#btn-prev').addEventListener('click', prev);
  $('#btn-next').addEventListener('click', next);
  $$('.tab').forEach(t => t.addEventListener('click', () => selectTab(t.dataset.tab)));

  const slider = $('#progress-slider');
  slider.addEventListener('input', () => {
    $('#slider-label').textContent = `Ir para a página ${slider.value} de ${state.pdf.numPages}`;
  });
  slider.addEventListener('change', () => goTo(+slider.value));

  $('#goto-form').addEventListener('submit', e => {
    e.preventDefault();
    const n = parseInt($('#goto-input').value, 10);
    if (n) { jump(n); }
  });
  $('#search-form').addEventListener('submit', e => { e.preventDefault(); search($('#search-input').value); });

  document.addEventListener('keydown', e => {
    if (!state.book || e.target.closest('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector('dialog[open]')) return; // o diálogo cuida do próprio Esc
    const overlay = !$('#panel').hidden || !$('#settings').hidden;
    switch (e.key) {
      case 'ArrowRight': case 'PageDown': case ' ':
        if (!overlay) { e.preventDefault(); next(); } break;
      case 'ArrowLeft': case 'PageUp':
        if (!overlay) { e.preventDefault(); prev(); } break;
      case 'Escape':
        if (overlay) closeOverlays(); else if ($('#reader').classList.contains('chrome-on')) setChrome(false); else closeBook();
        break;
      case 'b': case 'B': toggleBookmark(); break;
      case 'f': case 'F': if (!overlay) openPanel('search'); e.preventDefault(); break;
      case 'l': case 'L': $('#btn-listen').click(); break;
    }
  });

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(relayoutKeepingPlace, 200);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') savePosition(true);
    else { markActivity(); checkReminder(); }
  });
  window.addEventListener('pagehide', () => savePosition(true));
}

function bindLibrary() {
  $('#file-input').addEventListener('change', e => { addFiles([...e.target.files]); e.target.value = ''; });
  const overlay = $('#drop-overlay');
  let depth = 0;
  window.addEventListener('dragenter', e => {
    if (!e.dataTransfer?.types?.includes('Files') || !$('#library').classList.contains('active')) return;
    depth++; overlay.hidden = false;
  });
  window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; overlay.hidden = true; } });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => {
    e.preventDefault();
    depth = 0; overlay.hidden = true;
    if ($('#library').classList.contains('active') && e.dataTransfer?.files?.length) addFiles([...e.dataTransfer.files]);
  });
}

// ================================================================ início
async function init() {
  applySettings();
  bindSettings();
  bindLibrary();
  bindReader();
  bindPlayer();
  bindHabitDialog();
  bindAiDialog();
  await renderLibrary();

  setInterval(tickReading, 10000);
  setInterval(checkReminder, 30000);
  setInterval(() => { if ($('#library').classList.contains('active')) renderHabit(); }, 60000);
  checkReminder();

  if (isNative) bindNativeApp();
  else if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service worker:', err));
  }
}

// ================================================================ app de celular
function bindNativeApp() {
  scheduleReminders(habit);
  setInterval(() => scheduleReminders(habit), 15 * 60000);
  onAppPause(() => { savePosition(true); scheduleReminders(habit); });
  onAppResume(() => { markActivity(); state.lastTick = Date.now(); checkReminder(); renderHabit(); });

  // botão "voltar" do Android: fecha o que estiver aberto, um passo de cada vez
  onBackButton(() => {
    const dlg = document.querySelector('dialog[open]');
    if (dlg) { dlg.close(); return; }
    if (!$('#panel').hidden || !$('#settings').hidden) { closeOverlays(); return; }
    if ($('#reader').classList.contains('chrome-on')) { setChrome(false); return; }
    if (state.book) { closeBook(); return; }
    exitApp();
  });
}

init();
