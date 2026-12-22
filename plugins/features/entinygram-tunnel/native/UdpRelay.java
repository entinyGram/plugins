package eg.tunnel;

import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;

/** Local-only SOCKS5 UDP association, restricted to a manually approved peer. */
final class UdpRelay implements Closeable {
    final String token = UUID.randomUUID().toString();
    private final InetSocketAddress peer;
    private final UdpNoise.Session noise;
    private final byte[] header;
    private Socket active;
    private DatagramSocket outbound;
    private boolean closed;

    UdpRelay(UdpNoise config, String ip, int port) throws IOException {
        if (config == null || port < 1 || port > 65535 ||
                !ip.matches("[0-9]{1,3}([.][0-9]{1,3}){3}")) throw new IOException();
        byte[] octets = new byte[4];
        String[] parts = ip.split("[.]");
        for (int i = 0; i < 4; i++) octets[i] = (byte)Integer.parseInt(parts[i]);
        InetAddress address = InetAddress.getByAddress(octets);
        if (!address.getHostAddress().equals(ip) || address.isAnyLocalAddress() ||
                address.isMulticastAddress() || address.isLinkLocalAddress() ||
                ip.endsWith(".255") || (address.getAddress()[0] & 255) >= 224) throw new IOException();
        peer = new InetSocketAddress(address,port);
        noise = config.new Session();
        header = new byte[]{0,0,0,1,0,0,0,0,(byte)(port >>> 8),(byte)port};
        System.arraycopy(address.getAddress(),0,header,4,4);
    }

    synchronized void reserve(Socket control) throws IOException {
        if (closed || active != null) throw new IOException();
        active = control;
    }

    void associate(Socket control, byte[] source, int port, ExecutorService pool) throws IOException {
        InetAddress local = InetAddress.getByName("127.0.0.1");
        if (source.length != 4 || port == 0 || !control.getInetAddress().equals(local) ||
                !(Arrays.equals(source,local.getAddress()) || Arrays.equals(source,new byte[4])))
            throw new IOException();
        reserve(control);
        try (DatagramSocket client = new DatagramSocket(0,local);
             DatagramSocket remote = new DatagramSocket()) {
            client.connect(local,port);
            remote.connect(peer);
            synchronized (this) {
                if (closed) throw new IOException();
                outbound = remote;
            }
            int bound = client.getLocalPort();
            control.setSoTimeout(0);
            control.getOutputStream().write(new byte[]{5,0,0,1,127,0,0,1,(byte)(bound >>> 8),(byte)bound});
            Future<?> upload = pool.submit(() -> {
                try {
                    byte[] bytes = new byte[65535];
                    while (!client.isClosed()) {
                        DatagramPacket packet = new DatagramPacket(bytes,bytes.length);
                        client.receive(packet);
                        if (packet.getLength() <= header.length || packet.getLength() > 65507 ||
                                !Arrays.equals(header,Arrays.copyOf(bytes,header.length))) continue;
                        noise.send(remote,new DatagramPacket(bytes,header.length,packet.getLength()-header.length));
                    }
                } catch (IOException ignored) {}
                finally { closeControl(control); }
            });
            try {
                pool.execute(() -> {
                    try {
                        byte[] bytes = Arrays.copyOf(header,65535);
                        while (!remote.isClosed()) {
                            DatagramPacket response = new DatagramPacket(bytes,header.length,bytes.length-header.length);
                            remote.receive(response);
                            int length = header.length + response.getLength();
                            if (length <= 65507) client.send(new DatagramPacket(bytes,length));
                        }
                    } catch (IOException ignored) {}
                    finally { closeControl(control); }
                });
                control.getInputStream().read();
            } finally {
                client.close();
                remote.close();
                upload.cancel(true);
            }
        } finally {
            synchronized (this) { outbound = null; active = null; }
        }
    }

    private static void closeControl(Socket socket) {
        try { socket.close(); } catch (IOException ignored) {}
    }

    public synchronized void close() {
        closed = true;
        if (outbound != null) outbound.close();
        if (active != null) closeControl(active);
    }
}
