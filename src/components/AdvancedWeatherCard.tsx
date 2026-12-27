import React from 'react';
import { ChevronDown, Gauge, Thermometer, Sun, Eye, Wind, SlidersHorizontal } from 'lucide-react';
import type { AdvancedMetricKey, HourlyPoint, Language, TempUnit, WeatherAggregatedData, WindUnit } from '../types';
import { WEATHER_PROVIDERS } from '../constants/providers';
import { formatTemp, formatWind } from '../utils/formatters';

interface AdvancedWeatherCardProps {
  data: WeatherAggregatedData;
  tempUnit: TempUnit;
  windUnit: WindUnit;
  lang?: Language;
}

const COPY = {
  pl: {
    title: 'Szczegóły prognozy',
    subtitle: 'Ciśnienie, punkt rosy, porywy, widoczność i UV',
    current: 'Prognoza dla bieżącej godziny',
    dewPoint: 'Punkt rosy (2 m)',
    pressureMsl: 'Ciśnienie na poziomie morza (MSL)',
    uvIndex: 'Indeks UV',
    visibility: 'Widoczność',
    windGusts: 'Porywy wiatru (10 m)',
    dewPointHint: 'Temperatura kondensacji pary wodnej.',
    pressureMslHint: 'Ciśnienie zredukowane do poziomu morza, nie pomiar na stacji.',
    uvIndexHint: 'Średni indeks UV z poprzedniej godziny.',
    visibilityHint: 'Prognozowany zasięg widzenia.',
    windGustsHint: 'Maksymalny poryw w poprzedniej godzinie.',
    missing: 'Brak danych modeli',
    modelCount: (count:number) => count === 1 ? '1 model' : count >= 2 && count <= 4 ? `${count} modele` : `${count} modeli`,
    methodology: 'Średnie z dostępnych, wskazanych modeli Open-Meteo, nie pomiary stacji. Jeden model nie oznacza potwierdzonej zgodności. Nie uzupełniamy braków prognozą automatyczną.',
    nextHours: 'Następne 24 godziny',
    maxUv: 'Najwyższy UV',
    maxGust: 'Najsilniejsze porywy',
    minVisibility: 'Najniższa widoczność',
    hours: (n:number) => `${n}/24 godz. z danymi`,
    summaryHint: 'Ekstrema dostępnych godzinowych średnich modeli od bieżącej godziny; nie są gwarantowanymi ekstremami pogody.',
  },
  en: {
    title: 'Forecast details',
    subtitle: 'Pressure, dew point, gusts, visibility and UV',
    current: 'Forecast for the current hour',
    dewPoint: 'Dew point (2 m)',
    pressureMsl: 'Mean sea level pressure (MSL)',
    uvIndex: 'UV index',
    visibility: 'Visibility',
    windGusts: 'Wind gusts (10 m)',
    dewPointHint: 'Temperature at which water vapor condenses.',
    pressureMslHint: 'Pressure reduced to sea level, not a station measurement.',
    uvIndexHint: 'Mean UV index over the preceding hour.',
    visibilityHint: 'Forecast viewing distance.',
    windGustsHint: 'Maximum gust over the preceding hour.',
    missing: 'No model data',
    modelCount: (count:number) => `${count} model${count === 1 ? '' : 's'}`,
    methodology: 'Means from the available named Open-Meteo models, not station readings. A single model is not agreement. Missing data is not filled using the automatic forecast.',
    nextHours: 'Next 24 hours',
    maxUv: 'Highest UV',
    maxGust: 'Strongest gusts',
    minVisibility: 'Lowest visibility',
    hours: (n:number) => `${n}/24 hours with data`,
    summaryHint: 'Extremes of available hourly model means starting at the current hour; not guaranteed weather extremes.',
  },
};

const METRICS = [
  { key: 'dewPoint', hint: 'dewPointHint', Icon: Thermometer },
  { key: 'pressureMsl', hint: 'pressureMslHint', Icon: Gauge },
  { key: 'uvIndex', hint: 'uvIndexHint', Icon: Sun },
  { key: 'visibility', hint: 'visibilityHint', Icon: Eye },
  { key: 'windGusts', hint: 'windGustsHint', Icon: Wind },
] as const;

