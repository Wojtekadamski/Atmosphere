import React,{useEffect,useState} from 'react';
import {Bell,AlertTriangle,CloudRain,ThermometerSnowflake,Wind,RefreshCw} from 'lucide-react';
import type {WeatherAggregatedData,Location,Language,TempUnit,WindUnit} from '../types';
import {formatMetric,formatTemp,formatWind} from '../utils/formatters';
import {ALERT_LIMITS,evaluateForecastAlerts,favoriteAlertKey,loadAlertSettings,saveAlertSettings,
  normalizeAlertSettings,warningBoundaryState,type AlertSettings,type AlertKind,type ForecastAlert,type ImgwWarningsResult,type Horizon} from '../utils/weatherAlerts';

interface Props {
  data:WeatherAggregatedData;
  favorite?:Location|null;
  lang:Language;
  tempUnit:TempUnit;
  windUnit:WindUnit;
  online?:boolean;
  onAddFavorite?:()=>void;
  onRefreshForecast?:()=>void;
}
const officialMap='https://meteo.imgw.pl/';
const text={
  pl:{title:'Alerty pogodowe',forecast:'Moje alerty z prognozy',subtitle:'Sprawdzane tylko dla otwartej ulubionej lokalizacji. Nie są powiadomieniami w tle ani ostrzeżeniami służb.',
    add:'Dodaj do ulubionych, aby włączyć własne progi pogodowe.',addButton:'Dodaj do ulubionych',
    check:'Sprawdź ponownie',settings:'Ustawienia alertów',horizon:'Wyprzedzenie',hours:'h',
    enabled:'Włącz',precipitation:'Opady',frost:'Niska temperatura / przymrozki',wind:'Silny wiatr',
    probability:'Prawdopodobieństwo opadów ≥',amount:'lub ilość opadu w godzinie ≥',temperature:'Temperatura powietrza ≤',speed:'Średnia prędkość wiatru ≥',
    settingsHint:'Wartości progów są w °C, km/h i mm. Zmiany liczb zapisują się po wyjściu z pola.',badValue:'Podaj wartość w zakresie',
    storage:'Nie udało się zapisać ustawień w pamięci urządzenia; działają tylko w tej sesji.',
    noThreshold:'Żaden ustawiony próg nie został przekroczony w dostępnych danych.',disabled:'Wyłączone',
    missing:'Brak danych dla tego progu.',partial:'Dane niepełne',checked:'godzin z dostępnymi danymi',
    stale:'Prognoza jest nieaktualna lub niedostępna. Odśwież pogodę przed oceną alertów.',
    newest:'Pobrano prognozę',forecastNote:'Własne progi odnoszą się do średnich dostępnych modeli. Opad obejmuje deszcz, śnieg i opad mieszany z poprzedniej godziny. Temperatura i wiatr to prognozowane wartości o wskazanej godzinie; nie porywy ani temperatura przy gruncie. To nie jest gwarancja bezpiecznej pogody.',
    maxProbability:'Maks. prawd. opadu',maxAmount:'Maks. opad na godzinę',minTemp:'Min. temp.',maxWind:'Maks. średni wiatr',
    models:'Co najmniej tyle modeli dostarczyło wskaźnik przekraczający próg',
    official:'Oficjalne ostrzeżenia meteorologiczne IMGW-PIB',map:'Zobacz aktualną mapę IMGW-PIB',
    loading:'Pobieranie ostrzeżeń i weryfikacja powiatu…',offline:'Offline. Nie można zweryfikować aktualnych ostrzeżeń.',
    unknown:'Nie udało się bezpiecznie potwierdzić powiatu (np. blisko granicy lub poza zweryfikowanym obszarem). Sprawdź oficjalną mapę.',
    expiredBoundary:'Migawka granic powiatów wymaga aktualizacji przed dalszym przypisywaniem ostrzeżeń. Sprawdź oficjalną mapę.',
    boundarySource:'Granice powiatów: PRG GUGiK, data warstwy',boundaryReview:'ponowna weryfikacja do',boundaryNote:'Przypisanie tylko w zweryfikowanym wnętrzu powiatu; przy granicach celowo pomijane. Zmiany administracyjne po dacie migawki mogą nie być uwzględnione.',
    unavailable:'Nie udało się zweryfikować danych ostrzeżeń dla powiatu. Sprawdź oficjalną mapę.',
    staleWarnings:'Pobrana lista ostrzeżeń jest nieaktualna. Sprawdź ponownie lub otwórz oficjalną mapę.',
    abroad:'Kanał ostrzeżeń IMGW-PIB dotyczy Polski. Dla tej lokalizacji korzystaj z właściwych miejscowych służb meteorologicznych.',
    noOfficial:'W pobranej liście nie ma aktywnych lub przyszłych ostrzeżeń meteorologicznych dla wskazanego powiatu. To nie oznacza braku zagrożeń.',
    county:'Kod powiatu TERYT',feed:'Pobrano listę',timeZone:'Daty ostrzeżeń: czas polski (Europe/Warsaw).',degree:'Stopień',
    valid:'Okres ważności',published:'Wydano',officialProbability:'Prawdopodobieństwo',office:'Biuro',upcoming:'Zapowiadane',active:'Obowiązujące',expired:'Okres ważności minął',
    caution:'Ostrzeżenie dotyczy powiatu, nie konkretnego adresu. Lista jest aktualna na moment pobrania; w razie zagrożenia śledź komunikaty służb. Brak danych nie jest informacją o bezpieczeństwie.',
    original:'Oryginalna treść IMGW-PIB',more:'Więcej okresów'},
  en:{title:'Weather alerts',forecast:'My forecast alerts',subtitle:'Checked for the open favorite only. These are not background notifications or official warnings.',
    add:'Add this location to favorites to enable personal weather thresholds.',addButton:'Add to favorites',
    check:'Check again',settings:'Alert settings',horizon:'Look ahead',hours:'h',
    enabled:'Enable',precipitation:'Precipitation',frost:'Low temperature / frost',wind:'Strong wind',
    probability:'Precipitation probability ≥',amount:'or hourly precipitation ≥',temperature:'Air temperature ≤',speed:'Mean wind speed ≥',
    settingsHint:'Thresholds are in °C, km/h and mm. Numbers are saved when you leave a field.',badValue:'Enter a value between',
    storage:'Settings could not be saved to this device; changes apply to this session only.',
    noThreshold:'None of the configured thresholds were exceeded in the available data.',disabled:'Disabled',
    missing:'No data for this threshold.',partial:'Incomplete data',checked:'hours with data',
    stale:'The forecast is stale or unavailable. Refresh weather before assessing alerts.',
    newest:'Forecast fetched',forecastNote:'Personal thresholds use averages of available models. Precipitation includes rain, snow and mixed precipitation in the preceding hour. Temperature and wind are values predicted at the indicated hour, not gusts or ground-level temperature. This does not guarantee safe weather.',
    maxProbability:'Max. precipitation probability',maxAmount:'Max. hourly precipitation',minTemp:'Min. air temperature',maxWind:'Max. mean wind',
    models:'Minimum number of models supplying the metric that triggered the alert',
    official:'Official IMGW-PIB meteorological warnings',map:'Open current IMGW-PIB map',
    loading:'Loading warnings and verifying county…',offline:'Offline. Current warnings cannot be verified.',
    unknown:'The county could not be safely verified (e.g. close to a border or outside the verified interior). Check the official map.',
    expiredBoundary:'The county-boundary snapshot must be refreshed before warnings can be assigned. Check the official map.',
    boundarySource:'County boundaries: GUGiK PRG, layer date',boundaryReview:'review by',boundaryNote:'Assignment only within a verified county interior; near boundaries it is deliberately omitted. Administrative changes after the snapshot may not be reflected.',
    unavailable:'Warning data for this county could not be verified. Check the official map.',
    staleWarnings:'The retrieved warning list is stale. Check again or open the official map.',
    abroad:'The IMGW-PIB warning feed covers Poland. For this location, follow the relevant local meteorological authority.',
    noOfficial:'The retrieved feed contains no active or upcoming meteorological warning for this county. This does not mean there are no hazards.',
    county:'County TERYT code',feed:'List fetched',timeZone:'Warning times: Polish local time (Europe/Warsaw).',degree:'Level',
    valid:'Validity',published:'Issued',officialProbability:'Probability',office:'Office',upcoming:'Upcoming',active:'In effect',expired:'Validity ended',
    caution:'Warnings apply to the county, not an individual address. The list is as of retrieval time; follow authorities’ updates in hazardous conditions. Missing data does not mean safety.',
    original:'Original IMGW-PIB text (Polish)',more:'More periods'},
};
const icons={precipitation:CloudRain,frost:ThermometerSnowflake,wind:Wind};

