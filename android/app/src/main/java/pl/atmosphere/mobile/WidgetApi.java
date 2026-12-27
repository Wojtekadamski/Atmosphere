package pl.atmosphere.mobile;

import android.net.Network;
import org.json.JSONException;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;

final class WidgetApi {
    private static final int MAX_BYTES=2 * 1024 * 1024;

    private WidgetApi() {}

    static List<WidgetForecast.City> search(String query, String language) throws IOException, JSONException {
        if (query.length()<2 || query.length()>100) return java.util.Collections.emptyList();
        return WidgetForecast.cities(get("/api/search?q="+encode(query)+"&lang="+("pl".equals(language)?"pl":"en"),null));
    }

    static WidgetForecast.Snapshot weather(WidgetForecast.City city, Network network) throws IOException, JSONException {
        return WidgetForecast.snapshot(get("/api/weather?lat="+city.latitude()+"&lon="+city.longitude()+"&name="+encode(city.name)+"&summary=1",network));
    }

    private static String encode(String value) throws IOException {
        return URLEncoder.encode(value, StandardCharsets.UTF_8.name());
    }

    private static String get(String path, Network network) throws IOException {
        URL url=new URL(OriginPolicy.HOME+path);
        if (!OriginPolicy.trusted(url.toString())) throw new IOException("Unexpected origin");
        HttpURLConnection connection=(HttpURLConnection)(network != null ? network.openConnection(url) : url.openConnection());
        connection.setRequestMethod("GET");
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(5000);
        connection.setReadTimeout(6000);
        connection.setRequestProperty("Accept","application/json");
        connection.setRequestProperty("User-Agent","Atmosphere-Android-Widget");
        long deadline=System.nanoTime()+15_000_000_000L;
        try {
            if (connection.getResponseCode()!=HttpURLConnection.HTTP_OK) throw new IOException("Weather service unavailable");
            try (InputStream input=connection.getInputStream(); ByteArrayOutputStream output=new ByteArrayOutputStream()) {
                int read;
                byte[] buffer=new byte[8192];
                while ((read=input.read(buffer))!=-1) {
                    if (Thread.currentThread().isInterrupted() || System.nanoTime()-deadline>=0)
                        throw new IOException("Request interrupted or timed out");
                    if (output.size()+read>MAX_BYTES) throw new IOException("Response too large");
                    output.write(buffer,0,read);
                }
                return output.toString(StandardCharsets.UTF_8.name());
            }
        } finally { connection.disconnect(); }
    }
}
