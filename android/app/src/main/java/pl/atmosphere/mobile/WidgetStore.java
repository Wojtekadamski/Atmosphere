package pl.atmosphere.mobile;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.HashSet;
import java.util.Set;

final class WidgetStore {
    private static final String CITY="city_";
    private static final String SNAPSHOT="snapshot_";
    private static final String ATTEMPT="attempt_";
    private static final String FAILED="failed_";
    private static final String PENDING="pending_";
    private final SharedPreferences prefs;

    WidgetStore(Context context) {
        prefs=context.getSharedPreferences("atmosphere_widgets",Context.MODE_PRIVATE);
    }

    static final class State {
        final WidgetForecast.Snapshot snapshot;
        final long attemptedAt;
        final boolean failed,pending;
        State(WidgetForecast.Snapshot snapshot,long attemptedAt,boolean failed,boolean pending) {
            this.snapshot=snapshot;this.attemptedAt=attemptedAt;this.failed=failed;this.pending=pending;
        }
        boolean due(long now) { return WidgetForecast.due(attemptedAt,pending,now); }
    }

    WidgetForecast.City city(int id) {
        try { return WidgetForecast.City.parse(new JSONObject(prefs.getString(CITY+id,""))); }
        catch (Exception invalid) { return null; }
    }

    State state(WidgetForecast.City city) {
        synchronized (WidgetStore.class) {
            String k=city.key();
            WidgetForecast.Snapshot snapshot=null;
            try { snapshot=WidgetForecast.snapshot(prefs.getString(SNAPSHOT+k,"")); }
            catch (Exception ignored) {}
            return new State(snapshot,prefs.getLong(ATTEMPT+k,0),prefs.getBoolean(FAILED+k,false),prefs.getBoolean(PENDING+k,false));
        }
    }

    Map<String,WidgetForecast.City> uniqueCities(int[] ids) {
        Map<String,WidgetForecast.City> cities=new LinkedHashMap<>();
        for (int id:ids) {
            WidgetForecast.City city=city(id);
            if (city!=null) cities.putIfAbsent(city.key(),city);
        }
        return cities;
    }

    boolean saveCity(int id, WidgetForecast.City city, int[] activeIds) {
        synchronized (WidgetStore.class) {
            Set<String> keys=new HashSet<>();
            for (int other:activeIds) {
                if (other==id) continue;
                WidgetForecast.City existing=city(other);
                if (existing!=null) keys.add(existing.key());
            }
            keys.add(city.key());
            if (keys.size()>WidgetForecast.CITY_LIMIT) return false;
            prefs.edit().putString(CITY+id,city.savedJson()).apply();
            boolean included=false;
            for (int active:activeIds) if (active==id) included=true;
            if (!included) {
                activeIds=java.util.Arrays.copyOf(activeIds,activeIds.length+1);
                activeIds[activeIds.length-1]=id;
            }
            prune(activeIds);
            return true;
        }
    }

    boolean requestRefresh(WidgetForecast.City city,long now) {
        synchronized (WidgetStore.class) {
            State state=state(city);
            if (!WidgetForecast.due(state.attemptedAt,true,now)) return false;
            prefs.edit().putBoolean(PENDING+city.key(),true).apply();
            return true;
        }
    }

    boolean beginAttempt(WidgetForecast.City city,long now) {
        synchronized (WidgetStore.class) {
            State state=state(city);
            if (!state.due(now)) return false;
            String k=city.key();
            prefs.edit().putLong(ATTEMPT+k,now).putBoolean(PENDING+k,false).apply();
            return true;
        }
    }

    void complete(WidgetForecast.City city,WidgetForecast.Snapshot snapshot,int[] activeIds) {
        synchronized (WidgetStore.class) {
            String k=city.key();
            if (!uniqueCities(activeIds).containsKey(k)) return;
            State previous=state(city);
            boolean usable=snapshot!=null && (previous.snapshot==null || snapshot.fetchedAt>=previous.snapshot.fetchedAt);
            SharedPreferences.Editor edit=prefs.edit().putBoolean(FAILED+k,!usable);
            if (usable) edit.putString(SNAPSHOT+k,snapshot.savedJson());
            edit.apply(); // Failure retains the previous explicit snapshot.
        }
    }

    void delete(int[] deleted,int[] active) {
        synchronized (WidgetStore.class) {
            SharedPreferences.Editor edit=prefs.edit();
            for (int id:deleted) edit.remove(CITY+id);
            edit.apply();
            prune(active);
        }
    }

    private void prune(int[] active) {
        Set<String> currentIds=new HashSet<>();
        for (int id:active) currentIds.add(CITY+id);
        Set<String> keys=uniqueCities(active).keySet();
        SharedPreferences.Editor edit=prefs.edit();
        for (String key:prefs.getAll().keySet()) {
            if (key.startsWith(CITY)) {
                if (!currentIds.contains(key)) edit.remove(key);
            } else {
                for (String prefix:new String[]{SNAPSHOT,ATTEMPT,FAILED,PENDING}) {
                    if (key.startsWith(prefix) && !keys.contains(key.substring(prefix.length()))) edit.remove(key);
                }
            }
        }
        edit.apply();
    }
}
