package fr.btpia.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/** Appel en cours : garde le micro ouvert quand l'écran s'éteint ou qu'on change d'application, et propose « Raccrocher ». */
public class CallService extends Service {

    private static final String CHANNEL = "appel-en-cours", HANG_UP = "fr.btpia.app.HANG_UP";
    private static final int NOTE = 4101;

    static void start(Context c, String name) {
        ContextCompat.startForegroundService(c, new Intent(c, CallService.class).putExtra(Ring.NAME, name));
    }

    static void stop(Context c) {
        c.stopService(new Intent(c, CallService.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && HANG_UP.equals(intent.getAction())) {
            CallsPlugin.hangUp();
            stopSelf();
            return START_NOT_STICKY;
        }
        String name = intent == null ? "" : intent.getStringExtra(Ring.NAME);
        getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(CHANNEL, getString(R.string.call_channel), NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 4, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent end = PendingIntent.getService(this, 5, new Intent(this, CallService.class).setAction(HANG_UP), PendingIntent.FLAG_IMMUTABLE);
        Person who = new Person.Builder().setName(name == null || name.isEmpty() ? getString(R.string.app_name) : name).setImportant(true).build();
        Notification n = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(getColor(R.color.colorAccent))
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setOngoing(true)
            .setUsesChronometer(true)
            .setContentIntent(open)
            .setStyle(NotificationCompat.CallStyle.forOngoingCall(who, end))
            .build();
        try {
            ServiceCompat.startForeground(this, NOTE, n, Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : 0);
        } catch (RuntimeException e) {
            // Micro refusé : l'appel continue tant que l'application est à l'écran.
            Log.w("BTPIA-appels", "service d'appel refusé", e);
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    /** Application balayée de la liste : l'appel est fini. */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopSelf();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
