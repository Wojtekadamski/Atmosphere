export type ThemePreference = 'system' | 'light' | 'dark';
export const DASHBOARD_CARDS = ['hourly', 'daily', 'observations', 'comparison', 'advanced'] as const;
export type DashboardCard = typeof DASHBOARD_CARDS[number];
export type Preferences = { theme: ThemePreference; cards: Record<DashboardCard, boolean>; startupFavorite: string | null };

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'system',
  cards: { hourly: true, daily: true, observations: false, comparison: false, advanced: false },
  startupFavorite: null,
};
export const PREFERENCES_KEY = 'atmosphere_preferences_v1';

export function normalizePreferences(raw: unknown): Preferences {
  const b = typeof raw === 'object' && raw !== null ? raw as Partial<Preferences> : {};
  const cards = { ...DEFAULT_PREFERENCES.cards };
  for (const id of DASHBOARD_CARDS) {
    if (typeof b.cards?.[id] === 'boolean') cards[id] = b.cards[id];
  }
  return {
    theme: b.theme === 'light' || b.theme === 'dark' ? b.theme : 'system',
    cards,
    startupFavorite: typeof b.startupFavorite === 'string' && b.startupFavorite.length < 200 ? b.startupFavorite : null,
  };
}

export function readPreferences(): Preferences {
  try {
    return normalizePreferences(JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? 'null'));
  } catch {
    return normalizePreferences(null);
  }
}
