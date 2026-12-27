import test from 'node:test';
import assert from 'node:assert/strict';
import { getMetNorwayForecast } from '../lib/metnorway.ts';

const hour = 3_600_000;
const epoch = Date.parse('2026-01-01T10:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const units = {
  air_temperature: 'celsius', relative_humidity: '%', wind_speed: 'm/s',
  wind_from_direction: 'degrees', precipitation_amount: 'mm'
};

function row(time: number, temp = 10, precip: number | null = 0.3) {
  return {
    time: iso(time),
    data: {
      instant: { details: { air_temperature: temp, relative_humidity: 75, wind_speed: 2.5, wind_from_direction: 180 } },
      ...(precip === null ? {} : { next_1_hours: { details: { precipitation_amount: precip } } }),
      next_6_hours: { details: { precipitation_amount: 300 } }
    }
  };
}

function body(rows = [row(epoch)], forecastUnits = units) {
  return { type: 'Feature', properties: { meta: { units: forecastUnits }, timeseries: rows } };
}

function response(data: unknown, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), { status: 200, headers });
}

test('maps documented units and selects the current UTC hour, preserving zero rainfall', async t => {
  const now = epoch + 45 * 60_000;
  t.mock.method(Date, 'now', () => now);
  let calls = 0;
  const fetcher: typeof fetch = async (input, init) => {
    calls++;
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://api.met.no');
    assert.equal(url.pathname, '/weatherapi/locationforecast/2.0/compact');
    assert.equal(url.searchParams.get('lat'), '51.1234');
    assert.equal(url.searchParams.get('lon'), '-17.9876');
    assert.equal(new Headers(init?.headers).get('User-Agent'), 'Atmosphere/0.1 https://github.com/Wojtekadamski/Atmosphere');
    return response(body([row(epoch - hour, 2), row(epoch, 8, 0), row(epoch + hour, 12, 8)]));
  };
  const weather = await getMetNorwayForecast(51.123456, -17.987654, fetcher);
  assert.ok(weather);
  assert.equal(weather.source, 'MET Norway');
  assert.equal(weather.validAt, iso(epoch));
  assert.equal(weather.fetchedAt, iso(now));
  assert.equal(weather.temperature, 8);
  assert.equal(weather.humidity, 75);
  assert.equal(weather.windSpeed, 9);
  assert.equal(weather.windDirection, 180);
  assert.equal(weather.precipitation, 0);
  assert.equal(weather.precipitationPeriod, iso(epoch) + '/' + iso(epoch + hour));
  assert.match(weather.explanation ?? '', /ECMWF/);
  assert.equal(calls, 1);
});

test('missing or malformed fields stay null and six-hour precipitation is never substituted', async t => {
  t.mock.method(Date, 'now', () => epoch);
  const fetcher: typeof fetch = async () => response({
    properties: {
      meta: { units: { ...units, wind_speed: 'km/h' } },
      timeseries: [{
        time: iso(epoch),
        data: {
          instant: { details: { air_temperature: 0, relative_humidity: '75', wind_speed: 2, wind_from_direction: -10 } },
          next_6_hours: { details: { precipitation_amount: 10 } }
        }
      }]
    }
  });
  const result = await getMetNorwayForecast(51, 17, fetcher);
  assert.ok(result);
  assert.equal(result.temperature, 0);
  assert.equal(result.humidity, null);
  assert.equal(result.windSpeed, null);
  assert.equal(result.windDirection, null);
  assert.equal(result.precipitation, null);
  assert.equal(result.precipitationPeriod, null);
});

test('does not present future-only or expired hourly values as current', async t => {
  t.mock.method(Date, 'now', () => epoch);
  const future: typeof fetch = async () => response(body([row(epoch + hour)]));
  const old: typeof fetch = async () => response(body([row(epoch - hour)]));
  assert.equal(await getMetNorwayForecast(1, 2, future), null);
  assert.equal(await getMetNorwayForecast(1, 2, old), null);
});

test('reuses full cached forecast, honors longer Expires and revalidates with Last-Modified/304', async t => {
  let now = epoch;
  t.mock.method(Date, 'now', () => now);
  let calls = 0;
  const modified = new Date(epoch - hour).toUTCString();
  const expires = new Date(epoch + 5 * hour).toUTCString();
  const fetcher: typeof fetch = async (_input, init) => {
    calls++;
    if (calls === 1) return response(body(Array.from({ length: 10 }, (_, i) => row(epoch + i * hour, i))),
      { 'Last-Modified': modified, Expires: expires });
    assert.equal(new Headers(init?.headers).get('If-Modified-Since'), modified);
    return new Response(null, { status: 304, headers: { Expires: new Date(epoch + 8 * hour).toUTCString() } });
  };
  const first = await getMetNorwayForecast(1.11111, 2.22221, fetcher);
  assert.equal(first?.temperature, 0);
  now += 4 * hour;
  const cached = await getMetNorwayForecast(1.11112, 2.22222, fetcher);
  assert.equal(cached?.temperature, 4);
  assert.equal(cached?.fetchedAt, first?.fetchedAt);
  assert.equal(calls, 1);
  now += hour;
  const revalidated = await getMetNorwayForecast(1.11111, 2.22221, fetcher);
  assert.equal(calls, 2);
  assert.equal(revalidated?.temperature, 5);
  assert.equal(revalidated?.fetchedAt, first?.fetchedAt);
});

