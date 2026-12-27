package pl.atmosphere.mobile;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final int REQUEST_LOCATION = 100;
    private static final long AUTO_UPDATE_INTERVAL = 24 * 60 * 60 * 1000L;
    private static final long MANUAL_UPDATE_INTERVAL = 30_000L;
    private final ExecutorService updateExecutor = Executors.newSingleThreadExecutor();
    private FrameLayout root;
    private FrameLayout content;
    private WebView web;
    private ProgressBar progress;
    private LinearLayout errorView;
    private boolean failed;
    private String pendingOrigin;
    private GeolocationPermissions.Callback pendingLocation;
    private boolean updateRunning;
    private boolean manualRequested;
    private boolean autoAttempted;
    private boolean activityVisible;
    private boolean activityDestroyed;
    private boolean cachedCheck;
    private ReleaseUpdates.Release cachedUpdate;
    private long lastCheckElapsed = -MANUAL_UPDATE_INTERVAL;
    private AlertDialog updateDialog;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.surface));
        setContentView(root);
        boolean lightBars = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
            != Configuration.UI_MODE_NIGHT_YES;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(lightBars ? mask : 0, mask);
            }
        } else {
            // The navigation-bar theme attribute needs API 27; the flag works on API 26.
            int flags = getWindow().getDecorView().getSystemUiVisibility();
            int mask = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            getWindow().getDecorView().setSystemUiVisibility(lightBars ? flags | mask : flags & ~mask);
        }

        // Reserve system bars, display cutouts and the keyboard on edge-to-edge Android.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars() |
                    WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return insets;
            });
            root.requestApplyInsets();
        }

        LinearLayout shell = new LinearLayout(this);
        shell.setOrientation(LinearLayout.VERTICAL);
        root.addView(shell, new FrameLayout.LayoutParams(-1, -1));
        content = new FrameLayout(this);
        shell.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
        createUpdateFooter(shell);

        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.surface));
        content.addView(web, new FrameLayout.LayoutParams(-1, -1));
        configureWebView();

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setContentDescription(getString(R.string.loading));
        content.addView(progress, new FrameLayout.LayoutParams(-1, dp(4), Gravity.TOP));
        createErrorView();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }

        // Intentionally load the known origin rather than any URL in the launch intent.
        openHome();
    }

    private void createUpdateFooter(LinearLayout shell) {
        LinearLayout footer = new LinearLayout(this);
        footer.setOrientation(LinearLayout.HORIZONTAL);
        footer.setGravity(Gravity.CENTER_VERTICAL);
        footer.setPadding(dp(12), 0, dp(6), 0);
        footer.setBackgroundColor(getColor(R.color.surface));
        TextView version = new TextView(this);
        version.setTextColor(getColor(R.color.subtitle));
        version.setTextSize(12);
        String versionName = "";
        try {
            versionName = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException ignored) {}
        version.setText(getString(R.string.native_version, versionName));
        footer.addView(version, new LinearLayout.LayoutParams(0, -2, 1));
        Button check = new Button(this, null, android.R.attr.borderlessButtonStyle);
        check.setText(R.string.check_updates);
        check.setTextSize(12);
        check.setAllCaps(false);
        check.setMinHeight(dp(48));
        check.setOnClickListener(v -> checkForUpdate(true));
        footer.addView(check, new LinearLayout.LayoutParams(-2, dp(48)));
        shell.addView(footer, new LinearLayout.LayoutParams(-1, dp(48)));
    }

    private long installedVersionCode() throws PackageManager.NameNotFoundException {
        PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return info.getLongVersionCode();
        return info.versionCode;
    }

    private void checkForUpdate(boolean manual) {
        if (!ReleaseUpdates.STABLE_PACKAGE.equals(getPackageName())) {
            if (manual) {
                new AlertDialog.Builder(this).setTitle(R.string.check_updates)
                    .setMessage(R.string.update_beta_info).setPositiveButton(android.R.string.ok, null).show();
            }
            return;
        }
        if (updateRunning) {
            if (manual) {
                manualRequested = true;
                Toast.makeText(this, R.string.update_checking, Toast.LENGTH_SHORT).show();
            }
            return;
        }

        SharedPreferences prefs = getSharedPreferences("android_updates", MODE_PRIVATE);
        long now = System.currentTimeMillis();
        long lastAttempt = prefs.getLong("last_attempt", 0L);
        if (!manual && lastAttempt > 0 && now >= lastAttempt &&
            now - lastAttempt < AUTO_UPDATE_INTERVAL) return;

        if (manual && ((lastAttempt > 0 && now >= lastAttempt && now - lastAttempt < MANUAL_UPDATE_INTERVAL)
            || SystemClock.elapsedRealtime() - lastCheckElapsed < MANUAL_UPDATE_INTERVAL)) {
            if (cachedCheck) showUpdateResult(cachedUpdate, true);
            else Toast.makeText(this, R.string.update_wait, Toast.LENGTH_SHORT).show();
            return;
        }

        final long installed;
        try {
            installed = installedVersionCode();
        } catch (PackageManager.NameNotFoundException ignored) {
            if (manual) Toast.makeText(this, R.string.update_error, Toast.LENGTH_SHORT).show();
            return;
        }

        prefs.edit().putLong("last_attempt", now).apply();
        lastCheckElapsed = SystemClock.elapsedRealtime();
        updateRunning = true;
        manualRequested = manual;
        cachedCheck = false;
        if (manual) Toast.makeText(this, R.string.update_checking, Toast.LENGTH_SHORT).show();
        updateExecutor.execute(() -> {
            ReleaseUpdates.Release result = null;
            boolean success = false;
            try {
                result = ReleaseUpdates.fetch(installed);
                success = true;
            } catch (Exception ignored) {
                // A failed check must not interrupt weather data or produce an automatic warning.
            }
            final ReleaseUpdates.Release release = result;
            final boolean ok = success;
            runOnUiThread(() -> {
                updateRunning = false;
                boolean explicit = manualRequested;
                manualRequested = false;
                if (activityDestroyed || isFinishing()) return;
                cachedCheck = ok;
                cachedUpdate = release;
                if (!activityVisible) return;
                if (ok) showUpdateResult(release, explicit);
                else if (explicit) Toast.makeText(this, R.string.update_error, Toast.LENGTH_SHORT).show();
            });
        });
    }

    private void showUpdateResult(ReleaseUpdates.Release release, boolean explicit) {
        if (release == null) {
            if (explicit) Toast.makeText(this, R.string.update_current, Toast.LENGTH_LONG).show();
            return;
        }
        if (updateDialog != null && updateDialog.isShowing()) return;
        updateDialog = new AlertDialog.Builder(this)
            .setTitle(R.string.update_available)
            .setMessage(getString(R.string.update_description, release.versionName))
            .setNegativeButton(R.string.update_later, null)
            .setPositiveButton(R.string.update_download, (dialog, which) -> openBrowser(release.downloadUrl))
            .create();
        updateDialog.show();
    }

    @Override protected void onResume() {
        super.onResume();
        activityVisible = true;
        if (!autoAttempted) {
            autoAttempted = true;
            checkForUpdate(false);
        }
    }

    @Override protected void onPause() {
        activityVisible = false;
        super.onPause();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void configureWebView() {
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true); // React application; no native JavaScript bridge.
        settings.setDomStorageEnabled(true); // Favorite cities and display preferences.
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setUserAgentString(settings.getUserAgentString() + " AtmosphereAndroid/1");
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (OriginPolicy.trusted(url)) return false;
                // Untrusted content never becomes an in-app page. Explicit HTTPS taps go
                // to the user's browser; automatic redirects and custom schemes are denied.
                if (request.isForMainFrame()) {
                    if (request.hasGesture() && OriginPolicy.externalHttps(url)) {
                        openBrowser(url);
                    } else {
                        showError();
                    }
                }
                return true;
            }

            @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
                if (!OriginPolicy.trusted(url)) {
                    view.stopLoading();
                    showError();
                    return;
                }
                if (!failed) progress.setVisibility(View.VISIBLE);
            }

            @Override public void onPageFinished(WebView view, String url) {
                progress.setVisibility(View.GONE);
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showError();
            }

            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse error) {
                if (request.isForMainFrame()) showError();
            }

            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel(); // Never allow invalid or untrusted TLS certificates.
                showError();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int value) {
                progress.setProgress(value);
                if (value >= 100 || failed) progress.setVisibility(View.GONE);
            }

            @Override public void onPermissionRequest(PermissionRequest request) {
                request.deny(); // The website does not need camera/microphone/other access.
            }

            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                // Location is requested by the existing GPS control, not on application startup.
                if (!OriginPolicy.trusted(origin) || pendingLocation != null) {
                    callback.invoke(origin, false, false);
                } else if (hasLocationPermission()) {
                    callback.invoke(origin, true, false);
                } else {
                    pendingOrigin = origin;
                    pendingLocation = callback;
                    requestPermissions(new String[] { Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION }, REQUEST_LOCATION);
                }
            }

            @Override public void onGeolocationPermissionsHidePrompt() {
                resolveLocation(false);
            }
        });
    }

    private boolean hasLocationPermission() {
        return checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
               checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == REQUEST_LOCATION) resolveLocation(hasLocationPermission());
    }

    private void resolveLocation(boolean allow) {
        GeolocationPermissions.Callback callback = pendingLocation;
        String origin = pendingOrigin;
        pendingLocation = null;
        pendingOrigin = null;
        if (callback != null) callback.invoke(origin, allow && OriginPolicy.trusted(origin), false);
    }

    private void createErrorView() {
        errorView = new LinearLayout(this);
        errorView.setOrientation(LinearLayout.VERTICAL);
        errorView.setGravity(Gravity.CENTER);
        errorView.setPadding(dp(24), dp(24), dp(24), dp(24));
        errorView.setBackgroundColor(getColor(R.color.surface));
        TextView title = new TextView(this);
        title.setText(R.string.error_title);
        title.setTextColor(getColor(R.color.title));
        title.setTextSize(24);
        title.setGravity(Gravity.CENTER);
        errorView.addView(title);
        TextView message = new TextView(this);
        message.setText(R.string.error_message);
        message.setTextColor(getColor(R.color.subtitle));
        message.setTextSize(16);
        message.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams messageParams = new LinearLayout.LayoutParams(-1, -2);
        messageParams.setMargins(0, dp(12), 0, dp(18));
        errorView.addView(message, messageParams);
        Button retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setOnClickListener(v -> openHome());
        errorView.addView(retry);
        Button browser = new Button(this);
        browser.setText(R.string.open_browser);
        browser.setOnClickListener(v -> openBrowser(OriginPolicy.HOME));
        errorView.addView(browser);
        errorView.setVisibility(View.GONE);
        content.addView(errorView, new FrameLayout.LayoutParams(-1, -1));
    }

    private void showError() {
        failed = true;
        progress.setVisibility(View.GONE);
        web.setVisibility(View.INVISIBLE);
        errorView.setVisibility(View.VISIBLE);
        resolveLocation(false);
    }

    private void openHome() {
        web.stopLoading();
        failed = false;
        errorView.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        progress.setProgress(0);
        progress.setVisibility(View.VISIBLE);
        web.loadUrl(OriginPolicy.HOME);
    }

    private void openBrowser(String url) {
        if (!OriginPolicy.trusted(url) && !OriginPolicy.externalHttps(url)) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (ActivityNotFoundException ignored) {
            Toast.makeText(this, R.string.browser_missing, Toast.LENGTH_SHORT).show();
        }
    }

    @Override public void onBackPressed() {
        goBack();
    }

    private void goBack() {
        if (!failed && web.canGoBack()) web.goBack();
        else finish();
    }

    @Override protected void onDestroy() {
        activityDestroyed = true;
        updateExecutor.shutdownNow();
        if (updateDialog != null) updateDialog.dismiss();
        resolveLocation(false);
        if (web != null) {
            web.stopLoading();
            content.removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}
