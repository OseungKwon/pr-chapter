interface LocalCacheEnvelope<T> {
  v: 1;
  savedAt: number;
  data: T;
}

const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function readLocalCache<T>(
  key: string,
  fallback: T,
  maxAgeMs = DEFAULT_MAX_AGE_MS,
): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<LocalCacheEnvelope<T>>;
    if (parsed.v !== 1 || typeof parsed.savedAt !== 'number') return fallback;
    if (Date.now() - parsed.savedAt > maxAgeMs) {
      localStorage.removeItem(key);
      return fallback;
    }
    return parsed.data === undefined ? fallback : parsed.data;
  } catch {
    return fallback;
  }
}

export function writeLocalCache<T>(key: string, data: T): void {
  try {
    const envelope: LocalCacheEnvelope<T> = {
      v: 1,
      savedAt: Date.now(),
      data,
    };
    localStorage.setItem(key, JSON.stringify(envelope));
  } catch {
    // ignore storage quota / private mode errors
  }
}
