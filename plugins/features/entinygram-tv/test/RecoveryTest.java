package eg.tv;

public final class RecoveryTest {
    private static void require(boolean value) {
        if (!value) throw new AssertionError();
    }
    public static void main(String[] args) {
        Recovery r = new Recovery();
        require(r.step(4, false, 1) == Recovery.END);
        require(r.step(4, true, 2) == Recovery.WAIT);
        require(r.step(1, true, 2001) == Recovery.WAIT);
        require(r.step(1, true, 2002) == Recovery.RESTART);
        require(r.step(1, true, 2010) == Recovery.WAIT);
        require(r.step(1, true, 6010) == Recovery.RESTART);
        require(r.step(1, true, 6020) == Recovery.WAIT);
        require(r.step(1, true, 14020) == Recovery.RESTART);
        require(r.step(1, true, 14030) == Recovery.FAILED);
        r.reset();
        require(r.step(2, true, 1) == Recovery.WAIT);
        require(r.step(2, true, 25001) == Recovery.WAIT);
        require(r.attempts == 1);
        require(r.step(3, true, 25500) == Recovery.READY);
        require(r.step(3, true, 41500) == Recovery.READY);
        require(r.attempts == 0);
        System.out.println("Recovery checks passed");
    }
}
