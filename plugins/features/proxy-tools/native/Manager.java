package eg.proxy;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import java.io.*;
import java.net.URI;
import java.lang.reflect.*;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;

public final class Manager {
    private final RouteLease lease = new RouteLease();
    private final Context app;
    private final Class<?> cm = Class.forName("org.telegram.tgnet.ConnectionsManager");
    private final Class<?> settings = Class.forName("org.telegram.utils.proxy.ProxySettings");
    private final Method apply = cm.getMethod("native_setProxySettings", int.class, String.class,
        int.class, String.class, String.class, String.class);
    private final Method restore = cm.getMethod("setProxySettings", boolean.class, settings);
    private final Method saved = settings.getMethod("fromSharedPreferences", SharedPreferences.class);
    private final int accounts = Class.forName("org.telegram.messenger.UserConfig")
        .getField("MAX_ACCOUNT_COUNT").getInt(null);
    private final ExecutorService worker = Executors.newFixedThreadPool(3);
    private final ConcurrentMap<String,String> results = new ConcurrentHashMap<>();
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private Route active;
    private boolean pause, paused, closed, error;

    public Manager(Context context) throws Exception {
        app = context;
        timer.scheduleWithFixedDelay(this::tick, 1, 1, TimeUnit.SECONDS);
    }

    private static final class Route implements Closeable {
        final String host, user, pass, secret;
        final int port;
        final Tunnel tunnel;
        Route(String type, String host, int port, String user, String pass, String secret) throws IOException {
            tunnel = type.equals("http") || type.equals("https")
                ? new Tunnel(host, port, type.equals("https"), user, pass) : null;
            this.host = tunnel == null ? host : "127.0.0.1";
            this.port = tunnel == null ? port : tunnel.port();
            this.user = tunnel == null ? user : "tg";
            this.pass = tunnel == null ? pass : tunnel.token;
            this.secret = secret;
        }
        public void close() { if (tunnel != null) tunnel.close(); }
    }

    private boolean vpn() {
        ConnectivityManager c = (ConnectivityManager) app.getSystemService(Context.CONNECTIVITY_SERVICE);
        NetworkCapabilities caps = c.getNetworkCapabilities(c.getActiveNetwork());
        return caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN);
    }

    private void route(Route r, boolean bypass) throws Exception {
        for (int i = 0; i < accounts; i++) {
            if (bypass) apply.invoke(null, i, "", 1080, "", "", "");
            else apply.invoke(null, i, r.host, r.port, r.user, r.pass, r.secret);
        }
        paused = bypass;
        error = false;
    }

    private synchronized void tick() {
        if (closed || active == null) return;
        try {
            boolean next = pause && vpn();
            if (error || next != paused) route(active, next);
        } catch (Exception e) { error = true; }
    }

    public synchronized String state() {
        return error ? "Routing error" : active == null ? "Off" : paused ? "Paused for VPN" : "Active";
    }
    public boolean vpnActive() { return vpn(); }
    public synchronized void pause(boolean enabled) { pause = enabled; tick(); }

    // Quick actions can change Telegram settings without selecting a plugin route.
    public synchronized boolean beginAction() { return !closed && lease.acquire(); }
    public synchronized void endAction() { if (active == null) lease.release(); }

    public synchronized boolean select(String type, String host, int port, String user, String pass, String secret) throws Exception {
        if (closed) throw new IllegalStateException();
        if (!lease.acquire()) return false;
        Route next;
        try { next = new Route(type, host, port, user, pass, secret); }
        catch (Exception e) {
            if (active == null) lease.release();
            throw e;
        }
        try {
            route(next, pause && vpn());
        } catch (Exception e) {
            next.close();
            if (active == null) {
                try { reset(); } finally { lease.release(); }
            } else route(active, paused);
            throw e;
        }
        if (active != null) active.close();
        active = next;
        return true;
    }

    private void reset() throws Exception {
        SharedPreferences p = app.getSharedPreferences("mainconfig", 0);
        restore.invoke(null, p.getBoolean("proxy_enabled", false), saved.invoke(null, p));
    }

    public synchronized void stop() throws Exception {
        if (active == null) return;
        reset();
        active.close();
        active = null;
        error = paused = false;
        lease.release();
    }

    public String poll(String id) { return results.remove(id); }

    // Use Telegram's own handshake through each route, including the HTTP bridge.
    public void check(String id, String type, String host, int port, String user, String pass, String secret) {
        worker.execute(() -> {
            String result = "Failed";
            try (Route r = new Route(type, host, port, user, pass, secret)) {
                Class<?> callback = Class.forName("org.telegram.tgnet.RequestTimeDelegate");
                CompletableFuture<Long> time = new CompletableFuture<>();
                Object delegate = Proxy.newProxyInstance(callback.getClassLoader(), new Class<?>[]{callback},
                    (proxy, method, args) -> {
                        if (method.getDeclaringClass() == Object.class) {
                            if (method.getName().equals("hashCode")) return System.identityHashCode(proxy);
                            if (method.getName().equals("equals")) return proxy == args[0];
                            return "ProxyCheck";
                        }
                        time.complete(((Number)args[0]).longValue());
                        return null;
                    });
                int account = Class.forName("org.telegram.messenger.UserConfig").getField("selectedAccount").getInt(null);
                cm.getMethod("native_checkProxy", int.class, String.class, int.class, String.class,
                    String.class, String.class, callback).invoke(null, account, r.host, r.port, r.user, r.pass, r.secret, delegate);
                long ms = time.get(15, TimeUnit.SECONDS);
                if (ms >= 0) result = ms + " ms";
            } catch (TimeoutException e) { result = "Timeout"; }
            catch (Exception ignored) {}
            results.put(id, result);
        });
    }

    public void download(String id, String url) {
        worker.execute(() -> {
            String result = "";
            HttpsURLConnection c = null;
            try {
                c = (HttpsURLConnection) URI.create(url).toURL().openConnection();
                c.setInstanceFollowRedirects(false);
                c.setUseCaches(false);
                c.setConnectTimeout(10000);
                c.setReadTimeout(10000);
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(25);
                if (c.getResponseCode() != 200) throw new IOException();
                try (InputStream in = c.getInputStream()) {
                    ByteArrayOutputStream data = new ByteArrayOutputStream();
                    byte[] buf = new byte[4096];
                    for (int n; (n = in.read(buf)) >= 0;) {
                        if (data.size() + n > 60000 || System.nanoTime() > deadline) throw new IOException();
                        data.write(buf, 0, n);
                    }
                    result = data.toString("UTF-8");
                }
            } catch (Exception ignored) {}
            finally { if (c != null) c.disconnect(); }
            results.put(id, result);
        });
    }

    public synchronized void close() throws Exception {
        closed = true;
        timer.shutdownNow();
        worker.shutdownNow();
        try { stop(); } finally { lease.release(); if (active != null) active.close(); }
    }
}
