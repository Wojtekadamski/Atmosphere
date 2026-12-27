import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Map as MapIcon, Cloud, Wind, Radar, Play, Pause, LocateFixed, RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react';
import type { Language, StationObservation, WeatherAggregatedData, WindUnit } from '../types';
import { formatWind, getWindCardinal } from '../utils/formatters';
import { coarseGrid, gridQuery, parseRadarTimeline, RADAR_DOCS, RADAR_LIVE_MAP, RADAR_METADATA, RADAR_TERMS,
  radarTileTemplate, radarCoverageTemplate, RadarRequestBudget, type MapCoordinate, type MapForecast, type RadarTimeline } from '../../lib/map-weather';

interface Props { data: WeatherAggregatedData; lang: Language; windUnit: WindUnit; observations?: StationObservation[]; }
type Layer = 'radar' | 'clouds' | 'wind';
const budget = new RadarRequestBudget();
const EMPTY_OBSERVATIONS: StationObservation[] = [];
const labels = {
  pl: {title:'Mapa pogody', subtitle:'Przesuwaj mapę i skaluj przyciskami lub dwoma palcami. Wybierz warstwę i godzinę.',
    radar:'Radar opadów', clouds:'Zachmurzenie', wind:'Wiatr', reset:'Wycentruj', grid:'Pobierz punkty prognozy dla widoku',
    gridHint:'Prognoza punktowa DWD ICON (maks. 9 komórek modelu), nie obraz satelitarny ani ciągła mapa wiatru.',
    gridOld:'Widok zmieniony. Pobierz punkty dla nowego obszaru.', gridNone:'Wybierz pobranie punktów, aby pokazać rzeczywiste wartości z modelu.',
    gridLoading:'Pobieranie siatki prognozy…', gridError:'Nie udało się pobrać punktów. Spróbuj ponownie później.',
    radarIntro:'Radar RainViewer jest dostępny bez konta do użytku prywatnego lub edukacyjnego. Historia jest obserwacją radarową, bez prognozy radarowej i satelity.',
    radarEnable:'Włącz radar RainViewer', terms:'Warunki dostawcy', radarRefresh:'Odśwież radar', radarLoading:'Pobieranie klatek radaru…', radarBusy:'Wczytywanie klatki…',
    radarError:'Brak aktualnych klatek radaru lub źródło niedostępne.', radarTileError:'Niektóre kafelki radaru nie są dostępne. Nie oznacza to braku opadów.',
    limit:'Limit pobierania radaru. Odczekaj minutę, aby wznowić.', radarLegend:'Ciemna maska: brak pokrycia radarowego. Przezroczysty obszar nie jest gwarancją braku opadów. Kolory pokazują odbiciowość; skala dostawcy.',
    radarTime:'Czas wygenerowania klatki (poszczególne radary mogą mierzyć w innym czasie)', forecastTime:'Ważność prognozy modelu', fetched:'Dane pobrano',
    play:'Odtwórz', pause:'Wstrzymaj', previous:'Poprzednia klatka', next:'Następna klatka', time:'Wybierz czas',
    cloudLabel:'Pokrycie nieba', windLabel:'Prędkość wiatru 10 m; strzałka pokazuje kierunek, w którym wieje',
    missing:'Brak wartości w tym czasie lub obszarze.', baseError:'Mapa bazowa nie została w pełni załadowana.',
    privacy:'Mapa łączy się z OpenStreetMap i (po włączeniu) RainViewer; dostawcy otrzymują żądania kafelków dla widocznego obszaru, nie dokładny punkt GPS. Punkty modelu są zaokrąglane do 0,1° i pobierane przez Atmosphere.',
    officialMap:'Otwórz mapę RainViewer', officialScale:'Skala kolorów radaru', modelAttribution:'Dane prognozy: Open-Meteo / DWD ICON; wybrano punkty i przeliczono jednostki.', selected:'Wybrana lokalizacja', station:'Stacja pomiarowa'},
  en: {title:'Weather map', subtitle:'Drag the map and zoom with buttons or two fingers. Choose a layer and time.',
    radar:'Precipitation radar', clouds:'Cloud cover', wind:'Wind', reset:'Recenter', grid:'Load forecast points for this view',
    gridHint:'DWD ICON point forecast (up to 9 model cells), not a satellite image or a continuous wind field.',
    gridOld:'Map view changed. Load points for the new area.', gridNone:'Load forecast points to show actual model values.',
    gridLoading:'Loading forecast grid…', gridError:'Forecast points unavailable. Please try again later.',
    radarIntro:'RainViewer radar is available without an account for personal or educational use. Radar history is observational, without radar nowcast or satellite imagery.',
    radarEnable:'Enable RainViewer radar', terms:'Provider terms', radarRefresh:'Refresh radar', radarLoading:'Loading radar frames…', radarBusy:'Loading frame…',
    radarError:'No fresh radar frames or source unavailable.', radarTileError:'Some radar tiles are unavailable. This does not mean there is no precipitation.',
    limit:'Radar download limit reached. Wait a minute before resuming.', radarLegend:'Dark mask: no radar coverage. A transparent area does not guarantee no precipitation. Colours show reflectivity; see provider scale.',
    radarTime:'Frame generation time (individual radar measurements may differ)', forecastTime:'Model forecast valid time', fetched:'Data fetched',
    play:'Play', pause:'Pause', previous:'Previous frame', next:'Next frame', time:'Choose time', cloudLabel:'Cloud cover',
    windLabel:'Wind speed at 10 m; arrow points where the wind blows', missing:'No value for this time or area.', baseError:'Basemap was not fully loaded.',
    privacy:'The map connects to OpenStreetMap and (if enabled) RainViewer; providers receive tile requests for the visible area, not your exact GPS point. Model grid coordinates are rounded to 0.1° and fetched through Atmosphere.',
    officialMap:'Open RainViewer map', officialScale:'Radar colour scale', modelAttribution:'Forecast data: Open-Meteo / DWD ICON; grid points selected and units converted.', selected:'Selected location', station:'Observation station'},
};

