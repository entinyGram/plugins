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
                .equals("kws" + (i+1) + ".web.telegram.org"));
        TunnelTest.require(TelegramWs.endpoint(InetAddress.getByName("2001:67c:4e8:f002::a").getAddress())
            .equals("kws2.web.telegram.org"));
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
        System.out.println("WebSocket routing, handshake, framing and rejection tests passed");
    }
}
