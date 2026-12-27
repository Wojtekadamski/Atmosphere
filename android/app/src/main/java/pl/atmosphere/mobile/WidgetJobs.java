package pl.atmosphere.mobile;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.net.Network;
import android.os.Build;

import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;

public final class WidgetJobs extends JobService {
    private static final int JOB_ID=17061;
    private final ExecutorService executor=Executors.newSingleThreadExecutor();
    private Future<?> running;
    private AtomicBoolean stopped;

    static boolean hasDue(Context context) {
        WidgetStore store=new WidgetStore(context);
        long now=System.currentTimeMillis();
        for (WidgetForecast.City city:store.uniqueCities(WeatherWidgetProvider.ids(context)).values())
            if (store.state(city).due(now)) return true;
        return false;
    }

    static void schedule(Context context) {
        if (!hasDue(context)) return;
        JobScheduler scheduler=context.getSystemService(JobScheduler.class);
        if (scheduler==null || scheduler.getPendingJob(JOB_ID)!=null) return;
        scheduler.schedule(new JobInfo.Builder(JOB_ID,new ComponentName(context,WidgetJobs.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setBackoffCriteria(30_000L,JobInfo.BACKOFF_POLICY_LINEAR)
            .build());
    }

    static void cancel(Context context) {
        JobScheduler scheduler=context.getSystemService(JobScheduler.class);
        if (scheduler!=null) scheduler.cancel(JOB_ID);
    }

    @Override public boolean onStartJob(JobParameters params) {
        final AtomicBoolean token=new AtomicBoolean(false);
        stopped=token;
        final Context context=getApplicationContext();
        final Network network=Build.VERSION.SDK_INT>=Build.VERSION_CODES.P ? params.getNetwork() : null;
        running=executor.submit(()->{
            try {
                WidgetStore store=new WidgetStore(context);
                Map<String,WidgetForecast.City> cities=store.uniqueCities(WeatherWidgetProvider.ids(context));
                int attempted=0;
                for (WidgetForecast.City city:cities.values()) {
                    if (token.get() || Thread.currentThread().isInterrupted() || attempted>=WidgetForecast.CITY_LIMIT) break;
                    if (!store.uniqueCities(WeatherWidgetProvider.ids(context)).containsKey(city.key())) continue;
                    if (!store.beginAttempt(city,System.currentTimeMillis())) continue;
                    attempted++;
                    WidgetForecast.Snapshot snapshot=null;
                    try { snapshot=WidgetApi.weather(city,network); }
                    catch (Exception unavailable) { /* retain last explicitly labeled forecast */ }
                    store.complete(city,snapshot,WeatherWidgetProvider.ids(context));
                    WeatherWidgetProvider.renderAll(context);
                }
            } finally {
                // A new user request may arrive during this job: coalesce it into one reschedule.
                if (!token.get()) jobFinished(params,hasDue(context));
            }
        });
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        if (stopped!=null) stopped.set(true);
        if (running!=null) running.cancel(true);
        return true;
    }

    @Override public void onDestroy() {
        if (stopped!=null) stopped.set(true);
        executor.shutdownNow();
        super.onDestroy();
    }
}
