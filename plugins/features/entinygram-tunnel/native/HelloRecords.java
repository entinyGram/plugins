package eg.tunnel;

import java.io.*;
import java.util.concurrent.ThreadLocalRandom;

/** Only the initial ClientHello record enters this bounded transform. */
final class HelloRecords {
    private final Rule[] rules;
    private final boolean legacy;

    private static final class Range {
        final int low, high;
        Range(String text, int min, int max) {
            String[] parts = text.split("-", -1);
            low = Integer.parseInt(parts[0]);
            high = Integer.parseInt(parts[parts.length-1]);
            if (parts.length > 2 || low < min || high > max || high < low) throw new IllegalArgumentException();
        }
        int value() { return low == high ? low : ThreadLocalRandom.current().nextInt(low,high+1); }
    }

    private static Range[] list(String text, int min, int max) {
        String[] parts = text.split(",", -1);
        if (parts.length > 32) throw new IllegalArgumentException();
        Range[] values = new Range[parts.length];
        for (int i=0;i<parts.length;i++) values[i] = new Range(parts[i],min,max);
        return values;
    }

    private static final class Rule {
        final boolean records;
        final Range[] lengths, delays;
        final Range limit;
        Rule(String encoded) {
            String[] f = encoded.split(":",-1);
            if (f.length != 4 || !(f[0].equals("tlshello") || f[0].equals("1-1")))
                throw new IllegalArgumentException();
            records = f[0].equals("tlshello");
            lengths = list(f[1],1,16384);
            delays = list(f[2],0,200);
            limit = new Range(f[3],0,512);
        }
    }

    HelloRecords(String encoded) {
        legacy = encoded.equals("tlshello:6,98,1:0:4");
        String[] parts = encoded.split(";",-1);
        if (parts.length > 4) throw new IllegalArgumentException();
        rules = new Rule[parts.length];
        for (int i=0;i<parts.length;i++) {
            rules[i] = new Rule(parts[i]);
            if (i > 0 && rules[i].records) throw new IllegalArgumentException();
        }
    }

    static void first(InputStream source, OutputStream target) throws IOException {
        new HelloRecords("tlshello:6,98,1:0:4").write(source,target);
    }

    void write(InputStream source, OutputStream target) throws IOException {
        DataInputStream in = new DataInputStream(source);
        byte[] header = new byte[5];
        in.readFully(header);
        int length = ((header[3] & 255) << 8) | (header[4] & 255);
        if (header[0] != 22 || header[1] != 3 || length == 0 || (legacy && length <= 105) || length > 16384) {
            target.write(header);
            return;
        }
        byte[] hello = new byte[length];
        in.readFully(hello);
        if (hello[0] != 1) {
            target.write(header);
            target.write(hello);
            return;
        }
        new Writer(target).send(0,hello,0,length,header);
    }

    private final class Writer {
        final OutputStream target;
        int remainingMs = 1500, writes = 0;
        Writer(OutputStream out) { target = out; }

        void send(int level, byte[] data, int start, int size, byte[] header) throws IOException {
            if (level == rules.length) {
                if (++writes > 2048) throw new IOException("Mask write limit");
                target.write(data,start,size);
                target.flush();
                return;
            }
            Rule rule = rules[level];
            int limit = rule.limit.value();
            if (limit == 0) limit = 512;
            ByteArrayOutputStream batch = new ByteArrayOutputStream();
            if (header != null && !rule.records) {
                batch.write(header);
                batch.write(data,start,size);
                send(level,batch.toByteArray(),0,batch.size(),null);
                return;
            }
            boolean merge = rule.records && rule.delays.length == 1 && rule.delays[0].high == 0;
            int end = start + size;
            for (int i=0; start<end; i++) {
                int n = i+1 >= limit ? end-start :
                    Math.min(end-start,rule.lengths[Math.min(i,rule.lengths.length-1)].value());
                if (rule.records) {
                    batch.write(header,0,3);
                    batch.write(n >>> 8);
                    batch.write(n);
                    batch.write(data,start,n);
                    if (!merge) {
                        send(level+1,batch.toByteArray(),0,batch.size(),null);
                        batch.reset();
                    }
                } else {
                    send(level+1,data,start,n,null);
                }
                start += n;
                int delay = rule.delays[Math.min(i,rule.delays.length-1)].value();
                if (start < end && delay > 0) {
                    if ((remainingMs -= delay) < 0) throw new IOException("Mask delay limit");
                    try { Thread.sleep(delay); }
                    catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                        throw new InterruptedIOException();
                    }
                }
            }
            if (merge) send(level+1,batch.toByteArray(),0,batch.size(),null);
        }
    }
}
