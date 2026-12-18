package eg.backup

import java.io.FileNotFoundException
import java.io.OutputStream

// entiny: only for new ACTION_CREATE_DOCUMENT results. Never retry after writing has started.
internal object ChatBackupDocuments {
    fun openNew(open: (String) -> OutputStream?): OutputStream {
        val stream = try {
            open("wt")
        } catch (_: IllegalArgumentException) {
            null
        } catch (_: UnsupportedOperationException) {
            null
        } catch (_: FileNotFoundException) {
            null
        }
        return stream ?: open("w") ?: throw FileNotFoundException()
    }
}
