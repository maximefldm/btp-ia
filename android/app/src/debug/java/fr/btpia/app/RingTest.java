package fr.btpia.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Essais seulement (absent de la version des magasins) : remplace le message de Google, qui demande un vrai compte. */
public class RingTest extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if ("fin".equals(intent.getStringExtra("type"))) Ring.stop(context, intent.getStringExtra(Ring.ID));
        else Ring.show(context, intent.getExtras(), Ring.RING_MS);
    }
}
