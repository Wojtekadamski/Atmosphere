# Alerty pogodowe

W zakładce **Alerty** wybierz ulubioną lokalizację. Domyślne progi prognozy
to 70% prawdopodobieństwa opadu lub 5 mm na godzinę, temperatura powietrza
≤0°C oraz średni wiatr ≥50 km/h. Można je zmienić, wyłączyć oraz wybrać
horyzont 24, 48 albo 72 godzin. Wartości odnoszą się do rzeczywistych średnich
dostępnych modeli, nie do opadów zmierzonych, porywów wiatru ani temperatury
przy gruncie. Wskazujemy liczbę godzin z danymi i nie interpretujemy braków
jako braku opadu, wiatru lub zagrożenia. Na głównym ekranie widoczny jest
wskaźnik przekroczonych progów dla aktualnie otwartej ulubionej lokalizacji.

To **alerty w aplikacji**, nie powiadomienia push. Sprawdzane są na podstawie
aktualnie otwartej prognozy; aplikacja nie pobiera pogody w tle dla wszystkich
ulubionych miast. Własne progi są zapisane lokalnie, w jednostkach °C, km/h
oraz mm, niezależnie od ustawień wyświetlania.

Osobna sekcja korzysta z [oficjalnego API IMGW-PIB](https://danepubliczne.imgw.pl/apiinfo)
i dopasowuje kody TERYT do administracyjnego powiatu zweryfikowanego przez
[Geoportal PRG](https://ogcapi.geoportal.gov.pl/res/ims/maps/PRG/apiFeatures/collections/GranicaPowiatu?f=html).
Punkt niejednoznaczny albo awaria danych oznacza status niedostępny, a nie
„brak ostrzeżeń”. Kanał dotyczy Polski. Oficjalny tekst i stopień są zachowane,
znaczniki czasu naiwnego JSON interpretowane zgodnie z czasem polskim
(niejednoznaczny czas przy zmianie zegara jest odrzucany). Lista zawiera przyszłe
i aktualne ostrzeżenia, sprawdzane na żądanie, cache 2 min na instancję.
W razie zagrożenia śledź bezpośrednio [oficjalną mapę IMGW](https://meteo.imgw.pl/).
