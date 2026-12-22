package eg.tunnel;

import java.io.*;
import java.net.*;

/** Per-connection outbound batching. Only the existing bridge writer owns the buffer. */
final class Merge {
    final int times, delayMs, maxBytes;

    Merge(String spec) {
        String[] a = spec.split(":", -1);
        if (a.length != 3) throw new IllegalArgumentException();
        times = Integer.parseInt(a[0]);
        delayMs = Integer.parseInt(a[1]);
        maxBytes = Integer.parseInt(a[2]);
        if (times < 0 || times > 10000 || delayMs < 1 || delayMs > 200 ||
                maxBytes < 1 || maxBytes > 65536) throw new IllegalArgumentException();
    }

    final class Writer extends OutputStream {
        private final OutputStream target;
        private final byte[] bytes = new byte[maxBytes];
        private int count, sent;

        Writer(OutputStream target) { this.target = target; }
        private boolean done() { return times > 0 && sent >= times; }

        public void write(int b) throws IOException {
            if (done()) { target.write(b); return; }
            bytes[count++] = (byte)b;
            if (count == bytes.length) drain();
        }

        public void write(byte[] data, int offset, int length) throws IOException {
            while (length > 0) {
                if (done()) { target.write(data,offset,length); return; }
                int n = Math.min(length,bytes.length-count);
                System.arraycopy(data,offset,bytes,count,n);
                count += n;
                offset += n;
                length -= n;
                if (count == bytes.length) drain();
            }
        }

        // Fragment writers flush each piece. Merge is the last rule, so only
        // the byte threshold, an idle read or EOF releases its buffer.
        private void drain() throws IOException {
            if (count == 0) return;
            target.write(bytes,0,count);
            target.flush();
            count = 0;
            sent++;
        }

        void relay(Socket source, InputStream input, int buffer) throws IOException {
            byte[] chunk = new byte[buffer];
            int timeout = -1;
            for (;;) {
                int next = count == 0 ? 0 : delayMs;
                if (next != timeout) {
                    source.setSoTimeout(next);
                    timeout = next;
                }
                int n;
                try { n = input.read(chunk); }
                catch (SocketTimeoutException idle) {
                    if (count == 0) throw idle;
                    drain();
                    continue;
                }
                if (n < 0) { drain(); return; }
                write(chunk,0,n);
            }
        }
    }
}
