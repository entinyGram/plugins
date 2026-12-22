package eg.backup

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.text.InputType
import android.text.format.Formatter
import android.view.View
import android.widget.*
import java.io.File
import java.util.Date
import kotlin.concurrent.thread
import org.telegram.ui.ActionBar.BaseFragment

class BackupScreen(private val mode: String, private val language: String) : BaseFragment() {
    private val host by lazy { Host(getCurrentAccount()) }
    private lateinit var panel: LinearLayout
    private lateinit var app: Context
    private val library by lazy { ChatLibrary(app.noBackupFilesDir) }
    private val chats = linkedSetOf<Long>()
    private val types = linkedSetOf<String>()
    private var encrypt = true
    private var staged: File? = null
    private var attachment: File? = null
    private var pending = 0
    private var started = false
    private var busy = false
    @Volatile private var gone = false
    @Volatile private var canceled = false
    @Volatile private var publishing = false
    private var dialog: AlertDialog? = null
    private val ctx get() = panel.context
    private val fa = language == "fa"
    private fun tr(en: String, ir: String, ru: String, uk: String) = when (language) {
        "fa" -> ir
        "ru" -> ru
        "uk" -> uk
        else -> en
    }
    private fun notice(msg: String) = Toast.makeText(app, msg, Toast.LENGTH_LONG).show()
    private fun active() {
        check(!gone && !canceled)
        host.active()
    }

