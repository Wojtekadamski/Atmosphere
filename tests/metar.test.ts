import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { getMetarObservation, MAX_OBSERVATION_AGE_MS } from '../lib/metar.ts';

const recent = () => Math.floor(Date.now() / 1000) - 60;
const metar = (overrides: Record<string, unknown> = {}) => ({
  icaoId: 'EPWR', lat: 51.1032, lon: 16.8998, obsTime: recent(),
  temp: 8, dewp: 6, wdir: 270, wspd: 10, precip: 0.1, ...overrides,
});
function mock(rows: unknown, status = 200) {
  const urls: URL[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(input.toString());
    urls.push(url);
    assert.match(url.pathname, /\/api\/data\/metar$/);
    assert.equal(url.searchParams.get('format'), 'json');
    assert.equal(url.searchParams.get('hours'), '2');
    assert.equal(new Headers(init?.headers).get('User-Agent'), 'AtmosphereWeather/1.0');
    return new Response(status === 204 ? null : JSON.stringify(rows), { status });
  };
  return { fetcher, urls };
}

test('nearest fresh report is preferred over stale or distant data, latest per station', async () => {
  const newest = recent();
  const { fetcher, urls } = mock([
    metar({ icaoId: 'EPXX', lat: 51.11, lon: 17.03, obsTime: newest - 8000, temp: 30 }),
    metar({ icaoId: 'EPZZ', lat: 51.12, lon: 17.9, temp: 25 }),
    metar({ obsTime: newest - 1800, temp: 99 }),
    metar({ obsTime: newest }),
    metar({ icaoId: 'EPFF', lat: 51.11, lon: 17.03, obsTime: newest + 4000, temp: 25 }),
  ]);
  const observation = await getMetarObservation(51.11, 17.03, fetcher);
  assert.ok(observation);
  assert.equal(observation.source, 'NOAA METAR');
  assert.equal(observation.station, 'EPWR');
  assert.equal(observation.observedAt, new Date(newest * 1000).toISOString());
  assert.equal(observation.temperature, 8);
  assert.equal(observation.windSpeed, 18.52);
  assert.equal(observation.windDirection, 270);
  assert.equal(observation.humidity, 87);
  assert.equal(observation.humidityDerived, true);
  assert.equal(observation.precipitation, 2.54);
  assert.equal(observation.precipitationPeriod, '1h');
  assert.ok(observation.distanceKm > 8 && observation.distanceKm < 11);
  const bbox = urls[0].searchParams.get('bbox')!.split(',').map(Number);
  assert.ok(bbox[0] < 51.11 && bbox[2] > 51.11 && bbox[1] < 17.03 && bbox[3] > 17.03);
});

test('missing fields remain null; variable and calm wind have no direction', async () => {
  const variable = mock([metar({ temp: 20, dewp: null, wspd: 5, wdir: 'VRB', precip: undefined, wxString: 'RA' })]);
  const result = await getMetarObservation(51.1, 16.9, variable.fetcher);
  assert.ok(result);
  assert.equal(result.windDirection, null);
  assert.equal(result.windSpeed, 9.26);
  assert.equal(result.precipitation, null);
  assert.equal(result.precipitationPeriod, undefined);
  assert.equal(result.humidity, null);
  assert.equal(result.humidityDerived, false);
  const calm = mock([metar({ wspd: 0, wdir: 0, temp: 0, dewp: 0, precip: 0 })]);
  const calmResult = await getMetarObservation(51.1, 16.9, calm.fetcher);
  assert.ok(calmResult);
  assert.equal(calmResult.temperature, 0);
  assert.equal(calmResult.windSpeed, 0);
  assert.equal(calmResult.windDirection, null);
  assert.equal(calmResult.humidity, 100);
  assert.equal(calmResult.precipitation, 0);
});

test('invalid coordinates, report time substitution, no data, and distant data are rejected', async () => {
  const invalid = mock([]);
  assert.equal(await getMetarObservation(NaN, 0, invalid.fetcher), null);
  assert.equal(await getMetarObservation(0, 181, invalid.fetcher), null);
  assert.equal(invalid.urls.length, 0);
  const bad = mock([
    metar({ obsTime: recent() - MAX_OBSERVATION_AGE_MS / 1000 }),
    metar({ obsTime: undefined, reportTime: new Date().toISOString() }),
    metar({ obsTime: recent(), lat: 91 }),
    metar({ obsTime: recent(), lat: 52.3, lon: 16.9 }),
    metar({ obsTime: recent(), temp: '8', dewp: null, wspd: -999, wdir: 'VRB', precip: -1 }),
  ]);
  assert.equal(await getMetarObservation(51.1, 16.9, bad.fetcher), null);
  assert.equal(await getMetarObservation(51.1, 16.9, mock(null, 204).fetcher), null);
  assert.equal(await getMetarObservation(51.1, 16.9, mock({ error: 'wrong shape' }).fetcher), null);
});

test('dateline split uses two valid boxes and great-circle distance', async () => {
  const { fetcher, urls } = mock([metar({ icaoId: 'NGTA', lat: 0, lon: -179.9 })]);
  const result = await getMetarObservation(0, 179.9, fetcher);
  assert.equal(result?.station, 'NGTA');
  assert.ok(result && result.distanceKm > 20 && result.distanceKm < 25);
  assert.equal(urls.length, 2);
  for (const url of urls) {
    const [south, west, north, east] = url.searchParams.get('bbox')!.split(',').map(Number);
    assert.ok(south < 0 && north > 0);
    assert.ok(west >= -180 && east <= 180 && west < east);
  }
});

test('polar search bounds never exceed legal coordinates', async () => {
  const { fetcher, urls } = mock([metar({ icaoId: 'XXXX', lat: 89.8, lon: -150 })]);
  const result = await getMetarObservation(89.9, 120, fetcher);
  assert.ok(result && result.distanceKm < 100);
  const [south, west, north, east] = urls[0].searchParams.get('bbox')!.split(',').map(Number);
  assert.ok(south < 89.9);
  assert.equal(north, 90);
  assert.equal(west, -180);
  assert.equal(east, 180);
});

test('coalesces requests in a tile without sharing the location-specific distance', async () => {
  const { fetcher, urls } = mock([metar()]);
  const [first, second] = await Promise.all([
    getMetarObservation(51.1, 16.9, fetcher),
    getMetarObservation(51.05, 16.95, fetcher),
  ]);
  assert.equal(urls.length, 1);
  assert.ok(first && second);
  assert.notEqual(first.distanceKm, second.distanceKm);
  await getMetarObservation(51.1, 16.9, fetcher);
  assert.equal(urls.length, 1);
});

test('does not continue sending requests after service rate limit', async () => {
  const { fetcher, urls } = mock({ error: 'Too many' }, 429);
  assert.equal(await getMetarObservation(51.1, 16.9, fetcher), null);
  assert.equal(await getMetarObservation(40.0, -70.0, fetcher), null);
  assert.equal(urls.length, 1);
});

test('cached reports still expire at observation freshness threshold', async (t) => {
  t.mock.method(Date, 'now', () => 1_800_000_000_000);
  const last = Math.floor(Date.now() / 1000) - MAX_OBSERVATION_AGE_MS / 1000 + 1;
  const { fetcher, urls } = mock([metar({ obsTime: last })]);
  assert.ok(await getMetarObservation(51.1, 16.9, fetcher));
  t.mock.method(Date, 'now', () => 1_800_000_002_000);
  assert.equal(await getMetarObservation(51.1, 16.9, fetcher), null);
  assert.equal(urls.length, 1);
});

