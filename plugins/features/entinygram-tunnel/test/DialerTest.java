package eg.tunnel;

import java.io.*;
import java.net.*;
import java.util.*;

public class DialerTest {
    private static void records(int type, int message, int length, boolean split) throws Exception {
        byte[] original = new byte[5 + length];
        new Random(19).nextBytes(original);
        original[0] = (byte) type;
        original[1] = 3;
        original[2] = 1;
        original[3] = (byte) (length >>> 8);
        original[4] = (byte) length;
        original[5] = (byte) message;
        ByteArrayInputStream input = new ByteArrayInputStream(original);
        ByteArrayOutputStream result = new ByteArrayOutputStream();
        HelloRecords.first(input, result);
        while (input.available() > 0) result.write(input.read());
        if (!split) {
            TunnelTest.require(Arrays.equals(original, result.toByteArray()));
            return;
        }
        DataInputStream in = new DataInputStream(new ByteArrayInputStream(result.toByteArray()));
        int pos = 5;
        for (int n : new int[]{6,98,1,length-105}) {
            TunnelTest.require(in.readUnsignedByte() == type && in.readUnsignedShort() == 769);
            TunnelTest.require(in.readUnsignedShort() == n);
            for (int i = 0; i < n; i++) TunnelTest.require(in.readByte() == original[pos++]);
        }
        TunnelTest.require(pos == original.length && in.available() == 0);
    }

    public static void main(String[] args) throws Exception {
        records(22,1,512,true);
        records(22,1,16384,true);
        records(22,1,105,false);
        records(22,2,512,false);
        records(23,1,512,false);
        InetAddress good = InetAddress.getByName("127.0.0.1");
        InetAddress bad = InetAddress.getByName("127.0.0.2");
        InetAddress six = InetAddress.getByName("::1");
        InetAddress[] all = {bad, good, bad, six};
        TunnelTest.require(Dialer.order(all,0).equals(Arrays.asList(bad,six,good)));
        TunnelTest.require(Dialer.order(all,6).equals(Arrays.asList(six,bad,good)));
        TunnelTest.require(Dialer.order(new InetAddress[]{six,good},4).equals(Arrays.asList(good,six)));
        Set<Socket> live = new HashSet<>();
        try (ServerSocket server = new ServerSocket(0,1,good); Socket client = new Socket()) {
            try (Socket winner = Dialer.connect(Arrays.asList(bad,good),server.getLocalPort(),live,client)) {
                TunnelTest.require(winner.getInetAddress().equals(good));
                TunnelTest.require(winner.getKeepAlive() && winner.getTcpNoDelay());
                TunnelTest.require(live.size() == 1 && live.contains(winner));
            }
            live.clear();
            try {
                Dialer.connect(Arrays.asList(bad),server.getLocalPort(),live,client);
                throw new AssertionError();
            } catch (IOException expected) { TunnelTest.require(live.isEmpty()); }
        }
        System.out.println("ClientHello record boundaries, address order and loopback fallback passed");
    }
}
