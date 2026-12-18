package eg.backup

import android.os.Build
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

// entiny: authenticate bounded chunks so even providers buffering until doFinal can handle large files.
internal class ChatBackupCipher private constructor(private val salt: ByteArray, private val key: ByteArray) {
    companion object {
        private const val MAGIC = 0x45474232 // EGB2
        private const val BLOCK = 65536
        private const val TAG = 16

        val supported: Boolean
            get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O

        fun encryptedHeader(input: DataInputStream): Boolean {
            if (input.readInt() != MAGIC) return false
            input.readFully(ByteArray(32))
            require(input.readInt() in 1..BLOCK)
            return true
        }

        fun prepare(password: CharArray, source: InputStream?): ChatBackupCipher? {
            try {
                require(password.isEmpty() || supported)
                val salt = ByteArray(32)
                if (source != null) {
                    val header = DataInputStream(source)
                    val encrypted = header.readInt() == MAGIC
                    require(encrypted == password.isNotEmpty())
                    if (encrypted) header.readFully(salt)
                } else {
                    SecureRandom().nextBytes(salt)
                }
                if (password.isEmpty()) return null
                val spec = PBEKeySpec(password, salt, 600_000, 256)
                try {
                    return ChatBackupCipher(salt, SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded)
                } finally {
                    spec.clearPassword()
                }
            } finally {
                password.fill('\u0000')
            }
        }
    }

    fun clear() = key.fill(0)

    // entiny: a fresh per-file key, monotonically increasing nonce and required authenticated end record.
    private fun transform(mode: Int, index: Long, bytes: ByteArray, size: Int): ByteArray {
        val nonce = ByteBuffer.allocate(12).putInt(MAGIC).putLong(index).array()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
        return cipher.doFinal(bytes, 0, size)
    }

    fun output(stream: OutputStream): OutputStream = object : OutputStream() {
        private val sink = DataOutputStream(stream.buffered())
        private var index = 0L
        private var closed = false

        init {
            sink.writeInt(MAGIC)
            sink.write(salt)
        }

        override fun write(value: Int) = write(byteArrayOf(value.toByte()), 0, 1)

        override fun write(bytes: ByteArray, off: Int, len: Int) {
            check(!closed)
            var pos = 0
            while (pos < len) {
                val n = minOf(BLOCK, len - pos)
                val part = if (off + pos == 0) bytes else bytes.copyOfRange(off + pos, off + pos + n)
                sink.writeInt(n)
                sink.write(transform(Cipher.ENCRYPT_MODE, index++, part, n))
                pos += n
            }
        }

        override fun close() {
            if (closed) return
            closed = true
            sink.use {
                it.writeInt(0)
                it.write(transform(Cipher.ENCRYPT_MODE, index, ByteArray(0), 0))
            }
        }
    }.buffered(BLOCK)

    fun input(stream: InputStream): InputStream = object : InputStream() {
        private val source = DataInputStream(stream.buffered())
        private var index = 0L
        private var chunk = ByteArray(0)
        private var offset = 0
        private var ended = false

        init {
            require(source.readInt() == MAGIC)
            require(ByteArray(salt.size).also { source.readFully(it) }.contentEquals(salt))
        }

        override fun read(): Int {
            val one = ByteArray(1)
            return if (read(one, 0, 1) < 0) -1 else one[0].toInt() and 255
        }

        override fun read(bytes: ByteArray, off: Int, len: Int): Int {
            if (len == 0) return 0
            if (ended) return -1
            if (offset == chunk.size) {
                val n = source.readInt()
                require(n in 0..BLOCK)
                val encrypted = ByteArray(n + TAG)
                source.readFully(encrypted)
                chunk = transform(Cipher.DECRYPT_MODE, index++, encrypted, encrypted.size)
                offset = 0
                if (n == 0) {
                    require(source.read() == -1)
                    ended = true
                    return -1
                }
            }
            val count = minOf(len, chunk.size - offset)
            chunk.copyInto(bytes, off, offset, offset + count)
            offset += count
            return count
        }

        override fun close() = source.close()
    }
}
