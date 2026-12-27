import React, { useEffect, useState } from 'react';
import { Radio, MapPin, Clock, AlertTriangle } from 'lucide-react';
import type { CurrentConditions, IndependentSources, Language, Location, StationObservation, TempUnit, WindUnit } from '../types';
import { formatTemp, formatWind, formatMetric, getWindCardinal } from '../utils/formatters';

interface Props {
  location: Location;
  current: CurrentConditions;
  lang: Language;
  tempUnit: TempUnit;
  windUnit: WindUnit;
}

const labels = {
  pl: { title:'Prognoza a rzeczywistość', subtitle:'Niezależne obserwacje ze stacji. Nie są częścią średniej modeli pogodowych.',
    noData:'Brak świeżych danych w zasięgu lub źródło niedostępne', loading:'Pobieranie obserwacji…', failed:'Nie udało się pobrać obserwacji. Prognoza nadal działa.',
    station:'Stacja', observed:'Pomiar', temp:'Temperatura', humidity:'Wilgotność', wind:'Wiatr', precip:'Opady', derived:'wyliczona z punktu rosy',
    compared:'Różnica stacja – prognoza', caution:'Stacja może być w innym miejscu, a pomiar o innej godzinie. Różnica nie jest jeszcze oceną trafności modelu.',
    imgwWarning:'Oficjalne ostrzeżenia IMGW (Polska)', notLive:'Otwiera mapę IMGW. Atmosphere nie ocenia lokalnego zagrożenia.', comparison:'Osobna prognoza MET Norway',
    disabled:'Opcjonalne źródło jest wyłączone do czasu akceptacji warunków API przez właściciela.', metCaveat:'Prognoza z niezależnej usługi, nie dodatkowy niezależny model; poza regionem Nordic bazuje m.in. na ECMWF.',
    valid:'Ważna na', fetched:'Pobrano', processed:'Przeliczono jednostki i wybrano godzinę prognozy.', refresh:'Odśwież obserwacje' },
  en: { title:'Forecast vs observations', subtitle:'Independent weather station measurements, not included in the forecast-model average.',
    noData:'No fresh station data in range or source unavailable', loading:'Loading observations…', failed:'Observations could not be loaded. Forecast remains available.',
    station:'Station', observed:'Observed', temp:'Temperature', humidity:'Humidity', wind:'Wind', precip:'Precipitation', derived:'derived from dew point',
    compared:'Station − hourly forecast', caution:'The station may be at a different location and time. This difference is not a forecast accuracy score.',
    imgwWarning:'Official IMGW warnings (Poland)', notLive:'Opens the official map. Atmosphere does not assess local danger.', comparison:'Separate MET Norway forecast',
    disabled:'Optional source disabled until the project owner accepts API terms.', metCaveat:'A separate forecast service, not an additional independent model; outside the Nordic region it uses ECMWF among other inputs.',
    valid:'Valid at', fetched:'Fetched', processed:'Units converted and forecast hour selected.', refresh:'Refresh observations' },
};

