package eg.tunnel;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.*;
import org.json.JSONObject;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

import java.lang.reflect.*;
import java.util.concurrent.*;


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
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private Tunnel current;
    private Future<?> task;
    private boolean applied, closed;
    private int interval, failures;
    private String state = "Off", lastError = "";
    private long checked;

    public Manager(Context context) throws Exception { app = context; }

    public synchronized String state() {
        return checked != 0 && SystemClock.elapsedRealtime() - checked > (interval + 20) * 1000L
            ? "Check overdue" : state;
    }
    public synchronized String error() { return lastError; }

    public String choices() throws Exception {
        try (SSLSocket s = (SSLSocket) SSLSocketFactory.getDefault().createSocket()) {
            return TlsProfile.available(s);
        }
    }

    public String validate(String encoded) {
        try (SSLSocket s = (SSLSocket) SSLSocketFactory.getDefault().createSocket()) {
            new TlsProfile(encoded).apply(s);
            return "";
        } catch (Exception e) { return "Unsupported TLS version, cipher suite or finalMask"; }
    }

    private boolean testing;
    public synchronized boolean testing() { return testing; }

    public synchronized boolean start(String host, int port, String name, String user, String password,
                                   int profile, int preference, String encoded, boolean testOnly) throws Exception {
        if (closed || current != null) throw new IllegalStateException();
        interval = new int[]{90, 45, 20}[profile];
        if (!lease.acquire()) return false;
        try {
            current = new Tunnel(host, port, name, user, password, new int[]{8192,16384,32768}[profile], preference, new TlsProfile(encoded));
            testing = testOnly;
            lastError = "";
            if (testing) schedule(0); else reconnect();
            return true;
        } catch (Exception e) {
            if (current != null) current.close();
            current = null;
            testing = false;
            lease.release();
            throw e;
        }
    }

    public synchronized String enableUdp(String ip, int port) throws Exception {
        if (testing || current == null || closed) throw new IllegalStateException();
        return current.enableUdp(ip,port);
    }

    public synchronized void disableUdp() {
        if (current != null) current.disableUdp();
    }

    public synchronized String share(String ip) throws Exception {
        if (!applied || !state().startsWith("Verified")) throw new IllegalStateException();
        return current.share(ip);
    }

    private long probe(Tunnel t) throws Exception {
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
        long before = t.received.get();
        cm.getMethod("native_checkProxy", int.class, String.class, int.class, String.class,
            String.class, String.class, callback).invoke(null, account, "127.0.0.1", t.port(), "tg", t.token, "", delegate);
        long ms = time.get(15, TimeUnit.SECONDS);
        return t.received.get() > before ? ms : -1;
    }

    public synchronized void reconnect() {
        if (closed || current == null || (testing && task != null)) return;
        if (task != null) task.cancel(true);
        if (applied) current.disconnectClients();
        failures = 0;
        schedule(0);
    }

    private int generation;
    private void schedule(int waitSeconds) {
        final int id = ++generation;
        final Tunnel t = current;
        if (waitSeconds == 0) status("Checking");
        task = timer.schedule(() -> {
            synchronized (this) {
                if (id != generation) return;
                status("Checking");
                t.error = "";
            }
            long ms = -1;
            String reason = "Telegram probe failed";
            try { ms = probe(t); }
            catch (InterruptedException cancelled) { return; }
            catch (TimeoutException timeout) { reason = "Probe timed out"; }
            catch (Exception unsupported) { reason = "Telegram probe unavailable"; }
            synchronized (this) {
                if (id != generation) return;
                if (testing) {
                    lastError = ms >= 0 ? "" : (t.error.isEmpty() ? reason : t.error);
                    current = null;
                    t.close();
                    lease.release();
                    testing = false;
                    status(ms >= 0 ? "Test passed " + ms + " ms" : "Test failed");
                    return;
                }
                if (ms >= 0) {
                    try {
                        if (!applied || failures > 0) {
                            if (!applied) rememberRoute();
                            applied = true;
                            for (int i = 0; i < accounts; i++)
                                apply.invoke(null, i, "127.0.0.1", t.port(), "tg", t.token, "");
                        }
                        failures = 0;
                        lastError = "";
                        status("Verified " + ms + " ms");
                        schedule(interval);
                        return;
                    } catch (Exception e) {
                        reason = "Route update failed";
                        try { if (applied) reset(); applied = false; } catch (Exception ignored) { reason = "Restore failed"; }
                    }
                }
                lastError = t.error.isEmpty() ? reason : t.error;
                int delay = Math.min(60, 5 << Math.min(failures++, 4));
                status("Retry in " + delay + "s");
                schedule(delay);
            }
        }, waitSeconds, TimeUnit.SECONDS);
    }

    private void status(String value) {
        state = value;
        checked = value.startsWith("Verified") ? SystemClock.elapsedRealtime() : 0;
        ui.post(this::pill);
    }

    // Optional Kotlin host extension. Internal method names can include a module suffix.
    private synchronized void pill() {
        try {
            Class<?> type = Class.forName("desu.inugram.helpers.pillstack.PluginPills");
            Object host = type.getField("INSTANCE").get(null);
            for (Method m : type.getMethods()) {
                if (current == null && m.getName().split("[$]")[0].equals("remove") && m.getParameterCount() == 2) {
                    m.invoke(host, this, 1);
                    return;
                }
                if (current != null && m.getName().split("[$]")[0].equals("publish") && m.getParameterCount() == 5) {
                    Class<?> fn = m.getParameterTypes()[4];
                    Object click = Proxy.newProxyInstance(fn.getClassLoader(), new Class<?>[]{fn}, (obj, method, args) -> {
                        if (method.getName().equals("invoke")) reconnect();
                        else if (method.getName().equals("hashCode")) return System.identityHashCode(obj);
                        else if (method.getName().equals("equals")) return obj == args[0];
                        return null;
                    });
                    JSONObject data = new JSONObject().put("pillId","status").put("title","entinyGram Tunnel")
                        .put("text","Tunnel · " + state());
                    m.invoke(host, this, 1, "js:entinygram.tunnel", data, click);
                    return;
                }
            }
        } catch (Exception unavailable) { /* Settings remain available. */ }
    }

    private boolean previousEnabled;
    private Object previousSettings;

    private void rememberRoute() throws Exception {
        SharedPreferences p = app.getSharedPreferences("mainconfig", 0);
        previousEnabled = p.getBoolean("proxy_enabled", false);
        previousSettings = saved.invoke(null, p);
    }

    private void reset() throws Exception {
        restore.invoke(null, previousEnabled, previousSettings);
    }

    public synchronized void stop() throws Exception {
        generation++;
        if (task != null) task.cancel(true);
        if (current != null) current.close();
        current = null;
        testing = false;
        lastError = "";
        status("Off");
        if (applied) {
            try { reset(); applied = false; }
            catch (Exception e) { state = lastError = "Restore failed"; throw e; }
        }
        previousSettings = null;
        lease.release();
    }

    public synchronized void close() throws Exception {
        closed = true;
        try { stop(); } finally { lease.release(); timer.shutdownNow(); }
    }
}
