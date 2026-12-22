package eg.tv;

// Uses Media3 Player.STATE_* values. The host owns the Media3 classes.
final class Recovery {
    static final int WAIT = 0, READY = 1, RESTART = 2, FAILED = 3, END = 4;
    int attempts;
    private long stalled = -1, stable = -1, retryAt;

    void reset() {
        attempts = 0;
        retryAt = 0;
        stalled = stable = -1;
    }

    int step(int state, boolean live, long now) {
        if (state == 4 && !live) return END;
        if (state == 3) {
            retryAt = 0;
            stalled = -1;
            if (stable < 0) stable = now;
            if (now - stable >= 15000) attempts = 0;
            return READY;
        }
        stable = -1;
        if (retryAt != 0) {
            if (now < retryAt) return WAIT;
            retryAt = 0;
            stalled = -1;
            return RESTART;
        }
        if (stalled < 0) stalled = now;
        if (state == 2 && now - stalled < 25000) return WAIT;
        if (attempts >= 3) return FAILED;
        retryAt = now + (1000L << ++attempts);
        return WAIT;
    }
}