export function ObservationsCard({location,current,lang,tempUnit,windUnit}:Props) {
  const t=labels[lang];
  const [data,setData]=useState<IndependentSources|null>(null);
  const [error,setError]=useState(false);
  const [loading,setLoading]=useState(true);
  const [refresh,setRefresh]=useState(0);
  const key=`${location.latitude},${location.longitude}`;
  useEffect(()=>{
    const controller=new AbortController();
    setData(null);setError(false);setLoading(true);
    const p=new URLSearchParams({lat:String(location.latitude),lon:String(location.longitude)});
    fetch(`/api/observations?${p}`,{signal:controller.signal,cache:'no-store'}).then(async r=>{
      if(!r.ok) throw new Error('station data unavailable');
      const body:IndependentSources=await r.json();
      if(!controller.signal.aborted) setData(body);
    }).catch(()=>{if(!controller.signal.aborted)setError(true);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[key,refresh]);
  const formatTime=(time:string)=>new Intl.DateTimeFormat(lang,{timeZone:location.timezone,dateStyle:'short',timeStyle:'short'}).format(new Date(time));
  const unitDelta = (v:number) => Math.round(v*(tempUnit==='F'?1.8:1)*10)/10;
  const fieldTime=(o:StationObservation,field:keyof NonNullable<StationObservation['fieldObservedAt']>)=>
    o.fieldObservedAt?.[field] ? formatTime(o.fieldObservedAt[field]!) : null;
  const station = (o:StationObservation) => {
    const delta=o.temperature!==null&&current.temp!==null?unitDelta(o.temperature-current.temp):null;
    return <article key={o.source} className="min-w-0 bg-slate-50 dark:bg-slate-800/40 rounded-2xl p-3 sm:p-4 border border-slate-200 dark:border-slate-700 space-y-3">
      <div className="flex flex-wrap gap-2 justify-between items-center">
        <h3 className="font-bold text-slate-800 dark:text-slate-100">{o.source}</h3>
        <span className="text-xs text-slate-600 dark:text-slate-400 flex gap-1 items-center"><MapPin className="w-3 h-3"/>{o.distanceKm.toFixed(1)} km</span>
      </div>
      <p className="text-sm break-words">{t.station}: {o.station}</p>
      <p className="text-xs text-slate-500 flex gap-1 items-center"><Clock className="w-3 h-3 shrink-0"/>{t.observed}: {formatTime(o.observedAt)}</p>
      <div className="grid grid-cols-2 gap-2 text-sm break-words">
        <div><p className="text-xs text-slate-500">{t.temp}</p><p className="font-bold text-lg">{formatTemp(o.temperature,tempUnit)}</p>{fieldTime(o,'temperature')&&<p className="text-[10px] text-slate-500">{fieldTime(o,'temperature')}</p>}</div>
        <div><p className="text-xs text-slate-500">{t.humidity}</p><p className="font-bold">{formatMetric(o.humidity,'%')}</p>{o.humidityDerived&&<p className="text-[10px] text-slate-500">{t.derived}</p>}{fieldTime(o,'humidity')&&<p className="text-[10px] text-slate-500">{fieldTime(o,'humidity')}</p>}</div>
        <div><p className="text-xs text-slate-500">{t.wind}</p><p className="font-bold">{formatWind(o.windSpeed,windUnit)} {o.windDirection!==null&&o.windSpeed!==0?getWindCardinal(o.windDirection,lang):''}</p>{fieldTime(o,'windSpeed')&&<p className="text-[10px] text-slate-500">{fieldTime(o,'windSpeed')}</p>}{fieldTime(o,'windDirection')&&fieldTime(o,'windDirection')!==fieldTime(o,'windSpeed')&&<p className="text-[10px] text-slate-500">{lang==='pl'?'Kierunek':'Direction'}: {fieldTime(o,'windDirection')}</p>}</div>
        <div><p className="text-xs text-slate-500">{t.precip} {o.precipitationPeriod||''}</p><p className="font-bold">{formatMetric(o.precipitation,' mm')}</p>{fieldTime(o,'precipitation')&&<p className="text-[10px] text-slate-500">{fieldTime(o,'precipitation')}</p>}</div>
      </div>
      {delta!==null&&<div className="text-xs"><span className="text-slate-500">{t.compared}: </span><span className="font-semibold">{delta>0?'+':''}{delta}°{tempUnit}</span></div>}
    </article>;
  };
  return <section className="w-full min-w-0 bg-white dark:bg-slate-900 rounded-3xl p-3 sm:p-8 border border-slate-200 dark:border-slate-800 space-y-4" aria-label={t.title}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-bold flex items-center gap-2"><Radio className="w-5 h-5 shrink-0 text-teal-500"/>{t.title}</h2>
      <button onClick={()=>setRefresh(x=>x+1)} disabled={loading} className="px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-50">{t.refresh}</button>
    </div>
    <p className="text-xs text-slate-500">{t.subtitle}</p>
    {loading&&<p className="text-sm text-slate-500" role="status">{t.loading}</p>}
    {error&&<p className="text-sm text-rose-600" role="status">{t.failed}</p>}
    {data&&<>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {data.observations.map(station)}
        {data.imgw.status==='unavailable'&&<div className="min-w-0 rounded-2xl border border-slate-200 dark:border-slate-700 p-3 text-sm"><b>IMGW</b><p className="text-xs text-slate-500 mt-1">{t.noData}</p></div>}
        {data.metar.status==='unavailable'&&<div className="min-w-0 rounded-2xl border border-slate-200 dark:border-slate-700 p-3 text-sm"><b>NOAA METAR</b><p className="text-xs text-slate-500 mt-1">{t.noData}</p></div>}
      </div>
      <p className="text-xs text-slate-500">{t.caution}</p>
      {data.imgw.status==='available'&&<p className="text-xs text-slate-500 break-words"><a className="underline" href={data.imgw.sourceUrl}>{data.imgw.attribution}</a></p>}
      {data.metar.status==='available'&&<p className="text-xs text-slate-500"><a className="underline" href={data.metar.sourceUrl}>NOAA Aviation Weather Center – METAR</a> · {t.processed}</p>}
      <div className="flex flex-col gap-1 p-3 bg-amber-50 dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-900">
        <a href={data.imgw.warningMap} className="font-medium text-sm flex gap-1 items-center text-amber-800 dark:text-amber-300"><AlertTriangle className="w-4 h-4 shrink-0"/>{t.imgwWarning}</a>
        <p className="text-xs text-slate-500">{t.notLive}</p>
      </div>
      <div className="min-w-0 rounded-2xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
        <h3 className="font-bold">{t.comparison}</h3>
        <p className="text-xs text-slate-500">{t.metCaveat}</p>
        {data.metNorway.status==='disabled'?<p className="text-xs text-slate-500">{t.disabled}</p>:data.metNorway.forecast?<>
          <p className="text-sm font-bold">{formatTemp(data.metNorway.forecast.temperature,tempUnit)} · {formatWind(data.metNorway.forecast.windSpeed,windUnit)} · {formatMetric(data.metNorway.forecast.humidity,'%')}</p>
          <p className="text-xs text-slate-500">{t.valid}: {formatTime(data.metNorway.forecast.validAt)} · {t.fetched}: {formatTime(data.metNorway.forecast.fetchedAt)}</p>
          <p className="text-xs">{t.precip}: {formatMetric(data.metNorway.forecast.precipitation,' mm')} {data.metNorway.forecast.precipitationPeriod && (lang==='pl'?'(następna godzina)':'(next hour)')}</p>
          <p className="text-xs text-slate-500"><a className="underline" href="https://api.met.no/weatherapi/locationforecast/2.0/documentation">MET Norway Locationforecast</a> · <a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> · {t.processed}</p>
        </>:<p className="text-xs text-slate-500">{t.noData}</p>}
      </div>
    </>}
  </section>;
}
