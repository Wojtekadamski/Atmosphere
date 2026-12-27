# Widżet Atmosphere na Androida

Od wersji aplikacji **1.2.0** można umieścić natywny widżet pogodowy na ekranie głównym. Działa na Androidzie 8.0+ i nie wymaga konta Google Play ani płatnej usługi.

1. Zainstaluj podpisaną wersję Atmosphere 1.2.0 lub nowszą (na dotychczasową stabilną aplikację, bez usuwania danych, jeżeli podpis pozostaje ten sam).
2. Przytrzymaj wolne miejsce na ekranie głównym → **Widżety** → **Atmosphere – pogoda** i przeciągnij widżet na ekran.
3. Wyszukaj i wybierz miasto. Każdy widżet może mieć własne miasto, niezależne od miasta otwartego w aplikacji. Możliwe jest do ośmiu różnych miast. Rozmiar widżetu można zmieniać w ramach limitów launchera.
4. Dotknij karty, aby otworzyć aplikację. Pinezka zmienia miasto, a strzałka odświeżania zleca pobranie danych.

Widżet pokazuje prognozę na określoną godzinę: temperaturę w °C, opis warunków, wiatr w km/h i prawdopodobieństwo opadu. Czas prognozy i czas pobrania są podane w strefie czasowej wybranego miasta. Są to prognozy modeli, nie dane z czujnika.

Android zleca odświeżenie około raz na godzinę. System może opóźniać odświeżenie, np. przy oszczędzaniu energii lub braku internetu. Ręczne odświeżanie jest ograniczone do jednego żądania na pięć minut dla danego miasta; widżety tego samego miasta współdzielą lokalną pamięć i pobranie. Widżet zachowuje ostatnią prognozę przy błędzie i przy następnym renderowaniu jawnie oznacza ją jako nieaktualną, jeśli jej godzina minęła (nawet jeśli system opóźnił aktualizację, widoczny jest czas prognozy i pobrania). Bez zapisanej prognozy pokazuje stan oczekiwania lub niedostępności, nie zmyślone wartości.

Widżet korzysta tylko z istniejących endpointów HTTPS `/api/search` i `/api/weather?summary=1` Atmosphere (mała odpowiedź; kompatybilna z pełną odpowiedzią). Nie pobiera ostrzeżeń ani niezależnych obserwacji/MET Norway i nie używa lokalizacji w tle. Dane to lokalnie zapisane miasto i ostatnia mała prognoza, usuwane po usunięciu ostatniego widżetu danego miasta.
