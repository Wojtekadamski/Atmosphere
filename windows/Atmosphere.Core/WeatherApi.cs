using System.Net;
using System.Net.Http.Headers;
using System.Text;

namespace Atmosphere.Core;

public sealed class WeatherApi : IDisposable
{
    public const string Home = "https://atmosphere-smoky.vercel.app";
    private const int MaxResponseBytes = 2 * 1024 * 1024;
    private readonly HttpClient _client;

    public WeatherApi(HttpMessageHandler? handler = null)
    {
        _client = new HttpClient(handler ?? new HttpClientHandler
        {
            AllowAutoRedirect = false,
            AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate | DecompressionMethods.Brotli
        }) { Timeout = Timeout.InfiniteTimeSpan };
        _client.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        _client.DefaultRequestHeaders.UserAgent.ParseAdd("Atmosphere-Windows/1.0");
    }

    public static Uri SearchUri(string query, bool polish)
    {
        query = query.Trim();
        if (query.Length < 2 || query.Length > 100) throw new ArgumentException("Enter 2–100 characters.");
        return new Uri(Home + "/api/search?q=" + Uri.EscapeDataString(query) + "&lang=" + (polish ? "pl" : "en"));
    }

    public static Uri WeatherUri(City city)
    {
        if (!city.IsValid) throw new ArgumentException("Invalid city.");
        return new Uri(Home + "/api/weather?lat=" + city.Lat + "&lon=" + city.Lon +
            "&name=" + Uri.EscapeDataString(city.Name) + "&summary=1");
    }

    private async Task<string> GetAsync(Uri uri, CancellationToken token)
    {
        if (uri.Scheme != Uri.UriSchemeHttps || uri.Host != new Uri(Home).Host ||
            uri.Port != 443 || uri.UserInfo.Length != 0)
            throw new HttpRequestException("Unexpected API origin.");
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token);
        deadline.CancelAfter(TimeSpan.FromSeconds(15));
        using var response = await _client.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, deadline.Token)
            .ConfigureAwait(false);
        if (response.StatusCode != HttpStatusCode.OK)
            throw new HttpRequestException("Weather service unavailable.");
        if (response.Content.Headers.ContentLength is > MaxResponseBytes)
            throw new HttpRequestException("Weather response too large.");
        using var stream = await response.Content.ReadAsStreamAsync(deadline.Token).ConfigureAwait(false);
        using var buffer = new MemoryStream();
        var bytes = new byte[8192];
        int read;
        while ((read = await stream.ReadAsync(bytes.AsMemory(), deadline.Token).ConfigureAwait(false)) > 0)
        {
            if (buffer.Length + read > MaxResponseBytes) throw new HttpRequestException("Weather response too large.");
            await buffer.WriteAsync(bytes.AsMemory(0, read), deadline.Token).ConfigureAwait(false);
        }
        return Encoding.UTF8.GetString(buffer.ToArray());
    }

    public async Task<IReadOnlyList<City>> SearchAsync(string query, bool polish, CancellationToken token) =>
        ForecastParser.ParseCities(await GetAsync(SearchUri(query, polish), token).ConfigureAwait(false));

    public async Task<ForecastSnapshot> WeatherAsync(City city, CancellationToken token) =>
        ForecastParser.ParseForecast(await GetAsync(WeatherUri(city), token).ConfigureAwait(false));

    public void Dispose() => _client.Dispose();
}
