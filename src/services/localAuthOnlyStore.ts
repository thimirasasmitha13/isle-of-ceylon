const STORAGE_KEY = 'isle_of_ceylon_auth_only_store_v1';

export type LocalCollectionName =
  | 'fleetVehicles'
  | 'tourPackages'
  | 'cityTours'
  | 'activities'
  | 'destinations'
  | 'bookings'
  | 'bookingPublicStatus'
  | 'bookingRequests'
  | 'adminLogs'
  | 'customers'
  | 'mediaAssets'
  | 'admins'
  | 'adminSettings'
  | 'siteConfig'
  | 'specialOccasionThemes';

type LocalStoreShape = Partial<Record<LocalCollectionName, Record<string, Record<string, unknown>>>>;

let memoryFallback: LocalStoreShape = {};

function readStore(): LocalStoreShape {
  if (typeof window === 'undefined' || !window.localStorage) {
    return memoryFallback;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return memoryFallback;
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') {
      memoryFallback = parsed as LocalStoreShape;
      return memoryFallback;
    }
  } catch {
    // Fallback to in-memory store when storage is unavailable
  }
  return memoryFallback;
}

function writeStore(next: LocalStoreShape): void {
  memoryFallback = next;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota/privacy storage errors and keep in-memory state working
  }
}

export function localGetDoc<T = Record<string, unknown>>(
  col: LocalCollectionName,
  id: string,
): T | null {
  const store = readStore();
  const bucket = store[col];
  if (!bucket || !bucket[id]) return null;
  return bucket[id] as T;
}

export function localListDocs<T = Record<string, unknown>>(
  col: LocalCollectionName,
  sortByCreatedDesc = false,
): T[] {
  const store = readStore();
  const bucket = store[col];
  if (!bucket) return [];
  const items = Object.values(bucket) as Array<Record<string, unknown>>;
  if (sortByCreatedDesc) {
    items.sort((a, b) => {
      const aTime = String(a.updatedAt || a.createdAt || '');
      const bTime = String(b.updatedAt || b.createdAt || '');
      return bTime.localeCompare(aTime);
    });
  }
  return items as T[];
}

export function localSetDoc(
  col: LocalCollectionName,
  id: string,
  data: Record<string, unknown>,
  merge = false,
): void {
  const store = readStore();
  const bucket = { ...(store[col] ?? {}) };
  const nowIso = new Date().toISOString();
  const cleaned = sanitizeTimestamps(data, nowIso);
  bucket[id] = merge && bucket[id] ? { ...bucket[id], ...cleaned } : cleaned;
  writeStore({ ...store, [col]: bucket });
}

export function localUpdateDoc(
  col: LocalCollectionName,
  id: string,
  updates: Record<string, unknown>,
): void {
  const store = readStore();
  const bucket = { ...(store[col] ?? {}) };
  const nowIso = new Date().toISOString();
  const cleaned = sanitizeTimestamps(updates, nowIso);
  if (!bucket[id]) {
    bucket[id] = { id, createdAt: nowIso, ...cleaned };
  } else {
    bucket[id] = { ...bucket[id], ...cleaned };
  }
  writeStore({ ...store, [col]: bucket });
}

export function localDeleteDoc(col: LocalCollectionName, id: string): void {
  const store = readStore();
  if (!store[col] || !(id in (store[col] as Record<string, unknown>))) return;
  const bucket = { ...(store[col] ?? {}) };
  delete bucket[id];
  writeStore({ ...store, [col]: bucket });
}

function sanitizeTimestamps(
  obj: Record<string, unknown>,
  nowIso: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      (k === 'createdAt' || k === 'updatedAt') &&
      '_methodName' in (v as Record<string, unknown>)
    ) {
      out[k] = nowIso;
    } else {
      out[k] = v;
    }
  }
  return out;
}