function formatTime(value:string,lang:Language,zone:string) {
  const ms=Date.parse(value);
  if (!Number.isFinite(ms)) return '—';
  try {return new Intl.DateTimeFormat(lang,{timeZone:zone,dateStyle:'short',timeStyle:'short'}).format(ms);}
  catch {return new Intl.DateTimeFormat(lang,{timeZone:'UTC',dateStyle:'short',timeStyle:'short'}).format(ms)+' UTC';}
}

function Threshold({label,value,range,step=1,unit,lang,onChange}:{label:string;value:number;range:readonly [number,number];step?:number;unit:string;lang:Language;onChange:(value:number)=>void}) {
  const [draft,setDraft]=useState(String(value));
  useEffect(()=>setDraft(String(value)),[value]);
  const parsed=draft.trim()!==''?Number(draft):NaN;
  const valid=Number.isFinite(parsed)&&parsed>=range[0]&&parsed<=range[1];
  return <label className="min-w-0 flex flex-col gap-1 text-xs">
    <span>{label} ({unit})</span>
    <input type="number" step={step} min={range[0]} max={range[1]} value={draft} aria-invalid={!valid}
      onChange={e=>setDraft(e.target.value)}
      onBlur={()=>{if(valid)onChange(parsed);else setDraft(String(value));}}
      onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}
      className="min-w-0 w-full p-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-sm"/>
    {!valid&&<span className="text-rose-700 dark:text-rose-300">{text[lang].badValue} {range[0]}–{range[1]}</span>}
  </label>;
}

