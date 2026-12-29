package fr.btpia.app;

import android.app.KeyguardManager;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.widget.TextView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import java.util.Objects;

public class MainActivity extends BridgeActivity {

    /** Application à l'écran : elle sonne elle-même. */
    static volatile boolean visible;

    private final Handler clock = new Handler(Looper.getMainLooper());
    private View cover;
    /** Décroché téléphone verrouillé, la page n'a pas encore pris l'appel. */
    private boolean awaiting;
    /** Nom du collègue tant que l'application s'affiche par-dessus le verrouillage. */
    private String over;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(CallsPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Rouverte par le système : l'appel d'hier ne doit pas être décroché une seconde fois.
        if (savedInstanceState == null) answer(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // Appelée aussi par Capacitor pendant l'ouverture, avant que onCreate ait fini.
        if (intent != getIntent()) answer(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        visible = true;
        reveal();
    }

    @Override
    public void onPause() {
        super.onPause();
        visible = false;
        // Sans cela, Android peut fermer l'application avant d'avoir enregistré la connexion.
        CookieManager.getInstance().flush();
    }

    private void answer(Intent i) {
        if (i == null || !Ring.ANSWER.equals(i.getAction()) || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String id = i.getStringExtra(Ring.ID);
        boolean locked = getSystemService(KeyguardManager.class).isKeyguardLocked();
        if (locked) {
            // On parle sans déverrouiller, mais rien de l'entreprise ne se voit : la page est masquée jusqu'à l'écran d'appel.
            RingActivity.overLock(this, true);
            cover(i.getStringExtra(Ring.NAME), R.string.ring_linking);
            awaiting = true;
            over = Objects.toString(i.getStringExtra(Ring.NAME), "");
            clock.removeCallbacksAndMessages(null);
            clock.postDelayed(() -> {
                awaiting = false;
                talking(false);
            }, 25_000);
        }
        Ring.stop(this, id);
        CallsPlugin.answered(id, i.getStringExtra(Ring.NAME), locked);
    }

    /** L'écran d'appel est affiché (true) ou fermé (false) dans la page. */
    void talking(boolean on) {
        // En s'ouvrant, la page annonce « aucun appel » avant de prendre celui-ci : le verrouillage recouvrirait l'écran d'appel.
        if (!on && awaiting) return;
        awaiting = false;
        clock.removeCallbacksAndMessages(null);
        if (on) {
            clock.postDelayed(this::uncover, 400);
        } else {
            // Le verrouillage met parfois plusieurs secondes à revenir : la page reste masquée jusqu'au déverrouillage.
            if (over != null && getSystemService(KeyguardManager.class).isKeyguardLocked()) cover(over, R.string.ring_ended);
            else uncover();
            over = null;
            RingActivity.overLock(this, false);
        }
    }

    private void cover(String name, int state) {
        uncover();
        cover = getLayoutInflater().inflate(R.layout.ring, null);
        ((TextView) cover.findViewById(R.id.ring_name)).setText(name);
        ((TextView) cover.findViewById(R.id.ring_kind)).setText(state);
        cover.findViewById(R.id.ring_buttons).setVisibility(View.INVISIBLE);
        cover.setClickable(true);
        addContentView(cover, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    /** Après un appel pris téléphone verrouillé : la page revient une fois le téléphone déverrouillé. */
    private void reveal() {
        if (cover == null || over != null || !visible) return;
        if (getSystemService(KeyguardManager.class).isKeyguardLocked()) clock.postDelayed(this::reveal, 300);
        else uncover();
    }

    private void uncover() {
        if (cover != null && cover.getParent() instanceof ViewGroup p) p.removeView(cover);
        cover = null;
    }
}
