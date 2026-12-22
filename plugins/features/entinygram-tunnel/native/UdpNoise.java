package eg.tunnel;

import java.io.*;
import java.net.*;
import java.security.SecureRandom;
import java.util.concurrent.TimeUnit;

/** One bounded prelude before the first real datagram and after inactivity. */
final class UdpNoise {
    private static final SecureRandom random = new SecureRandom();
    private final HelloRecords.Range reset;
    private final HelloRecords.Range[] sizes, delays;

    UdpNoise(String spec) {
        String[] a = spec.split(":",-1);
        if (a.length != 3) throw new IllegalArgumentException();
        reset = new HelloRecords.Range(a[0],0,86400);
        sizes = HelloRecords.list(a[1],1,1400);
        delays = HelloRecords.list(a[2],0,200);
        if (sizes.length != delays.length || sizes.length > 16) throw new IllegalArgumentException();
        int bytes = 0, ms = 0;
        for (int i = 0; i < sizes.length; i++) {
            bytes += sizes[i].high;
            ms += delays[i].high;
        }
        if (bytes > 20480 || ms > 1500) throw new IllegalArgumentException();
    }

    final class Session {
        private boolean started;
        private long last, idle;
        boolean due(long now) { return !started || (idle > 0 && now-last >= idle); }

        synchronized void send(DatagramSocket socket, DatagramPacket payload) throws IOException {
            if (!socket.isConnected() || payload.getLength() == 0) throw new IOException();
            if (due(System.nanoTime())) {
                for (int i = 0; i < sizes.length; i++) {
                    byte[] bytes = new byte[sizes[i].value()];
                    random.nextBytes(bytes);
                    socket.send(new DatagramPacket(bytes,bytes.length));
                    int delay = delays[i].value();
                    if (delay > 0) try { Thread.sleep(delay); }
                    catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                        throw new InterruptedIOException();
                    }
                }
            }
            socket.send(payload);
            last = System.nanoTime();
            idle = TimeUnit.SECONDS.toNanos(reset.value());
            started = true;
        }
    }
}