function getLocalStorage():Storage|undefined {try{return typeof window!=='undefined'?window.localStorage:undefined;}catch{return undefined;}}

function RuleEditor({settings,onUpdate,lang}:{settings:AlertSettings;onUpdate:(s:AlertSettings)=>void;lang:Language}) {
  const t=text[lang];
  function toggle(kind:AlertKind,enabled:boolean) {onUpdate({...settings,[kind]:{...settings[kind],enabled}});}
  function checkbox(kind:AlertKind) {
    return <label className="flex items-center gap-2 font-semibold text-sm"><input type="checkbox" checked={settings[kind].enabled}
      onChange={e=>toggle(kind,e.target.checked)} className="w-4 h-4"/>{t[kind]}</label>;
  }
  return <details className="rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 p-3">
    <summary className="cursor-pointer font-semibold text-sm">{t.settings}</summary>
    <div className="mt-3 space-y-3">
      <label className="flex items-center gap-3 text-sm">{t.horizon}
        <select value={settings.horizonHours} onChange={e=>onUpdate({...settings,horizonHours:Number(e.target.value) as Horizon})}
          className="rounded-lg bg-white dark:bg-slate-950 p-2 border border-slate-300 dark:border-slate-700">
          {[24,48,72].map(h=><option key={h} value={h}>{h} {t.hours}</option>)}
        </select>
      </label>
      <div className="space-y-2">{checkbox('precipitation')}
        {settings.precipitation.enabled&&<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <Threshold label={t.probability} value={settings.precipitation.probabilityThreshold} range={ALERT_LIMITS.probability} unit="%" lang={lang}
            onChange={value=>onUpdate({...settings,precipitation:{...settings.precipitation,probabilityThreshold:value}})}/>
          <Threshold label={t.amount} value={settings.precipitation.amountThreshold} range={ALERT_LIMITS.amount} step={0.1} unit="mm" lang={lang}
            onChange={value=>onUpdate({...settings,precipitation:{...settings.precipitation,amountThreshold:value}})}/>
        </div>}
      </div>
      <div className="space-y-2">{checkbox('frost')}
        {settings.frost.enabled&&<Threshold label={t.temperature} value={settings.frost.temperatureThreshold} range={ALERT_LIMITS.temperature} step={0.5} unit="°C" lang={lang}
          onChange={value=>onUpdate({...settings,frost:{...settings.frost,temperatureThreshold:value}})}/>}
      </div>
      <div className="space-y-2">{checkbox('wind')}
        {settings.wind.enabled&&<Threshold label={t.speed} value={settings.wind.speedThreshold} range={ALERT_LIMITS.speed} unit="km/h" lang={lang}
          onChange={value=>onUpdate({...settings,wind:{...settings.wind,speedThreshold:value}})}/>}
      </div>
      <p className="text-xs text-slate-500">{t.settingsHint}</p>
    </div>
  </details>;
}

