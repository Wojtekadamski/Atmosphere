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

import java.text.NumberFormat;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

public final class WeatherWidgetProvider extends AppWidgetProvider {
    private static final String REFRESH="pl.atmosphere.mobile.widget.REFRESH";
    private static final int AMBER=0xFFFBBF24;
    private static final int LIGHT=0xFFC9DEF5;

    static int[] ids(Context context) {
        return AppWidgetManager.getInstance(context).getAppWidgetIds(new ComponentName(context,WeatherWidgetProvider.class));
    }

    static boolean owns(Context context,int id) {
        if (id==AppWidgetManager.INVALID_APPWIDGET_ID) return false;
        AppWidgetProviderInfo info=AppWidgetManager.getInstance(context).getAppWidgetInfo(id);
        return info!=null && new ComponentName(context,WeatherWidgetProvider.class).equals(info.provider);
    }

    @Override public void onReceive(Context context,Intent intent) {
        if (REFRESH.equals(intent.getAction())) {
            int id=intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,AppWidgetManager.INVALID_APPWIDGET_ID);
            if (!owns(context,id)) return;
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
        WidgetJobs.cancel(context);
    }

    static void renderAll(Context context) {
        for (int id:ids(context)) render(context,id);
    }

    static void render(Context context,int id) {
        if (!owns(context,id)) return;
        RemoteViews view=new RemoteViews(context.getPackageName(),R.layout.widget_weather);
        WidgetStore store=new WidgetStore(context);
        WidgetForecast.City city=store.city(id);
        Intent open=new Intent(context,MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        Intent refresh=new Intent(context,WeatherWidgetProvider.class).setAction(REFRESH)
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
        view.setTextViewText(R.id.widget_wind,context.getString(R.string.widget_wind,
            snapshot!=null && snapshot.wind!=null ? number.format(snapshot.wind)+" km/h" : "—"));
        view.setTextViewText(R.id.widget_rain,context.getString(R.string.widget_rain,
            snapshot!=null && snapshot.rain!=null ? number.format(snapshot.rain)+"%" : "—"));

        long now=System.currentTimeMillis();
        String status;
        int color=LIGHT;
        if (snapshot==null) {
            if (city==null) status=context.getString(R.string.widget_choose_hint);
            else if (state.failed) { status=context.getString(R.string.widget_unavailable); color=AMBER; }
            else status=context.getString(R.string.widget_waiting);
        } else {
            ZoneId zone=ZoneId.of(snapshot.timezone);
            DateTimeFormatter time=DateTimeFormatter.ofPattern("dd.MM HH:mm",locale).withZone(zone);
            String fetched=time.format(Instant.ofEpochMilli(snapshot.fetchedAt));
            String valid=time.format(Instant.ofEpochMilli(snapshot.validAt));
            String times=context.getString(R.string.widget_times,valid,fetched);
            if (snapshot.stale(now)) {
                status=context.getString(R.string.widget_stale,times);
                color=AMBER;
            } else if (state.failed) {
                status=context.getString(R.string.widget_cached,times);
                color=AMBER;
            } else if (state.pending) {
                status=context.getString(R.string.widget_refresh_pending,times);
            } else status=times;
        }
        view.setTextViewText(R.id.widget_status,status);
        view.setTextColor(R.id.widget_status,color);
        AppWidgetManager.getInstance(context).updateAppWidget(id,view);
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
