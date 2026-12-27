package pl.atmosphere.mobile;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class ReleaseUpdates {
    static final String STABLE_PACKAGE = "pl.atmosphere.mobile";
    static final String RELEASE_API =
        "https://api.github.com/repos/Wojtekadamski/Atmosphere/releases?per_page=30";
    private static final String DOWNLOAD_BASE =
        "https://github.com/Wojtekadamski/Atmosphere/releases/download/";
    private static final String APK = "Atmosphere.apk";
    private static final Pattern TAG = Pattern.compile(
        "^android-v(0|[1-9][0-9]{0,8})\\.(0|[1-9][0-9]{0,8})\\.(0|[1-9][0-9]{0,8})-build([1-9][0-9]{0,9})$");
    private static final int MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
    private static final long MAX_VERSION_CODE = 2_100_000_000L;

    private ReleaseUpdates() {}

    static final class Release {
        final String versionName;
        final long versionCode;
        final String downloadUrl;

        Release(String versionName, long versionCode, String downloadUrl) {
            this.versionName = versionName;
            this.versionCode = versionCode;
            this.downloadUrl = downloadUrl;
        }
    }

    /**
     * Accept only published, non-prerelease Android releases with the dedicated stable
     * APK asset on this exact repository; compare actual Android build numbers, not
     * lexical tags or release creation order. Never use an arbitrary link from JSON.
     */
    static Release select(String json, long installedVersion) throws JSONException {
        JSONArray releases = new JSONArray(json);
        Release latest = null;
        for (int i = 0; i < releases.length(); i++) {
            JSONObject candidate = releases.optJSONObject(i);
            if (candidate == null || candidate.optBoolean("draft", true) ||
                candidate.optBoolean("prerelease", true)) continue;
            String tag = candidate.optString("tag_name", "");
            Matcher matcher = TAG.matcher(tag);
            if (!matcher.matches()) continue;
            long code = Long.parseLong(matcher.group(4));
            if (code > MAX_VERSION_CODE || code <= installedVersion ||
                (latest != null && code <= latest.versionCode)) continue;

            String download = DOWNLOAD_BASE + tag + "/" + APK;
            JSONArray assets = candidate.optJSONArray("assets");
            if (assets == null) continue;
            for (int j = 0; j < assets.length(); j++) {
                JSONObject asset = assets.optJSONObject(j);
                if (asset != null && APK.equals(asset.optString("name")) &&
                    "uploaded".equals(asset.optString("state")) &&
                    asset.optLong("size", 0) > 0 &&
                    download.equals(asset.optString("browser_download_url"))) {
                    String versionName = matcher.group(1) + "." + matcher.group(2) + "." + matcher.group(3);
                    latest = new Release(versionName, code, download);
                    break;
                }
            }
        }
        return latest;
    }

    static Release fetch(long installedVersion) throws IOException, JSONException {
        // Fixed public GitHub endpoint, no auth, no coordinates or application identifiers.
        HttpURLConnection connection = (HttpURLConnection) new URL(RELEASE_API).openConnection();
        connection.setRequestMethod("GET");
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(5_000);
        connection.setReadTimeout(6_000);
        connection.setRequestProperty("Accept", "application/vnd.github+json");
        connection.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
        connection.setRequestProperty("User-Agent", "Atmosphere-Android-Update");
        try {
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) {
                throw new IOException("GitHub release data unavailable");
            }
            long deadline = System.nanoTime() + 15_000_000_000L;
            try (InputStream input = connection.getInputStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    if (Thread.currentThread().isInterrupted() || System.nanoTime() - deadline >= 0) {
                        throw new IOException("Update check timed out or interrupted");
                    }
                    if (output.size() + read > MAX_RESPONSE_BYTES) throw new IOException("Response too large");
                    output.write(buffer, 0, read);
                }
                return select(output.toString(StandardCharsets.UTF_8.name()), installedVersion);
            }
        } finally {
            connection.disconnect();
        }
    }
}
