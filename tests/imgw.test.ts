import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getImgwObservation, getPolishCountyCode, IMGW_STATIONS_URL } from '../lib/imgw.ts';

const lat = 51.11, lon = 17.03;
const when = (ageMinutes = 0) => new Date(Date.now() - ageMinutes * 60_000).toISOString().slice(0, 19).replace('T', ' ');
const utc = (s: string) => s.replace(' ', 'T') + '.000Z';
const ring = [[16.9,51.0],[17.2,51.0],[17.2,51.2],[16.9,51.2],[16.9,51.0]];
const feature = (code = '0264', coordinates: number[][][][] = [[ring]]) => ({ type:'Feature', properties:{kod:code}, geometry:{type:'MultiPolygon',coordinates} });
const collection = (features: unknown[] = [feature()]) => ({type:'FeatureCollection',numberMatched:features.length,numberReturned:features.length,features});
function station(overrides: Record<string, unknown> = {}) {
  return { kod_stacji:'351160424', nazwa_stacji:'WROCŁAW-STRACHOWICE', lat:String(lat), lon:String(lon),
    temperatura_powietrza:'6.4', temperatura_powietrza_data:when(20), wilgotnosc_wzgledna:'83.1', wilgotnosc_wzgledna_data:when(10),
    wiatr_srednia_predkosc:'4', wiatr_srednia_predkosc_data:when(10), wiatr_kierunek:'270', wiatr_kierunek_data:when(10),
    opad_10min:'0',opad_10min_data:when(10),...overrides };
}
function mock(feed: unknown = [station()], geom: unknown = collection(), status = 200) {
  const requests: string[] = [];
  const fetcher: typeof fetch = async input => {
    const url = String(input); requests.push(url);
    return new Response(JSON.stringify(url === IMGW_STATIONS_URL ? feed : geom), {status, headers:{'Content-Type':'application/json'}});
  };
  return { fetcher, requests };
}

test('nearest eligible station, official coordinates, UTC field-specific times, units and period', async () => {
  const row = station({ lat:'51.103333', lon:'16.9' });
  const farther = station({ lat:'51.2', lon:'17.3', nazwa_stacji:'FARTHER' });
  const noCoordinates = station({ lat:null, lon:'', nazwa_stacji:'UNKNOWN' });
  const precipitationOnly = station({ temperatura_powietrza:null, wilgotnosc_wzgledna:null, nazwa_stacji:'PRECIP ONLY' });
  const {fetcher,requests} = mock([noCoordinates, farther, precipitationOnly, row]);
  const got = await getImgwObservation(lat,lon,fetcher);
  assert.ok(got);
  assert.equal(got.source,'IMGW'); assert.equal(got.station,'WROCŁAW-STRACHOWICE');
  assert.equal(got.latitude,51.103333); assert.equal(got.longitude,16.9);
  assert.ok(got.distanceKm > 8 && got.distanceKm < 11);
  assert.equal(got.temperature,6.4); assert.equal(got.humidity,83.1);
  assert.equal(got.windSpeed,14.4); assert.equal(got.windDirection,270);
  assert.equal(got.precipitation,0); assert.equal(got.precipitationPeriod,'10 min');
  assert.equal(got.fieldObservedAt?.temperature,utc(row.temperatura_powietrza_data));
  assert.equal(got.observedAt,utc(row.wilgotnosc_wzgledna_data));
  assert.equal(requests[0], IMGW_STATIONS_URL);
  // The nationwide feed is cached without sending any user coordinates.
  const second = await getImgwObservation(lat + .01, lon, fetcher);
  assert.ok(second);
  assert.notEqual(second.distanceKm, got.distanceKm);
  assert.equal(requests.length, 1);
});

test('stale, malformed, missing and future values never become current or zero', async () => {
  const row = station({temperatura_powietrza:'0', temperatura_powietrza_data:when(5),
    wilgotnosc_wzgledna:'88', wilgotnosc_wzgledna_data:when(121),
    wiatr_srednia_predkosc:'', wiatr_kierunek:'999',
    opad_10min:'3', opad_10min_data:when(-5)});
  const got = await getImgwObservation(lat,lon,mock([row]).fetcher);
  assert.ok(got); assert.equal(got.temperature,0); assert.equal(got.humidity,null);
  assert.equal(got.windSpeed,null); assert.equal(got.windDirection,null); assert.equal(got.precipitation,null);
  assert.equal(got.precipitationPeriod,undefined);
  assert.deepEqual(Object.keys(got.fieldObservedAt ?? {}),['temperature']);
});

test('rejects wholly stale readings and stations over 50 km away', async () => {
  const stale = station({temperatura_powietrza_data:when(121),wilgotnosc_wzgledna_data:when(121)});
  const distant = station({lat:'52.0',lon:'17.0'});
  assert.equal(await getImgwObservation(lat,lon,mock([stale,distant]).fetcher),null);
  const invalidDate = station({temperatura_powietrza_data:'2026-02-31 10:00:00',wilgotnosc_wzgledna:null});
  assert.equal(await getImgwObservation(lat,lon,mock([invalidDate]).fetcher),null);
});

test('optional warning-jurisdiction utility requires exact polygon membership', async () => {
  const hole = [[17.02,51.10],[17.04,51.10],[17.04,51.12],[17.02,51.12],[17.02,51.10]];
  const holes = mock(undefined,collection([feature('0264',[[ring,hole]])]));
  assert.equal(await getPolishCountyCode(lat,lon,holes.fetcher),null);
  assert.equal(holes.requests.length,1);
  const overlap = mock(undefined,collection([feature('0264'),feature('0223')]));
  assert.equal(await getPolishCountyCode(lat,lon,overlap.fetcher),null);
  const pointOnBoundary = await getPolishCountyCode(51.11,16.9,mock().fetcher);
  assert.equal(pointOnBoundary,null);
  const abroad = mock();
  assert.equal(await getPolishCountyCode(48.2,16.37,abroad.fetcher),null);
  assert.equal(abroad.requests.length,0);
  assert.equal(await getPolishCountyCode(51.11,17.25,mock().fetcher),null);
  assert.equal(await getPolishCountyCode(lat,lon,mock().fetcher),'0264');
});

test('a station observation does not depend on PRG; actual upstream failure remains unavailable', async () => {
  const incomplete = {...collection(),numberMatched:2};
  assert.equal(await getPolishCountyCode(lat,lon,mock(undefined,incomplete).fetcher),null);
  assert.ok(await getImgwObservation(lat,lon,mock(undefined,incomplete).fetcher));
  const far=mock();assert.equal(await getImgwObservation(35.68,139.76,far.fetcher),null);assert.equal(far.requests.length,0);
  assert.equal(await getImgwObservation(lat,lon,mock(undefined,undefined,503).fetcher),null);
  const failure: typeof fetch = async () => { throw new Error('network'); };
  assert.equal(await getImgwObservation(lat,lon,failure),null);
});

