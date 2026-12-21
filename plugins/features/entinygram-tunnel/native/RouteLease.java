package eg.tunnel;

// Separate plugin DEX loaders share the process, but not static fields.
// Store only an opaque token. Never expose a proxy address or credentials.
final class RouteLease {
    private static final String KEY = "entinygram.plugins.telegram.route.owner.v1";
    private final String token = java.util.UUID.randomUUID().toString();

    boolean acquire() {
        synchronized (System.class) {
            String owner = System.getProperty(KEY);
            if (owner == null) System.setProperty(KEY, token);
            return owner == null || token.equals(owner);
        }
    }

    void release() {
        synchronized (System.class) {
            if (token.equals(System.getProperty(KEY))) System.clearProperty(KEY);
        }
    }
}
