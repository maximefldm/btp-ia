package fr.btpia.app;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Bundle;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.Person;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.json.JSONObject;

/** Sonnerie d'un appel de collègue : plein écran sur un téléphone verrouillé, bandeau « Répondre / Refuser » sinon. */
final class Ring {

    static final String ID = "id", NAME = "name", KEY = "key", VIDEO = "video", ANSWER = "fr.btpia.app.ANSWER";
    private static final String TAG = "BTPIA-appels", CHANNEL = "sonnerie";
    private static final int NOTE = 4100;
    /** Durée de la sonnerie, comme RING_SECONDS dans src/lib/calls.ts. */
    static final long RING_MS = 40_000;
    /** Appel qui sonne en ce moment, pour fermer l'écran du bon appel. */
    static volatile String current;

    private Ring() {}

    // Sans l'accord donné aux notifications, Android n'affiche rien : l'appel devient un appel manqué.
    @SuppressLint("MissingPermission")
    static void show(Context c, Bundle call, long remainingMs) {
        channel(c);
        current = call.getString(ID);
        Intent screen = new Intent(c, RingActivity.class).putExtras(call).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
        PendingIntent open = PendingIntent.getActivity(c, 1, screen, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent answer = PendingIntent.getActivity(c, 2, answer(c, call), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent refuse = PendingIntent.getBroadcast(c, 3, new Intent(c, RingReceiver.class).putExtras(call), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Person who = new Person.Builder().setName(call.getString(NAME)).setImportant(true).build();
        Notification n = new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(c.getColor(R.color.colorAccent))
            .setContentTitle(call.getString(NAME))
            .setContentText(c.getString(call.getBoolean(VIDEO) ? R.string.ring_video : R.string.ring_voice))
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setTimeoutAfter(remainingMs)
            .setContentIntent(open)
            .setFullScreenIntent(open, true)
            .addPerson(who)
            .setStyle(NotificationCompat.CallStyle.forIncomingCall(who, refuse, answer))
            .build();
        // La sonnerie se répète jusqu'à la réponse.
        n.flags |= Notification.FLAG_INSISTENT;
        NotificationManagerCompat.from(c).notify(NOTE, n);
    }

    /** L'appel ne sonne plus. */
    static void stop(Context c, String id) {
        if (id == null || !id.equals(current)) return;
        current = null;
        NotificationManagerCompat.from(c).cancel(NOTE);
        RingActivity.close(id);
    }

    static Intent answer(Context c, Bundle call) {
        return new Intent(c, MainActivity.class).setAction(ANSWER).putExtras(call).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    /** Prévient l'appelant. La clé reçue avec l'appel ne permet que cela : ni session ni cookie ici. */
    static void refuse(Context c, Bundle call, Runnable then) {
        stop(c, call.getString(ID));
        new Thread(() -> {
            HttpURLConnection h = null;
            try {
                h = (HttpURLConnection) new URL(server(c) + "/api/calls/" + UUID.fromString(call.getString(ID))).openConnection();
                h.setRequestMethod("POST");
                h.setConnectTimeout(8000);
                h.setReadTimeout(8000);
                h.setRequestProperty("Authorization", "Bearer " + call.getString(KEY));
                h.setRequestProperty("Content-Type", "application/json");
                h.setDoOutput(true);
                try (OutputStream o = h.getOutputStream()) {
                    o.write(("{\"action\":\"end\",\"device\":\"" + UUID.randomUUID() + "\"}").getBytes(StandardCharsets.UTF_8));
                }
                Log.i(TAG, "refus " + h.getResponseCode());
            } catch (Exception e) {
                Log.w(TAG, "refus impossible", e);
            } finally {
                if (h != null) h.disconnect();
                if (then != null) then.run();
            }
        }).start();
    }

    /** Adresse du site, écrite dans l'application à la construction. */
    private static String server(Context c) throws Exception {
        try (InputStream in = c.getAssets().open("capacitor.config.json")) {
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            byte[] part = new byte[4096];
            for (int n; (n = in.read(part)) > 0; ) all.write(part, 0, n);
            return new JSONObject(all.toString("UTF-8")).getJSONObject("server").getString("url");
        }
    }

    private static void channel(Context c) {
        NotificationChannel ch = new NotificationChannel(CHANNEL, c.getString(R.string.ring_channel), NotificationManager.IMPORTANCE_HIGH);
        ch.setSound(
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
        );
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[] { 0, 900, 700 });
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        c.getSystemService(NotificationManager.class).createNotificationChannel(ch);
    }
}
