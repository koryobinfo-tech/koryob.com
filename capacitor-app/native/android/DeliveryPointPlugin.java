package tj.burger.delivery;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.concurrent.TimeUnit;

@CapacitorPlugin(name = "DeliveryPoint", permissions = {
    @Permission(alias = "location", strings = {
        Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION
    })
})
public class DeliveryPointPlugin extends Plugin implements LocationListener {
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable timeout = () -> finish(false);
    private LocationManager manager;
    private PluginCall pending;
    private Location best;

    @PluginMethod
    public void capture(PluginCall call) {
        if (allowed()) permissionResult(call);
        else requestPermissionForAlias("location", call, "permissionResult");
    }

    private boolean allowed() {
        Context context = getContext();
        return ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    }

    @PermissionCallback
    private void permissionResult(PluginCall call) {
        main.post(() -> {
            if (!allowed()) {
                call.reject("Иҷозати ҷойгиршавӣ дода нашуд. Суроғаи фармоишро истифода баред.");
                return;
            }
            if (pending != null) {
                call.reject("Мавқеъ аллакай ҷустуҷӯ шуда истодааст.");
                return;
            }
            pending = call;
            manager = getContext().getSystemService(LocationManager.class);
            boolean listening = false;
            for (String provider : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                try {
                    if (!manager.isProviderEnabled(provider)) continue;
                    manager.requestLocationUpdates(provider, 1_000, 0, this, Looper.getMainLooper());
                    listening = true;
                    retain(manager.getLastKnownLocation(provider));
                } catch (IllegalArgumentException | SecurityException ignored) {}
            }
            if (!listening || (best != null && best.getAccuracy() <= 75)) finish(false);
            else main.postDelayed(timeout, best == null ? 20_000 : 6_000);
        });
    }

    private void retain(Location fix) {
        if (fix == null || !fix.hasAccuracy() || fix.getAccuracy() < 0 || fix.getAccuracy() > 5_000) return;
        long age = SystemClock.elapsedRealtime() - TimeUnit.NANOSECONDS.toMillis(fix.getElapsedRealtimeNanos());
        if (age < 0 || age > 15_000) return;
        if (best == null || fix.getAccuracy() < best.getAccuracy()) best = fix;
    }

    @Override
    public void onLocationChanged(Location fix) {
        if (pending == null) return;
        boolean hadFix = best != null;
        retain(fix);
        if (best != null && best.getAccuracy() <= 75) finish(false);
        else if (!hadFix && best != null) {
            main.removeCallbacks(timeout);
            main.postDelayed(timeout, 6_000);
        }
    }

    @Override
    public void onProviderEnabled(String provider) {}

    @Override
    public void onProviderDisabled(String provider) {}

    @Override
    public void onStatusChanged(String provider, int status, Bundle extras) {}

    @Override
    protected void handleOnPause() {
        main.post(() -> finish(true));
    }

    @Override
    protected void handleOnDestroy() {
        main.post(() -> finish(true));
    }

    private void finish(boolean cancelled) {
        if (pending == null) return;
        main.removeCallbacks(timeout);
        try {
            manager.removeUpdates(this);
        } catch (SecurityException ignored) {}
        if (!cancelled && best != null && allowed()) {
            pending.resolve(new JSObject().put("latitude", best.getLatitude())
                .put("longitude", best.getLongitude()).put("accuracy", best.getAccuracy()));
        } else {
            pending.reject("Ҷойгиршавӣ ёфт нашуд. Иҷозат ва GPS-и телефонро санҷед.");
        }
        pending = null;
        best = null;
    }
}
