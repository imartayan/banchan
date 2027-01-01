export interface SavedVideo {
  videoId: string;
  title: string;
  auto: boolean;
  starred: boolean;
  openedMs: number;
}

export interface StoredWebVideo extends SavedVideo {
  srt: string;
  enSrt?: string;
}

export interface SaveVideoInput {
  videoId: string;
  title: string;
  srt: string;
  enSrt?: string;
  auto: boolean;
  openedMs?: number;
}

const DB_NAME = 'banchan-videos-v1';
const STORE = 'videos';

export function mergeSavedVideo(
  existing: StoredWebVideo | null | undefined,
  incoming: SaveVideoInput,
): StoredWebVideo {
  const title = incoming.title.trim() || existing?.title || incoming.videoId;
  return {
    videoId: incoming.videoId,
    title,
    srt: incoming.srt,
    enSrt: incoming.enSrt || existing?.enSrt || undefined,
    auto: incoming.auto,
    starred: existing?.starred ?? false,
    openedMs: incoming.openedMs ?? Date.now(),
  };
}

export function sortSavedVideos<T extends SavedVideo>(videos: T[]): T[] {
  return [...videos].sort((a, b) => b.openedMs - a.openedMs);
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'videoId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open videos DB'));
  });
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function reqResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export async function listWebVideos(): Promise<SavedVideo[]> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readonly');
    const all = (await reqResult(tx.objectStore(STORE).getAll())) as StoredWebVideo[];
    return sortSavedVideos(
      all.map(({ videoId, title, auto, starred, openedMs }) => ({
        videoId,
        title,
        auto,
        starred,
        openedMs,
      })),
    );
  } catch {
    return [];
  }
}

export async function getWebVideo(videoId: string): Promise<StoredWebVideo | null> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const hit = (await reqResult(store.get(videoId))) as StoredWebVideo | undefined;
    if (!hit) return null;
    const touched: StoredWebVideo = { ...hit, openedMs: Date.now() };
    store.put(touched);
    await txDone(tx);
    return touched;
  } catch {
    return null;
  }
}

export async function saveWebVideo(incoming: SaveVideoInput): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const existing = (await reqResult(store.get(incoming.videoId))) as StoredWebVideo | undefined;
    store.put(mergeSavedVideo(existing, incoming));
    await txDone(tx);
  } catch {
    // Ignore storage quota or private-mode IDB errors
  }
}

export async function starWebVideo(videoId: string, starred: boolean): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const existing = (await reqResult(store.get(videoId))) as StoredWebVideo | undefined;
    if (existing) {
      store.put({ ...existing, starred });
      await txDone(tx);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function deleteWebVideo(videoId?: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    if (videoId) {
      store.delete(videoId);
    } else {
      const all = (await reqResult(store.getAll())) as StoredWebVideo[];
      for (const v of all) {
        if (!v.starred) store.delete(v.videoId);
      }
    }
    await txDone(tx);
  } catch {
    // Ignore storage errors
  }
}
