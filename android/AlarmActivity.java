package app.ritm.habits;

import android.app.Activity;
import android.app.NotificationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public final class AlarmActivity extends Activity {
    private WebView view;
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        view = new WebView(this);
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setMediaPlaybackRequiresUserGesture(false);
        view.getSettings().setAllowFileAccess(false);
        view.getSettings().setAllowContentAccess(false);
        view.getSettings().setBlockNetworkLoads(true);
        view.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView web, android.webkit.WebResourceRequest request) {
                return true;
            }
        });
        view.addJavascriptInterface(new Controls(), "AndroidAlarm");
        setContentView(view);
        Uri.Builder page = Uri.parse("file:///android_asset/alarm.html").buildUpon();
        for (String key : new String[]{"title", "time", "color"}) {
            String value = getIntent().getStringExtra(key);
            if (value != null) page.appendQueryParameter(key, value);
        }
        view.loadUrl(page.build().toString());
    }

    public final class Controls {
        @JavascriptInterface public void dismiss() { runOnUiThread(AlarmActivity.this::finish); }
    }

    @Override protected void onDestroy() {
        getSystemService(NotificationManager.class).cancel(getIntent().getStringExtra("habitId"), 1);
        if (view != null) {
            setContentView(new View(this));
            view.destroy();
        }
        super.onDestroy();
    }
}
