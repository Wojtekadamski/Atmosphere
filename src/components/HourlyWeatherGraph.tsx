import React, { useState, useEffect, useRef } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  AreaChart,
  Area,
  Line,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  ReferenceLine,
} from 'recharts';
import {
  HourlyPoint,
  ProviderHourData,
  ProviderId,
  TempUnit,
  WindUnit,
  GraphViewMode,
  TimeRange,
  Language,
} from '../types';
import { WEATHER_PROVIDERS } from '../constants/providers';
import { formatTempNumber, formatWind, formatWindNumber, getWindCardinal, formatMetric } from '../utils/formatters';
import { TRANSLATIONS, getWmoWeatherDescription } from '../constants/translations';
import {
  TrendingUp,
  SlidersHorizontal,
  Info,
  Navigation,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

interface HourlyWeatherGraphProps {
  hourlyData: HourlyPoint[];
  tempUnit: TempUnit;
  windUnit: WindUnit;
  lang?: Language;
}

export const HourlyWeatherGraph: React.FC<HourlyWeatherGraphProps> = ({
  hourlyData,
  tempUnit,
  windUnit,
  lang = 'en',
}) => {
  const activeLang: Language = lang === 'pl' ? 'pl' : 'en';
  const t = TRANSLATIONS[activeLang];
  const [viewMode, setViewMode] = useState<GraphViewMode>('combined');
  const [timeRange, setTimeRange] = useState<TimeRange>(24);
  // A persistent panel instead of a large hover popup on narrow or touch screens.
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 767px), (pointer: coarse)').matches);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const chartScroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px), (pointer: coarse)');
    const update = () => setCompact(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const pl = activeLang === 'pl';
  const [activeProviders, setActiveProviders] = useState<Record<ProviderId, boolean>>({
    ecmwf: true,
    gfs: true,
    ukmo: true,
    icon: true,
    gem: true,
    jma: true,
    metno: true,
    meteofrance: true,
  });

  // Start the graph from local time minus two hours, aligned to the next hourly boundary
  const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
  const nextHourBoundary = Math.ceil(twoHoursAgo / (60 * 60 * 1000)) * (60 * 60 * 1000);
  const startIndex = hourlyData.findIndex((item: HourlyPoint) => new Date(item.time).getTime() >= nextHourBoundary);
  const normalizedStartIndex = startIndex === -1 ? 0 : startIndex;
  const filteredHourly = hourlyData.slice(normalizedStartIndex, normalizedStartIndex + timeRange);

  // Transform dataset for Recharts with converted units
  const chartData = filteredHourly.map((item: HourlyPoint) => {
    const weatherDescription = getWmoWeatherDescription(item.weatherCode, activeLang);

    const formattedItem: any = {
      rawTime: item.time,
      displayTime: item.displayTime,
      formattedDate: item.formattedDate,
      dayName: item.dayName,
      weatherCode: item.weatherCode,
      weatherDescription,
      averageTemp: formatTempNumber(item.averageTemp, tempUnit),
      medianTemp: formatTempNumber(item.medianTemp, tempUnit),
      minTemp: formatTempNumber(item.minTemp, tempUnit),
      maxTemp: formatTempNumber(item.maxTemp, tempUnit),
      // Array range for area band [min, max]
      tempBand: item.modelCounts.temperature >= 2 && item.minTemp !== null && item.maxTemp !== null ? [
        formatTempNumber(item.minTemp, tempUnit),
        formatTempNumber(item.maxTemp, tempUnit),
      ] : null,
      modelCounts: item.modelCounts,
      averageRainProb: item.averageRainProb,
      averageRainAmount: item.averageRainAmount,
      rawWindSpeed: item.averageWindSpeed,
      windSpeed: formatWindNumber(item.averageWindSpeed, windUnit),
      windDirection: item.averageWindDirection,
      providers: item.providers,
    };

    Object.entries(item.providers).forEach(([pid, providerData]) => {
      const providerHour = providerData as ProviderHourData;
      formattedItem[`temp_${pid}`] = formatTempNumber(providerHour.temp, tempUnit);
    });

    return formattedItem;
  });

  const selectedIndex = chartData.findIndex(point => point.rawTime === selectedTime);
  const currentIndex = chartData.findIndex(point => Date.parse(point.rawTime) >= Date.now());
  const pointIndex = selectedIndex >= 0 ? selectedIndex : Math.max(0, currentIndex);
  const selectedPoint = chartData[pointIndex];
  useEffect(() => {
    if (!compact || !selectedPoint || timeRange === 24) return;
    // Keep an explicitly selected hour within the horizontally scrollable chart.
    const frame = requestAnimationFrame(() => {
      const scroller = chartScroll.current;
      const line = scroller?.querySelector('.recharts-reference-line-line');
      if (!scroller || !line) return;
      const viewport = scroller.getBoundingClientRect();
      const marker = line.getBoundingClientRect();
      if (marker.left < viewport.left + 12 || marker.right > viewport.right - 12) {
        scroller.scrollLeft += marker.left - viewport.left - viewport.width / 2;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [compact, selectedPoint?.rawTime, timeRange, viewMode]);
  const selectIndex = (index: number) => {
    const point = chartData[Math.min(Math.max(index, 0), chartData.length - 1)];
    if (point) setSelectedTime(point.rawTime);
  };
  const handleChartClick = ({ activeLabel }: { activeLabel?: string | number }) => {
    if (compact && typeof activeLabel === 'string' && chartData.some(point => point.rawTime === activeLabel)) {
      setSelectedTime(activeLabel);
    }
  };
  const formatAxisNumber = (value: number) => Number.isFinite(value)
    ? String(Math.round(value * 10) / 10) : '—';

  const toggleProvider = (id: ProviderId) => {
    setActiveProviders((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const formatXAxisTick = (rawTime: string) => {
    const point = chartData.find((item: any) => item.rawTime === rawTime);
    return point ? point.displayTime : rawTime;
  };

  const CustomTooltip = ({ active, payload }: { active?: boolean; payload?: any[] }) => {
    if (!active || !payload || !payload.length) return null;
    const dataPoint = payload[0]?.payload;
    if (!dataPoint) return null;

    const hourData = dataPoint.providers ? dataPoint : hourlyData.find((h: HourlyPoint) => h.time === dataPoint.rawTime);

    return (
      <div className="bg-slate-900/95 text-white p-4 rounded-2xl shadow-2xl border border-slate-700/80 backdrop-blur-md max-w-[calc(100vw-2rem)] sm:max-w-sm z-50 text-xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
          <div className="font-bold text-slate-200 text-sm">{dataPoint.formattedDate}</div>
          <span className="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 font-medium">
            {dataPoint.weatherDescription}
          </span>
        </div>

        <div className="text-[10px] text-slate-400">{t.modelAvailability}: {dataPoint.modelCounts.temperature}/8 · {t.rainProbLabel}: {dataPoint.modelCounts.rainProb}/8</div>
        {/* Aggregated Highlights */}
        <div className="grid grid-cols-3 gap-2 text-center bg-slate-800/60 p-2 rounded-xl">
          <div>
            <div className="text-[10px] text-slate-400 font-medium">{t.avgTempLabel}</div>
            <div className="text-sm font-extrabold text-blue-400">
              {formatMetric(dataPoint.averageTemp,"°"+tempUnit)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 font-medium">{t.rainProbLabel}</div>
            <div className="text-sm font-extrabold text-cyan-400">
              {formatMetric(dataPoint.averageRainProb,"%")}
            </div>
            <div className="text-[10px] text-slate-400">{t.avgRainAmount}</div>
            <div className="text-sm font-bold text-cyan-200">
              {formatMetric(dataPoint.averageRainAmount," mm")}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 font-medium">{t.avgWindLabel}</div>
            <div className="text-sm font-extrabold text-teal-400 flex items-center justify-center gap-1">
              <span>{formatWind(dataPoint.rawWindSpeed, windUnit)}</span>
              {dataPoint.windDirection !== null && <Navigation
                className="w-2.5 h-2.5 text-teal-300"
                style={{ transform: `rotate(${dataPoint.windDirection}deg)` }}
              />}
            </div>
          </div>
        </div>

        {/* Breakdown across available providers; null values are not substituted. */}
        {hourData && (
          <div className="space-y-1.5 pt-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
              <span>{t.providerComparison}</span>
              <span>{t.tempRainHead} / {t.viewWind}</span>
            </div>
            <div className="space-y-1">
              {Object.entries(WEATHER_PROVIDERS).map(([pid, pInfo]) => {
                const pVal = hourData.providers[pid as ProviderId];
                if (!pVal) return null;
                const convertedTemp = formatTempNumber(pVal.temp, tempUnit);
                const pWindDir = pVal.windDirection;

                return (
                  <div
                    key={pid}
                    className="flex flex-wrap items-center justify-between gap-1 p-1.5 rounded-lg bg-slate-800/40 border border-slate-800"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: pInfo.color }}
                      />
                      <span className="font-semibold text-slate-300">{pInfo.shortName}</span>
                    </div>
                    <div className="font-mono text-slate-200 flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-bold">{formatMetric(convertedTemp,"°"+tempUnit)}</span>
                      <span className="text-cyan-400">{formatMetric(pVal.rainProb,"%")}</span>
                      <span className="text-sky-300">{formatMetric(pVal.rainAmount," mm")}</span>
                      <span className="text-teal-400 flex items-center gap-0.5">
                        {formatWind(pVal.windSpeed, windUnit)}
                        {pWindDir !== null && <Navigation
                          className="w-2 h-2 text-teal-300 inline"
                          style={{ transform: `rotate(${pWindDir}deg)` }}
                        />}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="w-full bg-white dark:bg-slate-900 rounded-3xl p-3 sm:p-8 shadow-sm border border-slate-200/80 dark:border-slate-800/80 space-y-6">
      {/* Graph Header & Controls Bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span>{t.graphTitle}</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t.graphSubtitle.replace('{unit}', tempUnit)}
          </p>
        </div>

        {/* Graph View Selector & Time Range Selector */}
        <div className="flex flex-col gap-2 min-w-0 w-full max-w-full xl:w-auto">
          {/* Time Window Buttons */}
          <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl min-w-0 max-w-full w-full">
            {([24, 48, 72] as TimeRange[]).map((range) => (
              <button
                key={range}
                onClick={() => setTimeRange(range)}
                className={`px-3 py-2 text-xs font-semibold rounded-lg shrink-0 whitespace-nowrap transition-all cursor-pointer ${
                  timeRange === range
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {range === 24 ? t.range24h : range === 48 ? t.range48h : t.range72h}
              </button>
            ))}
          </div>

          {/* View Mode Switcher */}
          <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl min-w-0 max-w-full w-full">
            <button
              onClick={() => setViewMode('combined')}
              className={`px-3 py-2 text-xs font-semibold rounded-lg shrink-0 whitespace-nowrap transition-all cursor-pointer ${
                viewMode === 'combined'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.viewCombined}
            </button>
            <button
              onClick={() => setViewMode('aggregated')}
              className={`px-3 py-2 text-xs font-semibold rounded-lg shrink-0 whitespace-nowrap transition-all cursor-pointer ${
                viewMode === 'aggregated'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.viewConsensusBand}
            </button>
            <button
              onClick={() => setViewMode('all')}
              className={`px-3 py-2 text-xs font-semibold rounded-lg shrink-0 whitespace-nowrap transition-all cursor-pointer ${
                viewMode === 'all'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.viewAllProviders}
            </button>
            <button
              onClick={() => setViewMode('rain')}
              className={`px-3 py-2 text-xs font-semibold rounded-lg shrink-0 whitespace-nowrap transition-all cursor-pointer ${
                viewMode === 'rain'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.viewRainfallPct}
            </button>
            <button
              onClick={() => setViewMode('wind')}
              className={`px-3 py-2 text-xs font-semibold rounded-lg shrink-0 whitespace-nowrap transition-all cursor-pointer ${
                viewMode === 'wind'
                  ? 'bg-teal-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.viewWind}
            </button>
          </div>
        </div>
      </div>

      {/* Provider Filter Checkboxes (Shown in 'all' view or combined) */}
      {viewMode === 'all' && (
        <div className="flex flex-wrap items-center gap-2 bg-slate-50 dark:bg-slate-800/50 p-3 rounded-2xl border border-slate-200/60 dark:border-slate-700/60">
          <div className="text-xs font-bold text-slate-500 dark:text-slate-400 mr-2 flex items-center gap-1">
            <SlidersHorizontal className="w-3.5 h-3.5" /> {t.filterServices}:
          </div>
          {Object.entries(WEATHER_PROVIDERS).map(([pid, pInfo]) => {
            const isActive = activeProviders[pid as ProviderId];
            return (
              <button
                key={pid}
                onClick={() => toggleProvider(pid as ProviderId)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  isActive
                    ? 'bg-white dark:bg-slate-800 shadow-xs text-slate-900 dark:text-slate-100 border-slate-300 dark:border-slate-600'
                    : 'bg-transparent text-slate-400 border-transparent hover:text-slate-600 dark:hover:text-slate-300'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: isActive ? pInfo.color : '#94a3b8' }}
                />
                <span>{pInfo.shortName}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Chart Canvas Container */}
      <div ref={chartScroll} className="w-full min-w-0 pt-2 overflow-x-auto" data-testid="hourly-chart-scroll" tabIndex={0} aria-label={t.graphTitle}>
        <div
          className="h-[300px] sm:h-[400px] w-full"
          style={{ minWidth: timeRange === 24 ? 0 : filteredHourly.length * 16 }}
        >
          <ResponsiveContainer width="100%" height="100%">
          {viewMode === 'combined' ? (
            <ComposedChart data={chartData} onClick={handleChartClick} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="rainGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.6} />
                  <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.05} />
                </linearGradient>
                <linearGradient id="tempGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" opacity={0.15} />
              <XAxis
                dataKey="rawTime"
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd" minTickGap={24}
                tickFormatter={formatXAxisTick}
              />
              <YAxis
                yAxisId="left"
                width={43}
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                unit="°"
                tickFormatter={formatAxisNumber}
                domain={['dataMin - 2', 'dataMax + 2']}
              />
              <YAxis
                yAxisId="right"
                width={39}
                orientation="right"
                tick={{ fontSize: 11, fill: '#06b6d4' }}
                axisLine={false}
                tickLine={false}
                unit="%"
                domain={[0, 100]}
              />
              <Tooltip trigger={compact ? 'click' : 'hover'} content={compact ? () => null : <CustomTooltip />} wrapperStyle={compact ? { display: 'none' } : undefined} />
              {compact && selectedPoint && <ReferenceLine x={selectedPoint.rawTime} yAxisId="left" stroke="#60a5fa" strokeDasharray="4 3" strokeWidth={1.5} />}
              <Legend
                wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }}
                formatter={(value) => <span className="text-slate-700 dark:text-slate-300 font-medium">{value}</span>}
              />
              {/* Rain bars on right axis */}
              <Bar
                yAxisId="right"
                dataKey="averageRainProb"
                name={t.legendRainProb}
                fill="url(#rainGradient)"
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
              />
              {/* Temperature line on left axis */}
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="averageTemp"
                name={`${t.legendConsensusTemp} (°${tempUnit})`}
                stroke="#3b82f6"
                strokeWidth={3}
                dot={{ r: 3, fill: '#3b82f6', strokeWidth: 2, stroke: '#ffffff' }}
                activeDot={{ r: 6, fill: '#2563eb' }}
              />
            </ComposedChart>
          ) : viewMode === 'aggregated' ? (
            <AreaChart data={chartData} onClick={handleChartClick} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="bandGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" opacity={0.15} />
              <XAxis
                dataKey="rawTime"
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd" minTickGap={24}
                tickFormatter={formatXAxisTick}
              />
              <YAxis
                width={43}
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                unit="°"
                tickFormatter={formatAxisNumber}
                domain={['dataMin - 2', 'dataMax + 2']}
              />
              <Tooltip trigger={compact ? 'click' : 'hover'} content={compact ? () => null : <CustomTooltip />} wrapperStyle={compact ? { display: 'none' } : undefined} />
              {compact && selectedPoint && <ReferenceLine x={selectedPoint.rawTime} stroke="#60a5fa" strokeDasharray="4 3" strokeWidth={1.5} />}
              {/* Shaded Area showing Min-Max Model Spread Band */}
              <Area
                type="monotone"
                dataKey="tempBand"
                name={t.legendModelVariance}
                stroke="#60a5fa"
                fill="url(#bandGradient)"
              />
              {/* Central Average Line */}
              <Line
                type="monotone"
                dataKey="averageTemp"
                name={`${t.legendAggregatedAvg} (°${tempUnit})`}
                stroke="#1d4ed8"
                strokeWidth={3.5}
                dot={false}
              />
            </AreaChart>
          ) : viewMode === 'all' ? (
            <ComposedChart data={chartData} onClick={handleChartClick} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" opacity={0.15} />
              <XAxis
                dataKey="rawTime"
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd" minTickGap={24}
                tickFormatter={formatXAxisTick}
              />
              <YAxis
                width={43}
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                unit="°"
                tickFormatter={formatAxisNumber}
                domain={['dataMin - 2', 'dataMax + 2']}
              />
              <Tooltip trigger={compact ? 'click' : 'hover'} content={compact ? () => null : <CustomTooltip />} wrapperStyle={compact ? { display: 'none' } : undefined} />
              {compact && selectedPoint && <ReferenceLine x={selectedPoint.rawTime} stroke="#60a5fa" strokeDasharray="4 3" strokeWidth={1.5} />}
              <Legend
                wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }}
                formatter={(value) => <span className="text-slate-700 dark:text-slate-300 font-semibold">{value}</span>}
              />

              {/* Render lines for active providers */}
              {Object.entries(WEATHER_PROVIDERS).map(([pid, pInfo]) => {
                if (!activeProviders[pid as ProviderId]) return null;
                return (
                  <Line
                    key={pid}
                    type="monotone"
                    dataKey={`temp_${pid}`}
                    name={pInfo.shortName}
                    stroke={pInfo.color}
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{ r: 5 }}
                  />
                );
              })}
            </ComposedChart>
          ) : viewMode === 'rain' ? (
            <AreaChart data={chartData} onClick={handleChartClick} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="rainAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.7} />
                  <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" opacity={0.15} />
              <XAxis
                dataKey="rawTime"
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd" minTickGap={24}
                tickFormatter={formatXAxisTick}
              />
              <Tooltip trigger={compact ? 'click' : 'hover'} content={compact ? () => null : <CustomTooltip />} wrapperStyle={compact ? { display: 'none' } : undefined} />
              {compact && selectedPoint && <ReferenceLine x={selectedPoint.rawTime} yAxisId="left" stroke="#60a5fa" strokeDasharray="4 3" strokeWidth={1.5} />}
              <YAxis
                yAxisId="left"
                width={43}
                tick={{ fontSize: 11, fill: '#22d3ee', fontWeight: 600 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(val) => `${formatAxisNumber(val)} mm`}
                domain={[0, 'dataMax + 2']}
              />
              <YAxis
                yAxisId="right"
                width={39}
                orientation="right"
                tick={{ fontSize: 11, fill: '#0891b2' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(val) => `${val}%`}
                domain={[0, 100]}
              />
              <Area
                yAxisId="right"
                type="monotone"
                dataKey="averageRainProb"
                name={t.legendRainfallProb}
                stroke="#0891b2"
                strokeWidth={2.5}
                fill="url(#rainAreaGrad)"
              />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="averageRainAmount"
                name={t.avgRainAmount}
                stroke="#22d3ee"
                strokeWidth={2.5}
                dot={false}
              />
            </AreaChart>
          ) : (
            <AreaChart data={chartData} onClick={handleChartClick} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="windAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0d9488" stopOpacity={0.7} />
                  <stop offset="95%" stopColor="#0d9488" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" opacity={0.15} />
              <XAxis
                dataKey="rawTime"
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd" minTickGap={24}
                tickFormatter={formatXAxisTick}
              />
              <YAxis
                width={55}
                tick={{ fontSize: 11, fill: '#0d9488', fontWeight: 600 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(val) => `${formatAxisNumber(val)} ${windUnit === 'mph' ? 'mph' : 'km/h'}`}
                domain={[0, 'dataMax + 5']}
              />
              <Tooltip trigger={compact ? 'click' : 'hover'} content={compact ? () => null : <CustomTooltip />} wrapperStyle={compact ? { display: 'none' } : undefined} />
              {compact && selectedPoint && <ReferenceLine x={selectedPoint.rawTime} stroke="#60a5fa" strokeDasharray="4 3" strokeWidth={1.5} />}
              <Area
                type="monotone"
                dataKey="windSpeed"
                name={`${t.legendWindSpeed} (${windUnit === 'mph' ? 'mph' : 'km/h'})`}
                stroke="#0f766e"
                strokeWidth={2.5}
                fill="url(#windAreaGrad)"
              />
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>

      {compact && selectedPoint && (
        <section data-testid="hourly-touch-details" className="min-w-0 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button type="button" aria-label={pl ? 'Poprzednia godzina' : 'Previous hour'} onClick={() => selectIndex(pointIndex - 1)} disabled={pointIndex === 0} className="min-w-11 min-h-11 rounded-xl bg-white dark:bg-slate-700 flex items-center justify-center disabled:opacity-40"><ChevronLeft className="w-5 h-5" /></button>
            <div className="text-center min-w-0">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{pl ? 'Wybrana godzina' : 'Selected hour'}</p>
              <p data-testid="hourly-selected-time" className="text-sm font-bold break-words">{selectedPoint.formattedDate}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{selectedPoint.weatherDescription}</p>
            </div>
            <button type="button" aria-label={pl ? 'Następna godzina' : 'Next hour'} onClick={() => selectIndex(pointIndex + 1)} disabled={pointIndex >= chartData.length - 1} className="min-w-11 min-h-11 rounded-xl bg-white dark:bg-slate-700 flex items-center justify-center disabled:opacity-40"><ChevronRight className="w-5 h-5" /></button>
          </div>
          <input type="range" min={0} max={Math.max(0, chartData.length - 1)} step={1} value={pointIndex} onChange={event => selectIndex(Number(event.target.value))}
            aria-label={pl ? 'Wybierz godzinę prognozy' : 'Choose forecast hour'} aria-valuetext={selectedPoint.formattedDate}
            className="w-full min-h-10 accent-blue-600" />
          <div className="grid grid-cols-2 gap-2">
            {[
              [t.avgTempLabel, formatMetric(selectedPoint.averageTemp, "°" + tempUnit), "text-blue-600 dark:text-blue-400"],
              [t.rainProbLabel, formatMetric(selectedPoint.averageRainProb, "%"), "text-cyan-700 dark:text-cyan-400"],
              [t.avgRainAmount, formatMetric(selectedPoint.averageRainAmount, " mm"), "text-cyan-700 dark:text-cyan-300"],
              [t.avgWindLabel, formatWind(selectedPoint.rawWindSpeed, windUnit), "text-teal-700 dark:text-teal-400"],
            ].map(([label, value, color]) => (
              <div key={label} className="min-w-0 rounded-xl bg-white dark:bg-slate-900 p-2.5">
                <p className="text-xs text-slate-500 dark:text-slate-400 break-words">{label}</p>
                <p className={`text-base font-bold break-words ${color}`}>{value}</p>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.modelAvailability}: {selectedPoint.modelCounts.temperature}/8 · {t.rainProbLabel}: {selectedPoint.modelCounts.rainProb}/8</p>
          <details className="rounded-xl border border-slate-200 dark:border-slate-700">
            <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-semibold">{t.providerComparison}</summary>
            <div className="px-2 pb-2 space-y-2" data-testid="hourly-provider-details">
              {Object.entries(WEATHER_PROVIDERS).map(([id, provider]) => {
                const value: ProviderHourData | undefined = selectedPoint.providers[id];
                if (!value) return null;
                return <div key={id} className="rounded-xl bg-white dark:bg-slate-900 p-2.5">
                  <div className="flex items-center gap-2 mb-1 text-xs font-bold"><span className="w-2 h-2 rounded-full" style={{ backgroundColor: provider.color }} />{provider.shortName}</div>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
                    <span>{formatMetric(formatTempNumber(value.temp, tempUnit), "°"+tempUnit)}</span>
                    <span className="text-cyan-700 dark:text-cyan-400">{formatMetric(value.rainProb, "%")}</span>
                    <span className="text-sky-700 dark:text-sky-300">{formatMetric(value.rainAmount, " mm")}</span>
                    <span className="text-teal-700 dark:text-teal-400">{formatWind(value.windSpeed, windUnit)}</span>
                  </div>
                </div>;
              })}
            </div>
          </details>
        </section>
      )}

      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 p-3 rounded-2xl border border-slate-100 dark:border-slate-800">
        <Info className="w-4 h-4 text-blue-500 shrink-0" />
        <span>{compact ? (pl ? 'Dotknij wykresu lub przesuń suwak, aby wybrać godzinę. Rozwiń porównanie modeli pod wykresem.' : 'Tap the graph or move the slider to select an hour. Expand the model comparison below the graph.') : t.proTip}</span>
      </div>
    </div>
  );
};