function ForecastItem({alert,lang,zone,tempUnit,windUnit}:{alert:ForecastAlert;lang:Language;zone:string;tempUnit:TempUnit;windUnit:WindUnit}) {
  const t=text[lang];
  const start=formatTime(alert.startAt,lang,zone),end=formatTime(alert.endAt,lang,zone);
  const values=alert.kind==='precipitation'?`${t.maxProbability}: ${formatMetric(alert.value,'%')} · ${t.maxAmount}: ${formatMetric(alert.amount,' mm')}`:
    alert.kind==='frost'?`${t.minTemp}: ${formatTemp(alert.value,tempUnit)}`:`${t.maxWind}: ${formatWind(alert.value,windUnit)}`;
  return <li className="rounded-lg bg-amber-50 dark:bg-amber-950/30 p-2 text-sm text-amber-900 dark:text-amber-200 break-words">
    <p className="font-semibold">{start}{start!==end?` – ${end}`:''}</p>
    <p>{values}</p><p className="text-xs opacity-80">{t.models}: {alert.modelCountMin}</p>
  </li>;
}

function FavoriteForecastAlerts({data,favorite,lang,tempUnit,windUnit,now}:{data:WeatherAggregatedData;favorite:Location;lang:Language;tempUnit:TempUnit;windUnit:WindUnit;now:number}) {
  const t=text[lang],key=favoriteAlertKey(favorite);
  const [settings,setSettings]=useState(()=>loadAlertSettings(getLocalStorage(),key));
  const [storageFailed,setStorageFailed]=useState(false);
  const result=evaluateForecastAlerts(data.hourly,data.fetchedAt,settings,now);
  const update=(s:AlertSettings)=>{const validated=normalizeAlertSettings(s);setSettings(validated);setStorageFailed(!saveAlertSettings(getLocalStorage(),key,validated));};
  return <div className="space-y-3">
    <h3 className="font-bold">{t.forecast} · {favorite.name}</h3>
    <p className="text-xs text-slate-500">{t.subtitle}</p>
    <RuleEditor settings={settings} onUpdate={update} lang={lang}/>
    {storageFailed&&<p role="status" className="text-xs text-amber-700 dark:text-amber-300">{t.storage}</p>}
    {result.fetchedAt&&<p className="text-xs text-slate-500">{t.newest}: {formatTime(result.fetchedAt,lang,data.location.timezone)}</p>}
    {result.stale?<p role="status" className="text-sm text-amber-700 dark:text-amber-300">{t.stale}</p>:
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
      {result.coverage.map(coverage=>{
        const Icon=icons[coverage.kind];
        return <article className="min-w-0 p-3 border rounded-2xl border-slate-200 dark:border-slate-700 space-y-2" key={coverage.kind}>
          <div className="font-semibold text-sm flex items-center gap-2"><Icon className="w-4 h-4 shrink-0 text-amber-600"/>{t[coverage.kind]}</div>
          {coverage.status==='disabled'?<p className="text-xs text-slate-500">{t.disabled}</p>:
           coverage.status==='unavailable'?<p className="text-xs text-slate-500">{t.missing}</p>:<>
            {coverage.status==='partial'&&<p className="text-xs text-amber-700 dark:text-amber-300">{t.partial} · {coverage.checkedHours}/{coverage.expectedHours} {t.checked}</p>}
            {coverage.alerts.length===0?<p className="text-xs text-slate-500">{t.noThreshold}</p>:
              <ul className="space-y-2">
                {coverage.alerts.slice(0,3).map(a=><ForecastItem key={a.startAt} alert={a} lang={lang} zone={data.location.timezone} tempUnit={tempUnit} windUnit={windUnit}/>)}
              </ul>}
            {coverage.alerts.length>3&&<details><summary className="text-sm cursor-pointer font-semibold">{t.more} (+{coverage.alerts.length-3})</summary>
              <ul className="space-y-2 mt-2">{coverage.alerts.slice(3).map(a=><ForecastItem key={a.startAt} alert={a} lang={lang} zone={data.location.timezone} tempUnit={tempUnit} windUnit={windUnit}/>)}</ul>
            </details>}
           </>}
        </article>;
      })}
      </div>}
    <p className="text-xs text-slate-500">{t.forecastNote}</p>
  </div>;
}

