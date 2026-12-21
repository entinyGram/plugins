package eg.tv;

import android.app.*;
import android.content.Context;
import android.graphics.Color;
import android.os.*;
import android.util.Rational;
import android.view.*;
import android.widget.*;
import java.util.List;

// Resolve the host's public Media3 API without bundling a second media engine.
final class Screen implements Application.ActivityLifecycleCallbacks, Runnable {
    private static final String COMMON = "androidx.media3.common.";
    private final Activity activity;
    private final String url, title;
    private final Runnable detached;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private TextureView video;
    private LinearLayout controls;
    private TextView status, captions, toggle;
    private Class<?> api;
    private Object player;
    private boolean done, paused, pip;
    private boolean finished;
    private final Recovery recovery = new Recovery();

    Screen(Activity activity, String url, String title, Runnable detached) {
        this.activity = activity;
        this.url = url;
        this.title = title;
        this.detached = detached;
    }

    private Class<?> type(String name) throws Exception { return Class.forName(COMMON + name); }
    private Object get(String method) throws Exception { return api.getMethod(method).invoke(player); }
    private void set(String method, Class<?> arg, Object value) throws Exception {
        api.getMethod(method, arg).invoke(player, value);
    }
    private int dp(int n) { return Math.round(n * activity.getResources().getDisplayMetrics().density); }
    private TextView label(String name) {
        TextView v = new TextView(activity);
        v.setText(name);
        v.setTextColor(Color.WHITE);
        v.setTextSize(15);
        v.setGravity(Gravity.CENTER);
        v.setBackgroundColor(0xB0101622);
        v.setPadding(dp(12), dp(8), dp(12), dp(8));
        return v;
    }
    private interface Action { void run() throws Exception; }
    private TextView button(String text, Action action) {
        TextView v = label(text);
        v.setMinHeight(dp(48));
        v.setOnClickListener(view -> invoke(action));
        controls.addView(v);
        return v;
    }
    private void invoke(Action action) {
        if (done) return;
        try { action.run(); }
        catch (Exception | LinkageError e) { status.setText("Control unavailable on this build"); }
    }

