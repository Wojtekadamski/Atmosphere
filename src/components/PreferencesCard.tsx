import { Settings2, Star, ArrowUp, ArrowDown, Trash2 } from 'lucide-react';
import type { Language, Location, TempUnit, WindUnit } from '../types';
import { DASHBOARD_CARDS, DEFAULT_PREFERENCES, type Preferences } from '../utils/preferences';
import { getCountryFlag } from '../utils/formatters';

const copy = {
  pl: {heading:'Ustawienia aplikacji',subtitle:'Dostosuj Atmosphere do siebie; zapisujemy ustawienia tylko na tym urządzeniu.',appearance:'Wygląd i jednostki',theme:'Motyw',system:'Systemowy',light:'Jasny',dark:'Ciemny',language:'Język',temperature:'Temperatura',wind:'Prędkość wiatru',
    main:'Ekran prognozy',mainText:'Wybierz karty na ekranie głównym. Karty możesz w każdej chwili przywrócić; szczegółowe dane są w zakładce Analiza.',
    hourly:'Prognoza godzinowa',daily:'Prognoza 7 dni',observations:'Obserwacje stacji',comparison:'Porównanie modeli',advanced:'Dodatkowe parametry',
    favorites:'Ulubione lokalizacje',favoriteText:'Zmień kolejność lokalizacji i wybierz, którą otwierać po uruchomieniu.',startup:'Lokalizacja startowa',last:'Ostatnio użyta lokalizacja',reset:'Przywróć ustawienia ekranu',up:'Przesuń wyżej',down:'Przesuń niżej',remove:'Usuń z ulubionych',none:'Nie dodano ulubionych lokalizacji. Użyj gwiazdki przy prognozie.'},
  en: {heading:'App settings',subtitle:'Make Atmosphere yours; preferences are stored only on this device.',appearance:'Appearance and units',theme:'Theme',system:'System',light:'Light',dark:'Dark',language:'Language',temperature:'Temperature',wind:'Wind speed',
    main:'Forecast dashboard',mainText:'Pick cards for the home view. Restore cards at any time; detailed data is in Analysis.',
    hourly:'Hourly forecast',daily:'7-day forecast',observations:'Station observations',comparison:'Model comparison',advanced:'Additional parameters',
    favorites:'Favorite locations',favoriteText:'Reorder your favorites and choose a location to open on startup.',startup:'Startup location',last:'Last used location',reset:'Reset dashboard preferences',up:'Move up',down:'Move down',remove:'Remove from favorites',none:'No favorites yet. Use the star on the forecast.'},
};

type Props = {
  preferences:Preferences; onChange:(preferences:Preferences)=>void;
  lang:Language; onLang:(lang:Language)=>void;
  tempUnit:TempUnit; onTemp:(unit:TempUnit)=>void;
  windUnit:WindUnit; onWind:(unit:WindUnit)=>void;
  favorites:Location[]; onReorder:(locations:Location[])=>void; onRemove:(loc:Location)=>void;
};

const selectClass='min-h-11 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-3 text-sm';
const buttonClass='min-h-11 min-w-11 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center disabled:opacity-40';

export function PreferencesCard({preferences,onChange,lang,onLang,tempUnit,onTemp,windUnit,onWind,favorites,onReorder,onRemove}:Props) {
  const t=copy[lang]; const set=(change:Partial<Preferences>)=>onChange({...preferences,...change});
  const move=(index:number,delta:number)=>{
    const dest=index+delta;if(dest<0||dest>=favorites.length)return;
    const result=[...favorites];[result[index],result[dest]]=[result[dest],result[index]];onReorder(result);
  };
  return <section className="min-w-0 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-4 sm:p-8 space-y-6">
    <header>
      <h2 className="flex items-center gap-2 text-xl font-bold"><Settings2 className="w-5 h-5 text-blue-600" />{t.heading}</h2>
      <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{t.subtitle}</p>
    </header>
    <div className="space-y-3">
      <h3 className="font-bold">{t.appearance}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-sm font-medium space-y-1 block">{t.theme}<select aria-label={t.theme} className={selectClass} value={preferences.theme} onChange={event=>set({theme:event.target.value as Preferences['theme']})}>
          <option value="system">{t.system}</option><option value="light">{t.light}</option><option value="dark">{t.dark}</option>
        </select></label>
        <label className="text-sm font-medium space-y-1 block">{t.language}<select className={selectClass} value={lang} onChange={event=>onLang(event.target.value==='pl'?'pl':'en')}><option value="pl">Polski</option><option value="en">English</option></select></label>
        <label className="text-sm font-medium space-y-1 block">{t.temperature}<select className={selectClass} value={tempUnit} onChange={event=>onTemp(event.target.value==='F'?'F':'C')}><option value="C">°C</option><option value="F">°F</option></select></label>
        <label className="text-sm font-medium space-y-1 block">{t.wind}<select className={selectClass} value={windUnit} onChange={event=>onWind(event.target.value==='mph'?'mph':'kmh')}><option value="kmh">km/h</option><option value="mph">mph</option></select></label>
      </div>
    </div>
    <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
      <h3 className="font-bold">{t.main}</h3>
      <p className="text-sm text-slate-500 dark:text-slate-400">{t.mainText}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {DASHBOARD_CARDS.map(id=><label key={id} className="flex items-center justify-between gap-3 px-3 min-h-12 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-sm font-medium">
          <span>{t[id]}</span><input aria-label={t[id]} type="checkbox" className="w-5 h-5 accent-blue-600" checked={preferences.cards[id]} onChange={event=>set({cards:{...preferences.cards,[id]:event.target.checked}})} />
        </label>)}
      </div>
      <button type="button" onClick={()=>set({cards:{...DEFAULT_PREFERENCES.cards}})} className="text-sm font-semibold text-blue-600 dark:text-blue-400 min-h-11">{t.reset}</button>
    </div>
    <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
      <h3 className="font-bold flex items-center gap-2"><Star className="w-4 h-4 text-amber-500" />{t.favorites}</h3>
      <p className="text-sm text-slate-500 dark:text-slate-400">{t.favoriteText}</p>
      <label className="block text-sm font-medium space-y-1">{t.startup}<select className={selectClass} value={preferences.startupFavorite ?? ''} onChange={event=>set({startupFavorite:event.target.value||null})}>
        <option value="">{t.last}</option>{favorites.map(loc=><option key={loc.id} value={String(loc.id)}>{loc.name}</option>)}
      </select></label>
      {favorites.length===0 ? <p className="text-sm text-slate-500 dark:text-slate-400">{t.none}</p> : favorites.map((loc,index)=><div key={loc.id} className="flex flex-wrap items-center justify-between gap-2 py-2 px-2 rounded-xl bg-slate-50 dark:bg-slate-800/40">
        <span className="flex-1 min-w-0 break-words text-sm font-semibold">{getCountryFlag(loc.countryCode)} {loc.name}</span>
        <div className="flex items-center gap-1">
          <button type="button" aria-label={t.up+' '+loc.name} disabled={index===0} onClick={()=>move(index,-1)} className={buttonClass}><ArrowUp className="w-4 h-4" /></button>
          <button type="button" aria-label={t.down+' '+loc.name} disabled={index===favorites.length-1} onClick={()=>move(index,1)} className={buttonClass}><ArrowDown className="w-4 h-4" /></button>
          <button type="button" aria-label={t.remove+' '+loc.name} onClick={()=>onRemove(loc)} className={buttonClass+' text-rose-600 dark:text-rose-400'}><Trash2 className="w-4 h-4" /></button>
        </div>
      </div>)}
    </div>
  </section>;
}
