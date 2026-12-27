import React, { useMemo, useState } from 'react';
import { BarChart3, Download, Pause, Play, Trash2 } from 'lucide-react';
import type { Language, Location } from '../types';
import { WEATHER_PROVIDERS } from '../constants/providers';
import { useAccuracyHistory, type AccuracyHistory } from '../hooks/useAccuracyHistory';
import {
  ACCURACY_BANDS, ACCURACY_FIELDS, ACCURACY_MIN_N,
  accuracyCsv, accuracyGroups, accuracyLocationKey, type AccuracyBand, type AccuracyField
} from '../utils/accuracy';
export { useAccuracyHistory };

interface Props {
  location:Location;
  lang:Language;
  history:AccuracyHistory;
  onRefreshForecast:()=>void;
}
const text={
  pl:{
    title:'Trafność modeli w czasie', intro:'Ocena prognoz zapisanych przed pomiarem, a nie porównanie bieżących modeli.',
    local:'Opcjonalna historia na tym urządzeniu, dla wybranej lokalizacji. Po włączeniu zapisuje nazwę i dokładne współrzędne lokalizacji, prognozy oraz dopasowane pomiary w pamięci tej przeglądarki. Nie wysyła dodatkowych żądań ani danych historii.',
    limits:'Do 30 dni (czyszczenie przy uruchomieniu/operacji), maks. 3 lokalizacje i 1200 przypadków łącznie. Najstarsze są usuwane po przekroczeniu limitu pamięci.',
    active:'Zbieranie włączone', inactive:'Zbieranie wyłączone', enable:'Włącz zapis dla tej lokalizacji', pause:'Wstrzymaj zapis', refresh:'Odśwież prognozę do historii',
    captured:'Zapisane przypadki', matched:'Z dopasowanym pomiarem', future:'Czekają na godzinę ważności',
    noHistory:'Brak zapisanych przypadków. Włącz historię, aby rozpocząć od następnej prognozy.', waitingForecast:'Zapis włączony. Czekamy na najbliższą poprawnie odebraną prognozę.',
    noPairs:'Nie ma jeszcze dopasowanych pomiarów. Potrzebna jest późniejsza obserwacja ze stacji po zapisaniu prognozy.',
    noGroup:'Brak dopasowań dla tego parametru i horyzontu. Wybierz inny zakres lub poczekaj na dane.',
    field:'Parametr', band:'Horyzont od chwili zapisu', station:'Źródło i stacja', samples:'Liczba par',
    temp:'Temperatura', humidity:'Wilgotność', wind:'Prędkość wiatru',
    observed:'Dopasowane terminy', derived:'Wilgotność METAR wyliczana z punktu rosy, nie bezpośrednio mierzona.',
    exploratory:'Wstępne', sufficient:'Nadal bez rankingu',
    mae:'Średni błąd bezwzględny', bias:'Błąd systematyczny (prognoza − pomiar)', rmse:'Pierwiastek średniego błędu kwadratowego',
    small:'Poniżej 20 par wyniki są bardzo wstępne. Nie tworzymy rankingu: modele mogą mieć różne brakujące dane i porównywane godziny.',
    details:'Jak liczymy trafność?', method1:'Zapisujemy pierwszą odebraną prognozę każdego modelu dla konkretnego czasu ważności i przedziału wyprzedzenia. Wyłącznie cele co najmniej godzinę w przyszłości; nie nadpisujemy wcześniejszej prognozy po aktualizacji. Horyzont liczony od odbioru danych przez aplikację, nie od startu modelu.',
    method2:'Późniejsze pomiary IMGW lub NOAA METAR dopasowujemy według znacznika czasu danego pola (maks. ±15 min od czasu ważności) i rzeczywistej odległości stacji do 25 km. Dla źródła i parametru wybieramy najbliższy czasowo pomiar, następnie bliższą stację, niezależnie od błędu. Braki pozostają brakami.',
    method3:'Oceniamy osobno stację, źródło, parametr i przedział wyprzedzenia. MAE i RMSE niższe oznaczają mniejszy błąd, dodatni bias oznacza zawyżanie. Używamy °C, punktów procentowych i km/h niezależnie od jednostek wyświetlacza. Warunki w stacji mogą różnić się od warunków w lokalizacji, m.in. z powodu wysokości i okresu uśredniania wiatru.',
    method4:'Nie oceniamy na razie opadów (różne okresy sumowania w IMGW/METAR), kierunku wiatru ani osobnej usługi MET Norway. Dane gromadzą się tylko podczas używania aplikacji i jej zwykłych odświeżeń; po zamknięciu nie ma rejestracji, a dawnych prognoz nie rekonstruujemy.',
    attribution:'Prognozy: Open-Meteo. Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy. Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone. NOAA Aviation Weather Center – METAR.',
    storageError:'Nie można zapisać historii w pamięci przeglądarki. Sprawdź ustawienia pamięci lub usuń historię.',
    corrupt:'Historia jest uszkodzona lub ma nieobsługiwany format. Nie zapisujemy nowych danych; możesz ją usunąć.',
    limit:'Osiągnięto limit lokalizacji. Usuń historię innej lokalizacji, zanim włączysz kolejną.',
    csv:'Eksportuj pary do CSV', remove:'Usuń tę historię', clear:'Usuń wszystkie historie',
    confirmRemove:'Usunąć wszystkie zapisane prognozy i dopasowania tej lokalizacji oraz wyłączyć jej zapis?',
    confirmClear:'Usunąć wszystkie lokalne historie trafności i wyłączyć ich zbieranie?',
    others:'Historie lokalne', distance:'Odległość od lokalizacji'
  },
  en:{
    title:'Model accuracy over time', intro:'Evaluate forecasts saved before the observations, not the current spread across models.',
    local:'Optional history on this device for the selected location. Enabling stores its name and precise coordinates, forecasts and matched station measurements in this browser. It sends no additional requests or history data.',
    limits:'Up to 30 days (cleaned on launch/use), max. 3 locations and 1,200 total cases. The oldest cases are removed when storage limits are reached.',
    active:'Recording enabled', inactive:'Recording disabled', enable:'Enable recording for this location', pause:'Pause recording', refresh:'Refresh forecast for history',
    captured:'Saved cases', matched:'With a matched observation', future:'Awaiting valid time',
    noHistory:'No saved cases. Enable history to start with the next forecast.', waitingForecast:'Recording enabled. Waiting for the next successful forecast retrieval.',
    noPairs:'No matched observations yet. A later station observation must follow a saved forecast.',
    noGroup:'No matches for this field and lead band. Select another range or wait for data.',
    field:'Variable', band:'Lead time since capture', station:'Source and station', samples:'Sample pairs',
    temp:'Temperature', humidity:'Humidity', wind:'Wind speed',
    observed:'Matched target times', derived:'METAR humidity is derived from dewpoint, not directly measured.',
    exploratory:'Exploratory', sufficient:'No ranking',
    mae:'Mean absolute error', bias:'Mean signed error (forecast − observation)', rmse:'Root mean squared error',
    small:'Fewer than 20 pairs are very preliminary. No leaderboard: models can have different missing values and matched hours.',
    details:'How accuracy is calculated', method1:'Save the first received forecast per model for a given valid time and lead band. Targets must be at least one hour in the future; later refreshes never overwrite the earlier forecast. Lead time is measured from app receipt, not model initialization.',
    method2:'Match later IMGW or NOAA METAR observations using that field’s actual timestamp (at most ±15 min from forecast valid time) and a true station distance of at most 25 km. Within source and variable, choose the closest observation time, then closest station, regardless of prediction error. Missing data stay missing.',
    method3:'Evaluate separately for each station, source, variable and lead band. Lower MAE and RMSE mean smaller errors; positive bias means overprediction. Units are always °C, percentage points and km/h, independent of display units. Station conditions can differ from the selected point because of elevation, wind averaging and other factors.',
    method4:'No precipitation accuracy yet (different IMGW/METAR accumulation periods), wind-direction accuracy or separate MET Norway service accuracy. History grows only when using the app and its regular refreshes; no collection when closed and no reconstruction of old forecasts.',
    attribution:'Forecasts: Open-Meteo. Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy. Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone. NOAA Aviation Weather Center – METAR.',
    storageError:'History could not be saved in browser storage. Check storage settings or clear the history.',
    corrupt:'History is corrupted or in an unsupported format. New data will not be recorded; you can clear it.',
    limit:'Location limit reached. Delete another location’s history before enabling a new one.',
    csv:'Export matched pairs as CSV', remove:'Delete this history', clear:'Delete all histories',
    confirmRemove:'Delete all saved forecasts and matches for this location and disable recording?',
    confirmClear:'Delete all local accuracy histories and disable recording?',
    others:'Local histories', distance:'Distance from location'
  }
};
export function AccuracyCard({location,lang,history,onRefreshForecast}:Props){
  const t=text[lang];
  const saved=history.store.locations.find(l=>l.key===accuracyLocationKey(location));
  const groups=useMemo(()=>accuracyGroups(saved),[saved]);
  const [field,setField]=useState<AccuracyField>('temperature');
  const [band,setBand]=useState<AccuracyBand>('1-<6h');
  const [selected,setSelected]=useState('');
  const filtered=groups.filter(g=>g.field===field&&g.band===band);
  const group=filtered.find(g=>g.key===selected)??filtered[0];
  const labels={temperature:t.temp,humidity:t.humidity,windSpeed:t.wind};
  const units={temperature:'°C',humidity:lang==='pl'?'p.p.':'pp',windSpeed:'km/h'};
  const matched=saved?.cases.filter(c=>c.matches.length>0).length??0;
  const future=saved?.cases.filter(c=>c.validAt>Date.now()).length??0;
  const format=(v:number)=>new Intl.NumberFormat(lang,{maximumFractionDigits:2}).format(v);
  const date=(v:number)=>new Intl.DateTimeFormat(lang,{dateStyle:'short',timeStyle:'short',timeZone:'UTC'}).format(new Date(v))+' UTC';
  const actionClass='min-h-11 px-3 py-2 rounded-xl text-sm font-semibold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700';
  const selectClass='min-h-11 w-full min-w-0 rounded-xl px-2 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm';
  const download=()=>{
    if(!saved||!matched)return;
    const url=URL.createObjectURL(new Blob([accuracyCsv(saved)],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='atmosphere-accuracy.csv';document.body.appendChild(a);a.click();a.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  return <section id="accuracy" aria-label={t.title} className="w-full min-w-0 bg-white dark:bg-slate-900 rounded-3xl p-3 sm:p-8 border border-slate-200 dark:border-slate-800 space-y-4">
    <div><h2 className="text-lg font-bold flex items-center gap-2"><BarChart3 className="w-5 h-5 shrink-0 text-blue-500"/>{t.title}</h2>
      <p className="text-xs text-slate-500 mt-1">{t.intro}</p></div>
    <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold text-sm break-words">{location.name} · {saved?.enabled?t.active:t.inactive}</p>
        <button className={actionClass+' flex items-center gap-2'} onClick={()=>{
          const enabled=!saved?.enabled;
          if(history.enable(location,enabled)&&enabled)onRefreshForecast();
        }}>{saved?.enabled?<Pause className="w-4 h-4 shrink-0"/>:<Play className="w-4 h-4 shrink-0"/>}{saved?.enabled?t.pause:t.enable}</button>
      </div>
      {saved?.enabled&&<button className={actionClass} onClick={onRefreshForecast}>{t.refresh}</button>}
      <p className="text-xs text-slate-600 dark:text-slate-300">{t.local}</p>
      <p className="text-xs text-slate-500">{t.limits}</p>
      {history.error&&<p role="status" className="text-xs text-rose-600 dark:text-rose-300">{history.error==='storage'?t.storageError:history.error==='corrupt'?t.corrupt:t.limit}</p>}
      <p className="text-xs text-slate-500">{t.others}: {history.store.locations.length}/3</p>
    </div>
    {!saved?.cases.length?<p role="status" className="text-sm text-slate-500">{saved?.enabled?t.waitingForecast:t.noHistory}</p>:<>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {[[t.captured,saved.cases.length],[t.matched,matched],[t.future,future]].map(([label,count])=><div key={label} className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 p-3">
          <p className="text-xs text-slate-500">{label}</p><p className="text-xl font-bold tabular-nums">{count}</p>
        </div>)}
      </div>
      {groups.length===0?<p role="status" className="text-sm text-slate-500">{t.noPairs}</p>:<>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <label className="text-xs font-medium space-y-1">{t.field}<select className={selectClass} value={field} onChange={e=>setField(e.target.value as AccuracyField)}>{ACCURACY_FIELDS.map(f=><option key={f} value={f}>{labels[f]}</option>)}</select></label>
          <label className="text-xs font-medium space-y-1">{t.band}<select className={selectClass} value={band} onChange={e=>setBand(e.target.value as AccuracyBand)}>{ACCURACY_BANDS.map(b=><option key={b} value={b}>{b.replace('h',' h')}</option>)}</select></label>
          <label className="text-xs font-medium space-y-1">{t.station}<select className={selectClass} value={group?.key??''} onChange={e=>setSelected(e.target.value)} disabled={!filtered.length}>
            {!filtered.length&&<option value="">—</option>}{filtered.map(g=><option key={g.key} value={g.key}>{g.source} · {g.station} ({format(g.distanceKm)} km)</option>)}</select></label>
        </div>
        {group?<div className="space-y-3">
          <p className="text-xs text-slate-500 break-words">{t.observed}: {group.matchCount} · {date(group.firstValidAt)} – {date(group.lastValidAt)} · {t.distance}: {format(group.distanceKm)} km</p>
          {group.humidityDerived&&<p className="text-xs text-slate-500">{t.derived}</p>}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            {group.models.map(m=><article key={m.model} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 min-w-0 space-y-2 bg-slate-50 dark:bg-slate-800/30">
              <div className="flex flex-wrap justify-between gap-1"><h3 className="font-semibold text-sm break-words">{WEATHER_PROVIDERS[m.model].name}</h3>
                <span className="text-xs text-slate-500">{t.samples}: {m.n} · {m.n<ACCURACY_MIN_N?t.exploratory:t.sufficient}</span></div>
              <dl className="grid grid-cols-3 gap-2 text-xs">
                {[['MAE',m.mae,t.mae],['Bias',m.bias,t.bias],['RMSE',m.rmse,t.rmse]].map(([label,v,description])=><div key={label} className="min-w-0">
                  <dt title={String(description)} className="text-slate-500">{label}</dt>
                  <dd className="font-bold tabular-nums break-words">{label==='Bias'&&Number(v)>0?'+':''}{format(Number(v))} {units[group.field]}</dd>
                </div>)}
              </dl>
            </article>)}
          </div>
          <p className="text-xs text-slate-500">{t.small}</p>
        </div>:<p role="status" className="text-sm text-slate-500">{t.noGroup}</p>}
      </>}
    </>}
    <details className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
      <summary className="cursor-pointer min-h-8 font-semibold text-sm">{t.details}</summary>
      <div className="space-y-2 mt-2 text-xs text-slate-600 dark:text-slate-300">
        {[t.method1,t.method2,t.method3,t.method4,t.attribution].map(p=><p key={p}>{p}</p>)}
        <p><a className="underline" href="https://open-meteo.com/">Open-Meteo</a> · <a className="underline" href="https://danepubliczne.imgw.pl/apiinfo">IMGW</a> · <a className="underline" href="https://aviationweather.gov/data/api/">NOAA AWC</a></p>
      </div>
    </details>
    <div className="flex flex-wrap gap-2">
      {matched>0&&<button className={actionClass+' flex items-center gap-2'} onClick={download}><Download className="w-4 h-4 shrink-0"/>{t.csv}</button>}
      {saved&&<button className={actionClass+' flex items-center gap-2'} onClick={()=>{if(window.confirm(t.confirmRemove))history.remove(location);}}><Trash2 className="w-4 h-4 shrink-0"/>{t.remove}</button>}
      {(history.store.locations.length>1||(!saved&&history.store.locations.length>0)||history.error==='corrupt'||history.error==='storage')&&
        <button className={actionClass+' text-rose-600 dark:text-rose-300'} onClick={()=>{if(window.confirm(t.confirmClear))history.clearAll();}}>{t.clear}</button>}
    </div>
  </section>;
}
