package eg.tunnel;

import java.io.*;
import java.net.InetAddress;
import java.util.concurrent.atomic.AtomicLong;

public class TelegramWsTest {
    static void rejects(byte[] data) throws Exception {
        try {
            new TelegramWs(new ByteArrayOutputStream()).download(new ByteArrayInputStream(data),
                new ByteArrayOutputStream(), 8192, new AtomicLong());
            throw new AssertionError();
        } catch (EOFException missingRejection) { throw new AssertionError(); }
        catch (IOException expected) {}
    }

    public static void main(String[] args) throws Exception {
        String[] hosts = {"149.154.175.50","149.154.167.51","149.154.175.100","149.154.167.91","149.154.171.5"};
        for (int i = 0; i < hosts.length; i++)
            TunnelTest.require(TelegramWs.endpoint(InetAddress.getByName(hosts[i]).getAddress())
                .toString().equals("wss://kws" + (i+1) + ".web.telegram.org/apiws"));
        TunnelTest.require(TelegramWs.endpoint(InetAddress.getByName("2001:67c:4e8:f002::a").getAddress())
            .toString().equals("wss://kws2.web.telegram.org/apiws"));
        String[] testHosts = {"149.154.175.40", "149.154.167.40", "149.154.175.117",
            "2001:b28:f23d:f001::e", "2001:67c:4e8:f002::e", "2001:b28:f23d:f003::e"};
        for (int i = 0; i < testHosts.length; i++) {
            String expected = "wss://kws" + (1 + i % 3) + ".web.telegram.org/apiws_test";
            java.net.URI endpoint = TelegramWs.endpoint(InetAddress.getByName(testHosts[i]).getAddress());
            TunnelTest.require(endpoint.toString().equals(expected));
            ByteArrayOutputStream request = new ByteArrayOutputStream();
            try {
                new TelegramWs(request).upgrade(new ByteArrayInputStream(new byte[0]), endpoint);
                throw new AssertionError();
            } catch (IOException expectedEof) {}
            TunnelTest.require(request.toString("US-ASCII").startsWith(
                "GET /apiws_test HTTP/1.1\r\nHost: " + endpoint.getHost() + "\r\n"));
        }
        try {
            TelegramWs.endpoint(InetAddress.getByName("2001:67c:4e8:f004::e").getAddress());
            throw new AssertionError();
        } catch (IOException expected) {}
        try { TelegramWs.endpoint(new byte[4]); throw new AssertionError(); } catch (IOException expected) {}
        String headers = "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n" +
            "Sec-WebSocket-Protocol: binary\r\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\n\r\n";
        TelegramWs.verify(headers,"dGhlIHNhbXBsZSBub25jZQ==");
        try { TelegramWs.verify(headers,"wrong"); throw new AssertionError(); } catch (IOException expected) {}
        ByteArrayOutputStream up = new ByteArrayOutputStream(), down = new ByteArrayOutputStream();
        TelegramWs ws = new TelegramWs(up);
        AtomicLong count = new AtomicLong();
        ws.download(new ByteArrayInputStream(new byte[]{2,1,41,(byte)137,1,33,(byte)128,1,42,(byte)136,0}),
            down,8192,count);
        TunnelTest.require(count.get() == 2 && down.toByteArray()[1] == 42);
        byte[] pong = up.toByteArray();
        TunnelTest.require((pong[0]&255)==138 && (pong[6]^pong[2]) == 33);
        up.reset();
        ws.upload(new ByteArrayInputStream(new byte[16384]),16384);
        byte[] bytes = up.toByteArray();
        TunnelTest.require(bytes.length == 16392 && (bytes[1]&255)==254 && bytes[2]==64);
        for (int i=8; i<bytes.length; i++) TunnelTest.require(bytes[i]==bytes[4+(i&3)]);
        rejects(new byte[]{(byte)129,0});
        rejects(new byte[]{(byte)130,(byte)128});
        rejects(new byte[]{(byte)128,0});
        rejects(new byte[]{(byte)130,127,1,0,0,0,0,0,0,0});
        // Reassemble a multi-megabyte binary message with a 64-bit length.
        byte[] media = new byte[2 * 1024 * 1024 + 17];
        new java.util.Random(19).nextBytes(media);
        ByteArrayOutputStream wire = new ByteArrayOutputStream();
        DataOutputStream frames = new DataOutputStream(wire);
        frames.writeByte(130);
        frames.writeByte(127);
        frames.writeLong(media.length);
        frames.write(media);
        frames.writeShort(0x8800);
        down.reset();
        count.set(0);
        ws.download(new ByteArrayInputStream(wire.toByteArray()), down, 8192, count);
        TunnelTest.require(count.get() == media.length && java.util.Arrays.equals(media, down.toByteArray()));
        up.reset();
        ws.upload(new ByteArrayInputStream(media), 16384);
        DataInputStream upload = new DataInputStream(new ByteArrayInputStream(up.toByteArray()));
        int offset = 0;
        byte[] mask = new byte[4];
        while (upload.available() > 0) {
            TunnelTest.require(upload.readUnsignedByte() == 130);
            int size = upload.readUnsignedByte();
            TunnelTest.require((size & 128) != 0);
            size &= 127;
            if (size == 126) size = upload.readUnsignedShort();
            upload.readFully(mask);
            for (int i = 0; i < size; i++)
                TunnelTest.require((byte)(upload.readByte() ^ mask[i & 3]) == media[offset++]);
        }
        TunnelTest.require(offset == media.length);
        System.out.println("Production/test DC separation and 2 MiB binary round trips passed");
        System.out.println("WebSocket routing, handshake, framing and rejection tests passed");
    }
}
