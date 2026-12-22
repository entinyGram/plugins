package eg.proxy;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.*;

// Telegram speaks SOCKS5. Only accept authenticated loopback CONNECTs to numeric addresses.
public final class Tunnel implements Closeable {
    private final String host, auth;
    private final int port;
    private final boolean tls;
    private final ServerSocket listener = new ServerSocket();
    private final Set<Socket> live = ConcurrentHashMap.newKeySet();
    private final ExecutorService pool = Executors.newCachedThreadPool();
    public final String token = UUID.randomUUID().toString();

    public Tunnel(String host, int port, boolean tls, String user, String pass) throws IOException {
        this.host = host;
        this.port = port;
        this.tls = tls;
        auth = user.isEmpty() ? "" : "Proxy-Authorization: Basic " +
            Base64.getEncoder().encodeToString((user + ":" + pass).getBytes(StandardCharsets.UTF_8)) + "\r\n";
        listener.bind(new InetSocketAddress("127.0.0.1", 0), 16);
        pool.execute(this::accept);
    }

    public int port() { return listener.getLocalPort(); }

    private void accept() {
        try {
            while (!listener.isClosed()) {
                Socket s = listener.accept();
                if (live.size() >= 96) { s.close(); continue; }
                live.add(s);
                if (listener.isClosed()) { closeSocket(s); return; }
                pool.execute(() -> serve(s));
            }
        } catch (IOException | RejectedExecutionException ignored) { close(); }
    }

    private static String field(DataInputStream in) throws IOException {
        byte[] b = new byte[in.readUnsignedByte()];
        in.readFully(b);
        return new String(b, StandardCharsets.US_ASCII);
    }

    private void serve(Socket client) {
        Socket raw = new Socket(Proxy.NO_PROXY);
        live.add(raw);
        try {
            if (listener.isClosed()) return;
            client.setSoTimeout(10000);
            DataInputStream in = new DataInputStream(client.getInputStream());
            OutputStream out = client.getOutputStream();
            if (in.readUnsignedByte() != 5) return;
            boolean password = false;
            for (int n = in.readUnsignedByte(); n > 0; n--) password |= in.readUnsignedByte() == 2;
            if (!password) return;
            out.write(new byte[]{5, 2});
            if (in.readUnsignedByte() != 1 || !"tg".equals(field(in)) || !token.equals(field(in))) return;
            out.write(new byte[]{1, 0});
            if (in.readUnsignedByte() != 5 || in.readUnsignedByte() != 1 || in.readUnsignedByte() != 0) return;
            int kind = in.readUnsignedByte();
            if (kind != 1 && kind != 4) return;
            byte[] ip = new byte[kind == 1 ? 4 : 16];
            in.readFully(ip);
            String address = InetAddress.getByAddress(ip).getHostAddress();
            String target = (kind == 4 ? "[" + address + "]" : address) + ":" + in.readUnsignedShort();
            raw.connect(new InetSocketAddress(host, port), 10000);
            raw.setSoTimeout(10000);
            Socket upstream = tls ? secure(raw) : raw;
            OutputStream send = upstream.getOutputStream();
            send.write(("CONNECT " + target + " HTTP/1.1\r\nHost: " + target + "\r\n" + auth + "\r\n")
                .getBytes(StandardCharsets.US_ASCII));
            send.flush();
            InputStream receive = upstream.getInputStream();
            readResponse(receive);
            client.setSoTimeout(0);
            upstream.setSoTimeout(0);
            out.write(new byte[]{5,0,0,1,0,0,0,0,0,0});
            pool.execute(() -> {
                try { pump(in, send); } catch (IOException ignored) {}
                finally { closeSocket(raw); }
            });
            pump(receive, out);
        } catch (IOException | RejectedExecutionException ignored) {
            // End only this connection. Never send proxy credentials or errors to logs.
        } finally {
            closeSocket(client);
            closeSocket(raw);
        }
    }

    private SSLSocket secure(Socket raw) throws IOException {
        SSLSocketFactory factory = (SSLSocketFactory) SSLSocketFactory.getDefault();
        SSLSocket s = (SSLSocket) factory.createSocket(raw, host, port, true);
        SSLParameters params = s.getSSLParameters();
        params.setEndpointIdentificationAlgorithm("HTTPS");
        s.setSSLParameters(params);
        s.startHandshake();
        return s;
    }

    static void readResponse(InputStream in) throws IOException {
        StringBuilder head = new StringBuilder();
        int tail = 0;
        for (int n = 0; n < 16384; n++) {
            int b = in.read();
            if (b < 0) break;
            head.append((char)b);
            tail = (tail << 8) | b;
            if (tail == 0x0d0a0d0a) {
                if (head.substring(0, head.indexOf("\r\n")).matches("HTTP/1[.]([01]) 2[0-9]{2}( .*)?")) return;
                break;
            }
        }
        throw new IOException("CONNECT failed");
    }

    private static void pump(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[16384];
        for (int n; (n = in.read(buf)) >= 0;) out.write(buf, 0, n);
    }

    private void closeSocket(Socket s) {
        try { s.close(); } catch (IOException ignored) {}
        live.remove(s);
    }

    public void close() {
        try { listener.close(); } catch (IOException ignored) {}
        for (Socket s : live) closeSocket(s);
        pool.shutdownNow();
    }
}
