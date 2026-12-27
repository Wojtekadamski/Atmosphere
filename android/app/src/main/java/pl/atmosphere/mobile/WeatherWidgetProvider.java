package pl.atmosphere.mobile;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.widget.RemoteViews;
import android.view.View;
import java.util.List;

import java.text.NumberFormat;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

public class WeatherWidgetProvider extends AppWidgetProvider {
    private static final String REFRESH="pl.atmosphere.mobile.widget.REFRESH";
    private static final int AMBER=0xFFFBBF24;
    private static final int LIGHT=0xFFC9DEF5;

    private enum Size { SMALL, MEDIUM, LARGE }

    private static final Class<?>[] PROVIDERS={
        WeatherWidgetProvider.class,SmallWeatherWidgetProvider.class,LargeWeatherWidgetProvider.class
    };

    static int[] ids(Context context) {
        AppWidgetManager manager=AppWidgetManager.getInstance(context);
        int[][] groups=new int[PROVIDERS.length][];
        for (int i=0;i<PROVIDERS.length;i++)
            groups[i]=manager.getAppWidgetIds(new ComponentName(context,PROVIDERS[i]));
        return WidgetForecast.mergeWidgetIds(groups);
    }

    private static Class<?> owner(Context context,int id) {
        if (id==AppWidgetManager.INVALID_APPWIDGET_ID) return null;
        AppWidgetProviderInfo info=AppWidgetManager.getInstance(context).getAppWidgetInfo(id);
        if (info==null || info.provider==null) return null;
        for (Class<?> provider:PROVIDERS) {
            if (new ComponentName(context,provider).equals(info.provider)) return provider;
        }
        return null;
    }

    static boolean owns(Context context,int id) { return owner(context,id)!=null; }

    private static Size size(Class<?> provider) {
        if (provider==SmallWeatherWidgetProvider.class) return Size.SMALL;
        if (provider==LargeWeatherWidgetProvider.class) return Size.LARGE;
        return Size.MEDIUM;
    }

