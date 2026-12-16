package tj.burger.courier;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;

import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

public class CourierLocationService extends Service implements LocationListener {
    private static final String CHANNEL = "courier-location";
    private static final String STOP = "tj.burger.courier.STOP_LOCATION";
    private static final int NOTIFICATION_ID = 304;
    private static final long MOVING_MS = 7_000;
    private static final long STATIONARY_MS = 35_000;
    private static final long MAX_FIX_MS = 45_000;
    private static CourierLocationService running;
    static Consumer<JSObject> observer;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private final ArrayList<Runnable> stopCallbacks = new ArrayList<>();
    private final Runnable tick = this::tick;
    private LocationManager location;
    private ConnectivityManager connectivity;
    private ConnectivityManager.NetworkCallback connectivityCallback;
    private Location latest;
    private Location sent;
    private String endpoint;
    private String token;
    private String order;
    private String status = "starting";
    private boolean tajik;
    private boolean stopping;
    private boolean inFlight;
    private long lastSent;
    private long lastCheck;
    private long retryAt;
    private long backoff = 5_000;
    private String updatedAt;

    static boolean hasLocation(Context context) {
        return ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean notificationsEnabled(Context context) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel channel = context.getSystemService(NotificationManager.class).getNotificationChannel(CHANNEL);
        return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    static boolean isStopping() {
        return running != null && running.stopping;
    }

    static JSObject snapshot() {
        return running == null ? new JSObject().put("active", false).put("status", "stopped") : running.current();
    }

    static void updateLanguage(String language) {
        if (running == null || running.stopping || !notificationsEnabled(running)) return;
        running.tajik = "tg".equals(language);
        running.getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, running.notification());
    }

