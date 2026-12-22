package eg.tunnel;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.*;

// SOCKS5 CONNECT and an optional, separately authenticated loopback UDP association.
public final class Tunnel implements Closeable {
    private final String host, auth;
    private final int port;
    private final String identity;
    private final int buffer, preference;
    private final TlsProfile tls;
    private ServerSocket shared;
    private volatile UdpRelay udp;
    public final java.util.concurrent.atomic.AtomicLong received = new java.util.concurrent.atomic.AtomicLong();
    public volatile String error = "";
    private final String shareToken = UUID.randomUUID().toString();
    private final ServerSocket listener = new ServerSocket();
    private final Set<Socket> live = ConcurrentHashMap.newKeySet();
    private final ExecutorService pool = Executors.newCachedThreadPool();
    public final String token = UUID.randomUUID().toString();

    public Tunnel(String host, int port, String identity, String user, String pass, int buffer) throws IOException {
        this(host, port, identity, user, pass, buffer, 0, false);
    }

    Tunnel(String host, int port, String identity, String user, String pass, int buffer,
           int preference, boolean splitHello) throws IOException {
        this(host, port, identity, user, pass, buffer, preference,
            new TlsProfile(splitHello ? TlsProfile.LEGACY : TlsProfile.DEFAULT));
    }

    Tunnel(String host, int port, String identity, String user, String pass, int buffer,
           int preference, TlsProfile tls) throws IOException {
        this.preference = preference;
        this.tls = tls;
        this.host = host;
        this.port = port;
        this.identity = identity.isEmpty() ? host : identity;
        this.buffer = buffer;
        auth = user.isEmpty() ? "" : "Proxy-Authorization: Basic " +
            Base64.getEncoder().encodeToString((user + ":" + pass).getBytes(StandardCharsets.UTF_8)) + "\r\n";
        listener.bind(new InetSocketAddress("127.0.0.1", 0), 16);
        pool.execute(() -> accept(listener, token));
    }

    public int port() { return listener.getLocalPort(); }

    public synchronized String enableUdp(String ip, int port) throws IOException {
        if (listener.isClosed() || udp != null) throw new IOException();
        udp = new UdpRelay(tls.noise,ip,port);
        return "127.0.0.1:" + port() + "  user tg  password " + udp.token;
    }

    public synchronized void disableUdp() {
        if (udp != null) udp.close();
        udp = null;
    }

    public synchronized String share(String ip) throws IOException {
        if (listener.isClosed() || shared != null || !ip.matches("[0-9.]+")) throw new IOException();
        InetAddress local = InetAddress.getByName(ip);
        if (!local.isSiteLocalAddress() || NetworkInterface.getByInetAddress(local) == null)
            throw new IOException();
        ServerSocket lan = new ServerSocket(0, 8, local);
        shared = lan;
        pool.execute(() -> accept(lan, shareToken));
        return ip + ":" + lan.getLocalPort() + "  user tg  password " + shareToken;
    }

    private void accept(ServerSocket server, String credential) {
        try {
            while (!listener.isClosed()) {
                Socket s = server.accept();
                if (server != listener && !s.getInetAddress().isSiteLocalAddress()) { s.close(); continue; }
                if (live.size() >= 96) { s.close(); continue; }
                live.add(s);
                if (listener.isClosed()) { closeSocket(s); return; }
                pool.execute(() -> serve(s, credential));
            }
        } catch (IOException | RejectedExecutionException ignored) {
            if (server == listener) close();
            else try { server.close(); } catch (IOException ignoredClose) {}
        }
    }

    private static String field(DataInputStream in) throws IOException {
        byte[] b = new byte[in.readUnsignedByte()];
        in.readFully(b);
        return new String(b, StandardCharsets.US_ASCII);
    }

