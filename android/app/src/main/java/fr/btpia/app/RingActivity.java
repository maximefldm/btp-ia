package fr.btpia.app;

import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import android.widget.TextView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.SystemBarStyle;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import java.lang.ref.WeakReference;

/** Écran d'appel plein écran, visible sur le téléphone verrouillé. */
public class RingActivity extends AppCompatActivity {

    private static WeakReference<RingActivity> shown = new WeakReference<>(null);
    private final Handler clock = new Handler(Looper.getMainLooper());
    private Bundle call;

    @Override
    protected void onCreate(Bundle state) {
        // Fond toujours sombre : heure et batterie en blanc.
        EdgeToEdge.enable(this, SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT));
        super.onCreate(state);
        overLock(this, true);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setContentView(R.layout.ring);
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.ring), (v, i) -> {
            Insets s = i.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(s.left, s.top, s.right, s.bottom);
            return i;
        });
        findViewById(R.id.ring_answer).setOnClickListener(v -> {
            startActivity(Ring.answer(this, call));
            finish();
        });
        findViewById(R.id.ring_refuse).setOnClickListener(v -> {
            Ring.refuse(getApplicationContext(), call, null);
            finish();
        });
        // Un geste « retour » par mégarde ne refuse pas l'appel.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                moveTaskToBack(true);
            }
        });
        read(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        read(intent);
    }

    private void read(Intent intent) {
        call = intent.getExtras();
        if (call == null || !String.valueOf(call.getString(Ring.ID)).equals(Ring.current)) {
            finish();
            return;
        }
        shown = new WeakReference<>(this);
        ((TextView) findViewById(R.id.ring_name)).setText(call.getString(Ring.NAME));
        ((TextView) findViewById(R.id.ring_kind)).setText(call.getBoolean(Ring.VIDEO) ? R.string.ring_video : R.string.ring_voice);
        clock.removeCallbacksAndMessages(null);
        clock.postDelayed(this::finish, Ring.RING_MS);
    }

    @Override
    protected void onDestroy() {
        clock.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    static void close(String id) {
        RingActivity a = shown.get();
        if (a != null && a.call != null && id.equals(a.call.getString(Ring.ID))) a.runOnUiThread(a::finish);
    }

    /** Affiche ou non un écran par-dessus le verrouillage, téléphone allumé. */
    @SuppressWarnings("deprecation")
    static void overLock(AppCompatActivity a, boolean on) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            a.setShowWhenLocked(on);
            a.setTurnScreenOn(on);
        } else {
            int flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON;
            if (on) a.getWindow().addFlags(flags);
            else a.getWindow().clearFlags(flags);
        }
    }
}
