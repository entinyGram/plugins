package eg.backup

import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.security.DigestInputStream
import java.security.DigestOutputStream
import java.security.MessageDigest

internal object ChatBackupFile {
    private const val MAGIC = "entinyGram.chats.1"
    private const val MAX_TEXT = 1024 * 1024
    enum class Kind { CURRENT, DELETED, REVISION }
    data class Row(val kind: Kind, val id: Int, val time: Long, val sender: String, val text: String, val name: String)

    fun needsPassword(stream: InputStream, owner: Long): Boolean {
        val input = DataInputStream(stream.buffered())
        input.mark(64)
        if (ChatBackupCipher.encryptedHeader(input)) return true
        input.reset()
        require(input.readUTF() == MAGIC && owner > 0 && input.readLong() == owner)
        return false
    }

    private fun transfer(source: InputStream, target: OutputStream, length: Long, checkActive: () -> Unit) {
        require(length >= 0)
        if (length == 0L) return
        val buffer = ByteArray(65536)
        var left = length
        while (left > 0) {
            checkActive()
            val n = source.read(buffer, 0, minOf(left, buffer.size.toLong()).toInt())
            require(n > 0)
            target.write(buffer, 0, n)
            left -= n
        }
    }

    class Writer(private val out: DataOutputStream, private val checkActive: () -> Unit, val estimate: ChatBackupSpace?) {
        fun chat(id: Long, title: String) {
            require(id != 0L)
            out.writeByte(1)
            out.writeLong(id)
            out.writeUTF(title.take(512))
        }

        fun row(value: Row, file: File?, download: Long = 0) {
            checkActive()
            out.writeByte(2 + value.kind.ordinal)
            out.writeInt(value.id)
            out.writeLong(value.time)
            out.writeUTF(value.sender.take(512))
            val bytes = value.text.toByteArray()
            require(bytes.size <= MAX_TEXT)
            out.writeInt(bytes.size)
            out.write(bytes)
            out.writeUTF(value.name.take(255))
            val size = file?.length() ?: 0L
            out.writeLong(size)
            if (estimate != null) estimate.attachment(if (file == null) download else size, file == null)
            else if (file != null) file.inputStream().use { transfer(it, out, size, checkActive) }
        }
    }

    fun write(stream: OutputStream, owner: Long, checkActive: () -> Unit, produce: Writer.() -> Unit) {
        val hash = MessageDigest.getInstance("SHA-256")
        val sink = DigestOutputStream(stream.buffered(), hash)
        DataOutputStream(sink).use {
            require(owner > 0)
            it.writeUTF(MAGIC)
            it.writeLong(owner)
            Writer(it, checkActive, stream as? ChatBackupSpace).produce()
            it.writeByte(0)
            sink.on(false)
            it.write(hash.digest())
        }
    }

    // entiny: generate attachment paths locally. Imported names are display metadata only.
    fun read(stream: InputStream, owner: Long, folder: File, checkActive: () -> Unit,
             chat: (Long, String) -> Unit, row: (Row, String?) -> Unit): String {
        val hash = MessageDigest.getInstance("SHA-256")
        val source = DigestInputStream(stream.buffered(), hash)
        DataInputStream(source).use { input ->
            require(owner > 0 && input.readUTF() == MAGIC && input.readLong() == owner)
            val ids = HashSet<Long>()
            var files = 0L
            while (true) {
                checkActive()
                val code = input.readUnsignedByte()
                if (code == 0) break
                if (code == 1) {
                    val id = input.readLong()
                    require(id != 0L && ids.add(id))
                    chat(id, input.readUTF().also { require(it.length <= 512) })
                    continue
                }
                require(ids.isNotEmpty() && code in 2..4)
                val id = input.readInt()
                val time = input.readLong()
                val sender = input.readUTF().also { require(it.length <= 512) }
                val bytes = ByteArray(input.readInt().also { require(it in 0..MAX_TEXT) })
                input.readFully(bytes)
                val name = input.readUTF().also { require(it.length <= 255) }
                val size = input.readLong()
                require(size >= 0)
                val path = if (size == 0L) null else "file-${++files}"
                if (path != null) File(folder, path).outputStream().use { transfer(input, it, size, checkActive) }
                row(Row(Kind.entries[code - 2], id, time, sender, bytes.decodeToString(throwOnInvalidSequence = true), name), path)
            }
            source.on(false)
            val digest = hash.digest()
            val expected = ByteArray(32)
            input.readFully(expected)
            require(ids.isNotEmpty() && input.read() == -1 && MessageDigest.isEqual(digest, expected))
            return digest.joinToString("") { "%02x".format(it) }
        }
    }
}
