import { useEffect, useState } from 'react';
import { Download, Share2, X } from 'lucide-react';
import type { Language } from '../types';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'}>;
}
const installed = () => window.matchMedia('(display-mode: standalone)').matches ||
  Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
const appleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Only a small entry point; no intrusive automatic install modal.
export function InstallApp({lang}: {lang: Language}) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [isInstalled, setInstalled] = useState(installed);
  const ios = appleMobile();
  useEffect(() => {
    const onPrompt = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPrompt); };
    const onInstalled = () => { setInstalled(true); setPrompt(null); setExpanded(false); };
    const mode = window.matchMedia('(display-mode: standalone)');
    const onMode = () => setInstalled(installed());
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    mode.addEventListener('change', onMode);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      mode.removeEventListener('change', onMode);
    };
  }, []);
  if (isInstalled || navigator.userAgent.includes('AtmosphereAndroid')) return null;
  const pl = lang === 'pl';
  const label = pl ? 'Zainstaluj aplikację' : 'Install app';
  const click = async () => {
    if (!prompt) { setExpanded(value => !value); return; }
    try {
      await prompt.prompt();
      if ((await prompt.userChoice).outcome === 'accepted') setInstalled(true);
    } catch { setExpanded(true); } finally { setPrompt(null); }
  };
  return <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-1 text-slate-700 dark:text-slate-200">
    <button className="flex items-center gap-2 min-h-11 w-full text-sm font-semibold text-blue-700 dark:text-blue-300" onClick={click} aria-expanded={expanded}>
      <Download className="w-4 h-4 shrink-0" /> {label}
    </button>
    {expanded && <div className="flex items-start gap-3 pb-3 text-sm leading-relaxed">
      <Share2 className="w-5 h-5 mt-1 shrink-0 text-blue-600" />
      <p className="flex-1">{ios
        ? (pl ? 'Otwórz tę stronę w Safari. Wybierz Udostępnij, Dodaj do ekranu początkowego i, jeśli dostępne, Otwórz jako aplikację internetową. Następnie wybierz Dodaj.' : 'Open this page in Safari. Choose Share, Add to Home Screen, and if available Open as Web App. Then tap Add.')
        : (pl ? 'Otwórz menu przeglądarki i wybierz Zainstaluj aplikację lub Dodaj do ekranu głównego.' : 'Open your browser menu and select Install app or Add to Home screen.')}</p>
      <button onClick={()=>setExpanded(false)} aria-label={pl?'Zamknij':'Close'} className="min-w-11 min-h-11 flex items-center justify-center"><X className="w-4 h-4" /></button>
    </div>}
  </section>;
}
