package app.ritm.habits;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.provider.Settings;
import android.app.NotificationManager;
import android.net.Uri;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static MainActivity foreground;
    private static final ExecutorService cloud = Executors.newFixedThreadPool(2);
    private WebView view;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(0xff161c19);
        getWindow().setNavigationBarColor(0xff161c19);
        ReminderReceiver.channel(this);
        view = new WebView(this);
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setDomStorageEnabled(true);
        view.getSettings().setAllowFileAccess(false);
        view.getSettings().setAllowContentAccess(false);
        view.getSettings().setBlockNetworkLoads(true);
        view.addJavascriptInterface(new Bridge(), "AndroidReminders");
        setContentView(view);
        view.loadUrl("file:///android_asset/index.html");
    }

    @Override protected void onResume() { super.onResume(); foreground = this; }

    @Override protected void onPause() { foreground = null; super.onPause(); }

    static boolean showAlarm(Intent intent) {
        if (foreground == null) return false;
        foreground.startActivity(intent);
        return true;
    }

    public final class Bridge {
        @JavascriptInterface public boolean openUpdate(String tag) {
            if (tag == null || !tag.matches("v?\\d{1,8}\\.\\d{1,8}(?:\\.\\d{1,8})?")) return false;
            Uri url = Uri.parse("https://github.com/Repi-pepi/Ritm/releases/download/" + tag + "/Ritm.apk");
            runOnUiThread(() -> startActivity(new Intent(Intent.ACTION_VIEW, url)));
            return true;
        }
        @JavascriptInterface public void exactAlarmAccess() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 31 && !getSystemService(AlarmManager.class).canScheduleExactAlarms()) {
                    startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                        Uri.parse("package:" + getPackageName())));
                } else {
                    android.widget.Toast.makeText(MainActivity.this, "Точные будильники разрешены", android.widget.Toast.LENGTH_SHORT).show();
                }
            });
        }
        @JavascriptInterface public boolean openGoogle(String value) {
            Uri url = Uri.parse(value);
            if (!"https".equals(url.getScheme()) || !"accounts.google.com".equals(url.getHost())
                || !"/o/oauth2/v2/auth".equals(url.getPath()) || url.getUserInfo() != null
                || (url.getPort() != -1 && url.getPort() != 443)) return false;
            runOnUiThread(() -> startActivity(new Intent(Intent.ACTION_VIEW, url)));
            return true;
        }

        @JavascriptInterface public void cloudRequest(String id, String address, String method, String data, String token) {
            cloud.execute(() -> {
                int status = 0;
                String result = "";
                HttpURLConnection conn = null;
                try {
                    URL url = new URL(address);
                    if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null) throw new IllegalArgumentException();
                    if (!("GET".equals(method) || "POST".equals(method) || "DELETE".equals(method))) throw new IllegalArgumentException();
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setConnectTimeout(10000);
                    conn.setReadTimeout(10000);
                    conn.setInstanceFollowRedirects(false);
                    conn.setRequestMethod(method);
                    if (!token.isEmpty()) conn.setRequestProperty("Authorization", "Bearer " + token);
                    if ("POST".equals(method)) {
                        byte[] bytes = data.getBytes(StandardCharsets.UTF_8);
                        conn.setRequestProperty("Content-Type", "application/json");
                        conn.setDoOutput(true);
                        conn.setFixedLengthStreamingMode(bytes.length);
                        try (java.io.OutputStream out = conn.getOutputStream()) { out.write(bytes); }
                    }
                    status = conn.getResponseCode();
                    try (InputStream input = status < 400 ? conn.getInputStream() : conn.getErrorStream()) {
                        if (input != null) {
                            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                            byte[] bytes = new byte[8192];
                            for (int count; (count = input.read(bytes)) != -1;) {
                                if (buffer.size() + count > 2200000) throw new IllegalArgumentException();
                                buffer.write(bytes, 0, count);
                            }
                            result = new String(buffer.toByteArray(), StandardCharsets.UTF_8);
                        }
                    }
                } catch (Exception error) {
                    status = 0;
                } finally {
                    if (conn != null) conn.disconnect();
                }
                String response = "{\"status\":" + status + ",\"body\":" + JSONObject.quote(result) + "}";
                runOnUiThread(() -> {
                    if (!isDestroyed()) view.evaluateJavascript("window.ritmCloudResult?.("
                        + JSONObject.quote(id) + "," + JSONObject.quote(response) + ")", null);
                });
            });
        }

        @JavascriptInterface public String installedVersion() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (PackageManager.NameNotFoundException error) {
                throw new IllegalStateException(error);
            }
        }
        @JavascriptInterface public void alarmAccess() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 34) {
                    startActivity(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                        Uri.parse("package:" + getPackageName())));
                } else {
                    startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
                }
            });
        }
        @JavascriptInterface public void sync(String json) {
            runOnUiThread(() -> ReminderReceiver.replace(MainActivity.this, json));
        }

        @JavascriptInterface public void enable() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    if (getPreferences(0).getBoolean("asked", false) && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
                        startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
                    } else {
                        getPreferences(0).edit().putBoolean("asked", true).apply();
                        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
                    }
                }
            });
        }
    }
}
