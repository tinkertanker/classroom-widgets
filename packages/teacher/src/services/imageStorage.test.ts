import { afterEach, describe, expect, it, vi } from 'vitest';
import { deleteImage, loadImage, storeImage } from './imageStorage';

// A full disk aborts the transaction (QuotaExceededError) instead of firing
// error, so a write that only listens for complete/error never settles. Each
// call also opens its own connection, which must be closed afterwards.
function fakeIndexedDB(outcome: 'complete' | 'abort', value: string | null = null) {
  const db = {
    close: vi.fn(),
    transaction: () => {
      const tx: any = { error: null };
      const request: any = { result: value };
      tx.objectStore = () => ({
        put: () => request,
        delete: () => request,
        get: () => request
      });
      queueMicrotask(() => {
        if (outcome === 'abort') {
          tx.error = new DOMException('Quota exceeded', 'QuotaExceededError');
          tx.onabort?.();
        } else {
          request.onsuccess?.();
          tx.oncomplete?.();
        }
      });
      return tx;
    }
  };
  vi.stubGlobal('indexedDB', {
    open: () => {
      const request: any = { result: db };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    }
  });
  return db;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('imageStorage', () => {
  it('rejects a write the browser aborts and closes the connection', async () => {
    const db = fakeIndexedDB('abort');
    const settled = storeImage('k', 'data:image/png;base64,AA');
    await expect(Promise.race([
      settled,
      new Promise((_, reject) => setTimeout(() => reject(new Error('never settled')), 50))
    ])).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(db.close).toHaveBeenCalled();
  });

  it('closes the connection after every successful operation', async () => {
    const db = fakeIndexedDB('complete', 'data:image/png;base64,AA');
    await storeImage('k', 'data:image/png;base64,AA');
    await expect(loadImage('k')).resolves.toBe('data:image/png;base64,AA');
    await deleteImage('k');
    expect(db.close).toHaveBeenCalledTimes(3);
  });
});