    override fun createView(context: Context): View {
        app = context.applicationContext
        panel = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = if (fa) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
            val pad = (16 * resources.displayMetrics.density).toInt()
            setPadding(pad, pad, pad, pad * 3)
        }
        val view = ScrollView(context).apply { addView(panel) }
        fragmentView = view
        if (!busy) home() else {
            label(tr("Working…", "در حال انجام…", "Выполняется…", "Виконується…"))
            panel.addView(Button(ctx).apply {
                text = tr("Cancel", "لغو", "Отмена", "Скасувати")
                setOnClickListener { synchronized(this@BackupScreen) { if (!publishing) canceled = true } }
            })
        }
        return view
    }

    override fun onResume() {
        super.onResume()
        if (!started && ::panel.isInitialized) {
            started = true
            if (mode == "import") panel.post { if (!gone) safe { pick(IMPORT) } }
        }
    }

    override fun onFragmentDestroy() {
        gone = true
        dialog?.dismiss()
        staged?.delete()
        super.onFragmentDestroy()
    }

    private fun safe(block: () -> Unit) {
        if (gone || busy || pending != 0) return
        try { host.active(); block() } catch (_: Throwable) {
            notice(tr("Account or app version unavailable", "حساب یا نسخهٔ برنامه در دسترس نیست", "Аккаунт или версия приложения недоступны", "Обліковий запис або версія застосунку недоступні"))
        }
    }

    private fun label(msg: String) = TextView(ctx).apply {
        text = msg
        textSize = 17f
        setPadding(12, 20, 12, 20)
        panel.addView(this)
    }

    private fun button(msg: String, action: () -> Unit) {
        panel.addView(Button(ctx).apply {
            text = msg
            setAllCaps(false)
            setOnClickListener { safe(action) }
        })
    }

    private fun toggle(msg: String, initial: Boolean, change: (Boolean) -> Unit) {
        panel.addView(CheckBox(ctx).apply {
            text = msg
            isChecked = initial
            setOnCheckedChangeListener { _, checked -> change(checked) }
        })
    }

    private fun home() {
        panel.removeAllViews()
        panel.addView(Button(ctx).apply {
            text = tr("Back", "بازگشت", "Назад", "Назад")
            setOnClickListener { finishFragment() }
        })
        button(tr("Import backup", "وارد کردن بکاپ", "Импортировать копию", "Імпортувати копію") + " · .egchats") { pick(IMPORT) }
        button(tr("Local archive", "آرشیو محلی", "Локальный архив", "Локальний архів")) { snapshots() }
        button(tr("Select chats", "انتخاب چت‌ها", "Выбрать чаты", "Вибрати чати") + " (${chats.size})") { choose() }
        label(tr("Includes saved deletions and edits. Leave all media unchecked for text only.",
            "پیام‌های حذف‌شده و ویرایش‌های ذخیره‌شده هم لحاظ می‌شوند. برای بکاپ متنی هیچ رسانه‌ای انتخاب نکنید.", "Включены сохранённые удаления и правки. Для копии только с текстом не выбирайте медиа.", "Включено збережені видалення й правки. Для копії лише з текстом не вибирайте медіа."))
        val keys = listOf("PHOTO","VIDEO","VOICE","ROUND","STICKER","GIF","DOCUMENT")
        val titles = tr("Photos|Videos|Voice notes|Video messages|Stickers|GIFs|Documents and files",
            "عکس|ویدیو|صدا|پیام ویدیویی|استیکر|گیف|سند و فایل", "Фото|Видео|Голосовые сообщения|Видеосообщения|Стикеры|GIF|Документы и файлы", "Фото|Відео|Голосові повідомлення|Відеоповідомлення|Наліпки|GIF|Документи й файли").split('|')
        button(tr("All media / text only", "همهٔ رسانه‌ها / فقط متن", "Все медиа или только текст", "Усі медіа або лише текст")) {
            if (types.size == keys.size) types.clear() else types.addAll(keys)
            home()
        }
        keys.forEachIndexed { index, key ->
            toggle(titles[index], key in types) { if (it) types.add(key) else types.remove(key) }
        }
        if (ChatBackupCipher.supported) toggle(tr("Encrypt backup", "رمزگذاری بکاپ", "Зашифровать копию", "Зашифрувати копію"), encrypt) { encrypt = it }
        else encrypt = false
        button(tr("Create backup", "ساخت بکاپ", "Создать копию", "Створити копію")) {
            if (chats.isEmpty()) choose() else prepare()
        }
        label(tr("Keep this screen open. Uncached media may use mobile data. Encryption needs Android 8+. Lost passwords cannot be recovered.",
            "صفحه را باز نگه دارید. دریافت رسانه‌ها ممکن است اینترنت مصرف کند. رمزگذاری نیازمند اندروید ۸ به بالاست و رمز فراموش‌شده قابل بازیابی نیست.", "Не закрывайте экран. Загрузка медиа может расходовать мобильный трафик. Для шифрования нужен Android 8+. Забытый пароль восстановить нельзя.", "Не закривайте екран. Завантаження медіа може використовувати мобільний трафік. Для шифрування потрібен Android 8+. Забутий пароль відновити неможливо."))
        if (mode == "archive") listSnapshots()
    }

    private fun choose() {
        val picker = type(TG + "ui.UsersSelectActivity").constructors.first { it.parameterCount == 3 }
            .newInstance(true, ArrayList(chats), 0) as BaseFragment
        picker.call("setDelegate", callback("ui.UsersSelectActivity\$FilterUsersActivityDelegate") { args ->
            safe {
                val ids = (args[0] as List<*>).map { it as Long }
                if (args[1] != 0 || ids.any { it == 0L || type(TG + "messenger.DialogObject").call("isEncryptedDialog", it) != false })
                    notice(tr("Select individual cloud chats only", "فقط چت‌های ابری مشخص را انتخاب کنید", "Выберите отдельные облачные чаты", "Виберіть окремі хмарні чати"))
                else { chats.clear(); chats.addAll(ids); home() }
            }
        })
        check(presentFragment(picker))
    }

    private fun <T> work(title: String, run: ((String) -> Unit) -> T, done: (T) -> Unit) {
        busy = true
        canceled = false
        publishing = false
        panel.removeAllViews()
        val status = label(title)
        val stop = Button(ctx).apply {
            text = tr("Cancel", "لغو", "Отмена", "Скасувати")
            setOnClickListener { synchronized(this@BackupScreen) { if (!publishing) canceled = true } }
        }
        panel.addView(stop)
        thread(name = "ChatBackups") {
            val result = runCatching {
                run { value -> main.post { if (!gone) { status.text = "$title · $value"; stop.isEnabled = !publishing } } }
            }
            main.post {
                busy = false
                update = null
                if (gone) {
                    (result.getOrNull() as? File)?.delete()
                    return@post
                }
                home()
                val error = result.exceptionOrNull()
                when {
                    canceled -> (result.getOrNull() as? File)?.delete()
                    error is ChatBackupSpace.Shortage -> {
                        val needed = Formatter.formatFileSize(app, error.needed)
                        val free = Formatter.formatFileSize(app, error.available)
                        label(tr("Temporary space required $needed, available $free", "فضای موقت لازم $needed، موجود $free", "Требуется $needed временного места, доступно $free", "Потрібно $needed тимчасового місця, доступно $free"))
                        notice(tr("Not enough space", "فضای کافی نیست", "Недостаточно места", "Недостатньо місця"))
                    }
                    error != null -> notice(tr("Failed. Check file, account, password, connection and space.",
                        "عملیات ناموفق بود. فایل، حساب، رمز، اتصال و فضا را بررسی کنید.", "Ошибка. Проверьте файл, аккаунт, пароль, подключение и свободное место.", "Помилка. Перевірте файл, обліковий запис, пароль, з’єднання та вільне місце."))
                    else -> {
                        val value = result.getOrThrow()
                        try {
                            host.active()
                            done(value)
                        } catch (_: Throwable) {
                            (value as? File)?.delete()
                            notice(tr("Account or file picker unavailable", "حساب یا انتخابگر فایل در دسترس نیست", "Аккаунт или выбор файлов недоступны", "Обліковий запис або вибір файлів недоступні"))
                        }
                    }
                }
            }
        }
    }

    private fun prepare() {
        val collector = Collector(host, chats.toList(), types.toSet(), ::active) { update?.invoke(it) }
        val size = ChatBackupSpace()
        work(tr("Checking space", "بررسی فضا", "Проверка места", "Перевірка місця"), { progress ->
            update = progress
            size.verify(encrypt, app.cacheDir.usableSpace)
            ChatBackupFile.write(size, host.owner, ::active) { collector.collect(this) }
            size.verify(encrypt, app.cacheDir.usableSpace)
        }) {
            password(encrypt, true) { key ->
                work(tr("Backing up", "ساخت بکاپ", "Создание копии", "Створення копії"), { progress ->
                    update = progress
                    try {
                        active()
                        size.verify(encrypt, app.cacheDir.usableSpace)
                        val file = File.createTempFile("egchats-", ".part", app.cacheDir)
                        try {
                            val cipher = ChatBackupCipher.prepare(key, null)
                            try {
                                file.outputStream().use { out ->
                                    ChatBackupFile.write(cipher?.output(out) ?: out, host.owner, ::active) { collector.collect(this) }
                                }
                            } finally { cipher?.clear() }
                            active()
                            file
                        } catch (e: Throwable) { file.delete(); throw e }
                    } finally { key.fill('\u0000') }
                }) { file ->
                    staged = file
                    if (collector.missing > 0) notice(tr("Missing attachments", "پیوست‌های در دسترس نبودند", "Нет вложений", "Відсутні вкладення") + " · ${collector.missing}")
                    pick(EXPORT)
                }
            }
        }
    }

    private var update: ((String) -> Unit)? = null

    private fun password(required: Boolean, creating: Boolean, go: (CharArray) -> Unit) {
        if (required && !ChatBackupCipher.supported) { notice("Android 8+"); return }
        val box = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        fun field(hintText: String) = EditText(ctx).apply {
            hint = hintText
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
            isSaveEnabled = false
            box.addView(this)
        }
        val first = if (required) field(tr("Password", "گذرواژه", "Пароль", "Пароль")) else null
        val second = if (required && creating) field(tr("Repeat password", "تکرار گذرواژه", "Повторите пароль", "Повторіть пароль")) else null
        val message = when {
            !creating -> tr("Restore unencrypted into private local storage?", "بازیابی بدون رمز در فضای خصوصی برنامه؟", "Восстановить без шифрования в закрытое хранилище приложения?", "Відновити без шифрування в приватне сховище застосунку?")
            required -> tr("Android 8+ required. Lost passwords cannot be recovered.", "نیازمند اندروید ۸ به بالا. رمز فراموش‌شده قابل بازیابی نیست.", "Требуется Android 8+. Забытый пароль восстановить нельзя.", "Потрібен Android 8+. Забутий пароль відновити неможливо.")
            else -> tr("Anyone with the file can read it. Continue?", "هر کس به فایل دسترسی داشته باشد می‌تواند آن را بخواند. ادامه می‌دهید؟", "Любой, у кого есть файл, сможет его прочитать. Продолжить?", "Кожен, хто має файл, зможе його прочитати. Продовжити?")
        }
        val prompt = AlertDialog.Builder(getParentActivity() ?: ctx).setMessage(message).setView(box)
            .setNegativeButton(android.R.string.cancel, null).setPositiveButton(android.R.string.ok, null).create()
        dialog = prompt
        prompt.setOnDismissListener { first?.text?.clear(); second?.text?.clear() }
        prompt.show()
        prompt.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            safe {
                val key = CharArray(first?.length() ?: 0)
                first?.text?.getChars(0, key.size, key, 0)
                val repeat = CharArray(second?.length() ?: 0)
                second?.text?.getChars(0, repeat.size, repeat, 0)
                val matches = second == null || (key.size >= 8 && key.contentEquals(repeat))
                repeat.fill('\u0000')
                if (required && (key.isEmpty() || !matches)) {
                    key.fill('\u0000')
                    notice(tr("Enter matching passwords (8+ characters for export)", "رمزها باید یکسان و برای بکاپ حداقل ۸ نویسه باشند", "Введите одинаковые пароли (от 8 символов для экспорта)", "Введіть однакові паролі (від 8 символів для експорту)"))
                } else { prompt.dismiss(); go(key) }
            }
        }
    }

    private fun pick(code: Int, filename: String = "chat-${System.currentTimeMillis()}.egchats") {
        val intent = Intent(if (code == IMPORT) Intent.ACTION_OPEN_DOCUMENT else Intent.ACTION_CREATE_DOCUMENT)
        intent.addCategory(Intent.CATEGORY_OPENABLE)
        intent.type = if (code == IMPORT) "*/*" else "application/octet-stream"
        if (code != IMPORT) intent.putExtra(Intent.EXTRA_TITLE, filename)
        try {
            check(intent.resolveActivity(app.packageManager) != null || android.os.Build.VERSION.SDK_INT >= 30)
            pending = code
            startActivityForResult(intent, code)
        } catch (e: Throwable) {
            pending = 0
            staged?.delete()
            staged = null
            throw e
        }
    }

    override fun onActivityResultFragment(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != pending || pending == 0) return
        pending = 0
        val file = if (requestCode == EXPORT) staged else attachment
        staged = null
        attachment = null
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null || uri.scheme != "content" || gone) {
            if (requestCode == EXPORT) file?.delete()
            return
        }
        if (requestCode == IMPORT) inspect(uri)
        else if (file != null) work(tr("Saving", "ذخیره", "Сохранение", "Збереження"), { progress ->
            try {
                synchronized(this) { active(); publishing = true }
                progress("…")
                file.inputStream().use { input ->
                    ChatBackupDocuments.openNew { app.contentResolver.openOutputStream(uri, it) }.use { out ->
                        check(input.copyTo(out, 65536) == file.length())
                    }
                }
            } finally { if (requestCode == EXPORT) file.delete() }
        }) { notice(tr("Saved", "ذخیره شد", "Сохранено", "Збережено")) }
    }

    private fun inspect(uri: Uri) {
        fun input() = checkNotNull(app.contentResolver.openInputStream(uri)).buffered()
        work(tr("Checking backup", "بررسی بکاپ", "Проверка копии", "Перевірка копії"), {
            active()
            input().use { ChatBackupFile.needsPassword(it, host.owner) }
        }) { encrypted ->
            password(encrypted, false) { key ->
                work(tr("Importing", "وارد کردن بکاپ", "Импорт", "Імпорт"), { progress ->
                    try {
                        active()
                        input().use { raw ->
                            raw.mark(64)
                            val cipher = ChatBackupCipher.prepare(key, raw)
                            try {
                                raw.reset()
                                library.restore(host.owner, cipher?.input(raw) ?: raw, ::active) { progress(it.toString()) }
                            } finally { cipher?.clear() }
                        }
                    } finally { key.fill('\u0000') }
                }) { notice(tr("Imported", "وارد شد", "Импортировано", "Імпортовано")); snapshots() }
            }
        }
    }

    private fun snapshots() {
        panel.removeAllViews()
        button(tr("Back", "بازگشت", "Назад", "Назад")) { home() }
        listSnapshots()
    }

    private fun listSnapshots() {
        runCatching {
            host.active()
            label(tr("Local archive", "آرشیو محلی", "Локальный архив", "Локальний архів"))
            val files = library.snapshots(host.owner)
            if (files.isNotEmpty()) button(tr("Delete all local copies", "حذف همهٔ نسخه‌های محلی", "Удалить все локальные копии", "Видалити всі локальні копії")) { confirmDelete(files, true) }
            for (file in files) {
                button(Date(file.lastModified()).toString() + " · " + file.name.take(8)) { page(file) }
            }
        }.onFailure { label(tr("Account unavailable", "حساب در دسترس نیست", "Аккаунт недоступен", "Обліковий запис недоступний")) }
    }

    private fun confirmDelete(files: List<File>, all: Boolean) {
        val message = if (all) tr("Delete all imported copies for this account?", "همهٔ نسخه‌های واردشدهٔ این حساب حذف شوند؟", "Удалить все импортированные копии этого аккаунта?", "Видалити всі імпортовані копії цього облікового запису?")
            else tr("Delete this imported copy?", "این نسخهٔ واردشده حذف شود؟", "Удалить эту импортированную копию?", "Видалити цю імпортовану копію?")
        val detail = if (all) files.size.toString() else files.single().name.take(8)
        dialog = AlertDialog.Builder(getParentActivity() ?: ctx)
            .setMessage("$message ($detail)\n" + tr("This cannot be undone. Original backup files are unaffected.", "این کار برگشت‌پذیر نیست. فایل‌های اصلی بکاپ باقی می‌مانند.", "Действие необратимо. Исходные файлы резервных копий сохранятся.", "Дію неможливо скасувати. Початкові файли резервних копій залишаться."))
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(tr("Delete", "حذف", "Удалить", "Видалити")) { _, _ ->
                safe {
                    work(tr("Deleting", "در حال حذف", "Удаление", "Видалення"), { progress ->
                        synchronized(this@BackupScreen) { active(); publishing = true }
                        progress(detail)
                        library.delete(host.owner, files, ::active)
                    }) { snapshots() }
                }
            }.show()
    }

    private fun page(folder: File, chat: Long? = null, query: String = "", offset: Int = 0) {
        work(tr("Loading", "بارگذاری", "Загрузка", "Завантаження"), {
            active()
            library.page(folder, chat, query, offset)
        }) { rows ->
            panel.removeAllViews()
            button(tr("Back", "بازگشت", "Назад", "Назад")) { if (chat == null) snapshots() else page(folder) }
            if (chat == null) button(tr("Delete this local copy", "حذف این نسخهٔ محلی", "Удалить эту локальную копию", "Видалити цю локальну копію")) { confirmDelete(listOf(folder), false) }
            val search = EditText(ctx).apply { setText(query); setSingleLine(true); panel.addView(this) }
            button(tr("Search", "جستجو", "Поиск", "Пошук")) { page(folder, chat, search.text.toString()) }
            if (offset > 0) button("‹") { page(folder, chat, query, offset - 50) }
            val kinds = tr("Current|Deleted|Revision", "فعلی|حذف‌شده|ویرایش", "Текущее|Удалённое|Редакция", "Поточне|Видалене|Редакція").split('|')
            for (row in rows.take(50)) {
                if (chat == null) button(row.title) { page(folder, row.id) }
                else {
                    val text = label("${kinds[row.kind]} · #${row.id} · ${row.title} · ${Date(row.stamp * 1000)}\n${row.body.take(2048)}")
                    text.setTextIsSelectable(true)
                    if (row.body.length > 2048) button("…") { if (text.tag == null) { text.append(row.body.drop(2048)); text.tag = true } }
                    row.file?.let { file ->
                        button("↓ " + row.name) {
                            attachment = file
                            pick(SAVE, row.name.replace(Regex("[^\\p{L}\\p{N}._ -]"), "_").take(100).ifBlank { "attachment" })
                        }
                    }
                }
            }
            if (rows.size > 50) button("›") { page(folder, chat, query, offset + 50) }
            panel.post { (fragmentView as? ScrollView)?.scrollTo(0, 0) }
        }
    }

    private companion object {
        const val IMPORT = 47321
        const val EXPORT = 47322
        const val SAVE = 47323
    }
}
