/** Pictures of the local demo. They are too large for localStorage, so they live in IndexedDB. */
export interface PhotoStore {
  get(id: string): Promise<string | null>;
  set(id: string, dataUrl: string): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryPhotoStore implements PhotoStore {
  private readonly map = new Map<string, string>();

  async get(id: string) {
    return this.map.get(id) ?? null;
  }
  async set(id: string, dataUrl: string) {
    this.map.set(id, dataUrl);
  }
  async remove(id: string) {
    this.map.delete(id);
  }
  async clear() {
    this.map.clear();
  }
}

const STORE = 'photos';

class IndexedDbPhotoStore implements PhotoStore {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('calibre-photos', 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Photo storage is not available.'));
    }).catch((error: unknown) => {
      this.db = null;
      throw error;
    });
    return this.db;
  }

  private async run<T>(
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('The photo could not be saved.'));
    });
  }

  async get(id: string) {
    return ((await this.run('readonly', (s) => s.get(id))) as string | undefined) ?? null;
  }
  async set(id: string, dataUrl: string) {
    await this.run('readwrite', (s) => s.put(dataUrl, id));
  }
  async remove(id: string) {
    await this.run('readwrite', (s) => s.delete(id));
  }
  async clear() {
    await this.run('readwrite', (s) => s.clear());
  }
}

export function createPhotoStore(): PhotoStore {
  return typeof indexedDB === 'undefined' ? new MemoryPhotoStore() : new IndexedDbPhotoStore();
}
