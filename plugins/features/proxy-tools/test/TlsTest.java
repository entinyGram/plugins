package eg.proxy;

import java.io.*;
import java.net.*;
import java.util.concurrent.*;
import javax.net.ssl.*;

public class TlsTest {
    public static void main(String[] args) throws Exception {
        try (SSLServerSocket server = (SSLServerSocket) SSLServerSocketFactory.getDefault()
                .createServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
            server.setSoTimeout(5000);
            for (String host : new String[]{"127.0.0.1", "localhost"}) {
                boolean valid = host.equals("127.0.0.1");
                CompletableFuture<Boolean> received = CompletableFuture.supplyAsync(() -> {
                    try (SSLSocket s = (SSLSocket) server.accept()) {
                        s.setSoTimeout(5000);
                        BufferedReader reader = new BufferedReader(new InputStreamReader(s.getInputStream()));
                        if (!"CONNECT 192.0.2.1:443 HTTP/1.1".equals(reader.readLine())) return false;
                        s.getOutputStream().write("HTTP/1.1 200 OK\r\n\r\n".getBytes("US-ASCII"));
                        return true;
                    } catch (IOException e) { return false; }
                });
                try (Tunnel t = new Tunnel(host, server.getLocalPort(), true, "", "");
                     Socket client = new Socket("127.0.0.1", t.port())) {
                    TunnelTest.login(client, t.token);
                    DataInputStream in = new DataInputStream(client.getInputStream());
                    TunnelTest.require(in.readUnsignedShort() == 256);
                    client.getOutputStream().write(new byte[]{5,1,0,1,(byte)192,0,2,1,1,(byte)187});
                    TunnelTest.require(in.read() == (valid ? 5 : -1));
                    TunnelTest.require(received.get(6, TimeUnit.SECONDS) == valid);
                }
            }
        }
        System.out.println("TLS CONNECT and hostname mismatch rejection passed");
    }
}
