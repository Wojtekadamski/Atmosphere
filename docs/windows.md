# Atmosphere dla Windows

Natywny, bezpłatny program dla 64-bitowego Windows na procesorach x64 (Intel/AMD), oparty na .NET 10 LTS i WinForms. Temperatura jest widoczna w standardowym **obszarze powiadomień obok zegara**. Nie modyfikujemy paska zadań, Eksploratora ani plików systemowych; widoczność i pozycja ikony zależą od ustawień Windows.

## Uruchomienie

1. W repozytorium wejdź do **Releases → Atmosphere Windows 1.0.0**. Pobierz `Atmosphere-Windows-x64.zip` i plik `.sha256`. Wersje testowe znajdują się w **Actions → Windows Tray → Atmosphere-Windows-x64**.
2. Zweryfikuj sumę kontrolną pliku ZIP w PowerShellu:

   ```powershell
   Get-FileHash .\Atmosphere-Windows-x64.zip -Algorithm SHA256
   Get-Content .\Atmosphere-Windows-x64.zip.sha256
   ```

   Obie sumy muszą się zgadzać. Pobieraj plik tylko z zaufanego wydania tego repozytorium.

3. Rozpakuj ZIP do wybranego własnego folderu, a następnie uruchom `Atmosphere.exe`. To samodzielny program z dołączonym środowiskiem .NET, nie wymaga instalatora, Microsoft Store, konta deweloperskiego ani uprawnień administratora. Plik jest większy niż sam kod, ponieważ zawiera środowisko uruchomieniowe.
4. Wybierz miasto w oknie wyszukiwania. Jeśli ikona jest schowana, otwórz menu ukrytych ikon obok zegara i ustaw jej wyświetlanie w ustawieniach paska zadań (lub przeciągnij ikonę na widoczny obszar).
5. Kliknij temperaturę, aby otworzyć krótką prognozę. Prawy przycisk otwiera menu: odśwież, zmień miasto, jednostki °C/°F oraz km/h/mph, autostart, pełna strona i zakończenie działania. Temperatura w małej ikonie jest zaokrąglana do całych stopni; w oknie prezentowana jest z dokładnością do 0,1°.

Program jest dystrybuowany bez płatnego certyfikatu podpisu Authenticode. Windows może oznaczyć go jako niepodpisany lub nieznany. Nie wyłączaj zabezpieczeń systemowych; jeśli polityka urządzenia blokuje wykonanie programu, sprawdź źródło i sumę kontrolną albo skompiluj kod lokalnie lub skontaktuj się z administratorem.

Aplikacja jest przeznaczona przede wszystkim dla wspieranych wersji Windows 11 x64 oraz wspieranych wersji Windows 10 LTSC/Enterprise zgodnie z [wymaganiami .NET 10](https://learn.microsoft.com/pl-pl/dotnet/core/install/windows). Zwykły Windows 10 po zakończeniu wsparcia nie jest rekomendowany jako system bezpieczny. Nie testowano jeszcze ARM64 ani x86. Polski/angielski interfejs wybierany jest na podstawie języka systemu.

## Dane oraz ustawienia

- Wyświetlane wartości pochodzą z rzeczywistej prognozy na określoną godzinę. Nie są odczytem czujnika ani temperaturą zmierzoną przez komputer.
- Program korzysta tylko z publicznych HTTPS API Atmosphere: `/api/search` i `/api/weather?summary=1`. Zwięzła odpowiedź zawiera bieżącą prognozę, wiatr, prawdopodobieństwo opadu i do sześciu rzeczywiście dostępnych kolejnych godzin; braków nie uzupełniamy sztucznie.
- Pobranie automatyczne co około 30 minut, ręczne najwyżej raz na pięć minut dla miasta. Wyłączony komputer lub zamknięta aplikacja nie pobierają danych. Brak internetu zachowuje ostatnią prognozę z oznaczeniem zapisanych/nieaktualnych danych. Bursztynowa ikona oznacza nieudane odświeżenie lub nieaktualną prognozę. Kliknięcie i podpowiedź wskazują godzinę prognozy; okno podaje też czas pobrania i strefę miasta.
- Miasto wybierasz ręcznie. Bez GPS, telemetrii, konta ani osobnego dostawcy danych. Ustawienia i mała ostatnia prognoza są zapisywane lokalnie w `%LOCALAPPDATA%\Atmosphere\Tray`. Prognoza poprzedniego miasta nie pojawia się po zmianie miasta. Miasto na stronie internetowej i w aplikacji Windows nie są automatycznie synchronizowane.
- Opcja **Uruchamiaj z Windowsem** jest domyślnie wyłączona. Dopiero jej kliknięcie dodaje lub usuwa jeden wpis bieżącego użytkownika w HKCU Run, bez uprawnień administratora. Wyłącz autostart przed przeniesieniem/usunięciem pliku EXE.
- Jednocześnie działa tylko jedna instancja. Przy kolejnych uruchomieniach pojawia się informacja o już działającej ikonie.

Usunięcie: wyłącz opcjonalny autostart w menu, wybierz Zakończ, usuń folder z EXE. Jeżeli chcesz również wyczyścić miasto/ustawienia, możesz usunąć folder `%LOCALAPPDATA%\Atmosphere\Tray`.

## Kompilacja i wydania

Użyj oficjalnego [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10.0), najlepiej tej samej wersji co workflow CI (aktualnie 10.0.405).

```powershell
dotnet run --project windows/Atmosphere.Core.Tests/Atmosphere.Core.Tests.csproj -c Release
dotnet publish windows/Atmosphere.Tray/Atmosphere.Tray.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -o .\artifacts\windows
```

Na Windows można uruchomić test obiektów interfejsu i ikon bez połączenia z internetem:

```powershell
$p = Start-Process .\artifacts\windows\Atmosphere.exe -ArgumentList '--smoke-test' -Wait -PassThru
$p.ExitCode
```

Istniejący własny test konsolowy nie wymaga dodatkowych bibliotek testowych. Workflow **Windows Tray** uruchamia testy, kompiluje samodzielny EXE, testuje ikony i okno na runnerze Windows, tworzy ZIP i sumę SHA-256. Wydanie testowe jest artefaktem Actions. Aby opublikować nowe trwałe wydanie, uruchom ręcznie workflow na `main` z opcją `publish_release`. Tag `windows-v<Version>` (np. `windows-v1.0.0`) jest niezależny od wydań Androida; istniejący tag/wydanie nie jest nadpisywane. Przed kolejną wersją podnieś `Version` w `windows/Atmosphere.Tray/Atmosphere.Tray.csproj`.

Nowe wersje samej aplikacji Windows pobiera się manualnie; należy najpierw zakończyć poprzedni proces, a potem zastąpić plik EXE. Ustawienia pozostaną lokalne. Funkcje i prognozy po stronie API są aktualizowane niezależnie.

Weryfikacja: automatyczne testy modelu pogody, pamięci i pełnego okna bez interakcji sprawdzają logikę, ale właściwy wygląd ikony obok zegara, pozycję okna oraz zachowanie na konkretnej konfiguracji Windows trzeba potwierdzić na fizycznym komputerze.

Technicznie: [WinForms NotifyIcon](https://learn.microsoft.com/pl-pl/dotnet/api/system.windows.forms.notifyicon?view=windowsdesktop-10.0), [.NET single-file deployment](https://learn.microsoft.com/pl-pl/dotnet/core/deploying/single-file/overview).
