package eg.backup

import java.io.OutputStream

// entiny: serialize metadata into a counter and sum attachment sizes without opening or downloading them.
internal class ChatBackupSpace : OutputStream() {
    private var bytes = 0L
    private var downloads = 0L

    private fun add(a: Long, b: Long): Long {
        require(b >= 0)
        return if (Long.MAX_VALUE - a < b) Long.MAX_VALUE else a + b
    }

    override fun write(value: Int) { bytes = add(bytes, 1) }
    override fun write(buffer: ByteArray, off: Int, len: Int) { bytes = add(bytes, len.toLong()) }

    fun attachment(length: Long, uncached: Boolean) {
        bytes = add(bytes, length)
        if (uncached) downloads = add(downloads, length)
    }

    fun required(encrypted: Boolean): Long {
        // entiny: adjacent partial buffers can produce two authenticated records per 64 KiB.
        val overhead = if (encrypted) 56L + 40L * (bytes / 65536 + 1) else 0L
        return add(add(add(bytes, overhead), downloads), 1024L * 1024)
    }

    class Shortage(val needed: Long, val available: Long) : Exception()

    fun verify(encrypted: Boolean, available: Long) {
        val needed = required(encrypted)
        if (available < needed) throw Shortage(needed, available)
    }
}
