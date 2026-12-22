package eg.tunnel;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;

/** Binary WebSocket transport. MTProto bytes stay opaque in both directions. */
final class TelegramWs {
    private static final SecureRandom random = new SecureRandom();
    private final OutputStream send;

    TelegramWs(OutputStream send) { this.send = send; }

    // Production bootstrap addresses and common alternatives. Never guess a DC
    // for a new address, a test server, or an arbitrary SOCKS destination.
    static String endpoint(byte[] ip) throws IOException {
        String address = InetAddress.getByAddress(ip).getHostAddress();
        int dc;
        switch (address) {
            case "149.154.175.50": case "149.154.175.53": dc = 1; break;
            case "149.154.167.50": case "149.154.167.51":
                dc = 2; break;
            case "149.154.175.100": dc = 3; break;
            case "149.154.167.91": case "149.154.167.92": dc = 4; break;
            case "149.154.171.5": case "91.108.56.100": dc = 5; break;
            default:
                if (ip.length != 16) throw new IOException("Unknown Telegram DC");
                String[] v6 = {"2001:b28:f23d:f001::a", "2001:67c:4e8:f002::a",
                    "2001:b28:f23d:f003::a", "2001:67c:4e8:f004::a", "2001:b28:f23f:f005::a"};
                for (dc = 1; dc <= 5; dc++)
                    if (Arrays.equals(ip, InetAddress.getByName(v6[dc-1]).getAddress())) break;
                if (dc > 5) throw new IOException("Unknown Telegram DC");
        }
        return "kws" + dc + ".web.telegram.org";
    }

    static String accept(String key) throws IOException {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-1").digest(
                (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII));
            return Base64.getEncoder().encodeToString(digest);
        } catch (NoSuchAlgorithmException e) { throw new IOException(e); }
    }

    void upgrade(InputStream in, String host) throws IOException {
        byte[] nonce = new byte[16];
        random.nextBytes(nonce);
        String key = Base64.getEncoder().encodeToString(nonce);
        send.write(("GET /apiws HTTP/1.1\r\nHost: " + host +
            "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13" +
            "\r\nSec-WebSocket-Protocol: binary\r\nSec-WebSocket-Key: " + key + "\r\n\r\n")
            .getBytes(StandardCharsets.US_ASCII));
        send.flush();
        verify(Tunnel.headers(in), key);
    }

    static void verify(String headers, String key) throws IOException {
        String[] lines = headers.split("\r\n");
        Map<String,String> values = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        for (int i = 1; i < lines.length; i++) {
            int colon = lines[i].indexOf(':');
            if (colon > 0) values.put(lines[i].substring(0,colon), lines[i].substring(colon+1).trim());
        }
        if (!lines[0].matches("HTTP/1[.]1 101( .*)?") ||
            !"websocket".equalsIgnoreCase(values.get("Upgrade")) ||
            !Arrays.asList(values.getOrDefault("Connection","").toLowerCase(Locale.ROOT).split(" *, *")).contains("upgrade") ||
            !accept(key).equals(values.get("Sec-WebSocket-Accept")) ||
            !"binary".equals(values.get("Sec-WebSocket-Protocol")) ||
            values.containsKey("Sec-WebSocket-Extensions")) throw new IOException("WebSocket rejected");
    }

    private synchronized void frame(int opcode, byte[] data, int size) throws IOException {
        byte[] mask = new byte[4];
        random.nextBytes(mask);
        byte[] head = size < 126 ? new byte[]{(byte)(128|opcode),(byte)(128|size)}
            : new byte[]{(byte)(128|opcode),(byte)254,(byte)(size>>8),(byte)size};
        for (int i = 0; i < size; i++) data[i] ^= mask[i & 3];
        send.write(head);
        send.write(mask);
        send.write(data, 0, size);
        send.flush();
    }

    void upload(InputStream source, int buffer) throws IOException {
        byte[] bytes = new byte[Math.min(buffer,65535)];
        for (int n; (n = source.read(bytes)) != -1;) frame(2,bytes,n);
    }

    void download(InputStream source, OutputStream client, int buffer, AtomicLong received) throws IOException {
        DataInputStream in = new DataInputStream(new BufferedInputStream(source));
        byte[] bytes = new byte[buffer];
        boolean continuation = false;
        for (;;) {
            int first = in.readUnsignedByte(), op = first & 15, len = in.readUnsignedByte();
            boolean fin = (first & 128) != 0;
            if ((first & 112) != 0 || len >= 128) throw new IOException();
            if (op >= 8) {
                if (!fin || len > 125 || op > 10) throw new IOException();
                byte[] control = new byte[len];
                in.readFully(control);
                if (op == 8) { frame(8,control,len); return; }
                if (op == 9) frame(10,control,len);
                continue;
            }
            if (op != (continuation ? 0 : 2)) throw new IOException();
            continuation = !fin;
            long left = len == 126 ? in.readUnsignedShort() : len == 127 ? in.readLong() : len;
            if (left < 0 || left > 16777216) throw new IOException();
            while (left > 0) {
                int n = in.read(bytes,0,(int)Math.min(left,buffer));
                if (n < 0) throw new EOFException();
                received.addAndGet(n);
                client.write(bytes,0,n);
                left -= n;
            }
        }
    }
}
