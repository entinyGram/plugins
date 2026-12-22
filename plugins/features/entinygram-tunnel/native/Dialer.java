package eg.tunnel;

import java.io.*;
import java.net.*;
import java.nio.channels.*;
import java.util.*;
import java.util.concurrent.TimeUnit;

/** Race TCP handshakes only. A single winner proceeds to TLS and authentication. */
final class Dialer {
    static List<InetAddress> order(InetAddress[] addresses, int preference) {
        List<InetAddress> v4 = new ArrayList<>(), v6 = new ArrayList<>(), result = new ArrayList<>();
        for (InetAddress ip : new LinkedHashSet<>(Arrays.asList(addresses)))
            (ip instanceof Inet6Address ? v6 : v4).add(ip);
        boolean first6 = preference == 6 || (preference != 4 && addresses.length > 0 &&
            addresses[0] instanceof Inet6Address);
        List<InetAddress> first = first6 ? v6 : v4, second = first6 ? v4 : v6;
        for (int i = 0; i < Math.max(first.size(),second.size()); i++) {
            if (i < first.size()) result.add(first.get(i));
            if (i < second.size()) result.add(second.get(i));
        }
        return result;
    }

    static Socket connect(List<InetAddress> addresses, int port, Set<Socket> live, Socket client)
            throws IOException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        long next = System.nanoTime();
        Map<SocketChannel,Socket> pending = new HashMap<>();
        IOException failure = new UnknownHostException();
        int index = 0;
        try (Selector selector = Selector.open()) {
            while (!client.isClosed()) {
                long now = System.nanoTime();
                if (deadline - now <= 0) throw new SocketTimeoutException();
                if (index < addresses.size() && pending.size() < 2 &&
                        (pending.isEmpty() || now - next >= 0)) {
                    InetSocketAddress target = new InetSocketAddress(addresses.get(index++), port);
                    SocketChannel channel = SocketChannel.open();
                    Socket socket = channel.socket();
                    pending.put(channel,socket);
                    live.add(socket);
                    try {
                        channel.configureBlocking(false);
                        if (channel.connect(target)) return finish(channel,pending);
                        channel.register(selector,SelectionKey.OP_CONNECT);
                        next = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(250);
                    } catch (IOException e) {
                        failure = e;
                        discard(channel,pending,live);
                    }
                    continue;
                }
                if (pending.isEmpty()) throw failure;
                long wait = deadline - now;
                if (index < addresses.size() && pending.size() < 2) wait = Math.min(wait,next-now);
                selector.select(Math.max(1, Math.min(250,TimeUnit.NANOSECONDS.toMillis(wait))));
                Iterator<SelectionKey> keys = selector.selectedKeys().iterator();
                while (keys.hasNext()) {
                    SelectionKey key = keys.next();
                    keys.remove();
                    SocketChannel channel = (SocketChannel) key.channel();
                    try {
                        if (channel.finishConnect()) {
                            key.cancel();
                            selector.selectNow();
                            return finish(channel,pending);
                        }
                    } catch (IOException e) {
                        failure = e;
                        discard(channel,pending,live);
                    }
                }
            }
            throw new SocketException("Client closed");
        } finally {
            for (SocketChannel channel : new ArrayList<>(pending.keySet())) discard(channel,pending,live);
        }
    }

    private static Socket finish(SocketChannel channel, Map<SocketChannel,Socket> pending) throws IOException {
        channel.configureBlocking(true);
        Socket socket = pending.get(channel);
        socket.setTcpNoDelay(true);
        socket.setKeepAlive(true);
        pending.remove(channel);
        return socket;
    }

    private static void discard(SocketChannel channel, Map<SocketChannel,Socket> pending, Set<Socket> live) {
        live.remove(pending.remove(channel));
        try { channel.close(); } catch (IOException ignored) {}
    }
}
