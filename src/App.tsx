import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { Navbar } from './components/Navbar';
import { FavoritesBar } from './components/FavoritesBar';
import { WeatherHeaderCard } from './components/WeatherHeaderCard';
import { HourlyWeatherGraph } from './components/HourlyWeatherGraph';
import { ProviderComparisonCards } from './components/ProviderComparisonCards';
import { DailyForecastCard } from './components/DailyForecastCard';
import { InstallApp } from './components/InstallApp';
import { ObservationsCard } from './components/ObservationsCard';
import { AppNavigation, type AppView } from './components/AppNavigation';
import { PreferencesCard } from './components/PreferencesCard';
import { AdvancedWeatherCard } from './components/AdvancedWeatherCard';
import { AccuracyCard, useAccuracyHistory } from './components/AccuracyCard';
import { WeatherAlertsCard, WeatherAlertsIndicator } from './components/WeatherAlertsCard';
import { PREFERENCES_KEY, readPreferences } from './utils/preferences';
import { useObservations } from './hooks/useObservations';
import { Location, WeatherAggregatedData, TempUnit, WindUnit, Language } from './types';
import { DEFAULT_FAVORITES } from './constants/providers';
import { TRANSLATIONS } from './constants/translations';
import { Loader2, AlertTriangle, Layers } from 'lucide-react';

const WeatherMapCard = lazy(() => import('./components/WeatherMapCard').then(module => ({ default: module.WeatherMapCard })));

function readFavorites(): Location[] {
  try {
    const raw = JSON.parse(localStorage.getItem('atmosphere_favorites') || 'null');
    if (Array.isArray(raw)) return raw.filter(loc => loc && typeof loc.name === 'string' && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude));
  } catch { /* invalid local preferences */ }
  return DEFAULT_FAVORITES;
}

