package eg.backup

import java.lang.reflect.Proxy
import java.lang.reflect.Modifier
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import android.os.Handler
import android.os.Looper

internal const val TG = "org.telegram."
internal const val INU = "desu.inugram."
internal const val TL = "org.telegram.tgnet.TLRPC$"
internal val main = Handler(Looper.getMainLooper())
internal fun type(name: String) = Class.forName(name)
internal fun singleton(name: String) = type(INU + name).getField("INSTANCE").get(null)!!
internal fun Any.field(key: String): Any? = javaClass.getField(key).get(this)
internal fun Any.put(key: String, value: Any?) = javaClass.getField(key).set(this, value)

private val methods = ConcurrentHashMap<Class<*>, List<java.lang.reflect.Method>>()
private val boxes = mapOf(Int::class.java to Integer::class.java, Long::class.java to java.lang.Long::class.java,
    Boolean::class.java to java.lang.Boolean::class.java)

// Kotlin internal members have module suffixes. Match the signature as well as the base name.
internal fun Any.call(name: String, vararg args: Any?): Any? {
    val cls = if (this is Class<*>) this else javaClass
    val candidates = methods.getOrPut(cls) { (cls.declaredMethods.toList() + cls.methods).distinct() }
    val method = candidates.first {
        it.name.substringBefore('$') == name && it.parameterCount == args.size &&
            (this !is Class<*> || Modifier.isStatic(it.modifiers)) &&
            it.parameterTypes.withIndex().all { (i, p) -> args[i]?.let { a -> (boxes[p] ?: p).isInstance(a) } ?: !p.isPrimitive }
    }
    method.isAccessible = true
    return method.invoke(if (this is Class<*>) null else this, *args)
}

internal fun callback(name: String, block: (Array<out Any?>) -> Unit): Any {
    val iface = type(TG + name)
    return Proxy.newProxyInstance(iface.classLoader, arrayOf(iface)) { proxy, method, args ->
        when (method.name) {
            "equals" -> proxy === args?.first()
            "hashCode" -> System.identityHashCode(proxy)
            "toString" -> name
            else -> { block(args ?: emptyArray()); null }
        }
    }
}

internal class Host(val account: Int) {
    val hooks = singleton("InuHooks")
    val generation = hooks.call("slotGeneration", account) as Long
    fun service(name: String) = type(TG + name).call("getInstance", account)!!
    private val config = service("messenger.UserConfig")
    private val selected = type(TG + "messenger.UserConfig").getField("selectedAccount")
    val owner = config.call("getClientUserId") as Long
    fun active() {
        check(selected.getInt(null) == account && owner > 0 && config.call("getClientUserId") == owner &&
            hooks.call("isCurrentSlot", account, generation) == true &&
            hooks.call("isSlotReady", account) == true)
    }
}

internal fun await(latch: CountDownLatch, active: () -> Unit) {
    repeat(1200) {
        active()
        if (latch.await(250, TimeUnit.MILLISECONDS)) { active(); return }
    }
    error("Timed out")
}
