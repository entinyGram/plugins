package eg.proxy;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.regex.Pattern;

// Construct views only inside a Telegram proxy dialog on the main thread.
public final class QuickPanel {
    private static final String TAG = "entinygram.proxy-tools.quick";
    private static final Pattern SPONSOR = Pattern.compile("(?iu)\\bsponsor(?:ed)?\\b|اسپانسر|حامی|حمایت|спонсор");
    private static final Handler UI = new Handler(Looper.getMainLooper());
    private static WeakReference<QuickPanel> latest = new WeakReference<>(null);
    private final ArrayList<WeakReference<View>> hidden = new ArrayList<>();
    private final LinearLayout box;
    private final TextView connect, save, ping;
    private final int blue, red;

    private static int dp(Context c, int n) {
        return Math.round(c.getResources().getDisplayMetrics().density * n);
    }

    private TextView chip(LinearLayout row, String name, Runnable action) {
        Context c = row.getContext();
        TextView v = new TextView(c);
        v.setText(name);
        v.setTextSize(13);
        v.setGravity(Gravity.CENTER);
        v.setOnClickListener(view -> action.run());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(c, 48), 1f);
        lp.setMargins(dp(c, 3), dp(c, 4), dp(c, 3), dp(c, 4));
        row.addView(v, lp);
        tint(v, blue);
        return v;
    }

    private void tint(TextView v, int color) {
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(v.getContext(), 24));
        bg.setColor((color & 0xffffff) | 0x16000000);
        v.setBackground(bg);
        v.setTextColor(color);
    }

    private QuickPanel(Context c, Runnable copy, Runnable toggle, Runnable store, Runnable check) {
        boolean night = (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
            == Configuration.UI_MODE_NIGHT_YES;
        blue = night ? 0xff91ccff : 0xff14629b;
        red = night ? 0xffff9696 : 0xffa82020;
        box = new LinearLayout(c);
        box.setTag(TAG);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(c, 10), 0, dp(c, 10), 0);
        LinearLayout row = new LinearLayout(c);
        box.addView(row, -1, -2);
        chip(row, "Copy", copy);
        connect = chip(row, "Connect", toggle);
        save = chip(row, "Save", store);
        ping = new TextView(c);
        ping.setTextSize(13);
        ping.setGravity(Gravity.CENTER);
        ping.setTextColor(blue);
        ping.setText("Check latency");
        ping.setOnClickListener(view -> check.run());
        box.addView(ping, -1, dp(c, 40));
    }

    public void state(boolean active, boolean saved) {
        UI.post(() -> {
            connect.setText(active ? "Disconnect" : "Connect");
            save.setText(saved ? "Delete" : "Save");
            tint(connect, active ? red : blue);
            tint(save, saved ? red : blue);
        });
    }

    public void result(String text) {
        UI.post(() -> {
            ping.setText("●  " + text);
            ping.setTextColor(text.endsWith(" ms") ? Color.rgb(27, 154, 95)
                : text.startsWith("Checking") ? blue : red);
        });
    }

    public static QuickPanel attach(View root, boolean buttons, boolean hide,
            Runnable copy, Runnable toggle, Runnable store, Runnable check, Runnable release) {
        if (Looper.myLooper() != Looper.getMainLooper() || root == null ||
                root.findViewWithTag(TAG) != null) return null;
        ArrayList<View> nodes = new ArrayList<>();
        nodes.add(root);
        View anchor = null;
        for (int i = 0; i < nodes.size() && i < 500; i++) {
            View v = nodes.get(i);
            String n = v.getClass().getSimpleName();
            if (n.endsWith("TableView") || (anchor == null && (n.endsWith("ButtonWithCounterView") ||
                    (v instanceof TextView && ((TextView)v).getText().toString().trim()
                        .matches("(?i)Connect|Disconnect|اتصال|قطع اتصال"))))) {
                if (v.getParent() instanceof LinearLayout &&
                    ((LinearLayout)v.getParent()).getOrientation() == LinearLayout.VERTICAL) anchor = v;
            }
            if (v instanceof ViewGroup) {
                ViewGroup group = (ViewGroup)v;
                for (int j = 0; j < group.getChildCount() && nodes.size() < 500; j++) nodes.add(group.getChildAt(j));
            }
        }
        if (anchor == null) return null;
        QuickPanel panel = new QuickPanel(root.getContext(), copy, toggle, store, check);
        LinearLayout parent = (LinearLayout)anchor.getParent();
        if (!buttons) panel.box.setVisibility(View.GONE);
        parent.addView(panel.box, parent.indexOfChild(anchor), new LinearLayout.LayoutParams(-1, -2));
        if (hide) for (View v : nodes) {
            if (v instanceof TextView && v.getVisibility() == View.VISIBLE && !v.isClickable()
                    && SPONSOR.matcher(((TextView)v).getText()).find()) {
                panel.hidden.add(new WeakReference<>(v));
                v.setVisibility(View.GONE);
            }
        }
        panel.box.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
            @Override public void onViewAttachedToWindow(View v) {}
            @Override public void onViewDetachedFromWindow(View v) {
                v.removeOnAttachStateChangeListener(this);
                release.run();
            }
        });
        latest = new WeakReference<>(panel);
        return panel;
    }

    public static void clear() {
        QuickPanel p = latest.get();
        latest.clear();
        if (p == null) return;
        UI.post(() -> {
            if (p.box.getParent() instanceof ViewGroup) ((ViewGroup)p.box.getParent()).removeView(p.box);
            for (WeakReference<View> ref : p.hidden) {
                View v = ref.get();
                if (v != null) v.setVisibility(View.VISIBLE);
            }
        });
    }
}
