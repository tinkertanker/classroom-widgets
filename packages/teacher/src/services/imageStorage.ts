const DB_NAME = 'classroom-widgets-images';
const STORE_NAME = 'images';
const DB_VERSION = 1;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Runs one request in its own transaction and settles when the transaction
 * does. A full disk aborts the transaction without an error event, so abort
 * rejects too. The connection is closed either way.
 */
async function runInStore<T>(
  mode: IDBTransactionMode,
  makeRequest: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDB();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const request = makeRequest(tx.objectStore(STORE_NAME));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error ?? request.error);
      tx.onabort = () => reject(tx.error ?? request.error);
    });
  } finally {
    db.close();
  }
}

export async function storeImage(key: string, dataUrl: string): Promise<void> {
  await runInStore('readwrite', store => store.put(dataUrl, key));
}

export async function loadImage(key: string): Promise<string | null> {
  return (await runInStore<string | undefined>('readonly', store => store.get(key))) ?? null;
}

export async function deleteImage(key: string): Promise<void> {
  await runInStore('readwrite', store => store.delete(key));
}
