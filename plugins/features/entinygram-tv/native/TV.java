package eg.tv;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;

public final class TV {
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService pool = Executors.newFixedThreadPool(2);
    private final ConcurrentMap<String,String> results = new ConcurrentHashMap<>();
    private volatile boolean closed;
    private Screen current;

    public void request(String id, String address, boolean probe) {
        pool.execute(() -> {
            String result = probe ? "Unknown" : "";
            HttpsURLConnection http = null;
            try {
                URL url = new URL(address);
                if (!url.getProtocol().equals("https") || url.getUserInfo() != null) throw new IllegalArgumentException();
                http = (HttpsURLConnection) url.openConnection();
                http.setConnectTimeout(7000);
                http.setReadTimeout(7000);
                http.setInstanceFollowRedirects(false);
                http.setUseCaches(false);
                int code = http.getResponseCode();
                if (code != 200) {
                    if (probe && (code == 404 || code == 410)) result = "Unavailable";
                    return;
                }
                try (InputStream input = http.getInputStream()) {
                    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                    byte[] buf = new byte[4096];
                    long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(15);
                    for (int n; !closed && (n = input.read(buf)) >= 0;) {
                        if (bytes.size() + n > 262144 || System.nanoTime() > end) return;
                        bytes.write(buf, 0, n);
                        if (probe && bytes.size() >= 16) break;
                    }
                    String text = new String(bytes.toByteArray(), StandardCharsets.UTF_8);
                    if (!probe) result = text;
                    else if (text.replace("\uFEFF", "").trim().startsWith("#EXTM3U")) result = "Online";
                }
            } catch (Exception ignored) {
                // Do not surface signed URLs in diagnostics.
            } finally {
                if (http != null) http.disconnect();
                if (!closed) results.put(id, result);
            }
        });
    }

    public String poll(String id) { return results.remove(id); }

    public void play(Activity activity, String url, String name) {
        main.post(() -> {
            if (closed || activity.isFinishing() || activity.isDestroyed()) return;
            if (current != null) current.close();
            current = new Screen(activity, url, name, () -> current = null);
            current.open();
        });
    }

    public void close() {
        closed = true;
        pool.shutdownNow();
        results.clear();
        main.post(() -> { if (current != null) current.close(); });
    }
}
