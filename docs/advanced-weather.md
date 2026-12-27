# Szczegóły prognozy

Sekcja „Szczegóły prognozy” zawiera punkt rosy na wysokości 2 m (°C), ciśnienie zredukowane do średniego poziomu morza (MSL, hPa; nie ciśnienie na wysokości stacji), indeks UV, widoczność (m, prezentowana również w km) oraz porywy wiatru na wysokości 10 m (km/h).

Są to wyłącznie godzinowe prognozy wskazanych modeli z [Open-Meteo Forecast API](https://open-meteo.com/en/docs), a nie odczyty czujników. Indeks UV dotyczy średniej z poprzedniej godziny, a poryw — maksimum z poprzedniej godziny. Nie każdy model udostępnia każdą zmienną. Przykładowo w teście dla Wrocławia indeks UV był dostępny tylko dla GFS, a widoczność tylko dla GFS i UKMO. Aplikacja pokazuje faktycznych dostawców każdej wartości; pojedynczy model nie oznacza niezależnego potwierdzenia.

Nowe pola są addytywne: `provider.advanced` zawiera surowe wartości konkretnego modelu (lub null); `hourly[].advanced` i `current.advanced` zawierają średnią, minimum, maksimum, liczbę i identyfikatory dostępnych modeli dla każdej zmiennej. Brak lub nierealistyczna wartość pozostaje null; 0 jest dopuszczalne np. dla UV, porywów i widoczności. Zmienne nie są uzupełniane z `best_match`. W widoku następnych 24 godzin maksimum UV i porywów oraz minimum widoczności są obliczane ze średnich modeli w dostępnych godzinach, wraz z liczbą faktycznie dostępnych godzin.

Nowe zmienne są dodane do istniejącego pojedynczego zapytania o siedem modeli globalnych; model Nordic ma jak dotychczas osobne, ograniczone do regionu i horyzontu trzech dni zapytanie. Brak nowych usług, kluczy i kont. Większa liczba zmiennych i modeli może zwiększyć koszt przeliczany przez Open-Meteo w ramach limitów API, choć liczba żądań HTTP pozostaje taka sama (cache 5 min).
