package pl.atmosphere.mobile;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.text.InputFilter;
import android.view.Gravity;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.inputmethod.InputMethodManager;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class WidgetConfigActivity extends Activity {
    private final ExecutorService executor=Executors.newSingleThreadExecutor();
    private int widgetId=AppWidgetManager.INVALID_APPWIDGET_ID;
    private boolean destroyed;
    private Button searchButton;
    private TextView message;
    private EditText query;
    private ListView results;
    private List<WidgetForecast.City> cities=new ArrayList<>();

    private int dp(int value) { return Math.round(value*getResources().getDisplayMetrics().density); }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        widgetId=getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,AppWidgetManager.INVALID_APPWIDGET_ID);
        Intent result=new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,widgetId);
        setResult(RESULT_CANCELED,result);
        if (!WeatherWidgetProvider.owns(this,widgetId)) { finish(); return; }

        LinearLayout outer=new LinearLayout(this);
        outer.setOrientation(LinearLayout.VERTICAL);
        outer.setBackgroundColor(getColor(R.color.surface));
        outer.setPadding(dp(20),dp(16),dp(20),dp(16));
        setContentView(outer);
        boolean light=(getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)!=Configuration.UI_MODE_NIGHT_YES;
        if (Build.VERSION.SDK_INT>=Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
            WindowInsetsController controller=getWindow().getInsetsController();
            if (controller!=null) {
                int mask=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(light?mask:0,mask);
            }
            outer.setOnApplyWindowInsetsListener((view,insets)->{
                Insets safe=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                outer.setPadding(safe.left+dp(20),safe.top+dp(16),safe.right+dp(20),safe.bottom+dp(16));
                return insets;
            });
            outer.requestApplyInsets();
        }

        TextView title=new TextView(this);
        title.setText(R.string.widget_config_title);
        title.setTextColor(getColor(R.color.title));
        title.setTextSize(24);
        outer.addView(title);
        TextView explain=new TextView(this);
        explain.setText(R.string.widget_config_help);
        explain.setTextColor(getColor(R.color.subtitle));
        explain.setTextSize(14);
        outer.addView(explain);

        WidgetForecast.City previous=new WidgetStore(this).city(widgetId);
        if (previous!=null) {
            Button keep=new Button(this);
            keep.setText(getString(R.string.widget_keep,previous.name));
            keep.setAllCaps(false);
            keep.setOnClickListener(v->select(previous));
            outer.addView(keep);
        }
        LinearLayout search=new LinearLayout(this);
        search.setGravity(Gravity.CENTER_VERTICAL);
        query=new EditText(this);
        query.setHint(R.string.widget_search_hint);
        query.setSingleLine(true);
        query.setFilters(new InputFilter[]{new InputFilter.LengthFilter(100)});
        query.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);
        query.setOnEditorActionListener((v,action,event)->{
            if (action==android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH) { search(); return true; }
            return false;
        });
        search.addView(query,new LinearLayout.LayoutParams(0,-2,1));
        searchButton=new Button(this);
        searchButton.setText(R.string.widget_search);
        searchButton.setAllCaps(false);
        searchButton.setOnClickListener(v->search());
        search.addView(searchButton);
        outer.addView(search);
        message=new TextView(this);
        message.setTextColor(getColor(R.color.subtitle));
        message.setText(R.string.widget_search_prompt);
        outer.addView(message);
        results=new ListView(this);
        results.setOnItemClickListener((parent,view,position,id)->{
            if (position>=0 && position<cities.size()) select(cities.get(position));
        });
        outer.addView(results,new LinearLayout.LayoutParams(-1,0,1));
    }

    private void search() {
        if (!searchButton.isEnabled()) return;
        String value=query.getText().toString().trim();
        if (value.length()<2) { message.setText(R.string.widget_search_prompt); return; }
        InputMethodManager keyboard=getSystemService(InputMethodManager.class);
        if (keyboard!=null) keyboard.hideSoftInputFromWindow(query.getWindowToken(),0);
        searchButton.setEnabled(false);
        message.setText(R.string.loading);
        results.setAdapter(null);
        cities.clear();
        final String language=getResources().getConfiguration().getLocales().get(0).getLanguage();
        executor.execute(()->{
            List<WidgetForecast.City> found=null;
            try { found=WidgetApi.search(value,language); }
            catch (Exception unavailable) { /* show explicit failure on main thread */ }
            final List<WidgetForecast.City> matches=found;
            runOnUiThread(()->{
                if (destroyed || isFinishing()) return;
                searchButton.setEnabled(true);
                if (matches==null) { message.setText(R.string.widget_search_error); return; }
                cities=matches;
                ArrayList<String> labels=new ArrayList<>();
                for (WidgetForecast.City city:cities) labels.add(city.label());
                results.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_list_item_1,labels));
                message.setText(matches.isEmpty()?R.string.widget_search_empty:R.string.widget_select);
            });
        });
    }

    private void select(WidgetForecast.City city) {
        if (!WeatherWidgetProvider.owns(this,widgetId)) { finish(); return; }
        WidgetStore store=new WidgetStore(this);
        if (!store.saveCity(widgetId,city,WeatherWidgetProvider.ids(this))) {
            message.setText(R.string.widget_city_limit);
            return;
        }
        store.requestRefresh(city,System.currentTimeMillis());
        WeatherWidgetProvider.renderAll(this);
        WidgetJobs.schedule(this);
        setResult(RESULT_OK,new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,widgetId));
        finish();
    }

    @Override protected void onDestroy() {
        destroyed=true;
        executor.shutdownNow();
        super.onDestroy();
    }
}