test('product minimum interval overrides a shorter Expires; failure is unavailable, not stale', async t => {
  let now = epoch;
  t.mock.method(Date, 'now', () => now);
  let calls = 0;
  const fetcher: typeof fetch = async () => {
    calls++;
    if (calls === 1) return response(body(Array.from({ length: 10 }, (_, i) => row(epoch + i * hour))),
      { Expires: new Date(epoch + hour).toUTCString() });
    return new Response(null, { status: 503 });
  };
  assert.ok(await getMetNorwayForecast(1, 2, fetcher));
  now += 2 * hour;
  assert.ok(await getMetNorwayForecast(1, 2, fetcher));
  assert.equal(calls, 1);
  now += hour;
  assert.equal(await getMetNorwayForecast(1, 2, fetcher), null);
  assert.equal(await getMetNorwayForecast(1, 2, fetcher), null);
  assert.equal(calls, 2);
});

test('429 Retry-After blocks more locations and prevents repeat flood', async t => {
  let now = epoch;
  t.mock.method(Date, 'now', () => now);
  let calls = 0;
  const fetcher: typeof fetch = async () => {
    calls++;
    return calls === 1 ? new Response(null, { status: 429, headers: { 'Retry-After': '60' } })
      : response(body());
  };
  assert.equal(await getMetNorwayForecast(1, 2, fetcher), null);
  assert.equal(await getMetNorwayForecast(1, 3, fetcher), null);
  now += 60_000;
  assert.ok(await getMetNorwayForecast(1, 3, fetcher));
  assert.equal(await getMetNorwayForecast(1, 2, fetcher), null);
  assert.equal(calls, 2);
});

test('coalesces duplicate requests and caps concurrent distinct coordinates', async t => {
  t.mock.method(Date, 'now', () => epoch);
  let calls = 0;
  const resolvers: Array<(result: Response) => void> = [];
  const fetcher: typeof fetch = async () => {
    calls++;
    return new Promise<Response>(resolve => resolvers.push(resolve));
  };
  const one = getMetNorwayForecast(1, 1, fetcher);
  const same = getMetNorwayForecast(1, 1, fetcher);
  const two = getMetNorwayForecast(1, 2, fetcher);
  const three = getMetNorwayForecast(1, 3, fetcher);
  const four = getMetNorwayForecast(1, 4, fetcher);
  assert.equal(await getMetNorwayForecast(1, 5, fetcher), null);
  assert.equal(calls, 4);
  for (const resolve of resolvers) resolve(response(body()));
  for (const result of await Promise.all([one, same, two, three, four])) assert.ok(result);
});

test('does not evict throttled entries to make room for a new coordinate', async t => {
  let now = epoch;
  t.mock.method(Date, 'now', () => now);
  let calls = 0;
  const fetcher: typeof fetch = async () => { calls++; return response(body()); };
  for (let i = 0; i < 128; i++) {
    await getMetNorwayForecast(1, i / 10, fetcher);
    now += 1000;
  }
  assert.equal(calls, 128);
  assert.equal(await getMetNorwayForecast(2, 0, fetcher), null);
  assert.ok(await getMetNorwayForecast(1, 0, fetcher));
  assert.equal(calls, 128);
  now += 3 * hour;
  await getMetNorwayForecast(2, 0, fetcher);
  assert.equal(calls, 129);
});

test('invalid coordinates never initiate a request; malformed JSON honors Expires', async t => {
  let now = epoch;
  t.mock.method(Date, 'now', () => now);
  let calls = 0;
  const fetcher: typeof fetch = async () => {
    calls++;
    return new Response('{ invalid JSON', { headers: { Expires: new Date(epoch + 5 * hour).toUTCString() } });
  };
  for (const [lat, lon] of [[NaN, 0], [91, 0], [0, -181], [0, Infinity]]) {
    assert.equal(await getMetNorwayForecast(lat, lon, fetcher), null);
  }
  assert.equal(calls, 0);
  assert.equal(await getMetNorwayForecast(1, 1, fetcher), null);
  now += 4 * hour;
  assert.equal(await getMetNorwayForecast(1, 1, fetcher), null);
  assert.equal(calls, 1);
});

test('aborts and returns null for timed-out requests', async t => {
  let aborted = false;
  const fetcher: typeof fetch = async (_input, init) => new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); });
  });
  const result = await getMetNorwayForecast(1, 2, fetcher);
  assert.equal(result, null);
  assert.equal(aborted, true);
});

test('already four-decimal coordinates are preserved and per-second cap is enforced', async t => {
  let now = epoch;
  t.mock.method(Date, 'now', () => now);
  let calls = 0;
  const fetcher: typeof fetch = async input => {
    calls++;
    const url = new URL(String(input));
    if (calls === 1) {
      assert.equal(url.searchParams.get('lat'), '0.0003');
      assert.equal(url.searchParams.get('lon'), '-0.0003');
    }
    return response(body());
  };
  assert.ok(await getMetNorwayForecast(0.0003, -0.0003, fetcher));
  for (let i = 1; i < 10; i++) assert.ok(await getMetNorwayForecast(0, i, fetcher));
  assert.equal(await getMetNorwayForecast(0, 10, fetcher), null);
  assert.equal(calls, 10);
  now += 1000;
  assert.ok(await getMetNorwayForecast(0, 10, fetcher));
  assert.equal(calls, 11);
});

test('Cache-Control max-age and Age extend the retry time when longer than the product minimum', async t => {
  let now = epoch;
  t.mock.method(Date, 'now', () => now);
  let calls = 0;
  const fetcher: typeof fetch = async () => {
    calls++;
    return response(body(Array.from({ length: 10 }, (_, i) => row(epoch + i * hour))),
      { 'Cache-Control': 'public, max-age=18000', Age: '3600' });
  };
  assert.ok(await getMetNorwayForecast(1, 2, fetcher));
  now += 3.5 * hour;
  assert.ok(await getMetNorwayForecast(1, 2, fetcher));
  assert.equal(calls, 1);
  now += 0.5 * hour;
  assert.ok(await getMetNorwayForecast(1, 2, fetcher));
  assert.equal(calls, 2);
});

