// Transforma o texto "posicionado" de uma página PDF em parágrafos legíveis,
// para o modo "Texto ajustável" e para a leitura em voz alta.

const median = arr => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

const PAGE_NUMBER = /^\s*(?:p(?:ág|ag)?\.?\s*)?(\d{1,4}|[ivxlcdm]{1,7})\s*$/i;
const ENDS_SENTENCE = /[.!?:…;"”»)\]]$/;

function buildLines(items) {
  const lines = [];
  let cur = null;
  for (const it of items) {
    if (!('str' in it)) continue;
    const [a, b, c, d, x, y] = it.transform;
    const h = Math.hypot(c, d) || Math.hypot(a, b) || it.height || 10;
    if (cur && it.str && Math.abs(y - cur.y) > Math.max(2, h * 0.5)) { lines.push(cur); cur = null; }
    if (it.str) {
      if (!cur) cur = { text: '', x, y, h, xEnd: x };
      const gap = x - cur.xEnd;
      if (cur.text && !/\s$/.test(cur.text) && !/^\s/.test(it.str) && gap > h * 0.12) cur.text += ' ';
      cur.text += it.str;
      cur.xEnd = Math.max(cur.xEnd, x + (it.width || 0));
      cur.h = Math.max(cur.h, h);
    }
    if (it.hasEOL && cur) { lines.push(cur); cur = null; }
  }
  if (cur) lines.push(cur);
  return lines
    .map(l => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() }))
    .filter(l => l.text);
}

export function blocksFromTextContent(textContent) {
  let lines = buildLines(textContent.items);
  // remove número de página isolado no topo ou no rodapé
  if (lines.length > 1 && PAGE_NUMBER.test(lines[lines.length - 1].text)) lines.pop();
  if (lines.length > 1 && PAGE_NUMBER.test(lines[0].text)) lines.shift();
  if (!lines.length) return [];

  const mh = median(lines.map(l => l.h));
  const gaps = [];
  for (let i = 1; i < lines.length; i++) {
    const g = lines[i - 1].y - lines[i].y;
    if (g > 0 && g < mh * 4) gaps.push(g);
  }
  const mg = median(gaps) || mh * 1.2;
  const left = median(lines.map(l => l.x));
  const right = median(lines.filter(l => l.text.length > 30).map(l => l.xEnd)) || Math.max(...lines.map(l => l.xEnd));
  const width = Math.max(1, right - left);

  const blocks = [];
  let block = null;
  lines.forEach((line, i) => {
    const prev = lines[i - 1];
    const isHeading = line.h > mh * 1.25 && line.text.length < 140;
    let newBlock = !block;
    if (prev && block) {
      const gap = prev.y - line.y;
      const prevShort = prev.xEnd < right - width * 0.15 && ENDS_SENTENCE.test(prev.text);
      const indented = line.x - left > mh * 0.8 && line.x - left < width * 0.25;
      const bothHeadings = block.type === 'h' && isHeading;
      const maxGap = bothHeadings ? Math.max(prev.h, line.h) * 1.6 : mg * 1.45;
      if (gap < -mh || gap > maxGap) newBlock = true;              // espaço extra ou nova coluna
      else if (prevShort && !bothHeadings) newBlock = true;                          // linha anterior terminou cedo
      else if (indented && ENDS_SENTENCE.test(prev.text)) newBlock = true; // recuo de parágrafo
      if ((block.type === 'h') !== isHeading) newBlock = true;
    }
    if (newBlock) {
      block = { type: isHeading ? 'h' : 'p', text: line.text };
      blocks.push(block);
    } else if (/[A-Za-zÀ-ÿ]-$/.test(block.text) && /^[a-zà-ÿ]/.test(line.text)) {
      block.text = block.text.slice(0, -1) + line.text;            // junta palavra hifenizada
    } else {
      block.text += ' ' + line.text;
    }
  });
  return blocks;
}

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter
  ? new Intl.Segmenter('pt', { granularity: 'sentence' })
  : null;

export function splitSentences(text) {
  let parts;
  if (segmenter) parts = Array.from(segmenter.segment(text), s => s.segment);
  else parts = text.match(/[^.!?…]+(?:[.!?…]+["”»)]*\s*|$)/g) || [text];
  // junta pedaços muito curtos (ex.: "Sr.", "p.") com o seguinte
  const out = [];
  for (const p of parts) {
    const t = p.trim();
    if (!t) continue;
    if (out.length && out[out.length - 1].length < 12) out[out.length - 1] += ' ' + t;
    else out.push(t);
  }
  return out;
}

// Normaliza mantendo o mesmo tamanho da string (para destacar resultados de busca)
export function fold(s) {
  let out = '';
  for (const ch of s) {
    const f = ch.normalize('NFD')[0].toLowerCase()[0];
    out += ch.length === 2 ? f + ' ' : f;
  }
  return out;
}