function OfficialWarnings({location,lang,online,refresh,now}:{location:Location;lang:Language;online:boolean;refresh:number;now:number}) {
  const t=text[lang],key=`${location.latitude},${location.longitude},${location.countryCode}`;
  const country=(location.countryCode||'').toUpperCase();
  const outside=!!country&&country!=='PL';
  const [response,setResponse]=useState<{key:string;refresh:number;data:ImgwWarningsResult|null;failed:boolean}|null>(null);
  useEffect(()=>{
    if(!online||outside)return;
    const controller=new AbortController();
    const params=new URLSearchParams({lat:String(location.latitude),lon:String(location.longitude),countryCode:country});
    fetch(`/api/warnings?${params}`,{signal:controller.signal,cache:'no-store'}).then(async r=>{
      if(!r.ok)throw new Error('Warnings unavailable');
      const body:ImgwWarningsResult=await r.json();
      if(!body||!Array.isArray(body.warnings)||!['available','unavailable','outsidePoland','jurisdictionUnknown'].includes(body.status))throw new Error('Warnings unavailable');
      if(!controller.signal.aborted)setResponse({key,refresh,data:body,failed:false});
    }).catch(()=>{if(!controller.signal.aborted)setResponse({key,refresh,data:null,failed:true});});
    return()=>controller.abort();
  },[key,online,refresh]);
  const current=response?.key===key&&response.refresh===refresh?response:null;
  const data=current?.data;
  const checkedAt=data?.checkedAt?Date.parse(data.checkedAt):NaN;
  const [clockRevision,setClockRevision]=useState(0);
  const displayNow=Math.max(now,Date.now());
  const expiry=data?.countyBoundary?.expiresAt;
  // Repaint, not refetch, at jurisdiction expiry or feed age cutoff. Also
  // recheck on return from a suspended tab/PWA; no background polling.
  useEffect(()=>{
    const tick=()=>setClockRevision(n=>n+1);
    const currentTime=Date.now();
    const deadlines=[Date.parse(expiry??''),checkedAt+10*60_000+1]
      .filter(at=>Number.isFinite(at)&&at>currentTime);
    const timer=deadlines.length?setTimeout(tick,Math.min(2_147_483_647,Math.min(...deadlines)-currentTime)):undefined;
    document.addEventListener('visibilitychange',tick);
    window.addEventListener('focus',tick);
    return()=>{if(timer!==undefined)clearTimeout(timer);document.removeEventListener('visibilitychange',tick);window.removeEventListener('focus',tick);};
  },[expiry,checkedAt,clockRevision]);
  const boundaryState=data?warningBoundaryState(data,displayNow):'unknown';
  const staleList=!Number.isFinite(checkedAt)||checkedAt>displayNow+120_000||displayNow-checkedAt>10*60_000;
  const time=(value:string)=>formatTime(value,lang,'Europe/Warsaw');
  return <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3 space-y-2 min-w-0">
    <h3 className="font-bold flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-600 shrink-0"/>{t.official}</h3>
    {outside?<p className="text-sm text-slate-500">{t.abroad}</p>:!online?<p className="text-sm text-slate-500" role="status">{t.offline}</p>:
      !current?<p className="text-sm text-slate-500" role="status">{t.loading}</p>:
      current.failed||!data||data.status==='unavailable'?<p className="text-sm text-amber-700 dark:text-amber-300" role="status">{t.unavailable}</p>:
      data.status==='jurisdictionUnknown'?<p className="text-sm text-amber-700 dark:text-amber-300" role="status">{data.jurisdictionReason==='snapshotExpired'?t.expiredBoundary:t.unknown}</p>:
      data.status==='outsidePoland'?<p className="text-sm text-slate-500">{t.abroad}</p>:
      boundaryState!=='current'?<p role="status" className="text-sm text-amber-700 dark:text-amber-300">{boundaryState==='expired'?t.expiredBoundary:t.unknown}</p>:
      staleList?<p role="status" className="text-sm text-amber-700 dark:text-amber-300">{t.staleWarnings}</p>:<>
        <p className="text-xs text-slate-500">{t.county}: {data.countyCode} · {t.feed}: {data.checkedAt?time(data.checkedAt):'—'}</p>
        <p className="text-xs text-slate-500">{t.timeZone}</p>
        {data.warnings.length===0?<p className="text-sm text-slate-500">{t.noOfficial}</p>:
          data.warnings.map(w=><article key={w.id} className={`space-y-1 p-3 border rounded-xl min-w-0 break-words ${w.degree===3?'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800':w.degree===2?'bg-orange-50 dark:bg-orange-950/30 border-orange-300 dark:border-orange-800':'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'}`}>
            <h4 className="font-semibold">{w.event} · {t.degree} {w.degree}</h4>
            <p className="text-xs font-medium">{displayNow>=Date.parse(w.validUntil)?t.expired:displayNow<Date.parse(w.validFrom)?t.upcoming:t.active}</p>
            <p className="text-sm">{t.valid}: {time(w.validFrom)} – {time(w.validUntil)}</p>
            <p className="text-xs">{t.published}: {time(w.publishedAt)}{w.probability!==null?` · ${t.officialProbability}: ${w.probability}%`:''}</p>
            {w.office&&<p className="text-xs">{t.office}: {w.office}</p>}
            <p className="text-xs font-semibold">{t.original}</p>
            <p className="text-sm whitespace-pre-wrap">{w.text}</p>
            {w.comment&&<p className="text-xs whitespace-pre-wrap">{w.comment}</p>}
          </article>)}
        <p className="text-xs text-slate-500 break-words"><a className="underline" href="https://danepubliczne.imgw.pl/apiinfo">{data.attribution}</a></p>
      </>}
    {!outside&&online&&data?.countyBoundary&&<p className="text-xs text-slate-500 break-words"><a className="underline" href="https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/">{t.boundarySource}</a>: {data.countyBoundary.layerDate} · {t.boundaryReview}: {data.countyBoundary.reviewDate}. {t.boundaryNote}</p>}
    <a className="text-blue-700 dark:text-blue-300 underline text-sm" href={officialMap}>{t.map}</a>
    <p className="text-xs text-slate-500">{t.caution}</p>
  </div>;
}

