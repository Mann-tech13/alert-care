package com.carecircle.dev;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import java.io.IOException;
import java.lang.ref.WeakReference;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.CookieJar;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

@CapacitorPlugin(name = "CareCircleNative", permissions =
    @Permission(alias = "notifications", strings = Manifest.permission.POST_NOTIFICATIONS))
public final class CareNativePlugin extends Plugin {
    private static final Pattern ALERT_ID = Pattern.compile("(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$");
    private static WeakReference<CareNativePlugin> active = new WeakReference<>(null);
    private static String pendingAlert;
    private static final MediaType JSON = MediaType.get("application/json");
    private final OkHttpClient http = new OkHttpClient.Builder()
        .cookieJar(CookieJar.NO_COOKIES)
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .connectTimeout(5, TimeUnit.SECONDS).callTimeout(12, TimeUnit.SECONDS).build();
    private SecureSessionStore session;

    @Override public void load() {
        session = new SecureSessionStore(getContext());
        synchronized (CareNativePlugin.class) {
            active = new WeakReference<>(this);
        }
    }

    static boolean validAlertId(String id) { return id != null && ALERT_ID.matcher(id).matches(); }

    static synchronized void takeIntent(Intent intent) {
        if (intent == null) return;
        String id = intent.getStringExtra("alertId");
        intent.removeExtra("alertId");
        if (validAlertId(id)) {
            pendingAlert = id;
            notifyActive("notificationTap");
        }
    }

    static synchronized void notifyActive(String name) {
        CareNativePlugin plugin = active.get();
        if (plugin != null) plugin.getActivity().runOnUiThread(() -> plugin.notifyListeners(name, new JSObject()));
    }

    @PluginMethod public void takeNotification(PluginCall call) {
        synchronized (CareNativePlugin.class) {
            JSObject result = new JSObject();
            if (pendingAlert != null) result.put("alertId", pendingAlert);
            pendingAlert = null;
            call.resolve(result);
        }
    }

    @PluginMethod public void request(PluginCall call) {
        String path = call.getString("path");
        String method = call.getString("method");
        HttpUrl base = HttpUrl.parse(BuildConfig.CARE_API_ORIGIN);
        if (base == null || path == null || !path.startsWith("/api/v1/") || path.contains("\\")
            || method == null || !method.matches("GET|POST|PATCH|DELETE")) {
            call.reject("The Android API is unavailable.");
            return;
        }
        HttpUrl url = base.resolve(path);
        if (url == null || !url.host().equals(base.host()) || url.port() != base.port()
            || !url.scheme().equals(base.scheme()) || !url.encodedPath().startsWith("/api/v1/")
            || url.fragment() != null || (!BuildConfig.DEBUG && !url.isHttps())) {
            call.reject("The Android API request is unavailable.");
            return;
        }
        String data = call.getString("body");
        String credential = call.getString("accessToken");
        String key = call.getString("idempotencyKey");
        if (credential != null && !credential.matches("cca1_[A-Za-z0-9_-]{43}")
            || key != null && !key.matches("[A-Za-z0-9_-]{1,128}")) {
            call.reject("Invalid Android API request.");
            return;
        }
        Request.Builder request = new Request.Builder().url(url)
            .header("Accept", "application/json")
            .header("X-CareCircle-Transport", "android");
        if (credential != null) request.header("Authorization", "Bearer " + credential);
        if (key != null) request.header("Idempotency-Key", key);
        RequestBody body = data != null ? RequestBody.create(data, JSON)
            : method.equals("POST") || method.equals("PATCH") ? RequestBody.create(new byte[0], null) : null;
        http.newCall(request.method(method, body).build()).enqueue(new Callback() {
            @Override public void onFailure(Call request, IOException failure) {
                call.reject("Could not connect to CareCircle.");
            }
            @Override public void onResponse(Call request, Response response) {
                try (response) {
                    JSObject result = new JSObject();
                    result.put("status", response.code());
                    result.put("body", response.body() == null ? "" : response.peekBody(4 * 1024 * 1024).string());
                    result.put("requestId", response.header("X-Request-Id"));
                    result.put("retryAfter", response.header("Retry-After"));
                    call.resolve(result);
                } catch (IOException failure) {
                    call.reject("Could not read the CareCircle response.");
                }
            }
        });
    }

    @PluginMethod public void loadSession(PluginCall call) {
        try {
            JSObject result = new JSObject();
            String record = session.load();
            if (record != null) result.put("record", record);
            call.resolve(result);
        } catch (Exception failure) { call.reject("Protected session storage is unavailable."); }
    }

