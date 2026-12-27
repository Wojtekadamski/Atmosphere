using System.Globalization;

namespace Atmosphere.Core;

public static class WeatherText
{
    private static string T(bool pl, string polish, string english) => pl ? polish : english;

    public static string Condition(int? code, bool pl) => code switch
    {
        0 => T(pl, "Bezchmurnie", "Clear"),
        1 => T(pl, "Przeważnie pogodnie", "Mainly clear"),
        2 => T(pl, "Częściowe zachmurzenie", "Partly cloudy"),
        3 => T(pl, "Pochmurno", "Overcast"),
        45 or 48 => T(pl, "Mgła", "Fog"),
        51 or 53 or 55 => T(pl, "Mżawka", "Drizzle"),
        56 or 57 => T(pl, "Marznąca mżawka", "Freezing drizzle"),
        61 or 63 or 65 => T(pl, "Deszcz", "Rain"),
        66 or 67 => T(pl, "Marznący deszcz", "Freezing rain"),
        71 or 73 or 75 => T(pl, "Śnieg", "Snow"),
        77 => T(pl, "Śnieg ziarnisty", "Snow grains"),
        80 or 81 or 82 => T(pl, "Przelotny deszcz", "Showers"),
        85 or 86 => T(pl, "Przelotny śnieg", "Snow showers"),
        95 => T(pl, "Burza", "Thunderstorm"),
        96 or 99 => T(pl, "Burza z gradem", "Thunderstorm with hail"),
        _ => T(pl, "Niedostępne", "Unavailable")
    };

    private static double? InTempUnit(double? celsius, TemperatureUnit unit) =>
        celsius is double n && double.IsFinite(n) ? unit == TemperatureUnit.Fahrenheit ? n * 9 / 5 + 32 : n : null;

    private static string Rounded(double value, CultureInfo culture) =>
        Math.Round(value, MidpointRounding.AwayFromZero).ToString("F0", culture);

    public static string Temperature(double? celsius, TemperatureUnit unit, CultureInfo culture)
    {
        var n = InTempUnit(celsius, unit);
        return n is null ? "—" : Math.Round(n.Value, 1, MidpointRounding.AwayFromZero).ToString("0.#",culture) + (unit == TemperatureUnit.Fahrenheit ? "°F" : "°C");
    }

    public static string TrayTemperature(double? celsius, TemperatureUnit unit)
    {
        var n = InTempUnit(celsius, unit);
        return n is null ? "—" : Rounded(n.Value, CultureInfo.InvariantCulture) + "°";
    }

    public static string Rain(double? rain, CultureInfo culture) =>
        rain is double n && double.IsFinite(n) ? Rounded(n, culture) + "%" : "—";

    public static string Wind(double? kmh, WindUnit unit, CultureInfo culture)
    {
        if (kmh is not double n || !double.IsFinite(n)) return "—";
        return unit == WindUnit.Mph ? Rounded(n * 0.621371, culture) + " mph" : Rounded(n, culture) + " km/h";
    }

    public static (TimeZoneInfo Zone, string Name) ResolveTimeZone(string zone)
    {
        try { return (TimeZoneInfo.FindSystemTimeZoneById(zone), zone); }
        catch (Exception ex) when (ex is TimeZoneNotFoundException or InvalidTimeZoneException or ArgumentException)
        {
            if (TimeZoneInfo.TryConvertIanaIdToWindowsId(zone, out var windowsId))
            {
                try { return (TimeZoneInfo.FindSystemTimeZoneById(windowsId), zone); }
                catch (Exception error) when (error is TimeZoneNotFoundException or InvalidTimeZoneException) { }
            }
            return (TimeZoneInfo.Utc, "UTC");
        }
    }

    public static string LocalTime(DateTimeOffset time, string zone, CultureInfo culture, bool date = false)
    {
        var (tz, _) = ResolveTimeZone(zone);
        return TimeZoneInfo.ConvertTime(time, tz).ToString(date ? "dd.MM HH:mm" : "HH:mm", culture);
    }

    public static string Tooltip(City? city, ForecastSnapshot? snapshot, TemperatureUnit units,
        DateTimeOffset now, bool failed, bool pl, CultureInfo culture)
    {
        if (city is null) return T(pl, "Atmosphere • Wybierz miasto", "Atmosphere • Choose a city");
        var location = ForecastParser.Clean(city.Name, 28);
        if (snapshot is null) return location + T(pl, " • Brak prognozy", " • No forecast");
        // Preserve the timestamp and stale/failure label even for long city names.
        var stale = snapshot.IsStale(now);
        var status = stale ? T(pl, " • NIEAKT.", " • STALE") :
            failed ? T(pl, " • Zapisane", " • Cached") : "";
        var time = LocalTime(snapshot.ValidAt, snapshot.TimeZone, culture, stale);
        var zone = ResolveTimeZone(snapshot.TimeZone).Name == "UTC" ? " UTC" : "";
        return location + " " + Temperature(snapshot.Temperature, units, culture) +
            T(pl, " • Prog. ", " • Fcst. ") + time + zone + status;
    }
}
