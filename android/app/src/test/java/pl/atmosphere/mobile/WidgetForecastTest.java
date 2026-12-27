package pl.atmosphere.mobile;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONException;
import org.junit.Test;
import java.time.Instant;
import java.util.List;

import static org.junit.Assert.*;

public class WidgetForecastTest {
    private static final long HOUR=Instant.parse("2026-12-27T11:00:00Z").toEpochMilli();

    private JSONObject forecast(Object temp,Object wind,Object rain,Object code) throws Exception {
        return new JSONObject().put("location",new JSONObject().put("timezone","Europe/Warsaw"))
            .put("current",new JSONObject().put("time","2026-12-27T11:00:00Z")
                .put("temp",temp).put("windSpeed",wind).put("rainProb",rain).put("weatherCode",code))
            .put("fetchedAt","2026-12-27T11:15:00Z");
    }

    @Test public void actualZeroIsValidAndSurvivesCacheRoundTrip() throws Exception {
        WidgetForecast.Snapshot first=WidgetForecast.snapshot(forecast(0,0,0,0).toString());
        assertEquals(0.0,first.temperature,0);
        assertEquals(0.0,first.wind,0);
        assertEquals(0.0,first.rain,0);
        assertEquals(WidgetForecast.Condition.CLEAR,WidgetForecast.condition(first.code));
        WidgetForecast.Snapshot restored=WidgetForecast.snapshot(first.savedJson());
        assertEquals(first.validAt,restored.validAt);
        assertEquals(first.fetchedAt,restored.fetchedAt);
        assertEquals(first.timezone,restored.timezone);
        assertEquals(first.temperature,restored.temperature);
    }

    @Test public void nullMalformedAndInvalidFieldsNeverBecomeZero() throws Exception {
        WidgetForecast.Snapshot partial=WidgetForecast.snapshot(forecast(JSONObject.NULL,"0",103,61).toString());
        assertNull(partial.temperature);
        assertNull(partial.wind);
        assertNull(partial.rain);
        assertEquals(WidgetForecast.Condition.RAIN,WidgetForecast.condition(partial.code));
        WidgetForecast.Snapshot reloaded=WidgetForecast.snapshot(partial.savedJson());
        assertNull(reloaded.rain);
        assertNull(reloaded.wind);
    }

    @Test(expected=JSONException.class) public void allMissingValuesRejected() throws Exception {
        WidgetForecast.snapshot(forecast(JSONObject.NULL,JSONObject.NULL,JSONObject.NULL,JSONObject.NULL).toString());
    }

    @Test(expected=JSONException.class) public void invalidTimezoneRejected() throws Exception {
        JSONObject data=forecast(5,20,10,3);
        data.getJSONObject("location").put("timezone","Mars/Olympus");
        WidgetForecast.snapshot(data.toString());
    }

    @Test public void expiredForecastIsStaleEvenIfRecentlyDownloaded() throws Exception {
        WidgetForecast.Snapshot snapshot=WidgetForecast.snapshot(forecast(5,20,10,3).toString());
        assertFalse(snapshot.stale(HOUR+30*60_000L));
        assertTrue(snapshot.stale(HOUR+60*60_000L));
        assertTrue(snapshot.stale(HOUR-1));
        assertTrue(snapshot.stale(HOUR+1)); // fetchedAt from the future
        assertTrue(snapshot.stale(HOUR+24*60*60_000L));
    }

    @Test public void manualAndPeriodicThrottlesUseDifferentIntervals() {
        assertTrue(WidgetForecast.due(0,false,HOUR));
        assertFalse(WidgetForecast.due(HOUR,false,HOUR+59*60_000L));
        assertTrue(WidgetForecast.due(HOUR,false,HOUR+60*60_000L));
        assertFalse(WidgetForecast.due(HOUR,true,HOUR+4*60_000L));
        assertTrue(WidgetForecast.due(HOUR,true,HOUR+5*60_000L));
        assertTrue(WidgetForecast.due(HOUR+60_000L,true,HOUR)); // wall clock changed
    }

    @Test public void citySelectionRequiresRealCoordinatesAndCoalescesRoundedKeys() throws Exception {
        JSONArray array=new JSONArray().put(new JSONObject().put("name","Wrocław")
            .put("region","Dolnośląskie").put("country","Polska").put("latitude",51.11001).put("longitude",17.03001))
            .put(new JSONObject().put("name","Malformed").put("latitude","51").put("longitude",17))
            .put(new JSONObject().put("name","Invalid").put("latitude",91).put("longitude",17));
        List<WidgetForecast.City> cities=WidgetForecast.cities(new JSONObject().put("results",array).toString());
        assertEquals(1,cities.size());
        WidgetForecast.City city=cities.get(0);
        assertEquals("Wrocław · Dolnośląskie, Polska",city.label());
        assertEquals("51.1100:17.0300",city.key());
        WidgetForecast.City restored=WidgetForecast.City.parse(new JSONObject(city.savedJson()));
        assertEquals(city.key(),restored.key());
        assertEquals(city.label(),restored.label());
    }

    @Test public void weatherCodesAreNotInferredFromUnknownNumbers() {
        assertEquals(WidgetForecast.Condition.FREEZING_RAIN,WidgetForecast.condition(66));
        assertEquals(WidgetForecast.Condition.HAIL,WidgetForecast.condition(99));
        assertEquals(WidgetForecast.Condition.UNAVAILABLE,WidgetForecast.condition(4));
        assertEquals(WidgetForecast.Condition.UNAVAILABLE,WidgetForecast.condition(null));
    }
}
