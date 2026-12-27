using Atmosphere.Core;
using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;

var hour = DateTimeOffset.Parse("2026-12-27T11:00:00Z");
var fixture = """
    {"location":{"timezone":"Europe/Warsaw"},"current":{"time":"2026-12-27T11:00:00.000Z",
    "temp":0,"weatherCode":0,"windSpeed":0,"rainProb":0},"fetchedAt":"2026-12-27T11:15:00.000Z",
    "nextHours":[{"time":"2026-12-27T13:00:00Z","averageTemp":3,"averageRainProb":30,"averageWindSpeed":12,"weatherCode":61},
    {"time":"2026-12-27T12:00:00Z","averageTemp":0,"averageRainProb":0,"averageWindSpeed":0,"weatherCode":0},
    {"time":"2026-12-27T12:00:00Z","averageTemp":99,"averageRainProb":99},
    {"time":"2026-12-27T11:00:00Z","averageTemp":42},
    {"time":"2026-12-27T14:00:00Z","averageTemp":null,"averageRainProb":"0","averageWindSpeed":-1},
    {"time":"bad","averageTemp":42}]}
    """;
int tests = 0;
void Check(bool ok, string description)
{
    if (!ok) throw new Exception("FAIL: " + description);
    tests++; Console.WriteLine("PASS: " + description);
}
void Throws(Action action, string description)
{
    try { action(); } catch (JsonException) { Check(true, description); return; }
    Check(false, description);
}
var snapshot = ForecastParser.ParseForecast(fixture);
Check(snapshot.Temperature == 0 && snapshot.RainProbability == 0 && snapshot.WindSpeed == 0, "valid zero values");
Check(snapshot.NextHours.Count == 3 && snapshot.NextHours[0].Time == hour.AddHours(1) &&
    snapshot.NextHours[0].Temperature == 0 && snapshot.NextHours[2].RainProbability is null &&
    snapshot.NextHours[2].WindSpeed is null, "future hours sorted/deduplicated; invalid and missing stay null");
Check(snapshot.FutureHours(hour.AddHours(1)).Count == 2, "past hours not represented as upcoming");
Check(ForecastParser.ParseForecast(ForecastParser.SerializeForecast(snapshot)).NextHours[2].Temperature is null,
    "cache round-trip preserves nulls and real dates");
Check(!snapshot.IsStale(hour.AddMinutes(30)) && snapshot.IsStale(hour.AddHours(1)) &&
    snapshot.IsStale(hour.AddMinutes(1)), "stale and future-clock protection");
var old = """
    {"location":{"timezone":"UTC"},"current":{"time":"2026-12-27T11:00:00Z","temp":null,"windSpeed":"0",
    "rainProb":200,"weatherCode":45},"fetchedAt":"2026-12-27T11:00:00Z"}
    """;
var partial = ForecastParser.ParseForecast(old);
Check(partial.Temperature is null && partial.WindSpeed is null && partial.RainProbability is null &&
    partial.NextHours.Count == 0, "legacy summary and partial forecast accepted without fake values");
Throws(() => ForecastParser.ParseForecast(old.Replace("45","4")), "all unavailable weather rejected");
Throws(() => ForecastParser.ParseForecast(old.Replace("2026-12-27T11:00:00Z","bad")), "invalid forecast time rejected");
var cities = ForecastParser.ParseCities("""
    {"results":[{"name":"Wrocław","region":"Dolnośląskie","country":"Polska","latitude":51.11001,"longitude":17.03001},
    {"name":"Bad coordinate","latitude":91,"longitude":17},
    {"name":"String coordinate","latitude":"51","longitude":17}]}
    """);
var city = cities.Single();
Check(city.Key == "51.1100:17.0300" && city.Label.Contains("Dolnośląskie"), "explicit validated city and cache key");
Check(WeatherApi.WeatherUri(city).Host == "atmosphere-smoky.vercel.app" &&
    WeatherApi.WeatherUri(city).Query.Contains("summary=1"), "fixed HTTPS compact summary endpoint");
Check(!WeatherRules.IsDue(hour,hour.AddMinutes(4),true) && WeatherRules.IsDue(hour,hour.AddMinutes(5),true)
    && !WeatherRules.IsDue(hour,hour.AddMinutes(29),false) && WeatherRules.IsDue(hour,hour.AddMinutes(30),false),
    "bounded manual and periodic refresh");
Check(WeatherText.Temperature(0,TemperatureUnit.Fahrenheit,CultureInfo.InvariantCulture) == "32°F" &&
    WeatherText.TrayTemperature(-12.2,TemperatureUnit.Celsius) == "-12°" &&
    WeatherText.Rain(null,CultureInfo.InvariantCulture) == "—" &&
    WeatherText.Wind(100,WindUnit.Mph,CultureInfo.InvariantCulture) == "62 mph", "units and no-data display");
Check(WeatherText.LocalTime(hour,"Europe/Warsaw",CultureInfo.InvariantCulture) == "12:00" &&
    WeatherText.Tooltip(city,snapshot,TemperatureUnit.Celsius,hour.AddHours(2),false,true,CultureInfo.InvariantCulture)
        .Contains("NIEAKT."), "location timezone and stale tooltip");
var dir = Path.Combine(Path.GetTempPath(), "AtmosphereTest-" + Guid.NewGuid().ToString("N"));
try
{
    var store = new SettingsStore(dir);
    Check(store.Load().City is null, "no default city or hidden GPS");
    Check(store.Save(new AppSettings(city,TemperatureUnit.Fahrenheit,WindUnit.Mph)) &&
        store.Load().City?.Key == city.Key && store.Load().TemperatureUnit == TemperatureUnit.Fahrenheit, "local settings persisted");
    Check(store.SaveForecast(city,snapshot) && store.LoadForecast(city)?.Temperature == 0 &&
        store.LoadForecast(city with {Latitude=10}) is null, "last forecast only for its configured city");
    File.WriteAllText(Path.Combine(dir,"settings.json"),"broken");
    Check(store.Load().City is null, "corrupt settings safely default");
}
finally { Directory.Delete(dir,true); }

using (var api = new WeatherApi(new FakeHandler(fixture)))
{
    Check((await api.WeatherAsync(city,default)).Temperature == 0, "API client parses bounded mock response");
}
using (var api = new WeatherApi(new FakeHandler("",HttpStatusCode.Redirect)))
{
    try { await api.WeatherAsync(city,default); Check(false,"redirect denied"); }
    catch (HttpRequestException) { Check(true,"redirect denied"); }
}
if (args.Contains("--live"))
{
    using var api = new WeatherApi();
    var found = (await api.SearchAsync("Wrocław",true,default)).First();
    var actual = await api.WeatherAsync(found,default);
    Check(actual.ValidAt < DateTimeOffset.UtcNow && actual.NextHours.Count > 0,
        $"live search/summary returned {found.Name}, {actual.Temperature}°C, {actual.NextHours.Count} future hours");
}
Console.WriteLine($"{tests} tests passed.");

sealed class FakeHandler(string body, HttpStatusCode status = HttpStatusCode.OK) : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
        Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(body,Encoding.UTF8,"application/json") });
}
