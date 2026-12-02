export interface RecentOutput {
  id?: number;
  slug: string;
  toolName: string;
  fileName: string;
  mime: string;
  size: number;
  createdAt: number;
  blob: Blob;
}

const FAVORITES_KEY = 'hatemypdf:favorites';
const DB_NAME = 'hatemypdf-library';
const STORE = 'outputs';

export function readFavorites(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function isFavorite(slug: string): boolean {
  return readFavorites().includes(slug);
}

export function toggleFavorite(slug: string): boolean {
  const favorites = readFavorites();
  const index = favorites.indexOf(slug);
  if (index >= 0) favorites.splice(index, 1);
  else favorites.push(slug);
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
  } catch {
    // Storage can be unavailable in private windows; the UI still updates for this page.
  }
  return index < 0;
}

export function initFavoriteButtons(root: ParentNode = document): void {
  root.querySelectorAll<HTMLButtonElement>('[data-favorite]').forEach((button) => {
    if (button.dataset.favoriteReady === 'true') return;
    button.dataset.favoriteReady = 'true';
    const slug = button.dataset.favorite || '';
    const label = button.dataset.favoriteName || 'this tool';
    const sync = (active: boolean) => {
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      button.setAttribute('aria-label', (active ? 'Remove ' : 'Add ') + label + (active ? ' from ' : ' to ') + 'favorites');
      button.title = active ? 'Remove from favorites' : 'Add to favorites';
      const text = button.querySelector<HTMLElement>('[data-favorite-label]');
      if (text) text.textContent = active ? 'Favorited' : 'Favorite';
    };
    sync(isFavorite(slug));
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const active = toggleFavorite(slug);
      sync(active);
      window.dispatchEvent(new CustomEvent('hatemypdf:favorites', { detail: { slug, active } }));
    });
  });
}

let database: Promise<IDBDatabase | null> | null = null;

function openDatabase(): Promise<IDBDatabase | null> {
  if (database) return database;
  database = new Promise((resolve) => {
    if (!('indexedDB' in window)) {
      resolve(null);
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
        store.createIndex('createdAt', 'createdAt');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
  return database;
}

export async function saveRecentOutput(entry: Omit<RecentOutput, 'id'>): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const transaction = db.transaction(STORE, 'readwrite');
    const store = transaction.objectStore(STORE);
    store.add(entry);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => resolve();
    transaction.onabort = () => resolve();
  });
  const outputs = await listRecentOutputs(24);
  const stale = outputs.slice(12);
  if (stale.length) {
    const cleanup = db.transaction(STORE, 'readwrite');
    const store = cleanup.objectStore(STORE);
    for (const item of stale) if (item.id !== undefined) store.delete(item.id);
  }
}

export async function listRecentOutputs(limit = 12): Promise<RecentOutput[]> {
  const db = await openDatabase();
  if (!db) return [];
  return new Promise((resolve) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    request.onsuccess = () => {
      const rows = (request.result as RecentOutput[])
        .filter((item) => item && item.blob && item.createdAt)
        .sort((a, b) => b.createdAt - a.createdAt);
      resolve(rows.slice(0, limit));
    };
    request.onerror = () => resolve([]);
  });
}

export async function deleteRecentOutput(id: number): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const transaction = db.transaction(STORE, 'readwrite');
    transaction.objectStore(STORE).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => resolve();
  });
}

export async function clearRecentOutputs(): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const transaction = db.transaction(STORE, 'readwrite');
    transaction.objectStore(STORE).clear();
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => resolve();
  });
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return '0 B';
  if (size < 1024) return Math.round(size) + ' B';
  const units = ['KB', 'MB', 'GB'];
  let value = size / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return (value >= 10 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, '')) + ' ' + units[unit];
}

export function formatWhen(timestamp: number): string {
  const seconds = Math.max(1, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes + ' min ago';
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : days + ' days ago';
}
