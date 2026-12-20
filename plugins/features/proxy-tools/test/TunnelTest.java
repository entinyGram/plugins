package eg.proxy;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;

public class TunnelTest {
    static void require(boolean value) {
        if (!value) throw new AssertionError();
    }
    static void login(Socket client, String token) throws IOException {
        client.setSoTimeout(3000);
        OutputStream out = client.getOutputStream();
        InputStream in = client.getInputStream();
        out.write(new byte[]{5,2,0,2});
        require(in.read() == 5 && in.read() == 2);
        out.write(new byte[]{1,2,'t','g',(byte)token.length()});
        out.write(token.getBytes(StandardCharsets.US_ASCII));
    }
    public static void main(String[] args) throws Exception {
        for (String invalid : new String[]{"HTTP/1.1 407 Denied\r\n\r\n", "HTTP/1.1 200 OK\r\n", "bad\r\n\r\n"}) {
            try {
                Tunnel.readResponse(new ByteArrayInputStream(invalid.getBytes(StandardCharsets.US_ASCII)));
                throw new AssertionError();
            } catch (IOException expected) {}
        }
        try (ServerSocket proxy = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
             Tunnel tunnel = new Tunnel("127.0.0.1", proxy.getLocalPort(), false, "user", "pass")) {
            proxy.setSoTimeout(3000);
            try (Socket bad = new Socket("127.0.0.1", tunnel.port())) {
                login(bad, "bad");
                require(bad.getInputStream().read() == -1);
            }
            CompletableFuture<Void> server = CompletableFuture.runAsync(() -> {
                try (Socket peer = proxy.accept()) {
                    peer.setSoTimeout(3000);
                    BufferedReader r = new BufferedReader(new InputStreamReader(peer.getInputStream(), StandardCharsets.US_ASCII));
                    require("CONNECT 192.0.2.1:443 HTTP/1.1".equals(r.readLine()));
                    require("Host: 192.0.2.1:443".equals(r.readLine()));
                    require("Proxy-Authorization: Basic dXNlcjpwYXNz".equals(r.readLine()));
                    require("".equals(r.readLine()));
                    peer.getOutputStream().write("HTTP/1.1 200 OK\r\n\r\nX".getBytes(StandardCharsets.US_ASCII));
                    require(r.read() == 'Y');
                } catch (IOException e) { throw new RuntimeException(e); }
            });
            try (Socket client = new Socket("127.0.0.1", tunnel.port())) {
                login(client, tunnel.token);
                DataInputStream in = new DataInputStream(client.getInputStream());
                require(in.readUnsignedShort() == 256);
                client.getOutputStream().write(new byte[]{5,1,0,1,(byte)192,0,2,1,1,(byte)187});
                require(in.readUnsignedShort() == 1280);
                in.readFully(new byte[8]);
                require(in.read() == 'X');
                client.getOutputStream().write('Y');
                server.get(4, TimeUnit.SECONDS);
            }
        }
        System.out.println("Loopback authentication, CONNECT and duplex relay passed");
    }
}
