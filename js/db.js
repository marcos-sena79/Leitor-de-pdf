// Armazenamento local (IndexedDB): os PDFs ficam salvos no próprio aparelho.
const DB_NAME = 'leitor-pdf';
const DB_VERSION = 2; // v2: cache de áudio das vozes de IA
let dbPromise;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
        if (!db.objectStoreNames.contains('audio')) {
          const audio = db.createObjectStore('audio', { keyPath: 'key' });
          audio.createIndex('at', 'at');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function run(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const db = {
  allBooks: () => run('books', 'readonly', s => s.getAll()),
  getBook: id => run('books', 'readonly', s => s.get(id)),
  putBook: book => run('books', 'readwrite', s => s.put(book)),
  getFile: id => run('files', 'readonly', s => s.get(id)),
  putFile: (id, data) => run('files', 'readwrite', s => s.put(data, id)),
  // cache das frases geradas pelas vozes de IA (para não pagar duas vezes pelo mesmo trecho)
  getAudio: key => run('audio', 'readonly', s => s.get(key)),
  putAudio: entry => run('audio', 'readwrite', s => s.put(entry)),
  async pruneAudio(max = 1500) {
    const total = await run('audio', 'readonly', s => s.count());
    if (total <= max) return;
    let excess = total - max;
    await run('audio', 'readwrite', s => {
      const req = s.index('at').openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (cur && excess-- > 0) { cur.delete(); cur.continue(); }
      };
      return null;
    });
  },
  clearAudio: () => run('audio', 'readwrite', s => s.clear()),
  async deleteBook(id) {
    await run('books', 'readwrite', s => s.delete(id));
    await run('files', 'readwrite', s => s.delete(id));
  },
};

// Pede ao navegador para não apagar os livros quando faltar espaço.
export function requestPersistence() {
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
}
