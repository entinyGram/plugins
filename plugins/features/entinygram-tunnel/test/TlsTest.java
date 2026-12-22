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
            for (boolean split : new boolean[]{false,true}) for (String host : new String[]{"127.0.0.1", "gateway.test", "localhost"}) {
                boolean valid = !host.equals("localhost");
                CompletableFuture<Boolean> received = CompletableFuture.supplyAsync(() -> {
                    try (SSLSocket s = (SSLSocket) server.accept()) {
                        s.setSoTimeout(5000);
                        BufferedReader reader = new BufferedReader(new InputStreamReader(s.getInputStream()));
                        if (!"CONNECT 192.0.2.1:443 HTTP/1.1".equals(reader.readLine())) return false;
                        while (!reader.readLine().isEmpty()) {}
                        s.getOutputStream().write("HTTP/1.1 200 OK\r\n\r\nX".getBytes("US-ASCII"));
                        return reader.read() == 'Y';
                    } catch (IOException e) { return false; }
                });
                try (Tunnel t = new Tunnel("127.0.0.1", server.getLocalPort(), host, "", "", 8192, 0, split);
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
        System.out.println("TLS CONNECT and hostname mismatch rejection passed");
    }
}
