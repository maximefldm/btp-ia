package fr.btpia.app;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.lang.ref.WeakReference;

/** Pont entre la page (src/lib/native-calls.ts) et la sonnerie du téléphone. */
@CapacitorPlugin(name = "Calls", permissions = @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO }))
public class CallsPlugin extends Plugin {

    private static WeakReference<CallsPlugin> live = new WeakReference<>(null);

    @Override
    public void load() {
        live = new WeakReference<>(this);
    }

    /** Appel décroché : gardé jusqu'à ce que la page soit prête à le prendre. */
    static void answered(String id, String name, boolean locked) {
        CallsPlugin p = live.get();
        if (p != null) p.notifyListeners("answered", new JSObject().put("id", id).put("name", name).put("locked", locked), true);
    }

    static void hangUp() {
        CallsPlugin p = live.get();
        if (p != null) p.notifyListeners("hangUp", new JSObject());
    }

    @PluginMethod
    public void register(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void forget(PluginCall call) {
        Ring.stop(getContext(), Ring.current);
        call.resolve();
    }

    @PluginMethod
    public void done(PluginCall call) {
        Ring.stop(getContext(), call.getString("id"));
        call.resolve();
    }

    @PluginMethod
    public void talking(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on"));
        if (getActivity() instanceof MainActivity m) m.runOnUiThread(() -> m.talking(on));
        try {
            if (!on) CallService.stop(getContext());
            else if (Boolean.TRUE.equals(call.getBoolean("linked"))) CallService.start(getContext(), call.getString("name"));
        } catch (RuntimeException e) {
            Log.w("BTPIA-appels", "service d'appel refusé", e);
        }
        call.resolve();
    }

    @PluginMethod
    public void state(PluginCall call) {
        PermissionState mic = getPermissionState("mic");
        boolean screen = Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || getContext().getSystemService(NotificationManager.class).canUseFullScreenIntent();
        call.resolve(new JSObject().put("mic", mic == PermissionState.GRANTED ? "granted" : mic == PermissionState.DENIED ? "denied" : "prompt").put("screen", screen));
    }

    @PluginMethod
    public void allowMic(PluginCall call) {
        requestPermissionForAlias("mic", call, "micAnswered");
    }

    @PermissionCallback
    private void micAnswered(PluginCall call) {
        state(call);
    }

    @PluginMethod
    public void allowScreen(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) getActivity().startActivity(
            new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + getContext().getPackageName()))
        );
        call.resolve();
    }
}
