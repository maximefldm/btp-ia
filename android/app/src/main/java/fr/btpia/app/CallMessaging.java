package fr.btpia.app;

import android.os.Bundle;
import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/** Reçoit les messages de Google : un appel fait sonner, le reste suit le module de notifications. */
public class CallMessaging extends MessagingService {

    @Override
    public void onMessageReceived(@NonNull RemoteMessage m) {
        Map<String, String> d = m.getData();
        String id = d.get("id");
        if ("call-end".equals(d.get("type"))) {
            Ring.stop(this, id);
        } else if ("call".equals(d.get("type")) && id != null) {
            // Message livré en retard (téléphone sans réseau) : on ne sonne pas pour un appel fini.
            long left = Ring.RING_MS - Math.max(0, System.currentTimeMillis() - m.getSentTime());
            // Application à l'écran : c'est elle qui sonne.
            if (left < 3000 || MainActivity.visible) return;
            Bundle call = new Bundle();
            call.putString(Ring.ID, id);
            call.putString(Ring.NAME, d.get("name"));
            call.putString(Ring.KEY, d.get("key"));
            call.putBoolean(Ring.VIDEO, "1".equals(d.get("video")));
            Ring.show(this, call, left);
        } else {
            super.onMessageReceived(m);
        }
    }
}
