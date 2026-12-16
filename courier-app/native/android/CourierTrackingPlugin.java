package tj.burger.courier;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.net.Uri;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.net.URI;

@CapacitorPlugin(name = "CourierTracking", permissions = {
    @Permission(alias = "location", strings = {
        Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION
    }),
    @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
})
public class CourierTrackingPlugin extends Plugin {
    @Override
    public void load() {
        CourierLocationService.observer = this::publish;
    }

    @Override
    protected void handleOnDestroy() {
        CourierLocationService.observer = null;
    }

    private void publish(JSObject status) {
        notifyListeners("status", status);
    }

    @PluginMethod
    public void start(PluginCall call) {
        String order = call.getString("orderId", "");
        String token = call.getString("token", "");
        String origin = call.getString("origin", "");
        try {
            URI uri = URI.create(origin);
            if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null
                || !uri.getRawPath().isEmpty() || uri.getRawQuery() != null || uri.getRawFragment() != null
                || !order.matches("[0-9a-fA-F-]{36}") || !token.matches("[0-9a-fA-F]{64}")) {
                call.reject("Танзимоти пайвастшавӣ нодуруст аст.", "configuration");
                return;
            }
        } catch (IllegalArgumentException error) {
            call.reject("Танзимоти пайвастшавӣ нодуруст аст.", "configuration");
            return;
        }
        if (!CourierLocationService.hasLocation(getContext())) {
            requestPermissionForAlias("location", call, "locationResult");
        } else {
            locationResult(call);
        }
    }

    @PermissionCallback
    private void locationResult(PluginCall call) {
        if (!CourierLocationService.hasLocation(getContext())) {
            call.reject("Иҷозати мавқеъ дода нашуд. Танзимоти телефонро санҷед.", "location-permission");
        } else if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationResult");
        } else {
            notificationResult(call);
        }
    }

    @PermissionCallback
    private void notificationResult(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!CourierLocationService.notificationsEnabled(getContext())) {
                call.reject("Огоҳиномаҳои GPS-ро дар танзимоти телефон иҷозат диҳед.", "notification-permission");
                return;
            }
            if (!getActivity().getLifecycle().getCurrentState().isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED)) {
                call.reject("Ба экрани фармоиш баргашта, GPS-ро фаъол кунед.", "foreground-required");
                return;
            }
            if (CourierLocationService.isStopping()) {
                call.reject("GPS ҳанӯз қатъ шуда истодааст. Дубора кӯшиш кунед.", "service-stopping");
                return;
            }
            Intent intent = new Intent(getContext(), CourierLocationService.class)
                .putExtra("order", call.getString("orderId"))
                .putExtra("token", call.getString("token"))
                .putExtra("origin", call.getString("origin"))
                .putExtra("language", call.getString("language", "ru"));
            try {
                ContextCompat.startForegroundService(getContext(), intent);
                call.resolve();
            } catch (RuntimeException error) {
                call.reject("Хидмати GPS оғоз нашуд. Иҷозатҳоро санҷед.", "service-start");
            }
        });
    }

    @PluginMethod
    public void openNavigation(PluginCall call) {
        Uri target = Uri.parse(call.getString("url", ""));
        if (!"https".equals(target.getScheme()) || !"www.google.com".equals(target.getHost())
            || !"/maps/dir/".equals(target.getPath())) {
            call.reject("Пайванди роҳ нодуруст аст.");
            return;
        }
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, target));
            call.resolve();
        } catch (RuntimeException error) {
            call.reject("Барномаи харита ё браузер дастрас нест.");
        }
    }

    @PluginMethod
    public void setLanguage(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            CourierLocationService.updateLanguage(call.getString("language", "ru"));
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> CourierLocationService.stopCurrent(
            call.getBoolean("clear", true), () -> call.resolve()));
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(CourierLocationService.snapshot()));
    }
}
