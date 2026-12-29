export const CACHE_TTL_DAYS = [1, 7, 14, 30] as const;
export type CacheTtlDays = (typeof CACHE_TTL_DAYS)[number];

export const DEFAULT_CACHE_TTL_DAYS: CacheTtlDays = 7;