    @Override public void onReceive(Context context,Intent intent) {
        if (REFRESH.equals(intent.getAction())) {
            int id=intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,AppWidgetManager.INVALID_APPWIDGET_ID);
            if (owner(context,id)!=getClass()) return;
            WidgetStore store=new WidgetStore(context);
            WidgetForecast.City city=store.city(id);
            if (city!=null) {
                store.requestRefresh(city,System.currentTimeMillis());
                renderAll(context);
                WidgetJobs.schedule(context);
            }
            return;
        }
        super.onReceive(context,intent);
    }

    @Override public void onUpdate(Context context,AppWidgetManager manager,int[] appWidgetIds) {
        for (int id:appWidgetIds) render(context,id);
        WidgetJobs.schedule(context);
    }

    @Override public void onAppWidgetOptionsChanged(Context context,AppWidgetManager manager,int id,Bundle options) {
        render(context,id);
    }

    @Override public void onDeleted(Context context,int[] deleted) {
        new WidgetStore(context).delete(deleted,ids(context));
    }

    @Override public void onDisabled(Context context) {
        if (ids(context).length==0) WidgetJobs.cancel(context);
    }

    static void renderAll(Context context) {
        for (int id:ids(context)) render(context,id);
    }

    static void render(Context context,int id) {
        Class<?> provider=owner(context,id);
        if (provider==null) return;
        Size size=size(provider);
        int layout=size==Size.SMALL?R.layout.widget_weather_small:
            size==Size.LARGE?R.layout.widget_weather_large:R.layout.widget_weather;
        RemoteViews view=new RemoteViews(context.getPackageName(),layout);
        WidgetStore store=new WidgetStore(context);
        WidgetForecast.City city=store.city(id);
        Intent open=new Intent(context,MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        Intent refresh=new Intent(context,provider).setAction(REFRESH)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id);
        Intent config=new Intent(context,WidgetConfigActivity.class).setAction(AppWidgetManager.ACTION_APPWIDGET_CONFIGURE)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id);
        int flags=PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE;
        view.setOnClickPendingIntent(R.id.widget_root,PendingIntent.getActivity(context,id,open,flags));
        view.setOnClickPendingIntent(R.id.widget_refresh,PendingIntent.getBroadcast(context,id,refresh,flags));
        view.setOnClickPendingIntent(R.id.widget_config,PendingIntent.getActivity(context,id,config,flags));
        view.setTextViewText(R.id.widget_place,city!=null ? city.name : context.getString(R.string.widget_choose));
        WidgetStore.State state=city!=null ? store.state(city) : null;
        WidgetForecast.Snapshot snapshot=state!=null ? state.snapshot : null;
        Locale locale=context.getResources().getConfiguration().getLocales().get(0);
        NumberFormat number=NumberFormat.getNumberInstance(locale);
        number.setMaximumFractionDigits(0);

        view.setTextViewText(R.id.widget_temperature,snapshot!=null && snapshot.temperature!=null ?
            context.getString(R.string.widget_temp,number.format(snapshot.temperature)) : "—");
        view.setTextViewText(R.id.widget_condition,snapshot!=null ?
            context.getString(conditionString(WidgetForecast.condition(snapshot.code))) :
            context.getString(R.string.widget_condition_unavailable));
        if (size==Size.SMALL || size==Size.LARGE) {
            WidgetForecast.Condition condition=WidgetForecast.condition(snapshot==null?null:snapshot.code);
            view.setImageViewResource(R.id.widget_condition_icon,conditionIcon(condition));
            view.setContentDescription(R.id.widget_condition_icon,context.getString(conditionString(condition)));
        }
        if (size!=Size.SMALL) {
            view.setTextViewText(R.id.widget_wind,context.getString(R.string.widget_wind,
                snapshot!=null && snapshot.wind!=null ? number.format(snapshot.wind)+" km/h" : "—"));
            view.setTextViewText(R.id.widget_rain,context.getString(R.string.widget_rain,
                snapshot!=null && snapshot.rain!=null ? number.format(snapshot.rain)+"%" : "—"));
        }

        long now=System.currentTimeMillis();
        String status;
        int color=LIGHT;
        if (snapshot==null) {
            if (city==null) status=context.getString(R.string.widget_choose_hint);
            else if (state.failed) { status=context.getString(R.string.widget_unavailable); color=AMBER; }
            else status=context.getString(R.string.widget_waiting);
        } else {
            ZoneId zone=ZoneId.of(snapshot.timezone);
            boolean stale=snapshot.stale(now);
            DateTimeFormatter time=DateTimeFormatter.ofPattern(size==Size.SMALL && !stale?"HH:mm":"dd.MM HH:mm",locale).withZone(zone);
            String fetched=time.format(Instant.ofEpochMilli(snapshot.fetchedAt));
            String valid=time.format(Instant.ofEpochMilli(snapshot.validAt));
            String times=context.getString(size==Size.SMALL?R.string.widget_small_times:R.string.widget_times,valid,fetched);
            if (stale) {
                status=context.getString(size==Size.SMALL?R.string.widget_small_stale:R.string.widget_stale,times);
                color=AMBER;
            } else if (state.failed) {
                status=context.getString(size==Size.SMALL?R.string.widget_small_cached:R.string.widget_cached,times);
                color=AMBER;
            } else if (state.pending) {
                status=context.getString(size==Size.SMALL?R.string.widget_small_pending:R.string.widget_refresh_pending,times);
            } else status=times;
        }
        view.setTextViewText(R.id.widget_status,status);
        view.setTextColor(R.id.widget_status,color);
        if (size==Size.LARGE) renderHours(context,view,snapshot,now,locale,number);
        AppWidgetManager.getInstance(context).updateAppWidget(id,view);
    }

    private static void renderHours(Context context,RemoteViews view,WidgetForecast.Snapshot snapshot,long now,Locale locale,NumberFormat number) {
        List<WidgetForecast.Hour> future=WidgetForecast.futureHours(snapshot,now);
        int[] tiles={R.id.widget_hour_1,R.id.widget_hour_2,R.id.widget_hour_3,R.id.widget_hour_4,R.id.widget_hour_5,R.id.widget_hour_6};
        view.setViewVisibility(R.id.widget_hours_empty,future.isEmpty()?View.VISIBLE:View.GONE);
        view.setViewVisibility(R.id.widget_hours_grid,future.isEmpty()?View.GONE:View.VISIBLE);
        if (future.isEmpty()) return;
        DateTimeFormatter time=DateTimeFormatter.ofPattern("HH:mm",locale).withZone(ZoneId.of(snapshot.timezone));
        for (int i=0;i<tiles.length;i++) {
            if (i>=future.size()) {
                view.setViewVisibility(tiles[i],View.INVISIBLE);
                view.setTextViewText(tiles[i],"");
                continue;
            }
            WidgetForecast.Hour hour=future.get(i);
            String temp=hour.temperature==null?"—":context.getString(R.string.widget_temp,number.format(hour.temperature));
            String rain=hour.rain==null?"—":number.format(hour.rain)+"%";
            view.setViewVisibility(tiles[i],View.VISIBLE);
            view.setTextViewText(tiles[i],context.getString(R.string.widget_hour_tile,time.format(Instant.ofEpochMilli(hour.time)),temp,rain));
            view.setContentDescription(tiles[i],context.getString(R.string.widget_hour_accessible,
                time.format(Instant.ofEpochMilli(hour.time)),temp,rain));
        }
    }

    private static int conditionIcon(WidgetForecast.Condition condition) {
        switch (condition) {
            case CLEAR: case MAINLY_CLEAR: return R.drawable.widget_weather_sun;
            case PARTLY_CLOUDY: case OVERCAST: return R.drawable.widget_weather_cloud;
            case FOG: return R.drawable.widget_weather_fog;
            case DRIZZLE: case FREEZING_DRIZZLE: case RAIN: case FREEZING_RAIN: case SHOWERS: return R.drawable.widget_weather_rain;
            case SNOW: case SNOW_GRAINS: case SNOW_SHOWERS: return R.drawable.widget_weather_snow;
            case THUNDERSTORM: case HAIL: return R.drawable.widget_weather_thunder;
            default: return R.drawable.widget_weather_unknown;
        }
    }

    private static int conditionString(WidgetForecast.Condition condition) {
        switch (condition) {
            case CLEAR: return R.string.widget_clear;
            case MAINLY_CLEAR: return R.string.widget_mainly_clear;
            case PARTLY_CLOUDY: return R.string.widget_partly_cloudy;
            case OVERCAST: return R.string.widget_overcast;
            case FOG: return R.string.widget_fog;
            case DRIZZLE: return R.string.widget_drizzle;
            case FREEZING_DRIZZLE: return R.string.widget_freezing_drizzle;
            case RAIN: return R.string.widget_rainy;
            case FREEZING_RAIN: return R.string.widget_freezing_rain;
            case SNOW: return R.string.widget_snow;
            case SNOW_GRAINS: return R.string.widget_snow_grains;
            case SHOWERS: return R.string.widget_showers;
            case SNOW_SHOWERS: return R.string.widget_snow_showers;
            case THUNDERSTORM: return R.string.widget_thunderstorm;
            case HAIL: return R.string.widget_hail;
            default: return R.string.widget_condition_unavailable;
        }
    }
}