    private void serve(Socket client, String credential) {
        Socket connected = null, transport = null;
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
            if (in.readUnsignedByte() != 1 || !"tg".equals(field(in))) return;
            String passwordValue = field(in);
            UdpRelay relay = udp;
            boolean udpOnly = relay != null && token.equals(credential) && relay.token.equals(passwordValue);
            if (!udpOnly && !credential.equals(passwordValue)) return;
            out.write(new byte[]{1, 0});
            if (in.readUnsignedByte() != 5) return;
            int command = in.readUnsignedByte();
            if (command != (udpOnly ? 3 : 1) || in.readUnsignedByte() != 0) {
                out.write(new byte[]{5,7,0,1,0,0,0,0,0,0});
                return;
            }
            int kind = in.readUnsignedByte();
            if (kind != 1 && kind != 4) return;
            byte[] ip = new byte[kind == 1 ? 4 : 16];
            in.readFully(ip);
            if (udpOnly) {
                try { relay.associate(client,ip,in.readUnsignedShort(),pool); }
                catch (IOException | RejectedExecutionException ignored) {}
                return;
            }
            String address = InetAddress.getByAddress(ip).getHostAddress();
            String target = (kind == 4 ? "[" + address + "]" : address) + ":" + in.readUnsignedShort();
            boolean automatic = host.isEmpty();
            URI endpoint = automatic ? TelegramWs.endpoint(ip) : null;
            String remote = automatic ? endpoint.getHost() : host;
            int remotePort = automatic ? 443 : port;
            Socket raw = connected = Dialer.connect(Dialer.order(InetAddress.getAllByName(remote), preference),
                remotePort, live, client);
            if (listener.isClosed() || client.isClosed()) return;
            transport = (tls.mask != null || tls.merge != null) ? bridge(raw) : raw;
            transport.setSoTimeout(10000);
            Socket upstream = secure(transport, automatic ? remote : identity, remotePort);
            OutputStream send = upstream.getOutputStream();
            InputStream receive = upstream.getInputStream();
            TelegramWs ws = automatic ? new TelegramWs(send) : null;
            if (automatic) {
                ws.upgrade(receive, endpoint);
            } else {
                send.write(("CONNECT " + target + " HTTP/1.1\r\nHost: " + target + "\r\n" + auth + "\r\n")
                    .getBytes(StandardCharsets.US_ASCII));
                send.flush();
                readResponse(receive);
            }
            client.setSoTimeout(0);
            upstream.setSoTimeout(0);
            out.write(new byte[]{5,0,0,1,0,0,0,0,0,0});
            pool.execute(() -> {
                try {
                    if (automatic) ws.upload(in, buffer);
                    else pump(in, send, false);
                } catch (IOException ignored) {}
                finally { closeSocket(raw); }
            });
            if (automatic) ws.download(receive, out, buffer, received);
            else pump(receive, out, true);
        } catch (UnknownHostException e) {
            error = host.isEmpty() ? "Cannot resolve Telegram WebSocket host" : "Cannot resolve gateway host";
        } catch (SocketTimeoutException e) {
            error = host.isEmpty() ? "Telegram WebSocket timed out" : "Gateway timed out";
        } catch (NoRouteToHostException e) {
            error = "Network unreachable";
        } catch (SSLException e) {
            error = "TLS handshake or certificate";
        } catch (IOException | RejectedExecutionException e) {
            if (!listener.isClosed()) {
                String reason = e.getMessage();
                if ("Unknown Telegram DC".equals(reason) || "WebSocket rejected".equals(reason)) error = reason;
                else if (host.isEmpty()) error = "Telegram WebSocket unavailable";
                else error = "CONNECT failed".equals(reason) ? "Gateway refused CONNECT" : "Network or socket";
            }
        } finally {
            closeSocket(client);
            if (transport != null && transport != connected) closeSocket(transport);
            if (connected != null) closeSocket(connected);
        }
    }

    // Android TLS providers may write directly to the descriptor. A private
    // socket pair lets us reframe the first record without changing providers.
    private Socket bridge(Socket raw) throws IOException {
        InetAddress loop = InetAddress.getByName("127.0.0.1");
        Socket local = new Socket(Proxy.NO_PROXY);
        try (ServerSocket bind = new ServerSocket(0, 1, loop)) {
            bind.setSoTimeout(2000);
            local.connect(bind.getLocalSocketAddress(),2000);
            local.setTcpNoDelay(true);
            Socket peer = bind.accept();
            live.add(peer);
            live.add(local);
            try {
                if (!peer.getRemoteSocketAddress().equals(local.getLocalSocketAddress()) ||
                        raw.isClosed() || listener.isClosed()) throw new SocketException("Local pair closed");
                peer.setTcpNoDelay(true);
                pool.execute(() -> {
                    try {
                        peer.setSoTimeout(10000);
                        InputStream in = peer.getInputStream();
                        OutputStream out = raw.getOutputStream();
                        Merge.Writer writer = tls.merge == null ? null : tls.merge.new Writer(out);
                        if (tls.mask != null) tls.mask.write(in,writer == null ? out : writer);
                        if (writer != null) writer.relay(peer,in,buffer);
                        else {
                            peer.setSoTimeout(0);
                            pump(in,out,false);
                        }
                    } catch (IOException ignored) {}
                    finally { closeSocket(peer); closeSocket(raw); }
                });
                pool.execute(() -> {
                    try { pump(raw.getInputStream(),peer.getOutputStream(),false); }
                    catch (IOException ignored) {}
                    finally { closeSocket(peer); closeSocket(raw); }
                });
                return local;
            } catch (IOException | RuntimeException e) {
                closeSocket(peer);
                throw e;
            }
        } catch (IOException | RuntimeException e) {
            closeSocket(local);
            throw e;
        }
    }

    private SSLSocket secure(Socket raw, String identity, int port) throws IOException {
        SSLSocketFactory factory = (SSLSocketFactory) SSLSocketFactory.getDefault();
        SSLSocket s = (SSLSocket) factory.createSocket(raw, identity, port, true);
        tls.apply(s);
        SSLParameters params = s.getSSLParameters();
        params.setEndpointIdentificationAlgorithm("HTTPS");
        if (!identity.matches("[0-9.]+") && !identity.contains(":"))
            params.setServerNames(Collections.singletonList(new SNIHostName(identity)));
        s.setSSLParameters(params);
        s.startHandshake();
        return s;
    }

    static void readResponse(InputStream in) throws IOException {
        if (!headers(in).split("\r\n")[0].matches("HTTP/1[.]([01]) 2[0-9]{2}( .*)?"))
            throw new IOException("CONNECT failed");
    }

    static String headers(InputStream in) throws IOException {
        StringBuilder head = new StringBuilder();
        int tail = 0;
        for (int n = 0; n < 16384; n++) {
            int b = in.read();
            if (b < 0) break;
            head.append((char)b);
            tail = (tail << 8) | b;
            if (tail == 0x0d0a0d0a) return head.toString();
        }
        throw new IOException("CONNECT failed");
    }

    private void pump(InputStream in, OutputStream out, boolean downstream) throws IOException {
        byte[] buf = new byte[buffer];
        for (int n; (n = in.read(buf)) >= 0;) {
            if (downstream) received.addAndGet(n);
            out.write(buf, 0, n);
        }
    }

    private void closeSocket(Socket s) {
        try { s.close(); } catch (IOException ignored) {}
        live.remove(s);
    }

    public void disconnectClients() {
        for (Socket s : live) closeSocket(s);
    }

    public synchronized void close() {
        disableUdp();
        if (shared != null) try { shared.close(); } catch (IOException ignored) {}
        try { listener.close(); } catch (IOException ignored) {}
        for (Socket s : live) closeSocket(s);
        pool.shutdownNow();
    }
}
