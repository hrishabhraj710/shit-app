import { createHash } from 'node:crypto';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const globalStore = globalThis as unknown as {
  __shit_ai_cache?: Map<string, CacheEntry<unknown>>;
  __shit_ai_inflight?: Map<string, Promise<unknown>>;
};

function cacheMap(): Map<string, CacheEntry<unknown>> {
  if (!globalStore.__shit_ai_cache) {
    globalStore.__shit_ai_cache = new Map();
  }
  return globalStore.__shit_ai_cache;
}

function inflightMap(): Map<string, Promise<unknown>> {
  if (!globalStore.__shit_ai_inflight) {
    globalStore.__shit_ai_inflight = new Map();
  }
  return globalStore.__shit_ai_inflight;
}

export function hashKey(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function cacheGet<T>(key: string, now = Date.now()): T | undefined {
  const map = cacheMap();
  const entry = map.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= now) {
    map.delete(key);
    return undefined;
  }
  return entry.value as T;
}

export function cacheSet<T>(key: string, value: T, ttlMs: number, now = Date.now()): void {
  const map = cacheMap();
  if (map.size >= 600) {
    // Evict the oldest ~10% entries (Map preserves insertion order).
    let toRemove = 60;
    for (const k of map.keys()) {
      map.delete(k);
      if (--toRemove <= 0) break;
    }
  }
  map.set(key, { value, expiresAt: now + ttlMs });
}

export function cacheClear(): void {
  cacheMap().clear();
  inflightMap().clear();
}

export interface DedupeOptions {
  ttlMs?: number;
}

/**
 * Request coalescing + short-lived caching for expensive AI calls.
 * Identical concurrent requests share one in-flight promise.
 */
export async function cachedCall<T>(
  key: string,
  fn: () => Promise<T>,
  options: DedupeOptions = {}
): Promise<T> {
  const { ttlMs = 5 * 60 * 1000 } = options;
  const cached = cacheGet<T>(key);
  if (cached !== undefined) return cached;

  const inflight = inflightMap();
  const existing = inflight.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const promise = (async () => {
    try {
      const result = await fn();
      if (ttlMs > 0) cacheSet(key, result, ttlMs);
      return result;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, promise as Promise<unknown>);
  return promise;
}
