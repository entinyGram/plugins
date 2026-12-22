package eg.tunnel;

import java.io.*;

/** Split only the initial plaintext ClientHello. Never parse application traffic. */
final class HelloRecords {
    static void first(InputStream source, OutputStream target) throws IOException {
        DataInputStream in = new DataInputStream(source);
        byte[] header = new byte[5];
        in.readFully(header);
        int length = ((header[3] & 255) << 8) | (header[4] & 255);
        if (header[0] != 22 || header[1] != 3 || length <= 105 || length > 16384) {
            target.write(header);
            return;
        }
        byte[] hello = new byte[length];
        in.readFully(hello);
        if (hello[0] != 1) {
            target.write(header);
            target.write(hello);
            return;
        }
        int offset = 0;
        for (int n : new int[]{6,98,1,length - 105}) {
            header[3] = (byte)(n >>> 8);
            header[4] = (byte)n;
            target.write(header);
            target.write(hello,offset,n);
            offset += n;
        }
        target.flush();
    }
}
