package pl.atmosphere.mobile;

import android.Manifest;
import android.app.Activity;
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
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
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

public final class MainActivity extends Activity {
    private static final int REQUEST_LOCATION = 100;
    private FrameLayout root;
    private WebView web;
    private ProgressBar progress;
    private LinearLayout errorView;
    private boolean failed;
    private String pendingOrigin;
    private GeolocationPermissions.Callback pendingLocation;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.surface));
        setContentView(root);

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

        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.surface));
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        configureWebView();

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setContentDescription(getString(R.string.loading));
        root.addView(progress, new FrameLayout.LayoutParams(-1, dp(4), Gravity.TOP));
        createErrorView();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }

        // Intentionally load the known origin rather than any URL in the launch intent.
        openHome();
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
        root.addView(errorView, new FrameLayout.LayoutParams(-1, -1));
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
        resolveLocation(false);
        if (web != null) {
            web.stopLoading();
            root.removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}
