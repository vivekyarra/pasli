/**
 * IndexedDB outbox for offline-first behaviour (spec section 9).
 * Readings and alerts made offline are queued and sent when back online.
 */
import type { AlertCreatePayload, ReadingPayload } from './types';

export type OutboxItem =
  | { id?: number; kind: 'reading'; payload: ReadingPayload; queuedAt: number }
  | { id?: number; kind: 'alert'; payload: AlertCreatePayload; queuedAt: number };

const DB_NAME = 'pasli';
const STORE = 'outbox';
const FALLBACK_KEY = 'pasli.outbox.fallback';

function hasIdb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexeddb_open_failed'));
  });
}

function fallbackAll(): OutboxItem[] {
  try {
    return JSON.parse(localStorage.getItem(FALLBACK_KEY) || '[]') as OutboxItem[];
  } catch {
    return [];
  }
}

function fallbackSave(items: OutboxItem[]): void {
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(items));
  } catch {
    /* ignore */
  }
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('indexeddb_failed'));
        t.oncomplete = () => db.close();
      }),
  );
}

export async function enqueueOutbox(item: Omit<OutboxItem, 'id'>): Promise<void> {
  if (!hasIdb()) {
    const all = fallbackAll();
    all.push({ ...item, id: all.length + 1 } as OutboxItem);
    fallbackSave(all);
    return;
  }
  try {
    await tx('readwrite', (s) => s.add(item));
  } catch {
    const all = fallbackAll();
    all.push({ ...item, id: all.length + 1 } as OutboxItem);
    fallbackSave(all);
  }
  notifyOutbox();
}

export async function allOutbox(): Promise<OutboxItem[]> {
  if (!hasIdb()) return fallbackAll();
  try {
    const rows = await tx<OutboxItem[]>('readonly', (s) => s.getAll() as IDBRequest<OutboxItem[]>);
    return [...rows, ...fallbackAll()].sort((a, b) => a.queuedAt - b.queuedAt);
  } catch {
    return fallbackAll();
  }
}

export async function removeOutbox(id: number | undefined): Promise<void> {
  if (id === undefined) return;
  if (!hasIdb()) {
    fallbackSave(fallbackAll().filter((i) => i.id !== id));
    notifyOutbox();
    return;
  }
  try {
    await tx('readwrite', (s) => s.delete(id));
  } catch {
    /* ignore */
  }
  // Also remove from the fallback list in case it was queued there.
  const fb = fallbackAll().filter((i) => i.id !== id);
  fallbackSave(fb);
  notifyOutbox();
}

export async function countOutbox(): Promise<number> {
  return (await allOutbox()).length;
}

export function notifyOutbox(): void {
  try {
    window.dispatchEvent(new CustomEvent('pasli:outbox'));
  } catch {
    /* ignore */
  }
}
