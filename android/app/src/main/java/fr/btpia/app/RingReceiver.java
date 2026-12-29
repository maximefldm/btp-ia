package fr.btpia.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Bouton « Refuser » de la notification : l'application ne s'ouvre pas. */
public class RingReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent.getExtras() == null) return;
        PendingResult wait = goAsync();
        Ring.refuse(context.getApplicationContext(), intent.getExtras(), wait::finish);
    }
}