    static void stopCurrent(boolean clear, Runnable callback) {
        if (running == null) {
            callback.run();
        } else {
            running.stopCallbacks.add(callback);
            running.finish(clear, "stopped");
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || STOP.equals(intent.getAction())) {
            if (running == this) finish(true, "stopped");
            else stopSelf();
            return START_NOT_STICKY;
        }
        if (running == this) return START_NOT_STICKY;

        running = this;
        order = intent.getStringExtra("order");
        tajik = "tg".equals(intent.getStringExtra("language"));
        token = intent.getStringExtra("token");
        endpoint = intent.getStringExtra("origin") + "/api/courier/orders/" + order;
        lastCheck = SystemClock.elapsedRealtime();
        if (!hasLocation(this) || !notificationsEnabled(this)) {
            finish(false, "permission");
            return START_NOT_STICKY;
        }
        try {
            Notification notice = notification();
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTIFICATION_ID, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTIFICATION_ID, notice);
            }
            location = getSystemService(LocationManager.class);
            connectivity = getSystemService(ConnectivityManager.class);
            observeConnectivity();
            startProviders();
            tick();
        } catch (RuntimeException error) {
            finish(true, "unavailable");
        }
        // Android не перезапускает отслеживание сам после остановки процесса.
        return START_NOT_STICKY;
    }

    private Notification notification() {
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, CourierStrings.channel(tajik), NotificationManager.IMPORTANCE_LOW));
        }
        int immutable = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), immutable);
        PendingIntent stop = PendingIntent.getService(this, 1,
            new Intent(this, CourierLocationService.class).setAction(STOP), immutable);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle(CourierStrings.title(tajik))
            .setContentText(CourierStrings.message(tajik))
            .setContentIntent(open)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setOngoing(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, CourierStrings.stop(tajik), stop)
            .build();
    }

    private void observeConnectivity() {
        connectivityCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network available) {
                main.post(() -> {
                    retryAt = 0;
                    if ("offline".equals(status)) lastSent = 0;
                    tick();
                });
            }

            @Override
            public void onLost(Network lost) {
                main.post(() -> {
                    if (!stopping && connectivity.getActiveNetwork() == null) publish("offline");
                });
            }
        };
        connectivity.registerDefaultNetworkCallback(connectivityCallback);
    }

    private void startProviders() {
        // LocationManager совместим с устройствами без Play Services. Сетевой провайдер
        // может дать первую точку, пока спутниковый приёмник ищет точное положение.
        for (String provider : new String[]{LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER}) {
            try {
                if (!location.getAllProviders().contains(provider)) continue;
                location.requestLocationUpdates(provider, MOVING_MS, 0, this, Looper.getMainLooper());
                Location cached = location.getLastKnownLocation(provider);
                if (fresh(cached, 8_000)) retain(cached);
            } catch (IllegalArgumentException | SecurityException ignored) {
                // При приблизительном разрешении спутниковый провайдер может быть недоступен.
            }
        }
    }

    @Override
    public void onLocationChanged(Location fix) {
        if (stopping || !fresh(fix, MAX_FIX_MS)) return;
        retain(fix);
        tick();
    }

    @Override
    public void onProviderEnabled(String provider) {
        if (!stopping) tick();
    }

    @Override
    public void onProviderDisabled(String provider) {
        if (!stopping && !providerEnabled()) {
            latest = null;
            publish("gps-disabled");
        }
    }

    @Override
    public void onStatusChanged(String provider, int state, Bundle extras) {}

    private boolean providerEnabled() {
        return location.isProviderEnabled(LocationManager.GPS_PROVIDER)
            || location.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
    }

    private static boolean fresh(Location fix, long maxAge) {
        if (fix == null || !fix.hasAccuracy() || fix.getAccuracy() < 0 || fix.getAccuracy() > 5_000) return false;
        long age = SystemClock.elapsedRealtime() - TimeUnit.NANOSECONDS.toMillis(fix.getElapsedRealtimeNanos());
        return age >= 0 && age <= maxAge;
    }

    private void retain(Location fix) {
        if (latest == null || (!fresh(latest, 12_000) && fix.getElapsedRealtimeNanos() > latest.getElapsedRealtimeNanos())
            || (fix.getElapsedRealtimeNanos() >= latest.getElapsedRealtimeNanos()
                && fix.getAccuracy() <= Math.max(100, latest.getAccuracy() * 1.5f))) {
            latest = fix;
        }
    }

    private void tick() {
        if (stopping) return;
        main.removeCallbacks(tick);
        if (!hasLocation(this) || !notificationsEnabled(this)) {
            finish(true, "permission");
            return;
        }
        main.postDelayed(tick, MOVING_MS);
        if (inFlight || SystemClock.elapsedRealtime() < retryAt) return;
        if (connectivity.getActiveNetwork() == null) {
            publish("offline");
            return;
        }

        long now = SystemClock.elapsedRealtime();
        boolean enabled = providerEnabled();
        if (!enabled) latest = null;
        Location fix = enabled && fresh(latest, MAX_FIX_MS) ? latest : null;
        boolean changed = fix != null && (sent == null || fix.getElapsedRealtimeNanos() > sent.getElapsedRealtimeNanos());
        boolean moved = changed && (sent == null || (fix.hasSpeed() && fix.getSpeed() >= 1.3f)
            || fix.distanceTo(sent) > Math.max(12, Math.min(45, fix.getAccuracy())));
        if (changed && (sent == null || now - lastSent >= (moved ? MOVING_MS : STATIONARY_MS))) {
            runRequest(fix);
        } else if (now - lastCheck >= STATIONARY_MS + MOVING_MS) {
            runRequest(null);
        } else if (fix == null) {
            publish(enabled ? "waiting-fix" : "gps-disabled");
        }
    }

    private void runRequest(Location fix) {
        inFlight = true;
        lastCheck = SystemClock.elapsedRealtime();
        network.execute(() -> {
            Response response;
            try {
                JSONObject body = null;
                if (fix != null) {
                    long age = SystemClock.elapsedRealtime() - TimeUnit.NANOSECONDS.toMillis(fix.getElapsedRealtimeNanos());
                    body = new JSONObject().put("latitude", fix.getLatitude()).put("longitude", fix.getLongitude())
                        .put("accuracy", fix.getAccuracy()).put("fixAgeMs", age);
                }
                response = request(fix == null ? "GET" : "POST", body);
            } catch (Exception error) {
                response = new Response(0, null);
            }
            Response result = response;
            main.post(() -> onResult(fix, result));
        });
    }

    private void onResult(Location fix, Response response) {
        inFlight = false;
        if (stopping) return;
        int code = response.code;
        if (code == 401 || code == 403 || code == 404 || code == 409) {
            finish(false, "ended");
        } else if (code == 422 && fix != null) {
            if (latest == fix) latest = null;
            publish("waiting-fix");
        } else if (code >= 200 && code < 300 && response.json != null) {
            backoff = 5_000;
            retryAt = 0;
            if (fix != null) {
                sent = fix;
                lastSent = SystemClock.elapsedRealtime();
                updatedAt = response.json.optString("updatedAt", updatedAt);
                publish("live");
            } else {
                JSONObject job = response.json.optJSONObject("order");
                if (job == null || !"Дар роҳ".equals(job.optString("status")) || job.optBoolean("received")) {
                    finish(true, "ended");
                } else {
                    publish(providerEnabled() ? "waiting-fix" : "gps-disabled");
                }
            }
        } else {
            retryAt = SystemClock.elapsedRealtime() + backoff;
            backoff = Math.min(45_000, backoff * 2);
            publish("offline");
            // Только результат запроса. URL, идентификаторы, токен и координаты сюда не попадают.
            Log.i("CourierLocation", "Upload/control unavailable, status=" + code);
        }
    }

    private Response request(String method, JSONObject body) throws Exception {
        URL url = new URL(endpoint + ("GET".equals(method) ? "" : "/location"));
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod(method);
            connection.setConnectTimeout(9_000);
            connection.setReadTimeout(9_000);
            connection.setRequestProperty("Authorization", "Bearer " + token);
            connection.setRequestProperty("Accept", "application/json");
            if (body != null) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                byte[] data = body.toString().getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(data.length);
                try (var out = connection.getOutputStream()) {
                    out.write(data);
                }
            }
            int code = connection.getResponseCode();
            if (code < 200 || code >= 300 || "DELETE".equals(method)) return new Response(code, null);
            try (InputStream stream = connection.getInputStream(); ByteArrayOutputStream data = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[4096];
                for (int count; (count = stream.read(buffer)) != -1;) {
                    if (data.size() + count > 65536) throw new IOException("Response too large");
                    data.write(buffer, 0, count);
                }
                return new Response(code, new JSONObject(data.toString("UTF-8")));
            }
        } finally {
            connection.disconnect();
        }
    }

    private JSObject current() {
        JSObject result = new JSObject().put("active", !stopping).put("status", status).put("orderId", order);
        if (updatedAt != null) result.put("updatedAt", updatedAt);
        if (!stopping && fresh(latest, MAX_FIX_MS)) {
            result.put("point", new JSObject().put("latitude", latest.getLatitude())
                .put("longitude", latest.getLongitude()).put("accuracy", latest.getAccuracy()));
        }
        return result;
    }

    private void publish(String next) {
        status = next;
        if (observer != null) observer.accept(current());
    }

    private void finish(boolean clear, String reason) {
        if (stopping) return;
        stopping = true;
        releaseLocation();
        stopForeground(STOP_FOREGROUND_REMOVE);
        publish(reason);
        // DELETE в той же очереди следует за последним POST, включая остановку из уведомления.
        network.execute(() -> {
            if (clear) try {
                int result = request("DELETE", null).code;
                if (result >= 500) Log.i("CourierLocation", "Clear unavailable, status=" + result);
            } catch (Exception error) {
                Log.i("CourierLocation", "Clear unavailable");
            }
            main.post(() -> {
                for (Runnable callback : stopCallbacks) callback.run();
                stopCallbacks.clear();
                stopSelf();
            });
        });
    }

    private void releaseLocation() {
        main.removeCallbacks(tick);
        if (location != null) {
            try {
                location.removeUpdates(this);
            } catch (SecurityException ignored) {}
        }
        if (connectivityCallback != null) {
            try {
                connectivity.unregisterNetworkCallback(connectivityCallback);
            } catch (IllegalArgumentException ignored) {}
            connectivityCallback = null;
        }
    }

    @Override
    public void onDestroy() {
        stopping = true;
        releaseLocation();
        running = null;
        network.shutdown();
        super.onDestroy();
    }

    private static class Response {
        final int code;
        final JSONObject json;

        Response(int code, JSONObject json) {
            this.code = code;
            this.json = json;
        }
    }
}
