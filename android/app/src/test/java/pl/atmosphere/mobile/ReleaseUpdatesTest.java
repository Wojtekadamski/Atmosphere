package pl.atmosphere.mobile;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import static org.junit.Assert.*;

public class ReleaseUpdatesTest {
    private static final String BASE =
        "https://github.com/Wojtekadamski/Atmosphere/releases/download/";

    private JSONObject release(String tag, String asset, String download, boolean prerelease, boolean draft)
            throws Exception {
        return new JSONObject().put("tag_name", tag).put("prerelease", prerelease)
            .put("draft", draft).put("assets", new JSONArray().put(new JSONObject()
                .put("name", asset).put("state", "uploaded").put("size", 22000)
                .put("browser_download_url", download)));
    }

    private JSONObject stable(String tag) throws Exception {
        return release(tag, "Atmosphere.apk", BASE + tag + "/Atmosphere.apk", false, false);
    }

    @Test public void choosesLargestBuildRegardlessOfReleaseOrder() throws Exception {
        JSONArray releases = new JSONArray().put(stable("android-v1.2.0-build3"))
            .put(stable("android-v1.10.0-build10")).put(stable("android-v1.9.9-build9"));
        ReleaseUpdates.Release update = ReleaseUpdates.select(releases.toString(), 2);
        assertNotNull(update);
        assertEquals(10, update.versionCode);
        assertEquals("1.10.0", update.versionName);
        assertEquals(BASE + "android-v1.10.0-build10/Atmosphere.apk", update.downloadUrl);
    }

    @Test public void equalAndOlderBuildsNeverOfferDowngrade() throws Exception {
        JSONArray releases = new JSONArray().put(stable("android-v1.10.0-build10"))
            .put(stable("android-v9.9.9-build9"));
        assertNull(ReleaseUpdates.select(releases.toString(), 10));
        assertNull(ReleaseUpdates.select("[]", 1));
    }

    @Test public void ignoresDraftPrereleaseWebAndWrongAsset() throws Exception {
        String tag = "android-v2.0.0-build20";
        JSONArray releases = new JSONArray()
            .put(release(tag, "Atmosphere.apk", BASE + tag + "/Atmosphere.apk", true, false))
            .put(release(tag, "Atmosphere.apk", BASE + tag + "/Atmosphere.apk", false, true))
            .put(stable("v9.0.0"))
            .put(release(tag, "Atmosphere-Beta.apk", BASE + tag + "/Atmosphere-Beta.apk", false, false))
            .put(stable("android-v1.2.0-build3"));
        assertEquals(3, ReleaseUpdates.select(releases.toString(), 2).versionCode);
    }

    @Test public void rejectsWrongRepoHostPathAndMalformedBuild() throws Exception {
        String tag = "android-v2.0.0-build20";
        JSONArray releases = new JSONArray()
            .put(release(tag, "Atmosphere.apk", "https://evil.example/Atmosphere.apk", false, false))
            .put(release(tag, "Atmosphere.apk", BASE + "different-tag/Atmosphere.apk", false, false))
            .put(release(tag, "Atmosphere.apk", "http://github.com/Wojtekadamski/Atmosphere/releases/download/"
                + tag + "/Atmosphere.apk", false, false))
            .put(stable("android-v2.0.0-build0"))
            .put(stable("android-v2.0.0-build9999999999"))
            .put(stable("android-v2.0.0-beta.1-build20"));
        assertNull(ReleaseUpdates.select(releases.toString(), 2));
    }

    @Test public void missingMetadataAndAssetUploadIncompleteAreIgnored() throws Exception {
        JSONObject incomplete = stable("android-v1.2.0-build3");
        incomplete.getJSONArray("assets").getJSONObject(0).put("state", "new");
        JSONObject noDraft = stable("android-v1.3.0-build4");
        noDraft.remove("draft");
        JSONArray releases = new JSONArray().put(incomplete).put(noDraft);
        assertNull(ReleaseUpdates.select(releases.toString(), 2));
    }

    @Test(expected = org.json.JSONException.class)
    public void malformedResponseIsFailureNotNoUpdate() throws Exception {
        ReleaseUpdates.select("{not an array}", 1);
    }
}
