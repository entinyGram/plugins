package eg.backup

import android.database.sqlite.SQLiteDatabase
import java.io.File
import java.io.InputStream
import java.util.UUID

// entiny: read-only snapshots, independent from Telegram storage and excluded from Android backup.
internal class ChatLibrary(private val base: File) {
    private fun root(owner: Long): File {
        require(owner > 0)
        return File(base, "chat-library/$owner")
    }

    fun snapshots(owner: Long) = root(owner).listFiles().orEmpty()
        .filter { it.isDirectory && it.name.length == 64 }.sortedByDescending { it.lastModified() }

    // Delete only the exact snapshots shown when the user confirmed.
    fun delete(owner: Long, targets: List<File>, active: () -> Unit) {
        val dir = root(owner)
        require(targets.isNotEmpty() && dir.canonicalFile == File(base.canonicalFile, "chat-library/$owner"))
        val available = snapshots(owner).toSet()
        require(targets.all { it in available && it.name.matches(Regex("[a-f0-9]{64}")) })
        for (folder in targets.distinct()) {
            active()
            // walkFileTree does not follow symbolic links.
            java.nio.file.Files.walkFileTree(folder.toPath(), object : java.nio.file.SimpleFileVisitor<java.nio.file.Path>() {
                override fun visitFile(path: java.nio.file.Path, attrs: java.nio.file.attribute.BasicFileAttributes): java.nio.file.FileVisitResult {
                    java.nio.file.Files.delete(path)
                    return java.nio.file.FileVisitResult.CONTINUE
                }
                override fun postVisitDirectory(path: java.nio.file.Path, error: java.io.IOException?): java.nio.file.FileVisitResult {
                    if (error != null) throw error
                    java.nio.file.Files.delete(path)
                    return java.nio.file.FileVisitResult.CONTINUE
                }
            })
        }
    }

    fun restore(owner: Long, input: InputStream, active: () -> Unit, progress: (Int) -> Unit) {
        val temp = File(root(owner), ".part-${UUID.randomUUID()}")
        check(temp.mkdirs())
        try {
            val digest = SQLiteDatabase.openOrCreateDatabase(File(temp, "index.db"), null).use { db ->
                db.execSQL("CREATE TABLE chats(id INTEGER PRIMARY KEY,title TEXT)")
                db.execSQL("CREATE TABLE entries(chat INTEGER,kind INTEGER,mid INTEGER,stamp INTEGER,sender TEXT,body TEXT,name TEXT,path TEXT)")
                db.beginTransaction()
                try {
                    var current = 0L
                    var count = 0
                    val hash = ChatBackupFile.read(input, owner, temp, active, { id, title ->
                        current = id
                        db.execSQL("INSERT INTO chats VALUES(?,?)", arrayOf<Any>(id, title))
                    }) { row, path ->
                        db.execSQL("INSERT INTO entries VALUES(?,?,?,?,?,?,?,?)", arrayOf<Any>(current, row.kind.ordinal,
                            row.id, row.time, row.sender, row.text, row.name, path.orEmpty()))
                        if (++count % 100 == 0) progress(count)
                    }
                    db.execSQL("CREATE INDEX timeline ON entries(chat,stamp DESC,mid DESC)")
                    db.setTransactionSuccessful()
                    hash
                } finally {
                    db.endTransaction()
                }
            }
            active()
            val dest = File(root(owner), digest)
            if (!dest.isDirectory) check(temp.renameTo(dest))
        } finally {
            if (temp.exists()) temp.deleteRecursively()
        }
    }

    data class Item(val id: Long, val title: String, val body: String, val kind: Int = -1,
                    val stamp: Long = 0, val file: File? = null, val name: String = "")

    fun page(folder: File, chat: Long?, search: String, offset: Int): List<Item> {
        val result = ArrayList<Item>()
        SQLiteDatabase.openDatabase(File(folder, "index.db").path, null, SQLiteDatabase.OPEN_READONLY).use { db ->
            val cursor = if (chat == null) {
                db.rawQuery("SELECT id,title FROM chats WHERE instr(lower(title),lower(?))>0 ORDER BY title,id LIMIT 51 OFFSET ?",
                    arrayOf(search, offset.toString()))
            } else {
                val filter = if (search.isEmpty()) "" else " AND instr(lower(body || ' ' || name || ' ' || mid),lower(?))>0"
                val args = if (search.isEmpty()) arrayOf(chat.toString(), offset.toString())
                    else arrayOf(chat.toString(), search, offset.toString())
                db.rawQuery("SELECT mid,sender,body,kind,stamp,path,name FROM entries WHERE chat=?$filter " +
                    "ORDER BY stamp DESC,mid DESC,rowid DESC LIMIT 51 OFFSET ?", args)
            }
            cursor.use { c ->
                while (c.moveToNext()) {
                    if (chat == null) result.add(Item(c.getLong(0), c.getString(1), ""))
                    else result.add(Item(c.getLong(0), c.getString(1), c.getString(2), c.getInt(3), c.getLong(4),
                        c.getString(5).takeIf { it.isNotEmpty() }?.let { File(folder, it) }, c.getString(6)))
                }
            }
        }
        return result
    }
}