export function formatAdvancedMetric(key:AdvancedMetricKey, value:number|null|undefined, tempUnit:TempUnit, windUnit:WindUnit, lang:Language):string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const display = (number:number, fractionDigits=1) => new Intl.NumberFormat(lang,{maximumFractionDigits:fractionDigits}).format(number);
  switch(key) {
    case 'dewPoint': return formatTemp(value,tempUnit);
    case 'pressureMsl': return `${display(value)} hPa`;
    case 'uvIndex': return display(value);
    case 'visibility': return value < 1000 ? `${display(value,0)} m` : `${display(value/1000)} km`;
    case 'windGusts': return formatWind(value,windUnit);
  }
}

export function summarizeAdvancedForecast(hourly:HourlyPoint[],currentTime:string) {
  const start = Date.parse(currentTime);
  const end = start+24*3_600_000;
  const rows = hourly.filter(row=>{
    const time=Date.parse(row.time);
    return time>=start && time<end;
  });
  const extreme = (key:AdvancedMetricKey, select:(...values:number[])=>number) => {
    const values=rows.map(row=>row.advanced?.[key]?.mean).filter((value):value is number=>typeof value==='number' && Number.isFinite(value));
    return {value:values.length ? select(...values) : null, hours:values.length};
  };
  return {
    uvIndex:extreme('uvIndex',Math.max),
    windGusts:extreme('windGusts',Math.max),
    visibility:extreme('visibility',Math.min),
  };
}

export const AdvancedWeatherCard: React.FC<AdvancedWeatherCardProps> = ({data,tempUnit,windUnit,lang='en'}) => {
  const t = COPY[lang];
  const next = summarizeAdvancedForecast(data.hourly,data.current.time);
  const sections = [
    {key:'uvIndex', label:t.maxUv}, {key:'windGusts', label:t.maxGust}, {key:'visibility', label:t.minVisibility},
  ] as const;

  return (
    <details className="group min-w-0 w-full rounded-3xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-4 sm:p-6 shadow-sm" data-testid="advanced-weather">
      <summary className="flex cursor-pointer list-none items-center gap-3 focus-visible:outline-2 focus-visible:outline-blue-500 rounded-xl [&::-webkit-details-marker]:hidden">
        <div className="shrink-0 rounded-xl bg-blue-50 dark:bg-blue-950/60 p-2.5 text-blue-600 dark:text-blue-400">
          <SlidersHorizontal className="h-5 w-5" aria-hidden="true"/>
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold text-base sm:text-lg text-slate-900 dark:text-slate-100">{t.title}</h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 break-words">{t.subtitle}</p>
        </div>
        <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-slate-500 transition-transform group-open:rotate-180"/>
      </summary>

      <div className="pt-4 sm:pt-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">{t.current} · {data.current.localTime}</h3>
          <div className="mt-2 grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
            {METRICS.map(({key,hint,Icon})=>{
              const metric=data.current.advanced?.[key];
              const names=metric?.models.map(id=>id==='metno' ? 'MET Nordic' : (WEATHER_PROVIDERS[id]?.shortName ?? id)).join(', ');
              return (
                <div key={key} className="min-w-0 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/70 p-3 sm:p-4">
                  <div className="flex gap-2 items-start text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <Icon aria-hidden="true" className="w-4 h-4 shrink-0 text-blue-500"/>
                    <span className="break-words">{t[key]}</span>
                  </div>
                  <div className="pt-2 text-xl font-extrabold text-slate-900 dark:text-slate-100" data-metric={key}>
                    {formatAdvancedMetric(key,metric?.mean,tempUnit,windUnit,lang)}
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400 break-words">
                    {metric && metric.count>0 ? `${t.modelCount(metric.count)} · ${names}` : t.missing}
                  </p>
                  <p className="mt-1 text-xs leading-snug text-slate-500 dark:text-slate-400">{t[hint]}</p>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t.methodology} <a className="underline" href="https://open-meteo.com/en/docs">Open-Meteo</a></p>
        </div>
        <div className="border-t border-slate-200 dark:border-slate-700/70 pt-4">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">{t.nextHours}</h3>
          <div className="mt-2 grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 gap-2">
            {sections.map(({key,label})=>(
              <div key={key} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
                <p className="mt-1 font-bold text-slate-900 dark:text-slate-100">{formatAdvancedMetric(key,next[key].value,tempUnit,windUnit,lang)}</p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{t.hours(next[key].hours)}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t.summaryHint}</p>
        </div>
      </div>
    </details>
  );
};
