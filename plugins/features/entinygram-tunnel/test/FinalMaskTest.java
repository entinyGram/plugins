package eg.tunnel;

import java.io.*;
import java.net.*;
import java.util.Arrays;
import static eg.tunnel.TunnelTest.*;

public class FinalMaskTest {
    static DatagramPacket receive(DatagramSocket socket, int length) throws IOException {
        DatagramPacket packet = new DatagramPacket(new byte[128],128);
        socket.receive(packet);
        require(packet.getLength() == length);
        return packet;
    }

    static byte[] request(Socket socket, String token, int command, int port) throws IOException {
        login(socket,token);
        DataInputStream in = new DataInputStream(socket.getInputStream());
        require(in.readUnsignedShort() == 256);
        socket.getOutputStream().write(new byte[]{5,(byte)command,0,1,127,0,0,1,(byte)(port>>8),(byte)port});
        byte[] reply = new byte[10];
        in.readFully(reply);
        return reply;
    }

    public static void main(String[] args) throws Exception {
        for (String spec : new String[]{"1:0:16|","-1:1:8|","1:5:65537|","|1:1401:0","|0:5,6:0","|0:5:201"}) {
            try { new TlsProfile("auto|||" + spec); throw new AssertionError(); }
            catch (IllegalArgumentException expected) {}
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (Merge.Writer writer = new Merge("1:10:3").new Writer(out)) {
            writer.write(1);
            writer.write(2);
            require(out.size() == 0);
            writer.write(new byte[]{3,4});
            require(Arrays.equals(out.toByteArray(),new byte[]{1,2,3,4}));
        }
        InetAddress local = InetAddress.getByName("127.0.0.1");
        try (Socket source = new Socket();
            Merge.Writer writer = new Merge("0:5:8").new Writer(out)) {
            writer.write(5);
            writer.relay(source,new ByteArrayInputStream(new byte[]{6}),8);
            require(out.size() == 6);
        }
        try (Tunnel t = new Tunnel("",443,"","","",8192,0,new TlsProfile("auto||||1:3,5:0,0"));
             DatagramSocket dest = new DatagramSocket(0,local);
             DatagramSocket client = new DatagramSocket(0,local);
             Socket control = new Socket(local,t.port())) {
            client.setSoTimeout(2000);
            dest.setSoTimeout(2000);
            int p = dest.getLocalPort();
            String info = t.enableUdp("127.0.0.1",p);
            String token = info.substring(info.lastIndexOf(' ')+1);
            try (Socket a = new Socket(local,t.port()); Socket b = new Socket(local,t.port())) {
                require(request(a,t.token,3,1)[1] == 7);
                require(request(b,token,1,1)[1] == 7);
            }
            byte[] reply = request(control,token,3,client.getLocalPort());
            require(reply[1] == 0);
            client.connect(local,((reply[8]&255)<<8) | (reply[9]&255));
            byte[] data = {0,0,0,1,127,0,0,1,(byte)(p>>8),(byte)p,42};
            data[9] ^= 1;
            client.send(new DatagramPacket(data,data.length));
            dest.setSoTimeout(150);
            try { receive(dest,3); throw new AssertionError(); }
            catch (SocketTimeoutException expected) {}
            dest.setSoTimeout(2000);
            data[9] ^= 1;
            for (int i = 0; i < 3; i++) {
                if (i == 2) Thread.sleep(1100);
                client.send(new DatagramPacket(data,data.length));
                if (i != 1) { receive(dest,3); receive(dest,5); }
                DatagramPacket packet = receive(dest,1);
                require(packet.getData()[0] == 42);
                dest.send(packet);
                require(Arrays.equals(data,Arrays.copyOf(receive(client,11).getData(),11)));
            }
            t.disableUdp();
            require(control.getInputStream().read() == -1);
        }
        System.out.println("Merge and UDP relay tests passed");
    }
}
