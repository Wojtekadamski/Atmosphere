import type { IndependentSources } from '../src/types.js';
import { coordinates, type Query } from './http.js';
import { getImgwObservation, IMGW_ATTRIBUTION, IMGW_SOURCE_URL, IMGW_WARNING_MAP } from './imgw.js';
import { getMetarObservation } from './metar.js';
import { getMetNorwayForecast } from './metnorway.js';

export async function independentSources(query: Query): Promise<IndependentSources> {
  const {latitude,longitude} = coordinates(query);
  // Owner opt-in only after personally accepting MET Norway terms. Never call
  // the service by default or mix this comparison into Open-Meteo consensus.
  const enabled = process.env.MET_NORWAY_ENABLED === 'true';
  const results = await Promise.allSettled([
    getImgwObservation(latitude,longitude),
    getMetarObservation(latitude,longitude),
    enabled ? getMetNorwayForecast(latitude,longitude) : Promise.resolve(null),
  ]);
  const imgw=results[0].status==='fulfilled'?results[0].value:null;
  const metar=results[1].status==='fulfilled'?results[1].value:null;
  const external=results[2].status==='fulfilled'?results[2].value:null;
  return { observations:[...(imgw?[imgw]:[]),...(metar?[metar]:[])],
    imgw:{status:imgw?'available':'unavailable',attribution:IMGW_ATTRIBUTION,warningMap:IMGW_WARNING_MAP,sourceUrl:IMGW_SOURCE_URL},
    metar:{status:metar?'available':'unavailable',sourceUrl:'https://aviationweather.gov/data/api/'},
    metNorway:{status:!enabled?'disabled':external?'available':'unavailable',forecast:external} };
}