export default function App() {
  const [preferences, setPreferences] = useState(readPreferences);
  const [view, setView] = useState<AppView>('forecast');
  useEffect(() => {
    try { localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences)); } catch {}
  }, [preferences]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => {
      const dark = preferences.theme === 'dark' || (preferences.theme === 'system' && media.matches);
      document.documentElement.classList.toggle('dark',dark);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#0f172a':'#f8fafc');
    };
    update();
    media.addEventListener('change',update);
    return () => media.removeEventListener('change',update);
  },[preferences.theme]);
  const [currentLocation, setCurrentLocation] = useState<Location>(() => {
    try {
      const startup = preferences.startupFavorite && readFavorites().find(loc=>String(loc.id)===preferences.startupFavorite);
      if(startup)return startup;
      const saved = localStorage.getItem('atmosphere_selected_location');
      return saved ? JSON.parse(saved) : DEFAULT_FAVORITES[0];
    } catch (e) {
      return DEFAULT_FAVORITES[0];
    }
  });
  const [favorites, setFavorites] = useState<Location[]>(readFavorites);

  const saveCurrentLocation = (loc: Location) => {
    setCurrentLocation(loc);
    try {
      localStorage.setItem('atmosphere_selected_location', JSON.stringify(loc));
    } catch (e) {
      console.error('Failed to save selected location:', e);
    }
  };

  const [tempUnit, setTempUnit] = useState<TempUnit>(() => {
    try { return localStorage.getItem('atmosphere_temp_unit') === 'F' ? 'F' : 'C'; } catch { return 'C'; }
  });
  const [windUnit, setWindUnit] = useState<WindUnit>(() => {
    try { return localStorage.getItem('atmosphere_wind_unit') === 'mph' ? 'mph' : 'kmh'; } catch { return 'kmh'; }
  });
  useEffect(() => {
    try { localStorage.setItem('atmosphere_temp_unit', tempUnit); localStorage.setItem('atmosphere_wind_unit', windUnit); } catch { /* storage can be disabled */ }
  }, [tempUnit, windUnit]);
  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem('atmosphere_lang');
      return (saved === 'pl' || saved === 'en') ? saved : 'en';
    } catch (e) {
      return 'en';
    }
  });

  const [weatherData, setWeatherData] = useState<WeatherAggregatedData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const weatherRequest = useRef<AbortController | null>(null);
  const visibleData = weatherData && weatherData.location.latitude === currentLocation.latitude &&
    weatherData.location.longitude === currentLocation.longitude ? weatherData : null;

  const accuracy = useAccuracyHistory();
  const {recordForecast,recordObservations}=accuracy;
  const stationState = useObservations(visibleData?.location ?? null,recordObservations);
  const t = TRANSLATIONS[lang];
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);

  const changeLang = (nextLang: Language) => {
    setLang(nextLang);
    try { localStorage.setItem('atmosphere_lang', nextLang); } catch {}
  };
  const handleToggleLang = () => changeLang(lang === 'en' ? 'pl' : 'en');

  // Sync favorites to localStorage
  const saveFavorites = (updated: Location[]) => {
    setFavorites(updated);
    if(preferences.startupFavorite && !updated.some(f=>String(f.id)===preferences.startupFavorite)) setPreferences(prev=>({...prev,startupFavorite:null}));
    try {
      localStorage.setItem('atmosphere_favorites', JSON.stringify(updated));
    } catch (e) {
      console.error('Failed to save favorites:', e);
    }
  };

  const matchedFavorite = favorites.find(
    (f) =>
      f.id === currentLocation.id ||
      (f.latitude.toFixed(2) === currentLocation.latitude.toFixed(2) &&
        f.longitude.toFixed(2) === currentLocation.longitude.toFixed(2))
  ) ?? null;
  const isCurrentFavorite = matchedFavorite !== null;

  const toggleFavorite = (loc: Location) => {
    if (
      favorites.some(
        (f) =>
          f.id === loc.id ||
          (f.latitude.toFixed(2) === loc.latitude.toFixed(2) &&
            f.longitude.toFixed(2) === loc.longitude.toFixed(2))
      )
    ) {
      // Deleting from favorites
      const updated = favorites.filter(
        (f) =>
          f.id !== loc.id &&
          !(
            f.latitude.toFixed(2) === loc.latitude.toFixed(2) &&
            f.longitude.toFixed(2) === loc.longitude.toFixed(2)
          )
      );
      saveFavorites(updated);
      
      // If we deleted the current location, switch to another favorite
      if (
        currentLocation.id === loc.id ||
        (currentLocation.latitude.toFixed(2) === loc.latitude.toFixed(2) &&
          currentLocation.longitude.toFixed(2) === loc.longitude.toFixed(2))
      ) {
        if (updated.length > 0) {
          saveCurrentLocation(updated[0]);
        }
      }
    } else {
      // Adding to favorites
      saveFavorites([...favorites, loc]);
    }
  };

  // Fetch forecast data for selected location
  const fetchWeather = useCallback(async (loc: Location, activeLang: Language) => {
    weatherRequest.current?.abort();
    const controller = new AbortController();
    weatherRequest.current = controller;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        lat: loc.latitude.toString(),
        lon: loc.longitude.toString(),
        name: loc.name,
        region: loc.region || '',
        country: loc.country || '',
        countryCode: loc.countryCode || '',
        lang: activeLang,
      });

      const response = await fetch(`/api/weather?${params.toString()}`, { signal: controller.signal });
      if (!response.ok) {
        throw new Error('Failed to load multi-model forecast data');
      }

      const data: WeatherAggregatedData = await response.json();
      if (!controller.signal.aborted && weatherRequest.current === controller) {
        setWeatherData(data);
        try { recordForecast(loc,data); } catch { /* local history cannot block forecast */ }
      }
    } catch (err: unknown) {
      if (controller.signal.aborted || weatherRequest.current !== controller) return;
      console.error('Error fetching weather:', err);
      setError(TRANSLATIONS[activeLang].errorTitle);
    } finally {
      if (!controller.signal.aborted && weatherRequest.current === controller) setLoading(false);
    }
  }, [recordForecast]);

  useEffect(() => {
    fetchWeather(currentLocation, lang);
    return () => weatherRequest.current?.abort();
  }, [currentLocation, lang, fetchWeather]);

  const handleSelectLocation = (loc: Location) => {
    saveCurrentLocation(loc);
  };

  return (
    <div className="app-shell min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors selection:bg-blue-500 selection:text-white">
      {/* Navigation Header */}
      <Navbar
        onSelectLocation={handleSelectLocation}
        tempUnit={tempUnit}
        windUnit={windUnit}
        onToggleTempUnit={() => setTempUnit((prev) => (prev === 'C' ? 'F' : 'C'))}
        onToggleWindUnit={() => setWindUnit((prev) => (prev === 'kmh' ? 'mph' : 'kmh'))}
        currentLocationId={currentLocation.id}
        lang={lang}
        onToggleLang={handleToggleLang}
      />

      {/* Main Container */}
      <main className="app-content flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-4 sm:space-y-6">
        {/* Favorites Quick Navigation Bar */}
        <FavoritesBar
          favorites={favorites}
          currentLocation={currentLocation}
          onSelectFavorite={handleSelectLocation}
          onToggleFavorite={toggleFavorite}
          isCurrentFavorite={isCurrentFavorite}
          lang={lang}
        />

        <AppNavigation view={view} onChange={next=>{setView(next);window.scrollTo({top:0,behavior:"auto"});}} lang={lang} />

        {view === 'settings' && <PreferencesCard preferences={preferences} onChange={setPreferences} lang={lang} onLang={changeLang}
          tempUnit={tempUnit} onTemp={setTempUnit} windUnit={windUnit} onWind={setWindUnit}
          favorites={favorites} onReorder={saveFavorites} onRemove={toggleFavorite}/>}
        {!online && <div role="status" className="rounded-2xl bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-100 p-3 text-sm">
          {lang === 'pl' ? 'Brak internetu. Dane pogodowe nie są aktualizowane.' : 'Offline. Weather data is not being updated.'}
          <button onClick={() => fetchWeather(currentLocation, lang)} className="ml-2 underline font-semibold">{t.retry}</button>
        </div>}
        {/* Loading Spinner State */}
        {view !== 'settings' && loading && !visibleData && (
          <div className="w-full py-24 flex flex-col items-center justify-center gap-4 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800/80">
            <Loader2 className="w-10 h-10 animate-spin text-blue-600 dark:text-blue-400" />
            <div className="text-center space-y-1">
              <h3 className="font-bold text-slate-800 dark:text-slate-200 text-lg">
                {t.loadingTitle}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t.loadingSubtitle}
              </p>
            </div>
          </div>
        )}

        {/* Error State */}
        {view !== 'settings' && error && (
          <div className="w-full p-6 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 rounded-3xl text-rose-700 dark:text-rose-400 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <div>
                <h4 className="font-bold text-sm">{t.errorTitle}</h4>
                <p className="text-xs">{error}</p>
              </div>
            </div>
            <button
              onClick={() => fetchWeather(currentLocation, lang)}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              {t.retry}
            </button>
          </div>
        )}

        {/* Main Content Dashboard */}
        {visibleData && view === 'forecast' && (
          <div className="space-y-6 animate-fade-in">
            {/* 1. Header & Current Consensus Overview Card */}
            <WeatherHeaderCard
              data={visibleData}
              tempUnit={tempUnit}
              windUnit={windUnit}
              isFavorite={isCurrentFavorite}
              onToggleFavorite={toggleFavorite}
              onRefresh={() => fetchWeather(currentLocation, lang)}
              loading={loading}
              lang={lang}
            />


            <WeatherAlertsIndicator data={visibleData} favorite={matchedFavorite} lang={lang}
              onOpenAlerts={()=>{setView('alerts');window.scrollTo({top:0,behavior:'auto'});}} />
            <nav aria-label={lang==='pl'?'Skróty prognozy':'Forecast shortcuts'} className="flex flex-wrap gap-1 md:hidden rounded-2xl bg-slate-100 dark:bg-slate-900 p-1">
              {[
                ["#hourly",lang==='pl'?'Godzinowa':'Hourly',preferences.cards.hourly],
                ["#daily",lang==='pl'?'7 dni':'7 days',preferences.cards.daily],
                ["#observations",lang==='pl'?'Źródła':'Sources',preferences.cards.observations]
              ].filter(([, ,enabled])=>enabled).map(([href,label])=><a key={String(href)} href={String(href)} className="flex-1 min-h-11 flex items-center justify-center rounded-xl bg-white dark:bg-slate-800 font-semibold text-sm text-blue-700 dark:text-blue-300">{label}</a>)}
            </nav>
            {preferences.cards.hourly && <div id="hourly"><HourlyWeatherGraph hourlyData={visibleData.hourly} tempUnit={tempUnit} windUnit={windUnit} lang={lang}/></div>}
            {preferences.cards.daily && <div id="daily"><DailyForecastCard daily={visibleData.daily} hourly={visibleData.hourly} tempUnit={tempUnit} lang={lang}/></div>}
            {preferences.cards.observations && <div id="observations"><ObservationsCard location={visibleData.location} current={visibleData.current} lang={lang} tempUnit={tempUnit} windUnit={windUnit} {...stationState}/></div>}
            {preferences.cards.comparison && <ProviderComparisonCards current={visibleData.current} tempUnit={tempUnit} lang={lang}/>}
            {preferences.cards.advanced && <AdvancedWeatherCard data={visibleData} tempUnit={tempUnit} windUnit={windUnit} lang={lang}/>}
          </div>
        )}
        {visibleData && view === 'map' && <Suspense fallback={<div role="status" className="p-8 text-sm text-center">{lang==='pl'?'Ładowanie mapy…':'Loading map…'}</div>}>
          <WeatherMapCard data={visibleData} lang={lang} windUnit={windUnit} observations={stationState.data?.observations}/>
        </Suspense>}
        {visibleData && view === 'alerts' && <WeatherAlertsCard data={visibleData} favorite={matchedFavorite} lang={lang} tempUnit={tempUnit} windUnit={windUnit} online={online}
          onAddFavorite={isCurrentFavorite?undefined:()=>toggleFavorite(currentLocation)} onRefreshForecast={()=>fetchWeather(currentLocation,lang)} />}
        {view === 'analysis' && <AccuracyCard location={currentLocation} lang={lang} history={accuracy} onRefreshForecast={()=>fetchWeather(currentLocation,lang)}/>}
        {visibleData && view === 'analysis' && <div className="space-y-4 sm:space-y-6">
          <ObservationsCard location={visibleData.location} current={visibleData.current} lang={lang} tempUnit={tempUnit} windUnit={windUnit} {...stationState}/>
          <AdvancedWeatherCard data={visibleData} tempUnit={tempUnit} windUnit={windUnit} lang={lang}/>
          <ProviderComparisonCards current={visibleData.current} tempUnit={tempUnit} lang={lang}/>
        </div>}
        {view === 'settings' && <InstallApp lang={lang} />}
        {view === 'forecast' && <InstallApp lang={lang} />}
      </main>

      {/* Footer & Data Attribution */}
      <footer className="app-footer w-full border-t border-slate-200/80 dark:border-slate-800/80 py-8 bg-white/50 dark:bg-slate-900/50 backdrop-blur-md mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-500" />
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Atmosphere Weather Aggregator
            </span>
            <span>— Multi-model forecast</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 text-[11px]">
            <span>{t.dataProvidedBy}:</span>
            <span className="font-semibold text-slate-600 dark:text-slate-300">Open-Meteo</span>
            <span>•</span>
            <span className="font-semibold text-slate-600 dark:text-slate-300">ECMWF IFS</span>
            <span>•</span>
            <span className="font-semibold text-slate-600 dark:text-slate-300">NOAA GFS</span>
            <span>•</span>
            <span className="font-semibold text-slate-600 dark:text-slate-300">DWD ICON</span>
            <span>•</span>
            <span className="font-semibold text-slate-600 dark:text-slate-300">MET Norway</span>
            <span>•</span>
            <span className="font-semibold text-slate-600 dark:text-slate-300">Météo-France</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
