package eg.tunnel;

import java.io.*;
import java.net.*;
import java.util.concurrent.*;
import javax.net.ssl.*;

public class TlsTest {
    public static void main(String[] args) throws Exception {
        try (SSLServerSocket server = (SSLServerSocket) SSLServerSocketFactory.getDefault()
                .createServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
            server.setSoTimeout(5000);
            String suite = "TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256";
            String patt = "tlshello:6,98,1:0:0;1-1:114,1:1:11";
            for (String encoded : new String[]{TlsProfile.DEFAULT, TlsProfile.LEGACY, "1.2|" + suite + "|" + patt,
                    "auto|||100:30:16384|", "1.2|" + suite + "|" + patt + "|2:5:512|28:3:0",
                    "1.3||tlshello:12-20,100:0-1:3-6", "auto|" + suite + "|1-1:120,32:0:12"})
            for (String host : new String[]{"127.0.0.1", "gateway.test", "localhost"}) {
                boolean valid = !host.equals("localhost");
                CompletableFuture<Boolean> received = CompletableFuture.supplyAsync(() -> {
                    try (SSLSocket s = (SSLSocket) server.accept()) {
                        s.setSoTimeout(5000);
                        BufferedReader reader = new BufferedReader(new InputStreamReader(s.getInputStream()));
                        if (!"CONNECT 192.0.2.1:443 HTTP/1.1".equals(reader.readLine())) return false;
                        while (!reader.readLine().isEmpty()) {}
                        s.getOutputStream().write("HTTP/1.1 200 OK\r\n\r\nX".getBytes("US-ASCII"));
                        SSLSession session = s.getSession();
                        if (encoded.startsWith("1.2|") && (!session.getProtocol().equals("TLSv1.2")
                            || !session.getCipherSuite().equals(suite))) return false;
                        if (encoded.startsWith("1.3|") && !session.getProtocol().equals("TLSv1.3")) return false;
                        return reader.read() == 'Y';
                    } catch (IOException e) { return false; }
                });
                try (Tunnel t = new Tunnel("127.0.0.1", server.getLocalPort(), host, "", "", 8192, 0, new TlsProfile(encoded));
                     Socket client = new Socket("127.0.0.1", t.port())) {
                    TunnelTest.login(client, t.token);
                    DataInputStream in = new DataInputStream(client.getInputStream());
                    TunnelTest.require(in.readUnsignedShort() == 256);
                    client.getOutputStream().write(new byte[]{5,1,0,1,(byte)192,0,2,1,1,(byte)187});
                    TunnelTest.require(in.read() == (valid ? 5 : -1));
                    if (valid) {
                        in.readFully(new byte[9]);
                        TunnelTest.require(in.read() == 'X');
                        TunnelTest.require(t.received.get() > 0);
                        client.getOutputStream().write('Y');
                    }
                    TunnelTest.require(received.get(6, TimeUnit.SECONDS) == valid);
                }
            }
        }
        for (String invalid : new String[]{"1.0||", "1.3|TLS_UNKNOWN|", "1.2|TLS_UNKNOWN|",
            "auto||tlshello:0:1:2", "auto||tlshello:5-1:0:1", "auto||tlshello:8:201:1",
            "auto||1-1:1:1:513", "auto||1-1:30:0:1;tlshello:3:0:3"}) {
            try (SSLSocket socket = (SSLSocket) SSLSocketFactory.getDefault().createSocket()) {
                new TlsProfile(invalid).apply(socket);
                throw new AssertionError(invalid);
            } catch (IOException | IllegalArgumentException expected) {}
        }
        System.out.println("TLS 1.2 cipher, TLS 1.3, custom masks, invalid settings and certificate rejection passed");
    }
}
