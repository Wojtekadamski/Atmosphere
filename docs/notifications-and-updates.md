# Roadmap: aktualizacje natywne i powiadomienia pogodowe

Stan sprawdzony 31 grudnia 2026 r. To plan wdrożenia, a nie deklaracja, że
funkcje są już dostępne w wydaniach.

## Aktualizacje

### Android — następne wydanie

Wersja 1.3.0 wykrywa stabilne wydanie Androida z GitHub Releases (przy
uruchomieniu, najwyżej raz dziennie, i na żądanie) i otwiera pobranie APK
w przeglądarce. Docelowo:

- „Aktualizacje” pokazują wersję zainstalowaną i dostępną oraz notatki wydania.
- Pobranie w aplikacji: postęp bajtowy, anulowanie, ponowna próba i prywatny
  plik tymczasowy. Wyłącznie poprawne HTTPS i dozwolone przekierowania GitHub
  Releases; limity rozmiaru/czasu, kontrola SHA-256 i długości, bez częściowego
  APK jako gotowego do instalacji.
- Przed instalacją: zgodność identyfikatora pakietu, versionCode oraz podpisu
  APK z zainstalowaną aplikacją. Zachować obecny release key; osobny debug
  nie może nadpisywać wydania. Pamięć prywatna, wąski nieeksportowany
  read-only ContentProvider z jednorazową zgodą URI.
- Android poprosi o zgodę instalacji z tego źródła, jeśli jest wymagana,
  i o systemowe potwierdzenie instalacji. Bez wymuszania instalacji,
  bez autoryzowania obcych źródeł. Ręczne pobranie pozostaje awaryjne.
- Testy: błędna wersja, podpis, pakiet, hash/rozmiar, przerwane pobranie,
  przekierowanie, dostawca ograniczony do APK, odmowa instalacji i rzeczywista
  aktualizacja wcześniejszego podpisanego wydania bez utraty ustawień.

Główne miejsca: `android/app/src/main/java/pl/atmosphere/mobile/ReleaseUpdates.java`,
`MainActivity.java`, manifest, zasoby PL/EN oraz JVM i test instalacji na urządzeniu.
Nie zmieniać istniejącego mechanizmu podpisywania w GitHub Actions.

### Windows — etap dwuczęściowy

Wersja 1.0.0 to przenośny, obecnie niepodpisany plik EXE w ZIP z sumą SHA-256;
aktualizacja wymaga ręcznego zastąpienia. Najpierw automatyczne wykrywanie
stabilnego tagu `windows-vX.Y.Z` (nie Android, prerelease ani draft), powiadomienie
z menu przy zegarze, pobranie i zweryfikowanie rozmiaru/haszu, bezpieczne
rozpakowanie wyłącznie oczekiwanego EXE oraz pokazanie folderu użytkownikowi.
Nie uruchamiać pobranego EXE automatycznie tylko dlatego, że hash z tego samego
repozytorium jest zgodny.

Kolejny krok: niezależna weryfikacja autora, poprzez Authenticode lub podpis
manifestu aktualizacji kluczem publicznym wbudowanym w aplikację. Dopiero
wtedy bezpieczne „Aktualizuj i uruchom ponownie”: jawna zgoda użytkownika,
staging, zamknięcie procesu, atomowa podmiana EXE, kopia starej wersji i rollback
przy błędzie; bez uprawnień administratora. Zachować katalog ustawień
i wpis autostartu. Nie tworzyć nowego klucza ani usługi płatnej bez decyzji
właściciela projektu.

