package eg.tunnel;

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
        try (Tunnel t = new Tunnel("127.0.0.1", 443, "", "", "", 8192);
             Socket bad = new Socket("127.0.0.1", t.port())) {
            login(bad, "bad");
            require(bad.getInputStream().read() == -1);
            try { t.share("0.0.0.0"); throw new AssertionError(); } catch (IOException expected) {}
        }
        System.out.println("Authentication, LAN bind and malformed response checks passed");
    }
}
