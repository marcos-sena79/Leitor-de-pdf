// Armazenamento local (IndexedDB): os PDFs ficam salvos no próprio aparelho.
const DB_NAME = 'leitor-pdf';
const DB_VERSION = 1;
let dbPromise;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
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
  async deleteBook(id) {
    await run('books', 'readwrite', s => s.delete(id));
    await run('files', 'readwrite', s => s.delete(id));
  },
};

// Pede ao navegador para não apagar os livros quando faltar espaço.
export function requestPersistence() {
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
}
