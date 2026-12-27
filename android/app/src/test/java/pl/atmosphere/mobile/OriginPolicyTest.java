package pl.atmosphere.mobile;

import org.junit.Test;
import static org.junit.Assert.*;

public class OriginPolicyTest {
    @Test public void exactHttpsOriginAllowsPathsAndDefaultPort() {
        assertTrue(OriginPolicy.trusted(OriginPolicy.HOME));
        assertTrue(OriginPolicy.trusted(OriginPolicy.HOME + "/api/weather?lat=51.11"));
        assertTrue(OriginPolicy.trusted("HTTPS://ATMOSPHERE-SMOKY.VERCEL.APP:443/"));
    }

    @Test public void rejectHostnameLookalikesAndUnsafeSchemes() {
        for (String url : new String[] {
            null, "", "http://atmosphere-smoky.vercel.app",
            "https://atmosphere-smoky.vercel.app.evil.test",
            "https://atmosphere-smoky.vercel.app@evil.test",
            "https://evil.test@atmosphere-smoky.vercel.app",
            "https://atmosphere-smoky.vercel.app:8443",
            "https://atmosphere-smoky.vercel.app./",
            "file:///android_asset/index.html", "javascript:alert(1)",
            "intent://atmosphere-smoky.vercel.app", "data:text/html,hi"
        }) assertFalse("Should reject: " + url, OriginPolicy.trusted(url));
    }

    @Test public void externalNavigationIsHttpsOnlyAndDoesNotIncludeCredentials() {
        assertTrue(OriginPolicy.externalHttps("https://api.met.no/weatherapi/locationforecast"));
        assertFalse(OriginPolicy.externalHttps(OriginPolicy.HOME));
        assertFalse(OriginPolicy.externalHttps("https://a@evil.test"));
        assertFalse(OriginPolicy.externalHttps("http://evil.test"));
        assertFalse(OriginPolicy.externalHttps("intent://evil.test"));
    }
}