Miejsca: `windows/Atmosphere.Core/ReleaseUpdates.cs` (nowy), `Atmosphere.Tray/TrayContext.cs`,
`Atmosphere.Core.Tests/Program.cs`, `docs/windows.md`, workflow Windows.
Testy: rozdzielenie kanałów, wersje, niepełny ZIP, ZIP traversal, złe sumy,
błąd sieci, brak miejsca, blokada pliku, zachowanie danych i rollback.
Przygotować wydanie tylko po zielonym CI. [Dokumentacja weryfikacji podpisu Windows](https://learn.microsoft.com/en-us/windows/win32/api/wintrust/nf-wintrust-winverifytrust).

## Powiadomienia

Aktualnie zakładka Alerty pozwala ustawiać progi opadów (prawdopodobieństwo i
mm/h), przymrozku (°C) i średniego wiatru (km/h) dla ulubionego miasta.
Nie jest to mechanizm powiadamiania w tle. Proponowane ustawienia:

| Reguła | Przykładowy próg (edytowalny) |
| --- | --- |
| Opad | ≥70% lub ≥5 mm/h |
| Niska temperatura | ≤0°C |
| Upał | ≥30°C |
| Silny wiatr / porywy | ≥50 / ≥70 km/h |

Osobno: lokalizacja, włączenie każdej reguły, 1/3/6/12/24 h wyprzedzenia,
godziny ciszy (także przez północ), częstotliwość ponownego alertu. Prognozowane
wartości pobierane z rzeczywistych modeli, nie gwarancja wystąpienia zjawiska.
Jednostki progów trzymane w SI, konwersja tylko w interfejsie. Zawsze pokazać
czas prognozy i ostatniego sprawdzenia. Oddzielić alerty osobiste od oficjalnych
ostrzeżeń IMGW.

### Etap 1 — Android i Windows bez kont użytkowników

- Dodać do `lib/weather.ts` kompaktowy wariant `summary=2` z obecną pogodą,
  6-godzinnym widokiem widżetu i do 72 godzin rzeczywistych prognoz: czas UTC,
  temperaturą, opadem (%, mm w poprzedniej godzinie), wiatrem, porywami i
  liczbą modeli dla każdej metryki. Stare `summary=1` kompatybilne. Ten sam
  upstream/cache; reguły i lokalizacje nie są zapisywane po stronie serwera.
- Wspólny model reguł i zestaw wektorów testowych TS/Java/C#. Brak/null,
  nieprawidłowy czas, zero modeli i nieświeża prognoza nie wyzwalają alertu
  ani fałszywego „wszystko dobrze”. Usunąć powtórki tej samej nakładającej się
  serii czasowej w lokalnym rejestrze epizodów, uwzględniając ponowne
  uruchomienie, istotną zmianę nasilenia i zakończenie epizodu. Przy ciszy
  ponownie ocenić prognozę po zakończeniu ciszy, jeśli zdarzenie nadal aktualne.
- Android: panel „Powiadomienia” z wyborem maksymalnie trzech zapisanych
  lokalizacji i włączaniem kanałów; bez śledzenia GPS w tle. Osobny trwały
  JobScheduler (np. 30–60 min, sieć, ograniczenia baterii), kanały powiadomień,
  Android 13+ prośba POST_NOTIFICATIONS po decyzji użytkownika. Test
  powiadomienia, ręczne sprawdzenie i status. Okres jest orientacyjny,
  Doze/optymalizacja baterii/force-stop może opóźniać lub zatrzymywać pracę.
  [JobScheduler](https://developer.android.com/reference/android/app/job/JobInfo.Builder),
  [zgoda na powiadomienia](https://developer.android.com/develop/ui/views/notifications/notification-permission).
- Windows: panel z menu przy zegarze i ocena danych przy dotychczasowym
  odświeżaniu co około 30 minut (jedno pobranie, nie drugi niezależny polling).
  Powiadomienie systemowe, opcjonalny autostart, ustawienia i rejestr w
  LocalAppData. Działa tylko w uruchomionym programie; wyłączenie komputera
  i tryb skupienia mogą uniemożliwić dostarczenie.

### Etap 2 — Web/PWA, w tym iPhone

Przeglądarka nie gwarantuje regularnego działania zamkniętej PWA. Prawdziwy
Web Push po zamknięciu wymaga jawnego opt-in, subskrypcji (na iOS aplikacja
dodana na ekran początkowy), serwerowego harmonogramu, ograniczeń zapytań,
trwałego magazynu subskrypcji/reguł, VAPID, wypisania i usunięcia swoich danych.
Ustalony osobno koszt, prywatność, okres retencji oraz przewidywany ruch,
zanim zostanie wdrożony backend. Do tego czasu przejrzysty tryb alertów tylko
w otwartej aplikacji. [WebKit: Web Push na iOS i iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).

### Kryteria akceptacji

Testy API kompatybilności i braku sztucznych danych; granice progów, brak
modeli, daty UTC i DST, horyzont i poprzednia godzina opadu, cisza przez
północ, powtórne reguły i przesunięte epizody, restart, brak uprawnień,
brak sieci, dane stare, cofnięcie zgody, oszczędzanie energii, limity
providerów. W UI PL/EN: łatwe włączenie/wyłączenie, test i jasny stan
ostatniego sprawdzenia. Test fizyczny na Androidzie i Windows przed nazwaniem
systemu powiadomień gotowym.
