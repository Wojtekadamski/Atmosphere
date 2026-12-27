export type Query = Record<string, unknown>;

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export function stringParam(query: Query, key: string, maxLength = 100): string {
  const value = query[key];
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > maxLength) throw new ApiError(400, `Invalid ${key}`);
  return value.trim();
}

export function coordinates(query: Query) {
  function coordinate(key: string, max: number) {
    const raw = stringParam(query, key, 40);
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) throw new ApiError(400, `Invalid ${key}`);
    const value = Number(raw);
    if (!Number.isFinite(value) || Math.abs(value) > max) throw new ApiError(400, `Invalid ${key}`);
    return value;
  }
  return { latitude: coordinate('lat', 90), longitude: coordinate('lon', 180) };
}

export async function fetchJson(url: URL, fetcher: typeof fetch = fetch): Promise<unknown> {
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(10_000), headers: { Accept: 'application/json' } });
    if (!response.ok) throw new ApiError(response.status === 429 ? 503 : 502, 'Weather data provider unavailable');
    return await response.json();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, 'Weather data provider unavailable');
  }
}

// Bounded, process-local cache; concurrent identical requests share one upstream call.
// No result from a failed request is cached and no user-specific labels are stored.
export class TtlCache<T> {
  private values = new Map<string, { value: T; expires: number }>();
  private pending = new Map<string, Promise<T>>();
  constructor(private ttlMs: number, private limit: number) {}
  async get(key: string, load: () => Promise<T>): Promise<T> {
    const now = Date.now();
    const item = this.values.get(key);
    if (item && item.expires > now) return item.value;
    this.values.delete(key);
    const existing = this.pending.get(key);
    if (existing) return existing;
    if (this.pending.size >= this.limit) throw new ApiError(503, 'Too many upstream requests; retry later');
    const pending = Promise.resolve().then(load).then(value => {
      this.values.set(key, { value, expires: Date.now() + this.ttlMs });
      while (this.values.size > this.limit) this.values.delete(this.values.keys().next().value!);
      return value;
    }).finally(() => this.pending.delete(key));
    this.pending.set(key, pending);
    return pending;
  }
}

export const privateCache = 'private, max-age=60';
export const noCache = 'private, no-store';

export function errorResponse(error: unknown) {
  if (error instanceof ApiError) return { status: error.status, body: { error: error.message } };
  console.error('Atmosphere API error:', error instanceof Error ? error.message : 'Unexpected error');
  return { status: 500, body: { error: 'Unexpected server error' } };
}
