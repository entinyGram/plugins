package eg.tunnel;

import java.util.concurrent.*;

public class RouteLeaseTest {
    public static void main(String[] args) throws Exception {
        RouteLease a = new RouteLease(), b = new RouteLease();
        for (int i = 0; i < 100; i++) {
            CyclicBarrier start = new CyclicBarrier(2);
            FutureTask<Boolean> first = new FutureTask<>(() -> { start.await(); return a.acquire(); });
            new Thread(first).start();
            start.await();
            boolean second = b.acquire();
            TunnelTest.require(first.get() != second);
            RouteLease winner = second ? b : a, other = second ? a : b;
            other.release();
            TunnelTest.require(winner.acquire() && !other.acquire());
            winner.release();
            TunnelTest.require(other.acquire());
            other.release();
        }
        System.out.println("Concurrent route ownership and release passed");
    }
}
