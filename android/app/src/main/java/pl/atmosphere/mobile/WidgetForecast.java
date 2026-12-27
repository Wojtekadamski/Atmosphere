package pl.atmosphere.mobile;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.TreeMap;
import java.util.List;
import java.util.LinkedHashSet;
import java.util.Locale;

final class WidgetForecast {
    static final long MANUAL_INTERVAL = 5 * 60 * 1000L;
    static final long AUTO_INTERVAL = 60 * 60 * 1000L;
    static final int CITY_LIMIT = 8;
    private static final long MAX_TIME = Instant.parse("2100-01-01T00:00:00Z").toEpochMilli();

    private WidgetForecast() {}

    static int[] mergeWidgetIds(int[]... groups) {
        LinkedHashSet<Integer> unique=new LinkedHashSet<>();
        for (int[] group:groups) for (int id:group) unique.add(id);
        int[] result=new int[unique.size()];
        int index=0;
        for (int id:unique) result[index++]=id;
        return result;
    }

    static boolean due(long attemptedAt, boolean manual, long now) {
        return attemptedAt <= 0 || attemptedAt > now ||
            now - attemptedAt >= (manual ? MANUAL_INTERVAL : AUTO_INTERVAL);
    }

    private static String text(JSONObject value, String key) {
        Object raw = value.opt(key);
        if (!(raw instanceof String)) return "";
        String str = ((String) raw).trim();
        return str.length() > 100 ? str.substring(0, 100) : str;
    }

    private static Double number(JSONObject value, String key, double min, double max) {
        Object raw = value.opt(key);
        if (!(raw instanceof Number)) return null;
        double result = ((Number) raw).doubleValue();
        return Double.isFinite(result) && result >= min && result <= max ? result : null;
    }

    /** The selected city is explicit; network keys round city coordinates to the server's 4-decimal cache. */
    static final class City {
        final String name, region, country;
        final double lat, lon;
        City(String name, String region, String country, double lat, double lon) {
            this.name = name;
            this.region = region;
            this.country = country;
            this.lat = lat;
            this.lon = lon;
        }
        String latitude() { return String.format(Locale.ROOT, "%.4f", Math.abs(lat)<0.00005 ? 0.0 : lat); }
        String longitude() { return String.format(Locale.ROOT, "%.4f", Math.abs(lon)<0.00005 ? 0.0 : lon); }
        String key() { return latitude() + ":" + longitude(); }
        String label() {
            String detail = region.equals(country) ? country : region +
                (region.isEmpty() || country.isEmpty() ? "" : ", ") + country;
            return name + (detail.isEmpty() ? "" : " · " + detail);
        }
        String savedJson() {
            try {
                return new JSONObject().put("name", name).put("region", region).put("country", country)
                    .put("latitude", lat).put("longitude", lon).toString();
            } catch (JSONException impossible) { throw new IllegalStateException(impossible); }
        }
        static City parse(JSONObject value) {
            if (value == null) return null;
            String name = text(value, "name");
            Double lat = number(value, "latitude", -90, 90), lon = number(value, "longitude", -180, 180);
            return name.isEmpty() || lat == null || lon == null ? null :
                new City(name, text(value, "region"), text(value, "country"), lat, lon);
        }
    }

    static List<City> cities(String json) throws JSONException {
        JSONArray results = new JSONObject(json).getJSONArray("results");
        List<City> cities = new ArrayList<>();
        for (int i=0; i<Math.min(results.length(),10); i++) {
            City city=City.parse(results.optJSONObject(i));
            if (city != null) cities.add(city);
        }
        return cities;
    }

    private static long time(String iso) throws JSONException {
        try {
            long time = Instant.parse(iso).toEpochMilli();
            if (time <= 0 || time >= MAX_TIME) throw new IllegalArgumentException();
            return time;
        } catch (RuntimeException invalid) { throw new JSONException("Invalid forecast timestamp"); }
    }

    enum Condition { CLEAR, MAINLY_CLEAR, PARTLY_CLOUDY, OVERCAST, FOG, DRIZZLE, FREEZING_DRIZZLE,
        RAIN, FREEZING_RAIN, SNOW, SNOW_GRAINS, SHOWERS, SNOW_SHOWERS, THUNDERSTORM, HAIL, UNAVAILABLE }

    static Condition condition(Integer code) {
        if (code == null) return Condition.UNAVAILABLE;
        switch (code) {
            case 0: return Condition.CLEAR;
            case 1: return Condition.MAINLY_CLEAR;
            case 2: return Condition.PARTLY_CLOUDY;
            case 3: return Condition.OVERCAST;
            case 45: case 48: return Condition.FOG;
            case 51: case 53: case 55: return Condition.DRIZZLE;
            case 56: case 57: return Condition.FREEZING_DRIZZLE;
            case 61: case 63: case 65: return Condition.RAIN;
            case 66: case 67: return Condition.FREEZING_RAIN;
            case 71: case 73: case 75: return Condition.SNOW;
            case 77: return Condition.SNOW_GRAINS;
            case 80: case 81: case 82: return Condition.SHOWERS;
            case 85: case 86: return Condition.SNOW_SHOWERS;
            case 95: return Condition.THUNDERSTORM;
            case 96: case 99: return Condition.HAIL;
            default: return Condition.UNAVAILABLE;
        }
    }