    @PluginMethod public void replaceSession(PluginCall call) {
        try { session.replace(call.getString("record")); call.resolve(); }
        catch (Exception failure) { call.reject("Protected session storage is unavailable."); }
    }

    @PluginMethod public void clearSession(PluginCall call) {
        try { session.clear(); call.resolve(); }
        catch (Exception failure) { call.reject("Protected session storage is unavailable."); }
    }

    private SharedPreferences install() {
        return getContext().getSharedPreferences("carecircle_installation", Context.MODE_PRIVATE);
    }

    private static final String PERMISSION = Manifest.permission.POST_NOTIFICATIONS;

    @PluginMethod public void notificationsState(PluginCall call) {
        SharedPreferences state = install();
        String id = state.getString("id", null);
        if (id == null) {
            id = UUID.randomUUID().toString();
            if (!state.edit().putString("id", id).commit()) { call.reject("Installation identity unavailable."); return; }
        }
        NotificationManager manager = getContext().getSystemService(NotificationManager.class);
        boolean granted = manager.areNotificationsEnabled() &&
            (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED);
        boolean prompted = state.getBoolean("prompted", false);
        boolean configured = !FirebaseApp.getApps(getContext()).isEmpty();
        boolean deactivated = state.getBoolean("deactivated", false);
        JSObject value = new JSObject();
        value.put("installationKey", id);
        value.put("permission", granted ? "GRANTED" : Build.VERSION.SDK_INT >= 33 && !prompted ? "NOT_REQUESTED" : "DENIED");
        value.put("settingsRequired", !granted && (Build.VERSION.SDK_INT < 33 ||
            (prompted && !getActivity().shouldShowRequestPermissionRationale(PERMISSION))));
        value.put("configured", configured);
        value.put("deactivated", deactivated);
        value.put("registeredId", state.getString("registeredId", null));
        value.put("registeredUser", state.getString("registeredUser", null));
        if (!configured || !granted || deactivated || !Boolean.TRUE.equals(call.getBoolean("includeToken"))) {
            call.resolve(value);
            return;
        }
        AtomicBoolean finished = new AtomicBoolean();
        Handler handler = new Handler(Looper.getMainLooper());
        Runnable timeout = () -> { if (finished.compareAndSet(false, true)) call.resolve(value); };
        handler.postDelayed(timeout, 8000);
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
            handler.removeCallbacks(timeout);
            if (!finished.compareAndSet(false, true)) return;
            if (task.isSuccessful()) value.put("token", task.getResult());
            call.resolve(value);
        });
    }

    @PluginMethod public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve();
            return;
        }
        if (install().getBoolean("prompted", false)) { call.resolve(); return; }
        if (!install().edit().putBoolean("prompted", true).commit()) {
            call.reject("Notification permission settings are unavailable.");
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionResult");
    }

    @PermissionCallback private void notificationPermissionResult(PluginCall call) {
        call.resolve();
    }

    @PluginMethod public void openNotificationSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        getActivity().startActivity(intent);
        call.resolve();
    }

    @PluginMethod public void deactivateRegistration(PluginCall call) {
        boolean deactivate = Boolean.TRUE.equals(call.getBoolean("deactivated"));
        SharedPreferences.Editor edit = install().edit().putBoolean("deactivated", deactivate);
        if (!deactivate) edit.remove("registeredId").remove("registeredUser");
        if (edit.commit())
            call.resolve();
        else call.reject("Installation setting unavailable.");
    }

    @PluginMethod public void rememberRegistration(PluginCall call) {
        String id = call.getString("id");
        String user = call.getString("userId");
        if (!validAlertId(id) || !validAlertId(user)
            || !install().edit().putString("registeredId", id).putString("registeredUser", user).commit()) {
            call.reject("Installation setting unavailable.");
        } else call.resolve();
    }

    @PluginMethod public void clearNotifications(PluginCall call) {
        synchronized (CareNativePlugin.class) { pendingAlert = null; }
        getContext().getSystemService(NotificationManager.class).cancelAll();
        install().edit().remove("registeredId").remove("registeredUser").commit();
        call.resolve();
    }

    @Override public Boolean shouldOverrideLoad(Uri url) {
        if ("https".equals(url.getScheme()) && "localhost".equals(url.getHost())
            && url.getPort() == -1 && url.getUserInfo() == null) return null;
        if ("https".equals(url.getScheme()) && url.getHost() != null && url.getUserInfo() == null) {
            try { getActivity().startActivity(new Intent(Intent.ACTION_VIEW, url)); }
            catch (android.content.ActivityNotFoundException ignored) { /* No external browser is available. */ }
        }
        return true;
    }
}
