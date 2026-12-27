import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coarseGrid, gridQuery, parseRadarTimeline, radarTileTemplate, radarCoverageTemplate, RadarRequestBudget, MAX_RADAR_TILE_REQUESTS, parseMapForecast } from '../lib/map-weather.js';
import { fetchMapForecast } from '../lib/map-weather-server.js';

const now = Date.now(), hour = Math.floor(now / 3600_000) * 3600;
const current = Math.floor(now / 1000);
const radar = {version:'2.0',generated:current-20,host:'https://tilecache.rainviewer.com',radar:{past:[
  {time:current-1200,path:'/v2/radar/abc098'}, {time:current-600,path:'/v2/radar/123456789'}, {time:current-600,path:'/v2/radar/duplicate'},
  {time:current-60,path:'/v2/radar/xyz'}, {time:current-30,path:'/v2/radar/../../other'}, {time:current+1000,path:'/v2/radar/future'},
],nowcast:[{time:current+600,path:'/v2/radar/forecast'}]}, satellite:{infrared:[]}};

test('radar parser accepts provider opaque frame paths; only real past times, never nowcast/satellite',()=>{
  const parsed=parseRadarTimeline(radar,now);
  assert.ok(parsed);assert.deepEqual(parsed.frames.map(f=>f.time),[current-1200,current-600,current-60]);
  assert.equal(radarTileTemplate(parsed.frames[0].path),'https://tilecache.rainviewer.com/v2/radar/abc098/512/{z}/{x}/{y}/2/0_0.png');
  assert.match(radarCoverageTemplate,/\/v2\/coverage\/0\/512\//);
  assert.throws(()=>radarTileTemplate('https://other.invalid/a'));
  assert.equal(parseRadarTimeline({...radar,host:'https://other.invalid'},now),null);
  assert.equal(parseRadarTimeline({...radar,generated:current-3600},now),null);
  assert.equal(parseRadarTimeline({...radar,radar:{past:[]}},now),null);
});
test('Radar budget refuses excessive requests until rolling 60 seconds expire',()=>{
  const budget=new RadarRequestBudget();
  for(let i=0;i<MAX_RADAR_TILE_REQUESTS;i++)assert.equal(budget.reserve(1000),true);
  assert.equal(budget.reserve(60_999),false);
  assert.equal(budget.reserve(61_000),true);
});
test('Grid request is rounded, bounded, deduplicated and wraps dateline',()=>{
  const points=coarseGrid([{latitude:51.112312,longitude:17.032123},{latitude:51.149,longitude:17.04},{latitude:52.02,longitude:180.04}]);
  assert.deepEqual(points,[{latitude:51.1,longitude:17},{latitude:52,longitude:-180}]);
  const query=gridQuery(points);
  assert.equal(query.get('lat'),'51.1,52.0');assert.equal(query.get('lon'),'17.0,-180.0');
  assert.ok(coarseGrid(Array.from({length:20},(_,i)=>({latitude:i,longitude:i}))).length<=9);
});
function row(cloud:unknown=65,speed:unknown=10,dir:unknown=270){return {latitude:51.09412,longitude:17.008299,utc_offset_seconds:0,
  hourly_units:{time:'unixtime',cloud_cover:'%',wind_speed_10m:'km/h',wind_direction_10m:'°'},
  hourly:{time:[hour,hour+3600],cloud_cover:[cloud,null],wind_speed_10m:[speed,0],wind_direction_10m:[dir,180]}};}
test('point model fields and source grid coordinates retain true units/nulls/times',()=>{
  const parsed=parseMapForecast([row()],now);assert.ok(parsed);assert.equal(parsed.points[0].latitude,51.09412);
  assert.equal(parsed.points[0].hourly[0].cloudCover,65);assert.equal(parsed.points[0].hourly[0].windSpeed,10);
  assert.equal(parsed.points[0].hourly[1].cloudCover,null);assert.equal(parsed.points[0].hourly[1].windSpeed,0);
  assert.equal(parsed.points[0].hourly[1].windDirection,null);
  assert.deepEqual(parsed.times,[hour,hour+3600]);
  const invalid=parseMapForecast(row('100',999,720),now);assert.equal(invalid?.points[0].hourly.length,1);
  assert.equal(parseMapForecast({...row(),utc_offset_seconds:3600},now),null);
  assert.equal(parseMapForecast({...row(),hourly_units:{...row().hourly_units,wind_speed_10m:'m/s'}},now),null);
});
test('same-origin map handler validates grid, caches and deduplicates upstream requests',async()=>{
  let requests=0,url:URL|null=null;
  const fetcher:typeof fetch=async input=>{requests++;url=new URL(String(input));return new Response(JSON.stringify([row()]));};
  const query={lat:'51.1,51.3',lon:'17.0,17.4'};
  await Promise.all([fetchMapForecast(query,fetcher),fetchMapForecast({lat:'51.3,51.1',lon:'17.4,17.0'},fetcher)]);
  assert.equal(requests,1);assert.equal(url!.hostname,'api.open-meteo.com');assert.equal(url!.searchParams.get('models'),'icon_seamless');
  assert.equal(url!.searchParams.get('forecast_hours'),'24');assert.equal(url!.searchParams.get('latitude'),'51.1,51.3');
  await assert.rejects(fetchMapForecast({lat:'51.123456',lon:'17.0'},fetcher),/Invalid map grid/);
  await assert.rejects(fetchMapForecast({lat:'91.0',lon:'17.0'},fetcher),/Invalid map coordinate/);
  assert.equal(requests,1);
});