    static final class Hour {
        final long time;
        final Double temperature,wind,rain;
        final Integer code;
        Hour(long time,Double temperature,Double wind,Double rain,Integer code) {
            this.time=time;this.temperature=temperature;this.wind=wind;this.rain=rain;this.code=code;
        }
        JSONObject json() throws JSONException {
            return new JSONObject().put("time",Instant.ofEpochMilli(time).toString())
                .put("averageTemp",temperature==null?JSONObject.NULL:temperature)
                .put("averageWindSpeed",wind==null?JSONObject.NULL:wind)
                .put("averageRainProb",rain==null?JSONObject.NULL:rain)
                .put("weatherCode",code==null?JSONObject.NULL:code);
        }
    }

    private static Integer code(JSONObject value,String field) {
        Double raw=number(value,field,0,99);
        return raw!=null && raw==Math.floor(raw)?raw.intValue():null;
    }

    private static List<Hour> hours(JSONArray raw,long validAt) {
        if (raw==null) return Collections.emptyList();
        TreeMap<Long,Hour> rows=new TreeMap<>();
        for (int i=0;i<Math.min(raw.length(),48);i++) {
            JSONObject value=raw.optJSONObject(i);
            if (value==null) continue;
            try {
                long time=time(value.getString("time"));
                // Only real, distinct future timestamps near the current forecast.
                if (time<=validAt || time>validAt+24*AUTO_INTERVAL) continue;
                rows.putIfAbsent(time,new Hour(time,number(value,"averageTemp",-100,100),
                    number(value,"averageWindSpeed",0,500),number(value,"averageRainProb",0,100),code(value,"weatherCode")));
            } catch (JSONException invalid) { /* ignore malformed forecast rows */ }
        }
        ArrayList<Hour> result=new ArrayList<>(6);
        for (Hour hour:rows.values()) {
            if (result.size()==6) break;
            result.add(hour);
        }
        return Collections.unmodifiableList(result);
    }

    static List<Hour> futureHours(Snapshot snapshot,long now) {
        if (snapshot==null) return Collections.emptyList();
        ArrayList<Hour> future=new ArrayList<>(6);
        for (Hour hour:snapshot.nextHours) if (hour.time>now) future.add(hour);
        return future;
    }

    static final class Snapshot {
        final Double temperature, wind, rain;
        final Integer code;
        final long validAt, fetchedAt;
        final String timezone;
        final List<Hour> nextHours;
        Snapshot(Double temperature, Double wind, Double rain, Integer code,
                long validAt, long fetchedAt, String timezone,List<Hour> nextHours) {
            this.temperature=temperature;
            this.wind=wind;
            this.rain=rain;
            this.code=code;
            this.validAt=validAt;
            this.fetchedAt=fetchedAt;
            this.timezone=timezone;
            this.nextHours=nextHours;
        }
        boolean stale(long now) {
            // Forecast valid for its hour; old or future timestamps never appear as current.
            return now < validAt || now >= validAt + AUTO_INTERVAL ||
                now < fetchedAt - MANUAL_INTERVAL || now - fetchedAt > 2 * AUTO_INTERVAL;
        }

        String savedJson() {
            try {
                JSONObject current=new JSONObject().put("time", Instant.ofEpochMilli(validAt).toString())
                    .put("temp", temperature == null ? JSONObject.NULL : temperature)
                    .put("windSpeed", wind == null ? JSONObject.NULL : wind)
                    .put("rainProb", rain == null ? JSONObject.NULL : rain)
                    .put("weatherCode", code == null ? JSONObject.NULL : code);
                JSONArray hourly=new JSONArray();
                for (Hour hour:nextHours) hourly.put(hour.json());
                return new JSONObject().put("current",current)
                    .put("fetchedAt",Instant.ofEpochMilli(fetchedAt).toString())
                    .put("location",new JSONObject().put("timezone",timezone))
                    .put("nextHours",hourly).toString();
            } catch (JSONException impossible) { throw new IllegalStateException(impossible); }
        }
    }

    static Snapshot snapshot(String json) throws JSONException {
        JSONObject root=new JSONObject(json);
        JSONObject current=root.getJSONObject("current");
        String zone=root.getJSONObject("location").getString("timezone");
        try { ZoneId.of(zone); }
        catch (RuntimeException invalid) { throw new JSONException("Invalid forecast timezone"); }
        Integer integerCode=code(current,"weatherCode");
        Double temp=number(current,"temp",-100,100);
        Double wind=number(current,"windSpeed",0,500);
        Double rain=number(current,"rainProb",0,100);
        if (temp==null && wind==null && rain==null && condition(integerCode)==Condition.UNAVAILABLE)
            throw new JSONException("No forecast data");
        long validAt=time(current.getString("time"));
        return new Snapshot(temp,wind,rain,integerCode,validAt,
            time(root.getString("fetchedAt")),zone,hours(root.optJSONArray("nextHours"),validAt));
    }
}
