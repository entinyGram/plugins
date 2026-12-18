package eg.backup

import eg.backup.ChatBackupFile.Kind
import eg.backup.ChatBackupFile.Row
import java.io.File
import java.util.concurrent.CountDownLatch

internal class Collector(
    private val host: Host, private val dialogs: List<Long>, private val types: Set<String>,
    private val active: () -> Unit, private val progress: (String) -> Unit
) {
    private val controller = host.service("messenger.MessagesController")
    private val network = host.service("tgnet.ConnectionsManager")
    private val loader = host.service("messenger.FileLoader")
    private val peers = singleton("helpers.chat.export.ExportPeers")
    private val export = singleton("helpers.chat.ChatExportHelper")
    private val media = singleton("helpers.archive.ArchiveMediaHelper")
    private var count = 0
    var missing = 0
        private set

    fun collect(writer: ChatBackupFile.Writer) {
        count = 0
        for ((i, id) in dialogs.withIndex()) {
            active()
            require(id != 0L && type(TG + "messenger.DialogObject").call("isEncryptedDialog", id) == false)
            writer.chat(id, peers.call("dialogTitle", controller, id) as String)
            val report = { progress("${i+1}/${dialogs.size} · $count") }
            report()
            var offset = 0
            while (true) {
                val last = offset
                val rows = history(id, last).filter {
                    val mid = it.field("id") as Int
                    mid > 0 && (last == 0 || mid < last)
                }.distinctBy { it.field("id") }
                if (rows.isEmpty()) break
                for (message in rows) {
                    active()
                    val mid = message.field("id") as Int
                    if (offset == 0 || mid < offset) offset = mid
                    if (message.javaClass.name == TL + "TL_messageEmpty") continue
                    val from = message.field("from_id")?.let { peers.call("peerId", it) }
                        ?: if (message.field("out") == true) host.owner else id
                    write(writer, Row(Kind.CURRENT, mid, (message.field("date") as Int).toLong(),
                        from.toString(), message.field("message") as? String ?: "", ""), message, null)
                }
                report()
                if (offset == 1) break
                Thread.sleep(250)
            }
            for (kind in listOf(Kind.DELETED, Kind.REVISION)) {
                var after = Long.MIN_VALUE
                while (true) {
                    val batch = archive(id, kind, after)
                    if (batch.isEmpty()) break
                    for (entry in batch) {
                        active()
                        write(writer, entry.row, entry.message, entry.file)
                        after = entry.key
                    }
                    report()
                }
            }
        }
        active()
    }

    private fun history(id: Long, offset: Int): List<Any> {
        active()
        val request = type(TL + "TL_messages_getHistory").getConstructor().newInstance()
        request.put("peer", checkNotNull(controller.call("getInputPeer", id)))
        request.put("offset_id", offset)
        request.put("limit", 100)
        val latch = CountDownLatch(1)
        var page: Any? = null
        val token = network.call("sendRequest", request, callback("tgnet.RequestDelegate") {
            if (it[1] == null) page = it[0]
            latch.countDown()
        })
        try {
            await(latch, active)
            return (checkNotNull(page).field("messages") as List<*>).filterNotNull()
        } finally {
            if (latch.count != 0L) network.call("cancelRequest", token, true)
        }
    }

    private fun write(writer: ChatBackupFile.Writer, row: Row, message: Any?, path: String?) {
        count++
        val kind = if (types.isEmpty()) null else message?.let { export.call("kindOf", it) as? Enum<*> }
        if (kind == null || kind.name !in types) return writer.row(row, null)
        var file: File? = null
        var name = ""
        var download = 0L
        if (row.kind == Kind.CURRENT) {
            name = (export.call("entryName", kind, count, message, HashSet<String>()) as String).substringAfterLast('/')
            val item = type(INU + "helpers.chat.export.ExportItem").constructors.single().newInstance(message, kind, name)
            fun cached() = export.call("existingFile", loader, item) as File?
            file = cached()
            if (file == null && writer.estimate != null) {
                download = (export.call("mediaSizeBytes", message, kind) as Long).takeIf { it > 0 } ?: 1048576L
            } else if (file == null) {
                val started = CountDownLatch(1)
                var ok = false
                main.post {
                    try {
                        ok = runCatching { active(); export.call("triggerDownload", loader, item); true }.getOrDefault(false)
                    } finally { started.countDown() }
                }
                await(started, active)
                var ticks = 0
                while (ok && item.call("getFailed") != true && file == null && ticks++ < 480) {
                    active()
                    Thread.sleep(250)
                    file = cached()
                }
            }
        } else {
            file = path?.let { File(it) }?.takeIf {
                media.call("isUsable", it, message) == true &&
                    (media.call("isOwnedCopy", host.owner, it) == true || media.call("isTelegramMediaFile", it) == true)
            }
            name = file?.name.orEmpty()
        }
        if (writer.estimate == null && file == null) missing++
        writer.row(row.copy(name = name), file, download)
    }

    private data class Entry(val key: Long, val row: Row, val message: Any?, val file: String?)

    // Keep host SQLite objects on the account's storage queue. Only copy one page out at a time.
    private fun archive(id: Long, kind: Kind, after: Long): List<Entry> {
        val deleted = kind == Kind.DELETED
        val table = if (deleted) "inu_deleted_messages" else "inu_edit_history"
        val key = if (deleted) "msg_id" else "id"
        val blob = if (deleted) "message" else "media"
        val sql = "SELECT $key,msg_id,date,from_id,text,media_path,$blob FROM $table " +
            "WHERE dialog_id=? AND $key>? ORDER BY $key LIMIT 100"
        val latch = CountDownLatch(1)
        val result = ArrayList<Entry>()
        var success = false
        val done: (Boolean) -> Unit = { success = it; latch.countDown() }
        val read: (Any, Any) -> Unit = { _, db ->
            active()
            val c = db.call("queryFinalized", sql, arrayOf<Any>(id, after))!!
            try {
                while (c.call("next") == true) {
                    val row = Row(kind, c.call("intValue", 1) as Int, c.call("longValue", 2) as Long,
                        c.call("longValue", 3).toString(), c.call("stringValue", 4) as? String ?: "", "")
                    val message = if (types.isEmpty() || c.call("isNull", 6) == true) null else {
                        val data = c.call("byteBufferValue", 6)!!
                        try {
                            val obj = type(TL + if (deleted) "Message" else "MessageMedia")
                                .call("TLdeserialize", data, data.call("readInt32", false), false)
                            if (deleted) obj else type(TL + "TL_message").getConstructor().newInstance().apply { put("media", obj) }
                        } finally { data.call("reuse") }
                    }
                    result.add(Entry(c.call("longValue", 0) as Long, row, message, c.call("stringValue", 5) as? String))
                }
            } finally { c.call("dispose") }
        }
        main.post {
            runCatching {
                active()
                host.hooks.call("runSlotStorageAction", host.account, done, host.generation, read)
            }.onFailure { done(false) }
        }
        await(latch, active)
        check(success)
        return result
    }
}
