# Atmosphere na Androida

Aplikacja Android (Android 8.0+) zapewnia ikonę i osobne okno bez paska przeglądarki, korzysta z tego samego interfejsu oraz aktualnych danych co https://atmosphere-smoky.vercel.app. Aktualizacje interfejsu i danych ze strony docierają automatycznie, bez instalowania nowego APK; zmiany samej aplikacji Android wymagają nowego APK.

Jest to natywna powłoka WebView, nie oddzielna implementacja prognozy. Serwis pogodowy potrzebuje internetu. Przy niedostępności głównej strony pojawia się ekran z ponowieniem połączenia. GPS wymaga zgody Androida, o którą aplikacja pyta przy użyciu funkcji GPS. Ręczne wyszukiwanie działa bez uprawnienia. Aplikacja nie używa lokalizacji w tle, nie omija błędów TLS, nie ma mostu JavaScript do natywnych API; linki HTTPS do innych witryn otwiera w przeglądarce.

## Instalacja wersji testowej z GitHub Actions

1. Wejdź do **Actions → Android APK → ostatni zakończony pomyślnie workflow** w repozytorium.
2. Pobierz artefakt **Atmosphere-Beta-APK** i rozpakuj ZIP. Zawiera instalowalny `Atmosphere-Beta.apk`.
3. Prześlij APK na telefon i uruchom plik. Android może poprosić o pozwolenie instalacji nieznanych aplikacji dla użytego menedżera plików. Instaluj tylko ze swojego zaufanego repozytorium; następnie wyłącz to pozwolenie.
4. Uruchom aplikację. Wybierz miasto lub naciśnij GPS.

Wersja Beta ma inny identyfikator (`pl.atmosphere.mobile.debug`) od przyszłej stabilnej (`pl.atmosphere.mobile`). Klucz debug wygenerowany w CI może się zmieniać pomiędzy kompilacjami, dlatego kolejny testowy APK może wymagać odinstalowania poprzedniego (usuwa lokalne ustawienia). Stabilne aktualizacje wymagają własnego, stałego klucza.

## Kompilacja w Windows / Android Studio

- W Android Studio wybierz **File → Open** i katalog `android` (nie katalog główny aplikacji webowej).
- Użyj JDK 17 i Android SDK Platform 35 oraz Build Tools 35.0.0 w SDK Manager.
- Projekt używa AGP 8.11.1 i oficjalnego Gradle Wrapper 8.13 z weryfikacją SHA-256. Android Studio pobierze właściwą wersję Gradle automatycznie.
- Po synchronizacji wybierz urządzenie w Android Studio (USB lub Wireless debugging) i naciśnij Run.
- Możesz też uruchomić PowerShell w katalogu `android`: `.\gradlew.bat :app:testDebugUnitTest :app:lintDebug :app:assembleDebug` (Linux/macOS: `./gradlew`). APK jest w `android/app/build/outputs/apk/debug/app-debug.apk`.

## Wersja stabilna (bez konta Google Play)

Do bezpłatnej dystrybucji samodzielnie podpisanego APK nie potrzebujesz konta deweloperskiego. Wygeneruj **odrębny klucz Atmosphere**, nie używaj klucza UT61D. Zachowaj plik i hasła w bezpiecznym miejscu: utrata klucza oznacza brak możliwości podpisywania aktualizacji tej samej aplikacji.

Przykład w Windows PowerShell z JDK 17:

```powershell
keytool -genkeypair -v -keystore "$env:USERPROFILE\atmosphere-release.p12" -storetype PKCS12 -alias atmosphere -keyalg RSA -keysize 3072 -validity 10000
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\atmosphere-release.p12")) | Set-Clipboard
```

W GitHub **Settings → Secrets and variables → Actions → New repository secret** utwórz:

- `ATMOSPHERE_ANDROID_KEYSTORE` — Base64 pliku .p12 skopiowany do schowka.
- `ATMOSPHERE_ANDROID_PASSWORD` — hasło magazynu klucza.
- `ATMOSPHERE_ANDROID_ALIAS` — `atmosphere`.
- `ATMOSPHERE_ANDROID_KEY_PASSWORD` — dla PKCS12 zwykle to samo hasło.

Nie umieszczaj klucza ani haseł w kodzie, repozytorium lub wiadomości. Uruchom ręcznie workflow **Android APK** na `main` z zaznaczoną opcją `signed_release`. Po sukcesie pobierz artefakt **Atmosphere-Release-APK**, zawierający podpisany `Atmosphere.apk`. Jeśli chcesz jednocześnie opublikować stabilną wersję wykrywaną przez aplikację, zaznacz także `publish_release`. Workflow sprawdzi podpis i metadane APK, utworzy tag zgodny z numerem kompilacji oraz opublikuje plik `Atmosphere.apk`. Bez tej opcji będzie tylko artefakt do pobrania. Jeśli wydanie o tym tagu istnieje, komenda nie zastąpi go.

Przed każdą kolejną kompilacją stabilną zwiększ `versionCode` i zmień `versionName` w `android/app/build.gradle`. Kolejne wydanie musi być podpisane tym samym kluczem, aby Android mógł zachować dane przy aktualizacji.

## Aktualizacje aplikacji

Interfejs i funkcje pogodowe po wdrożeniu w Vercel aktualizują się niezależnie od APK (po ponownym uruchomieniu aplikacji). Zmiana samej aplikacji Android, np. uprawnień, mechanizmu aktualizacji czy ikony, wymaga nowej instalacji APK.

Stabilna wersja od 1.1.0 automatycznie sprawdza aktualizacje przy uruchomieniu, najwyżej raz na dobę. Można je również sprawdzić ręcznie przyciskiem **Sprawdź aktualizacje** na dole ekranu. W razie dostępnej aktualizacji przycisk **Pobierz APK** otwiera plik z zaufanego wydania GitHub w przeglądarce. Android sam wymaga potwierdzenia instalacji oraz zgodnego podpisu aplikacji; nic nie instaluje się w tle. Brak internetu nie przerywa automatycznego sprawdzania pogody ani nie wyświetla błędu aktualizacji. Wersja Beta nie miesza kanałów i nie proponuje instalacji wersji stabilnej, ponieważ ma oddzielny identyfikator oraz podpis.

Aby mechanizm wykrył nowe natywne wydanie, opublikuj stabilne GitHub Release (nie draft, nie prerelease) z:

- tagiem `android-v<versionName>-build<versionCode>`, np. `android-v1.1.0-build2`;
- podpisanym plikiem `Atmosphere.apk` (dokładnie ta nazwa);
- wersją i numerem kompilacji w pliku APK zgodnymi z tagiem, oraz tym samym kluczem Atmosphere co poprzednia stabilna wersja.

Aplikacja porównuje rosnący numer kompilacji (Android `versionCode`), a nie tekstową nazwę wersji, i sprawdza do 30 najnowszych wydań w publicznym repozytorium. Sam artefakt z Actions nie jest wydaniem i nie zostanie wykryty. Publikacja musi nastąpić po weryfikacji podpisanego APK; nie udostępniaj plików debug jako stabilne.
