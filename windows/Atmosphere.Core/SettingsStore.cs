using System.Text.Json;

namespace Atmosphere.Core;

public sealed class SettingsStore
{
    private const long MaxFileBytes = 64 * 1024;
    private readonly string _directory;
    private string SettingsPath => Path.Combine(_directory, "settings.json");
    private string CachePath => Path.Combine(_directory, "forecast.json");
    private sealed record CachedForecast(string CityKey, string ForecastJson);

    public SettingsStore(string? directory = null) =>
        _directory = directory ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Atmosphere", "Tray");

    private static string? ReadFile(string path)
    {
        if (!File.Exists(path) || new FileInfo(path).Length > MaxFileBytes) return null;
        return File.ReadAllText(path);
    }

    public AppSettings Load()
    {
        try
        {
            var text = ReadFile(SettingsPath);
            var saved = text is null ? null : JsonSerializer.Deserialize<AppSettings>(text);
            if (saved is null) return new AppSettings();
            var city = saved.City;
            if (city is not null)
            {
                city = city with { Name = ForecastParser.Clean(city.Name), Region = ForecastParser.Clean(city.Region),
                    Country = ForecastParser.Clean(city.Country) };
                if (!city.IsValid) city = null;
            }
            return new AppSettings(city,
                Enum.IsDefined(saved.TemperatureUnit) ? saved.TemperatureUnit : TemperatureUnit.Celsius,
                Enum.IsDefined(saved.WindUnit) ? saved.WindUnit : WindUnit.Kmh);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or ArgumentException)
        { return new AppSettings(); }
    }

    private bool SaveFile(string path, string content)
    {
        string? temporary = null;
        try
        {
            Directory.CreateDirectory(_directory);
            temporary = Path.Combine(_directory, Guid.NewGuid().ToString("N") + ".tmp");
            File.WriteAllText(temporary, content);
            File.Move(temporary, path, true);
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        { return false; }
        finally
        {
            if (temporary is not null)
                try { File.Delete(temporary); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        }
    }

    public bool Save(AppSettings settings) => SaveFile(SettingsPath, JsonSerializer.Serialize(settings));

    public ForecastSnapshot? LoadForecast(City? city)
    {
        if (city is null || !city.IsValid) return null;
        try
        {
            var text = ReadFile(CachePath);
            var saved = text is null ? null : JsonSerializer.Deserialize<CachedForecast>(text);
            return saved is not null && saved.CityKey == city.Key ?
                ForecastParser.ParseForecast(saved.ForecastJson) : null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or ArgumentException)
        { return null; }
    }

    public bool SaveForecast(City city, ForecastSnapshot snapshot) =>
        SaveFile(CachePath, JsonSerializer.Serialize(new CachedForecast(city.Key, ForecastParser.SerializeForecast(snapshot))));
}
