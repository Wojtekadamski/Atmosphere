package pl.atmosphere.mobile;

import java.net.URI;
import java.net.URISyntaxException;

final class OriginPolicy {
    static final String HOME = "https://atmosphere-smoky.vercel.app";
    private static final String HOST = "atmosphere-smoky.vercel.app";

    private OriginPolicy() {}

    private static URI secureUri(String value) {
        if (value == null) return null;
        try {
            URI uri = new URI(value);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null ||
                uri.getRawUserInfo() != null || (uri.getPort() != -1 && uri.getPort() != 443)) {
                return null;
            }
            return uri;
        } catch (URISyntaxException ignored) {
            return null;
        }
    }

    static boolean trusted(String value) {
        URI uri = secureUri(value);
        return uri != null && HOST.equalsIgnoreCase(uri.getHost());
    }

    static boolean externalHttps(String value) {
        URI uri = secureUri(value);
        return uri != null && !HOST.equalsIgnoreCase(uri.getHost());
    }
}
