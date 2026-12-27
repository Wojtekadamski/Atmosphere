import { ApiError, fetchJson, stringParam, TtlCache, type Query } from './http.js';
import { coarseGrid, parseMapForecast, type MapCoordinate, type MapForecast } from './map-weather.js';

// 9 locations, three fields, 24 hours per action; cache by rounded grid, no labels/GPS.
// Limit unique upstream loads per process as another guard (not a global deployment-wide rate limiter).
const caches = new WeakMap<typeof fetch, TtlCache<MapForecast>>();
const budgets = new WeakMap<typeof fetch, number[]>();
const MAX_LOADS_PER_MINUTE = 12;
function parseCoordinates(query: Query): MapCoordinate[] {
  const lat = stringParam(query,'lat',100).split(','), lon = stringParam(query,'lon',100).split(',');
  if(!lat.length || lat.length>9 || lat.length!==lon.length || ![...lat,...lon].every(v=>/^-?\d{1,3}\.\d$/.test(v))) throw new ApiError(400,'Invalid map grid');
  const points=lat.map((v,i)=>({latitude:Number(v),longitude:Number(lon[i])}));
  if(points.some(p=>Math.abs(p.latitude)>85 || Math.abs(p.longitude)>180)) throw new ApiError(400,'Invalid map coordinate');
  return coarseGrid(points);
}
export async function fetchMapForecast(query: Query, fetcher: typeof fetch = fetch): Promise<MapForecast> {
  const grid = parseCoordinates(query);
  let cache=caches.get(fetcher);
  if(!cache){cache=new TtlCache<MapForecast>(15*60_000,32);caches.set(fetcher,cache);}
  const latitude=grid.map(p=>p.latitude.toFixed(1)).join(','), longitude=grid.map(p=>p.longitude.toFixed(1)).join(',');
  const key=`${latitude}|${longitude}`;
  return cache.get(key,async()=>{
    const now=Date.now();
    const requests=(budgets.get(fetcher)??[]).filter(ts=>now>=ts&&now-ts<60_000);
    if(requests.length>=MAX_LOADS_PER_MINUTE) throw new ApiError(503,'Map request limit; retry in one minute');
    requests.push(now);budgets.set(fetcher,requests);
    const url=new URL('https://api.open-meteo.com/v1/forecast');
    url.search=new URLSearchParams({latitude,longitude,hourly:'cloud_cover,wind_speed_10m,wind_direction_10m',forecast_hours:'24',timeformat:'unixtime',timezone:'GMT',models:'icon_seamless',cell_selection:'nearest',wind_speed_unit:'kmh'}).toString();
    const data=parseMapForecast(await fetchJson(url,fetcher));
    if(!data) throw new ApiError(502,'Invalid map forecast');
    return data;
  });
}
