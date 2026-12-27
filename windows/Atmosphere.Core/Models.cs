using System.Globalization;
using System.Text.Json;

namespace Atmosphere.Core;

public enum TemperatureUnit { Celsius, Fahrenheit }
public enum WindUnit { Kmh, Mph }

public sealed record City(string Name, string Region, string Country, double Latitude, double Longitude)
{
    public bool IsValid => !string.IsNullOrWhiteSpace(Name) && Name.Length <= 100 &&
        double.IsFinite(Latitude) && Math.Abs(Latitude) <= 90 &&
        double.IsFinite(Longitude) && Math.Abs(Longitude) <= 180;

    public string Lat => Coordinate(Latitude);
    public string Lon => Coordinate(Longitude);
    public string Key => Lat + ":" + Lon;
    public string Label => string.Join(" · ", new[] { Name, string.Join(", ",
        new[] { Region, Country }.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct()) }
        .Where(s => !string.IsNullOrWhiteSpace(s)));
    private static string Coordinate(double x) =>
        (Math.Abs(x) < 0.00005 ? 0 : x).ToString("F4", CultureInfo.InvariantCulture);
}

public sealed record ForecastHour(DateTimeOffset Time, double? Temperature, int? WeatherCode,
    double? RainProbability, double? WindSpeed);

public sealed record ForecastSnapshot(DateTimeOffset ValidAt, DateTimeOffset FetchedAt, string TimeZone,
    double? Temperature, int? WeatherCode, double? RainProbability, double? WindSpeed,
    IReadOnlyList<ForecastHour> NextHours)
{
    public bool IsStale(DateTimeOffset now) => now < ValidAt || now >= ValidAt.AddHours(1) ||
        now < FetchedAt.AddMinutes(-5) || now - FetchedAt > TimeSpan.FromHours(2);

    public IReadOnlyList<ForecastHour> FutureHours(DateTimeOffset now) =>
        NextHours.Where(hour => hour.Time > now).Take(6).ToArray();
}

public sealed record AppSettings(City? City = null,
    TemperatureUnit TemperatureUnit = TemperatureUnit.Celsius,
    WindUnit WindUnit = WindUnit.Kmh);

public static class WeatherRules
{
    public static readonly TimeSpan AutomaticInterval = TimeSpan.FromMinutes(30);
    public static readonly TimeSpan ManualInterval = TimeSpan.FromMinutes(5);

    public static bool IsDue(DateTimeOffset? attemptedAt, DateTimeOffset now, bool manual) =>
        attemptedAt is null || attemptedAt.Value > now ||
        now - attemptedAt.Value >= (manual ? ManualInterval : AutomaticInterval);
}

public static class ForecastParser
{
    private static string Text(JsonElement obj, string key, int maxLength = 100)
    {
        if (obj.ValueKind != JsonValueKind.Object || !obj.TryGetProperty(key, out var value) ||
            value.ValueKind != JsonValueKind.String) return "";
        return Clean(value.GetString(), maxLength);
    }

    public static string Clean(string? input, int maxLength = 100)
    {
        var clean = new string((input ?? "").Where(c => !char.IsControl(c)).ToArray()).Trim();
        return clean.Length > maxLength ? clean[..maxLength] : clean;
    }