class LimitedRadarLayer extends L.TileLayer {
  createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    if (!budget.reserve()) {
      const image=document.createElement('img');
      queueMicrotask(()=>done(new Error('radar-rate-limit'),image));
      return image;
    }
    return super.createTile(coords,done);
  }
}
const radarOptions: L.TileLayerOptions = {tileSize:512,zoomOffset:-1,minZoom:3,maxZoom:8,maxNativeZoom:8,
  keepBuffer:0,updateWhenIdle:true,updateWhenZooming:false,detectRetina:false,noWrap:false};

function pointPopup(lines: string[]) {
  const node=document.createElement('div');
  for(const text of lines){const line=document.createElement('p');line.textContent=text;line.style.margin='4px 0';node.append(line);}
  return node;
}
function weatherIcon(text: string, cloud: number | null, bearing: number | null): L.DivIcon {
  const marker=document.createElement('div');
  Object.assign(marker.style,{display:'flex',alignItems:'center',justifyContent:'center',gap:'4px',border:'1px solid #fff',borderRadius:'16px',
    background:cloud!==null ? (cloud>=70?'#4338ca':cloud>=35?'#6366f1':'#64748b'):'#075985', color:'#fff',font:'600 12px system-ui',
    boxShadow:'0 2px 6px #0006',minHeight:'30px',padding:'2px 6px',whiteSpace:'nowrap'});
  if(bearing!==null){const arrow=document.createElement('span');arrow.textContent='↑';Object.assign(arrow.style,{display:'inline-block',transform:`rotate(${(bearing+180)%360}deg)`,fontSize:'18px',lineHeight:'1'});marker.append(arrow);}
  const content=document.createElement('span');content.textContent=text;marker.append(content);
  return L.divIcon({className:'atmosphere-model-marker',html:marker,iconSize:[80,30],iconAnchor:[40,15]});
}
function viewportGrid(map:L.Map): MapCoordinate[] {
  const size=map.getSize();
  const points:MapCoordinate[]=[];
  for(const y of [.22,.5,.78]) for(const x of [.18,.5,.82]) {
    const p=map.containerPointToLatLng(L.point(size.x*x,size.y*y));
    points.push({latitude:p.lat,longitude:p.lng});
  }
  return coarseGrid(points);
}

