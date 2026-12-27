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

    @Test public void providerIdAggregationDeduplicatesAcrossSizes() {
        assertArrayEquals(new int[]{1,2,3,4},WidgetForecast.mergeWidgetIds(
            new int[]{1,2},new int[]{2,3},new int[]{4,1}));
        assertArrayEquals(new int[]{},WidgetForecast.mergeWidgetIds(new int[]{},new int[]{}));
    }

    private JSONObject hour(int offset,Object temp,Object rain) throws Exception {
        return new JSONObject().put("time",Instant.ofEpochMilli(HOUR+offset*60*60_000L).toString())
            .put("averageTemp",temp).put("averageRainProb",rain).put("averageWindSpeed",0).put("weatherCode",0);
    }

    @Test public void nextHoursAreActualFutureRowsSortedDeduplicatedAndBounded() throws Exception {
        JSONArray rows=new JSONArray().put(hour(3,3,30)).put(hour(1,0,0))
            .put(hour(1,99,99)).put(hour(0,20,20)).put(hour(-1,20,20))
            .put(hour(2,JSONObject.NULL,JSONObject.NULL)).put(hour(4,4,40))
            .put(hour(5,5,50)).put(hour(6,6,60)).put(hour(7,7,70))
            .put(new JSONObject().put("time","invalid"));
        WidgetForecast.Snapshot snapshot=WidgetForecast.snapshot(forecast(5,20,10,3).put("nextHours",rows).toString());
        assertEquals(6,snapshot.nextHours.size());
        for (int i=0;i<6;i++) assertEquals(HOUR+(i+1)*60*60_000L,snapshot.nextHours.get(i).time);
        assertEquals(0.0,snapshot.nextHours.get(0).temperature,0);
        assertEquals(0.0,snapshot.nextHours.get(0).rain,0);
        assertEquals(0.0,snapshot.nextHours.get(0).wind,0);
        assertNull(snapshot.nextHours.get(1).temperature);
        assertNull(snapshot.nextHours.get(1).rain);
        WidgetForecast.Snapshot restored=WidgetForecast.snapshot(snapshot.savedJson());
        assertEquals(6,restored.nextHours.size());
        assertNull(restored.nextHours.get(1).temperature);
        assertEquals(0.0,restored.nextHours.get(0).rain,0);
        assertEquals(4,WidgetForecast.futureHours(restored,HOUR+2*60*60_000L).size());
        assertTrue(WidgetForecast.futureHours(restored,HOUR+6*60*60_000L).isEmpty());
    }

    @Test public void nextHoursAbsentOrInvalidAreUnavailableNotFabricated() throws Exception {
        WidgetForecast.Snapshot old=WidgetForecast.snapshot(forecast(5,20,10,3).toString());
        assertTrue(old.nextHours.isEmpty());
        assertTrue(WidgetForecast.futureHours(old,HOUR).isEmpty());
        JSONArray invalid=new JSONArray().put(hour(-1,5,6)).put(hour(0,5,6))
            .put(hour(30,5,6)).put(new JSONObject().put("time","bad"));
        WidgetForecast.Snapshot empty=WidgetForecast.snapshot(forecast(5,20,10,3).put("nextHours",invalid).toString());
        assertTrue(empty.nextHours.isEmpty());
    }

    @Test public void weatherCodesAreNotInferredFromUnknownNumbers() {
        assertEquals(WidgetForecast.Condition.FREEZING_RAIN,WidgetForecast.condition(66));
        assertEquals(WidgetForecast.Condition.HAIL,WidgetForecast.condition(99));
        assertEquals(WidgetForecast.Condition.UNAVAILABLE,WidgetForecast.condition(4));
        assertEquals(WidgetForecast.Condition.UNAVAILABLE,WidgetForecast.condition(null));
    }
}