export function WeatherAlertsCard({data,favorite,lang,tempUnit,windUnit,online=true,onAddFavorite,onRefreshForecast}:Props) {
  const t=text[lang];
  const [refresh,setRefresh]=useState(0);
  // No polling or notification registration. Use a fresh clock whenever the
  // visited forecast rerenders or the user explicitly checks again.
  const now=Date.now();
  return <section className="bg-white dark:bg-slate-900 rounded-3xl p-3 sm:p-8 border border-slate-200 dark:border-slate-800 space-y-4 w-full min-w-0" aria-label={t.title}>
    <div className="flex items-center flex-wrap justify-between gap-2">
      <h2 className="text-lg font-bold flex gap-2 items-center"><Bell className="w-5 h-5 shrink-0 text-amber-500"/>{t.title}</h2>
      <button disabled={!online} onClick={()=>{setRefresh(x=>x+1);onRefreshForecast?.();}}
        className="flex gap-1 items-center px-3 py-2 rounded-xl text-sm bg-slate-100 dark:bg-slate-800 disabled:opacity-50"><RefreshCw className="w-4 h-4"/>{t.check}</button>
    </div>
    {favorite?<FavoriteForecastAlerts key={favoriteAlertKey(favorite)} data={data} favorite={favorite} lang={lang} tempUnit={tempUnit} windUnit={windUnit} now={now}/>:
      <div className="space-y-2"><p className="text-sm text-slate-500">{t.add}</p>
        {onAddFavorite&&<button onClick={onAddFavorite} className="text-sm rounded-xl px-3 py-2 bg-amber-100 dark:bg-amber-900/40 font-semibold">{t.addButton}</button>}
      </div>}
    <OfficialWarnings location={data.location} lang={lang} online={online} refresh={refresh} now={now}/>
  </section>;
}

/** Lightweight forecast-home indicator. It deliberately does not fetch the
 * official warning feed or refresh a forecast; the dedicated Alerts view does. */
export function WeatherAlertsIndicator({data,favorite,lang,onOpenAlerts}:{data:WeatherAggregatedData;favorite?:Location|null;lang:Language;onOpenAlerts?:()=>void}) {
  if (!favorite) return null;
  const settings=loadAlertSettings(getLocalStorage(),favoriteAlertKey(favorite));
  const result=evaluateForecastAlerts(data.hourly,data.fetchedAt,settings);
  const hits=result.coverage.filter(c=>c.alerts.length>0);
  if(result.stale||hits.length===0)return null;
  const t=text[lang],message=`${t.forecast}: ${hits.map(h=>t[h.kind]).join(' · ')}`;
  return onOpenAlerts?<button onClick={onOpenAlerts} className="w-full text-left flex items-center gap-2 rounded-xl p-3 border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 font-semibold text-sm">
    <Bell className="w-4 h-4 shrink-0"/><span className="break-words">{message}</span>
  </button>:<p className="flex items-center gap-2 rounded-xl p-3 border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 font-semibold text-sm"><Bell className="w-4 h-4 shrink-0"/>{message}</p>;
}