/** Mount only when the user has opened the Map tab. No polling, prefetch, or additional station/MET calls. */
export function WeatherMapCard({data,lang,windUnit,observations=EMPTY_OBSERVATIONS}:Props) {
  const t=labels[lang], location=data.location;
  const mapNode=useRef<HTMLDivElement>(null), map=useRef<L.Map|null>(null);
  const radarRequest=useRef<AbortController|null>(null), gridRequest=useRef<AbortController|null>(null);
  const radarLastFetch=useRef(0);
  const [mapReady,setMapReady]=useState(false), [baseError,setBaseError]=useState(false);
  const [layer,setLayer]=useState<Layer>('wind'), [playing,setPlaying]=useState(false);
  const [grid,setGrid]=useState<MapForecast|null>(null), [gridIndex,setGridIndex]=useState(0),[gridLoading,setGridLoading]=useState(false),[gridError,setGridError]=useState(false),[viewDirty,setViewDirty]=useState(false);
  const [radarEnabled,setRadarEnabled]=useState(false), [radar,setRadar]=useState<RadarTimeline|null>(null),[radarIndex,setRadarIndex]=useState(0),
    [radarLoading,setRadarLoading]=useState(false), [radarBusy,setRadarBusy]=useState(false),[radarError,setRadarError]=useState<'metadata'|'tiles'|'limit'|null>(null);
  const [retryFrame,setRetryFrame]=useState(0);
  const visibleFrame = radar?.frames[radarIndex];
  const modelTime=grid?.times[gridIndex];
  const locationKey=`${location.latitude},${location.longitude}`;
  const time=(epoch:number)=>{
    try{return new Intl.DateTimeFormat(lang,{timeZone:location.timezone,dateStyle:'short',timeStyle:'short'}).format(epoch*1000);}
    catch{return new Date(epoch*1000).toISOString();}
  };
  const selectLayer=(next:Layer)=>{setPlaying(false);setLayer(next);};

  useEffect(()=>{
    if(!mapNode.current) return;
    const m=L.map(mapNode.current,{zoomControl:false,scrollWheelZoom:false,minZoom:3,maxZoom:8,worldCopyJump:true,attributionControl:true,
      zoomAnimation:false,fadeAnimation:false}).setView([location.latitude,location.longitude],6);
    map.current=m;
    L.control.zoom({position:'topright',zoomInTitle:lang==='pl'?'Powiększ':'Zoom in',zoomOutTitle:lang==='pl'?'Pomniejsz':'Zoom out'}).addTo(m);
    L.control.scale({position:'bottomleft',imperial:false}).addTo(m);
    m.attributionControl.setPrefix(false);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',maxZoom:8,keepBuffer:0,updateWhenIdle:true,updateWhenZooming:false}).on('tileerror',()=>setBaseError(true)).addTo(m);
    const pause=()=>setPlaying(false), changed=()=>setViewDirty(true);
    m.on('movestart zoomstart',pause);m.on('moveend zoomend',changed);
    const resize=typeof ResizeObserver==='undefined'?null:new ResizeObserver(()=>m.invalidateSize({pan:false}));
    resize?.observe(mapNode.current);
    setMapReady(true);
    return()=>{resize?.disconnect();m.remove();map.current=null;const rr=radarRequest.current,gr=gridRequest.current;radarRequest.current=null;gridRequest.current=null;rr?.abort();gr?.abort();};
  },[]);

  useEffect(()=>{
    if(!mapReady||!map.current)return;
    const oldRequest=gridRequest.current;gridRequest.current=null;oldRequest?.abort();setGrid(null);setGridLoading(false);setGridError(false);setGridIndex(0);setPlaying(false);
    map.current.setView([location.latitude,location.longitude],6,{animate:false});setViewDirty(false);
  },[mapReady,locationKey]);

  useEffect(()=>{
    const m=map.current;
    if(!mapReady||!m)return;
    const marks=L.layerGroup().addTo(m);
    L.circleMarker([location.latitude,location.longitude],{radius:8,color:'#fff',weight:3,fillColor:'#2563eb',fillOpacity:1}).bindPopup(pointPopup([t.selected,location.name])).addTo(marks);
    for(const o of observations){
      if(!Number.isFinite(o.latitude)||!Number.isFinite(o.longitude)||Math.abs(o.latitude)>90||Math.abs(o.longitude)>180)continue;
      L.circleMarker([o.latitude,o.longitude],{radius:6,color:'#fff',weight:2,fillColor:'#0f766e',fillOpacity:1})
        .bindPopup(pointPopup([`${t.station}: ${o.station}`,o.source,time(Date.parse(o.observedAt)/1000),formatWind(o.windSpeed,windUnit)])).addTo(marks);
    }
    return()=>{marks.remove();};
  },[mapReady,locationKey,location.name,observations,lang,windUnit]);

  async function loadGrid(){
    const m=map.current;if(!m||gridLoading)return;
    const query=gridQuery(viewportGrid(m));if(!query.get('lat'))return;
    gridRequest.current?.abort();const controller=new AbortController();gridRequest.current=controller;
    setPlaying(false);setGridLoading(true);setGridError(false);setViewDirty(false);
    const timer=setTimeout(()=>controller.abort(),14_000);
    try{
      const response=await fetch(`/api/map-weather?${query}`,{signal:controller.signal,cache:'no-store'});
      if(!response.ok)throw new Error('grid unavailable');
      const result:MapForecast=await response.json();
      if(result.model!=='DWD ICON'||!Array.isArray(result.points)||!Array.isArray(result.times)||!result.points.length||!result.times.length)throw new Error('grid unavailable');
      if(gridRequest.current===controller&&!controller.signal.aborted){setGrid(result);setGridIndex(0);}
    }catch{if(gridRequest.current===controller)setGridError(true);}
    finally{clearTimeout(timer);if(gridRequest.current===controller)setGridLoading(false);}
  }
  async function loadRadar(){
    if(radarLoading)return;
    setRadarEnabled(true);setPlaying(false);
    // Do not repeatedly hit the metadata endpoint: at most once per 5 min per mounted map.
    if(Date.now()-radarLastFetch.current<5*60_000&&radar){setRadarError(null);setRetryFrame(x=>x+1);return;}
    if(Date.now()-radarLastFetch.current<60_000)return;
    radarLastFetch.current=Date.now();
    radarRequest.current?.abort();const controller=new AbortController();radarRequest.current=controller;
    setRadarLoading(true);setRadarError(null);
    const timer=setTimeout(()=>controller.abort(),8_000);
    try{
      const response=await fetch(RADAR_METADATA,{signal:controller.signal,cache:'default',credentials:'omit'});
      if(response.status===429)throw new Error('radar-rate-limit');
      if(!response.ok)throw new Error('radar unavailable');
      const timeline=parseRadarTimeline(await response.json());
      if(!timeline)throw new Error('radar unavailable');
      if(radarRequest.current===controller&&!controller.signal.aborted){setRadar(timeline);setRadarIndex(timeline.frames.length-1);setRetryFrame(x=>x+1);}
    }catch(error){if(radarRequest.current===controller){setRadar(null);setRadarError(error instanceof Error&&error.message==='radar-rate-limit'?'limit':'metadata');}}
    finally{clearTimeout(timer);if(radarRequest.current===controller)setRadarLoading(false);}
  }
  // Invalidate an aging history without polling or making any background requests.
  useEffect(()=>{
    if(!radar)return;
    const latest=radar.frames[radar.frames.length-1]?.time??0;
    const untilStale=Math.max(0,latest*1000+45*60_000-Date.now());
    const timer=setTimeout(()=>{setPlaying(false);setRadar(null);setRadarError('metadata');},untilStale);
    return()=>clearTimeout(timer);
  },[radar]);
  // Radar coverage mask is a separate real provider dataset, not simulated.
  useEffect(()=>{
    const m=map.current;if(!mapReady||!m||layer!=='radar'||!radarEnabled||!radar)return;
    const coverage=new LimitedRadarLayer(radarCoverageTemplate,{...radarOptions,opacity:.35,zIndex:410});
    coverage.on('tileerror',(e:any)=>{setPlaying(false);setRadarError(e.error?.message==='radar-rate-limit'?'limit':'tiles');});
    coverage.addTo(m);
    return()=>{coverage.off();coverage.remove();};
  },[mapReady,layer,radarEnabled,radar,retryFrame]);

  useEffect(()=>{
    const m=map.current;
    if(!mapReady||!m||layer!=='radar'||!visibleFrame){setRadarBusy(false);return;}
    const active=new LimitedRadarLayer(radarTileTemplate(visibleFrame.path),{...radarOptions,opacity:.82,zIndex:420});
    active.on('loading',()=>setRadarBusy(true));active.on('load',()=>setRadarBusy(false));
    active.on('tileerror',(e:any)=>{setPlaying(false);setRadarError(e.error?.message==='radar-rate-limit'?'limit':'tiles');});
    setRadarBusy(true);active.addTo(m);
    // With no visible tiles (e.g. transient size), don't lock timeline UI forever.
    if(!active.isLoading())setRadarBusy(false);
    return()=>{active.off();active.remove();};
  },[mapReady,layer,visibleFrame?.path,retryFrame]);

  let validPoints=0;
  if(layer!=='radar'&&grid&&modelTime!==undefined) for(const point of grid.points){
    const h=point.hourly.find(x=>x.time===modelTime);
    if(h&&(layer==='clouds'?h.cloudCover!==null:h.windSpeed!==null))validPoints++;
  }
  useEffect(()=>{
    const m=map.current;if(!mapReady||!m||layer==='radar'||!grid||modelTime===undefined)return;
    const group=L.layerGroup().addTo(m);
    for(const p of grid.points){
      const hour=p.hourly.find(h=>h.time===modelTime);if(!hour)continue;
      const cloud=layer==='clouds'?hour.cloudCover:null;
      const speed=layer==='wind'?hour.windSpeed:null;
      if(layer==='clouds'?cloud===null:speed===null)continue;
      const text=cloud!==null?`${Math.round(cloud)}%`:formatWind(speed,windUnit);
      const bearing=layer==='wind'&&speed!==0?hour.windDirection:null;
      L.marker([p.latitude,p.longitude],{icon:weatherIcon(text,cloud,bearing),keyboard:true,title:`DWD ICON: ${text}`})
        .bindPopup(pointPopup(['DWD ICON',`${p.latitude.toFixed(3)}, ${p.longitude.toFixed(3)}`,time(modelTime),
          cloud!==null?`${t.cloudLabel}: ${text}`:`${text} · ${getWindCardinal(hour.windDirection,lang)}`])).addTo(group);
    }
    return()=>{group.remove();};
  },[mapReady,layer,grid,modelTime,lang,windUnit]);

  const total=layer==='radar'?(radar?.frames.length??0):(grid?.times.length??0);
  const index=layer==='radar'?radarIndex:gridIndex;
  const setIndex=layer==='radar'?setRadarIndex:setGridIndex;
  const selectedTime=layer==='radar'?visibleFrame?.time:modelTime;
  const animationBlocked=layer==='radar'&&(radarBusy||radarLoading||radarError!==null);
  useEffect(()=>{
    if(!playing||total<2||animationBlocked)return;
    if(index>=total-1){setPlaying(false);return;}
    const timer=setTimeout(()=>setIndex(i=>Math.min(total-1,i+1)),layer==='radar'?1400:900);
    return()=>clearTimeout(timer);
  },[playing,index,total,layer,animationBlocked]);
  const navigate=(delta:number)=>{setPlaying(false);setIndex(i=>Math.max(0,Math.min(total-1,i+delta)));};
  const button='inline-flex min-h-11 items-center gap-1.5 justify-center rounded-xl px-3 py-2 text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50';
  return <section aria-label={t.title} id="weather-map" className="w-full min-w-0 bg-white dark:bg-slate-900 rounded-3xl p-3 sm:p-6 border border-slate-200 dark:border-slate-800 space-y-3">
    <h2 className="text-lg font-bold flex items-center gap-2"><MapIcon className="w-5 h-5 text-blue-500"/>{t.title}</h2>
    <p className="text-xs text-slate-500 dark:text-slate-400">{t.subtitle}</p>
    <div className="flex flex-wrap gap-2 items-center">
      {([{id:'radar',icon:Radar,text:t.radar},{id:'clouds',icon:Cloud,text:t.clouds},{id:'wind',icon:Wind,text:t.wind}] as const).map(x=><button key={x.id} aria-pressed={layer===x.id} onClick={()=>selectLayer(x.id)} className={`${button} ${layer===x.id?'!bg-blue-600 !text-white !border-blue-600':''}`}><x.icon className="w-4 h-4"/>{x.text}</button>)}
      <button className={`${button} ml-auto`} onClick={()=>map.current?.setView([location.latitude,location.longitude],6,{animate:false})}><LocateFixed className="w-4 h-4"/>{t.reset}</button>
    </div>
    {layer==='radar'?<div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 p-3 text-xs space-y-2">
      <p>{t.radarIntro} <a className="underline" href={RADAR_TERMS} target="_blank" rel="noopener noreferrer">{t.terms}</a></p>
      <div className="flex flex-wrap items-center gap-2"><button className={button} disabled={radarLoading} onClick={loadRadar}><RefreshCw className="w-4 h-4"/>{radarEnabled?t.radarRefresh:t.radarEnable}</button>
        <a className="underline" href={RADAR_LIVE_MAP} target="_blank" rel="noopener noreferrer">{t.officialMap}</a></div>
      {radarLoading&&<p role="status">{t.radarLoading}</p>}
      {radarBusy&&!radarLoading&&<p role="status">{t.radarBusy}</p>}
      {radarError&&<p role="status" className="text-amber-700 dark:text-amber-300">{radarError==='metadata'?t.radarError:radarError==='limit'?t.limit:t.radarTileError}</p>}
    </div>:<div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 p-3 text-xs space-y-2">
      <p>{t.gridHint}</p>
      <button className={button} disabled={!mapReady||gridLoading} onClick={loadGrid}><RefreshCw className="w-4 h-4"/>{t.grid}</button>
      {gridLoading&&<p role="status">{t.gridLoading}</p>}{gridError&&<p role="status" className="text-amber-700 dark:text-amber-300">{t.gridError}</p>}
      {!grid&&!gridLoading&&!gridError&&<p>{t.gridNone}</p>}{grid&&viewDirty&&<p className="text-amber-700 dark:text-amber-300">{t.gridOld}</p>}
      {grid&&<p>{t.fetched}: {time(Date.parse(grid.fetchedAt)/1000)}</p>}
    </div>}
    <div ref={mapNode} role="region" aria-label={`${t.title}: ${location.name}`} className="isolate relative w-full max-w-4xl mx-auto h-[310px] sm:h-[390px] rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-800 border border-slate-300 dark:border-slate-700"/>
    {baseError&&<p role="status" className="text-xs text-amber-700 dark:text-amber-300">{t.baseError}</p>}
    {layer==='radar'&&radar&&<p className="text-xs">{t.radarLegend} <a className="underline" href="https://www.rainviewer.com/api/color-schemes.html" target="_blank" rel="noopener noreferrer">{t.officialScale}</a>.</p>}
    {layer!=='radar'&&grid&&<p className="text-xs">{layer==='clouds'?t.cloudLabel:t.windLabel}{validPoints===0?` · ${t.missing}`:''}</p>}
    {selectedTime!==undefined&&total>0&&<div className="space-y-2 rounded-xl bg-slate-100 dark:bg-slate-800 p-3">
      <p className="text-sm font-bold">{layer==='radar'?t.radarTime:t.forecastTime}: <span className="whitespace-nowrap">{time(selectedTime)}</span></p>
      <div className="flex flex-wrap items-center gap-2">
        <button className={button} aria-label={t.previous} disabled={index===0} onClick={()=>navigate(-1)}><ChevronLeft className="w-4 h-4"/></button>
        <button className={button} disabled={total<2||(!playing&&animationBlocked)} onClick={()=>{if(playing)setPlaying(false);else{if(index===total-1)setIndex(0);setPlaying(true);}}}>{playing?<Pause className="w-4 h-4"/>:<Play className="w-4 h-4"/>}{playing?t.pause:t.play}</button>
        <button className={button} aria-label={t.next} disabled={index===total-1} onClick={()=>navigate(1)}><ChevronRight className="w-4 h-4"/></button>
        <span className="ml-auto text-xs">{index+1} / {total}</span>
      </div>
      <input className="w-full min-h-8 accent-blue-600" type="range" min={0} max={total-1} step={1} value={index} aria-label={t.time} aria-valuetext={time(selectedTime)} onChange={event=>{setPlaying(false);setIndex(Number(event.target.value));}}/>
    </div>}
    <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 break-words">{t.privacy}</p>
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
      <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
      {layer==='radar'&&radarEnabled&&<><a className="underline" href={RADAR_LIVE_MAP} target="_blank" rel="noopener noreferrer">Weather data by RainViewer</a><a className="underline" href={RADAR_DOCS} target="_blank" rel="noopener noreferrer">API</a></>}
      {layer!=='radar'&&grid&&<><a className="underline" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">{t.modelAttribution}</a><a className="underline" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></>}
      {observations.some(o=>o.source==='IMGW')&&<a className="underline" href="https://danepubliczne.imgw.pl/apiinfo" target="_blank" rel="noopener noreferrer">Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy. Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone.</a>}
      {observations.some(o=>o.source==='NOAA METAR')&&<a className="underline" href="https://aviationweather.gov/data/api/" target="_blank" rel="noopener noreferrer">NOAA Aviation Weather Center – METAR</a>}
    </div>
  </section>;
}
