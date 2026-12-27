import type { Location } from '../src/types.js';
import { coordinates, fetchJson, stringParam, type Query } from './http.js';

export async function searchCities(query: Query): Promise<{ results: Location[] }> {
  const name = stringParam(query,'q',100);
  if (name.length < 2) return { results: [] };
  const language = stringParam(query,'lang',2) === 'pl' ? 'pl' : 'en';
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams({ name, count:'10', language, format:'json' }).toString();
  const data = await fetchJson(url) as {results?: unknown[]};
  const results: Location[] = [];
  if (Array.isArray(data.results)) for (const raw of data.results) {
    if (!raw || typeof raw !== 'object') continue;
    const value = raw as Record<string,unknown>;
    const text = (key: string) => typeof value[key] === 'string' ? value[key] as string : '';
    const lat = value.latitude, lon = value.longitude;
    if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat)>90 || Math.abs(lon)>180 || !text('name')) continue;
    const id = typeof value.id === 'number' ? value.id : `${lat}-${lon}`;
    results.push({id:`${id}-${lat}-${lon}`,name:text('name'),region:text('admin1')||text('admin2')||text('country'),
      country:text('country'),countryCode:text('country_code'),latitude:lat,longitude:lon,timezone:text('timezone'),
      population:typeof value.population==='number'?value.population:undefined});
  }
  return { results };
}

/** Open-Meteo's name-search endpoint does not reverse-geocode coordinates.
 * Avoid inventing a city or sending GPS coordinates to another vendor. The
 * forecast call resolves the real timezone; the UI labels this as GPS.
 */
export async function gpsLocation(query: Query): Promise<{ location: Location }> {
  const {latitude,longitude} = coordinates(query);
  const polish = stringParam(query,'lang',2) === 'pl';
  return { location: { id:`gps-${latitude}-${longitude}`, name:polish?'Aktualna lokalizacja (GPS)':'Current location (GPS)',
    region:`${latitude.toFixed(3)}, ${longitude.toFixed(3)}`,country:'',countryCode:'',latitude,longitude,timezone:'' } };
}