    void open() {
        try {
            api = type("Player");
            Class<?> builder = Class.forName("androidx.media3.exoplayer.ExoPlayer$Builder");
            Object factory = builder.getConstructor(Context.class).newInstance(activity);
            Class<?> audio = type("AudioAttributes");
            builder.getMethod("setAudioAttributes", audio, boolean.class)
                .invoke(factory, audio.getField("DEFAULT").get(null), true);
            player = builder.getMethod("build").invoke(factory);

            root = new FrameLayout(activity);
            root.setBackgroundColor(Color.BLACK);
            root.setClickable(true);
            root.setFocusableInTouchMode(true);
            root.setKeepScreenOn(true);
            video = new TextureView(activity);
            root.addView(video, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
            status = label(title);
            status.setMaxLines(2);
            root.addView(status, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
            captions = label("");
            captions.setVisibility(View.GONE);
            FrameLayout.LayoutParams cc = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
            cc.bottomMargin = dp(64);
            root.addView(captions, cc);
            controls = new LinearLayout(activity);
            HorizontalScrollView bar = new HorizontalScrollView(activity);
            bar.addView(controls);
            root.addView(bar, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
            button("Close", this::close);
            toggle = button("Pause", () -> {
                if (finished) { recovery.reset(); restart(); return; }
                paused = !paused;
                get(paused ? "pause" : "play");
                root.setKeepScreenOn(!paused);
                toggle.setText(paused ? "Play" : "Pause");
                recovery.reset();
            });
            button("PiP", () -> {
                if (!activity.enterPictureInPictureMode(new PictureInPictureParams.Builder()
                    .setAspectRatio(new Rational(16, 9)).build())) throw new IllegalStateException();
            });
            button("Quality", () -> tracks(2));
            button("CC", () -> tracks(3));
            button("Speed", () -> {
                PopupMenu menu = new PopupMenu(activity, controls);
                for (float speed : new float[]{0.5f, 0.75f, 1, 1.25f, 1.5f, 2}) {
                    menu.getMenu().add(speed + "×").setOnMenuItemClickListener(item -> {
                        invoke(() -> set("setPlaybackSpeed", float.class, speed)); return true;
                    });
                }
                menu.show();
            });
            root.setOnKeyListener((v, key, event) -> {
                if (key != KeyEvent.KEYCODE_BACK) return false;
                if (event.getAction() == KeyEvent.ACTION_UP) close();
                return true;
            });
            activity.addContentView(root, new ViewGroup.LayoutParams(-1, -1));
            root.requestFocus();
            activity.getApplication().registerActivityLifecycleCallbacks(this);
            set("setVideoTextureView", TextureView.class, video);
            Class<?> media = type("MediaItem$Builder");
            Object item = media.getConstructor().newInstance();
            media.getMethod("setUri", String.class).invoke(item, url);
            media.getMethod("setMimeType", String.class).invoke(item, "application/x-mpegURL");
            set("setMediaItem", type("MediaItem"), media.getMethod("build").invoke(item));
            restart();
            handler.post(this);
        } catch (Exception | LinkageError e) {
            close();
            Toast.makeText(activity, "Media3 playback unavailable", Toast.LENGTH_SHORT).show();
        }
    }

    private void restart() throws Exception {
        finished = false;
        paused = false;
        get("seekToDefaultPosition");
        get("prepare");
        get("play");
        toggle.setText("Pause");
        root.setKeepScreenOn(true);
        status.setText(title + " · Connecting");
    }

    private void tracks(int kind) throws Exception {
        PopupMenu menu = new PopupMenu(activity, controls);
        menu.getMenu().add(kind == 2 ? "Auto" : "Off").setOnMenuItemClickListener(item -> {
            invoke(() -> select(kind, null, 0)); return true;
        });
        Object tracks = get("getCurrentTracks");
        Class<?> group = type("Tracks$Group");
        for (Object g : (List<?>) type("Tracks").getMethod("getGroups").invoke(tracks)) {
            if ((int) group.getMethod("getType").invoke(g) != kind) continue;
            for (int i = 0; i < group.getField("length").getInt(g); i++) {
                if (!(boolean) group.getMethod("isTrackSupported", int.class).invoke(g, i)) continue;
                Object f = group.getMethod("getTrackFormat", int.class).invoke(g, i);
                Class<?> format = type("Format");
                Object language = format.getField("language").get(f);
                int height = format.getField("height").getInt(f);
                int bitrate = format.getField("bitrate").getInt(f);
                String name = kind == 2 ? (height > 0 ? height + "p" : "Video " + (i + 1))
                    + (bitrate > 0 ? " · " + bitrate / 1000 + " kbps" : "")
                    : (language == null ? "Subtitle " + (i + 1) : language.toString());
                final int index = i;
                Object original = group.getMethod("getMediaTrackGroup").invoke(g);
                menu.getMenu().add(name).setOnMenuItemClickListener(item -> {
                    invoke(() -> select(kind, original, index)); return true;
                });
            }
        }
        menu.show();
    }

    private void select(int kind, Object group, int index) throws Exception {
        Class<?> params = type("TrackSelectionParameters");
        Class<?> builder = type("TrackSelectionParameters$Builder");
        Object b = params.getMethod("buildUpon").invoke(get("getTrackSelectionParameters"));
        builder.getMethod("clearOverridesOfType", int.class).invoke(b, kind);
        builder.getMethod("setTrackTypeDisabled", int.class, boolean.class).invoke(b, kind, kind == 3 && group == null);
        if (group != null) {
            Class<?> override = type("TrackSelectionOverride");
            Object choice = override.getConstructor(type("TrackGroup"), int.class).newInstance(group, index);
            builder.getMethod("setOverrideForType", override).invoke(b, choice);
        }
        set("setTrackSelectionParameters", params, builder.getMethod("build").invoke(b));
    }

    private void render() throws Exception {
        Object size = get("getVideoSize");
        int w = size.getClass().getField("width").getInt(size);
        int h = size.getClass().getField("height").getInt(size);
        if (w > 0 && h > 0 && root.getWidth() > 0 && root.getHeight() > 0) {
            float scale = Math.min((float) root.getWidth()/w, (float) root.getHeight()/h);
            ViewGroup.LayoutParams p = video.getLayoutParams();
            int width = Math.round(w * scale), height = Math.round(h * scale);
            if (p.width != width || p.height != height) {
                p.width = width; p.height = height; video.setLayoutParams(p);
            }
        }
        Object cues = get("getCurrentCues");
        StringBuilder text = new StringBuilder();
        for (Object cue : (List<?>) cues.getClass().getField("cues").get(cues)) {
            Object line = cue.getClass().getField("text").get(cue);
            if (line != null) { if (text.length() > 0) text.append('\n'); text.append(line); }
        }
        if (!text.toString().contentEquals(captions.getText())) captions.setText(text);
        captions.setVisibility(text.length() == 0 ? View.GONE : View.VISIBLE);
    }

    @Override public void run() {
        if (done) return;
        try {
            boolean small = activity.isInPictureInPictureMode();
            if (small != pip) {
                pip = small;
                status.setVisibility(pip ? View.GONE : View.VISIBLE);
                ((View) controls.getParent()).setVisibility(pip ? View.GONE : View.VISIBLE);
            }
            long now = SystemClock.elapsedRealtime();
            int state = (int) get("getPlaybackState");
            if (!paused && !finished) {
                boolean live = state == 4 && (boolean) get("isCurrentMediaItemLive");
                int step = recovery.step(state, live, now);
                if (step == Recovery.RESTART) {
                    get("stop");
                    restart();
                } else if (step == Recovery.READY) {
                    if (!title.contentEquals(status.getText())) status.setText(title);
                } else if (step == Recovery.END || step == Recovery.FAILED) {
                    finished = true;
                    if (step == Recovery.FAILED) get("stop");
                    status.setText(step == Recovery.END ? "Playback ended" : "Stream unavailable");
                    toggle.setText(step == Recovery.END ? "Replay" : "Retry");
                    root.setKeepScreenOn(false);
                } else if (recovery.attempts > 0) {
                    status.setText(title + " · Retry " + recovery.attempts + "/3");
                }
            }
            try { render(); }
            catch (ReflectiveOperationException ignored) {
                // Optional cue or video-size APIs may be stripped in a host build.
                captions.setVisibility(View.GONE);
            }
            handler.postDelayed(this, 350);
        } catch (Exception | LinkageError e) { close(); }
    }

    void close() {
        if (done) return;
        done = true;
        handler.removeCallbacksAndMessages(null);
        activity.getApplication().unregisterActivityLifecycleCallbacks(this);
        if (player != null) {
            try { get("release"); } catch (Exception ignored) {}
        }
        if (activity.isInPictureInPictureMode() && !activity.isFinishing()) {
            activity.moveTaskToBack(true);
        }
        if (root != null && root.getParent() instanceof ViewGroup) ((ViewGroup)root.getParent()).removeView(root);
        detached.run();
    }
    public void onActivityStopped(Activity a) { if (a == activity) close(); }
    public void onActivityDestroyed(Activity a) { if (a == activity) close(); }
    public void onActivityStarted(Activity a) {}
    public void onActivityCreated(Activity a, Bundle b) {}
    public void onActivityPaused(Activity a) {}
    public void onActivityResumed(Activity a) {}
    public void onActivitySaveInstanceState(Activity a, Bundle b) {}
}
