import { CloudSun, Map, Bell, ChartNoAxesCombined, Settings2 } from 'lucide-react';
import type { Language } from '../types';

export type AppView = 'forecast' | 'map' | 'alerts' | 'analysis' | 'settings';

export function AppNavigation({view,onChange,lang}: {view:AppView;onChange:(view:AppView)=>void;lang:Language}) {
  const pl=lang==='pl';
  const tabs = [
    {id:'forecast' as const, label:pl?'Prognoza':'Forecast',icon:CloudSun},
    {id:'map' as const,label:pl?'Mapa':'Map',icon:Map},
    {id:'alerts' as const,label:pl?'Alerty':'Alerts',icon:Bell},
    {id:'analysis' as const,label:pl?'Analiza':'Analysis',icon:ChartNoAxesCombined},
    {id:'settings' as const,label:pl?'Ustaw.':'Settings',name:pl?'Ustawienia':'Settings',icon:Settings2},
  ];
  return <nav aria-label={pl?'Widoki aplikacji':'App views'} className="max-md:sticky max-md:top-[env(safe-area-inset-top)] z-30 grid grid-cols-5 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
    {tabs.map(({id,label,name,icon:Icon})=><button
      key={id} type="button" aria-label={name ?? label} aria-current={view===id?'page':undefined}
      onClick={()=>onChange(id)}
      className={`min-w-0 flex flex-col sm:flex-row gap-1 sm:gap-2 justify-center items-center min-h-12 px-1 py-2 rounded-xl text-[10px] sm:text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-blue-500 ${view===id?'bg-blue-600 text-white shadow-sm':'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'}`}>
      <Icon aria-hidden="true" className="w-5 h-5 shrink-0" /><span className="leading-tight">{label}</span>
    </button>)}
  </nav>;
}
