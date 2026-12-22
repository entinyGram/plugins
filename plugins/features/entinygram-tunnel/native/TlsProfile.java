package eg.tunnel;

import java.io.*;
import java.util.*;
import javax.net.ssl.*;

/** Compact, validated settings from the UI. No trust manager overrides. */
final class TlsProfile {
    final String version;
    final String suites;
    final HelloRecords mask;
    final Merge merge;
    final UdpNoise noise;
    static final String DEFAULT = "auto||";
    static final String LEGACY = "auto||tlshello:6,98,1:0:4";

    TlsProfile(String encoded) {
        if (encoded.length() > 8192) throw new IllegalArgumentException();
        String[] fields = encoded.split("[|]", -1);
        if ((fields.length != 3 && fields.length != 5) || !Arrays.asList("auto","1.2","1.3").contains(fields[0]))
            throw new IllegalArgumentException();
        version = fields[0];
        suites = fields[1];
        if (!suites.isEmpty() && version.equals("1.3")) throw new IllegalArgumentException();
        merge = fields.length == 5 && !fields[3].isEmpty() ? new Merge(fields[3]) : null;
        noise = fields.length == 5 && !fields[4].isEmpty() ? new UdpNoise(fields[4]) : null;
        mask = fields[2].isEmpty() ? null : new HelloRecords(fields[2]);
    }

    static String available(SSLSocket socket) {
        List<String> result = new ArrayList<>();
        for (String name : socket.getEnabledCipherSuites()) {
            if (name.matches("TLS_ECDHE_(RSA|ECDSA)_WITH_(AES_128_GCM_SHA256|AES_256_GCM_SHA384|CHACHA20_POLY1305_SHA256)"))
                result.add(name);
        }
        return String.join(":",result);
    }

    void apply(SSLSocket socket) throws IOException {
        List<String> enabled = Arrays.asList(socket.getEnabledProtocols());
        List<String> protocols = new ArrayList<>();
        for (String p : new String[]{"TLSv1.3","TLSv1.2"})
            if ((version.equals("auto") || p.equals("TLSv" + version)) && enabled.contains(p)) protocols.add(p);
        if (protocols.isEmpty()) throw new IOException("TLS version unavailable");
        socket.setEnabledProtocols(protocols.toArray(new String[0]));
        if (suites.isEmpty()) return;
        List<String> allowed = Arrays.asList(available(socket).split(":"));
        Set<String> wanted = new LinkedHashSet<>();
        for (String name : suites.split(":",-1)) {
            if (name.isEmpty() || !allowed.contains(name)) throw new IOException("TLS suite unavailable");
            wanted.add(name);
        }
        if (protocols.contains("TLSv1.3")) {
            for (String name : socket.getEnabledCipherSuites())
                if (name.startsWith("TLS_AES_") || name.startsWith("TLS_CHACHA20_")) wanted.add(name);
        }
        socket.setEnabledCipherSuites(wanted.toArray(new String[0]));
    }
}