    private static double? Number(JsonElement obj, string key, double min, double max)
    {
        return obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(key, out var value) &&
            value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var number) &&
            double.IsFinite(number) && number >= min && number <= max ? number : null;
    }

    private static int? Code(JsonElement obj)
    {
        var n = Number(obj, "weatherCode", 0, 99);
        return n is not null && n.Value == Math.Floor(n.Value) ? (int)n.Value : null;
    }

    private static DateTimeOffset Time(JsonElement obj, string key)
    {
        var raw = Text(obj, key);
        string[] formats = ["yyyy-MM-dd'T'HH:mm:ss.FFFFFFF'Z'", "yyyy-MM-dd'T'HH:mm:ss'Z'"];
        if (!DateTimeOffset.TryParseExact(raw, formats, CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var result) ||
            result.Year < 1970 || result.Year >= 2100)
            throw new JsonException("Invalid forecast timestamp.");
        return result;
    }

    private static JsonElement RequiredObject(JsonElement parent, string key)
    {
        if (parent.ValueKind != JsonValueKind.Object || !parent.TryGetProperty(key, out var value) ||
            value.ValueKind != JsonValueKind.Object) throw new JsonException("Invalid weather response.");
        return value;
    }

    public static IReadOnlyList<City> ParseCities(string json)
    {
        using var document = JsonDocument.Parse(json);
        if (document.RootElement.ValueKind != JsonValueKind.Object ||
            !document.RootElement.TryGetProperty("results", out var rows) ||
            rows.ValueKind != JsonValueKind.Array) throw new JsonException("Invalid city search response.");
        var cities = new List<City>(10);
        foreach (var row in rows.EnumerateArray().Take(10))
        {
            var lat = Number(row, "latitude", -90, 90);
            var lon = Number(row, "longitude", -180, 180);
            if (lat is null || lon is null) continue;
            var city = new City(Text(row, "name"), Text(row, "region"), Text(row, "country"), lat.Value, lon.Value);
            if (city.IsValid) cities.Add(city);
        }
        return cities;
    }

    public static ForecastSnapshot ParseForecast(string json)
    {
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        var current = RequiredObject(root, "current");
        var location = RequiredObject(root, "location");
        var timezone = Text(location, "timezone");
        if (string.IsNullOrWhiteSpace(timezone)) throw new JsonException("Missing forecast timezone.");
        var validAt = Time(current, "time");
        var fetchedAt = Time(root, "fetchedAt");
        var temp = Number(current, "temp", -100, 100);
        var wind = Number(current, "windSpeed", 0, 500);
        var rain = Number(current, "rainProb", 0, 100);
        var code = Code(current);
        if (temp is null && wind is null && rain is null && WeatherText.Condition(code, false) == "Unavailable")
            throw new JsonException("No valid forecast fields.");

        // Actual returned timestamps only, not interpolated or invented. Older server responses
        // may omit nextHours: the user then sees a clear unavailable state for that part.
        var next = new SortedDictionary<DateTimeOffset, ForecastHour>();
        if (root.TryGetProperty("nextHours", out var hours) && hours.ValueKind == JsonValueKind.Array)
        {
            foreach (var row in hours.EnumerateArray().Take(48))
            {
                try
                {
                    if (row.ValueKind != JsonValueKind.Object) continue;
                    var time = Time(row, "time");
                    if (time <= validAt || time > validAt.AddHours(24)) continue;
                    next.TryAdd(time, new ForecastHour(time, Number(row, "averageTemp", -100, 100),
                        Code(row), Number(row, "averageRainProb", 0, 100), Number(row, "averageWindSpeed", 0, 500)));
                }
                catch (JsonException) { }
            }
        }
        return new ForecastSnapshot(validAt, fetchedAt, timezone, temp, code, rain, wind,
            next.Values.Take(6).ToArray());
    }

    public static string SerializeForecast(ForecastSnapshot snapshot)
    {
        string Iso(DateTimeOffset value) => value.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);
        return JsonSerializer.Serialize(new
        {
            location = new { timezone = snapshot.TimeZone },
            fetchedAt = Iso(snapshot.FetchedAt),
            current = new
            {
                time = Iso(snapshot.ValidAt), temp = snapshot.Temperature, weatherCode = snapshot.WeatherCode,
                rainProb = snapshot.RainProbability, windSpeed = snapshot.WindSpeed
            },
            nextHours = snapshot.NextHours.Select(hour => new
            {
                time = Iso(hour.Time), averageTemp = hour.Temperature, weatherCode = hour.WeatherCode,
                averageRainProb = hour.RainProbability, averageWindSpeed = hour.WindSpeed
            })
        });
    }
}
