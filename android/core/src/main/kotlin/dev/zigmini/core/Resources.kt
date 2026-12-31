package dev.zigmini.core

import dev.zigmini.core.strings.StatusGatewaysStrings
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull

// What the computer of a gateway uses (`GET /api/resources`, gateway src/host-resources.ts), and how the gateway list says it (improvement 953).

/** Bytes in use out of all there are. */
data class Amount(val used: Long, val total: Long)

/** What the gateway could not read is null. [cpu] is the share of all cores in use, from 0 to 1; [engine] is part of [memory]. */
data class Resources(val cpu: Double?, val memory: Amount?, val disk: Amount?, val engine: Long?)

/** What the app knows of one gateway. A gateway that was not heard yet has none of these. */
sealed interface ResourceRead {
    data class Known(val resources: Resources) : ResourceRead

    /** The gateway is older than the route (404). */
    data object Old : ResourceRead

    /** The gateway did not answer. */
    data object Lost : ResourceRead
}

private fun JsonObject.part(key: String): JsonObject? = this[key] as? JsonObject
private fun JsonObject.bytes(key: String): Long? = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull?.takeIf { it >= 0 }

private fun amountOf(json: JsonObject?): Amount? {
    val used = json?.bytes("usedBytes") ?: return null
    val total = json.bytes("totalBytes")?.takeIf { it > 0 } ?: return null
    return Amount(used.coerceAtMost(total), total)
}

/** Protocol boundary: an answer that is no object is null, and a value in a form this app does not know counts as not read. */
fun resourcesOf(body: JsonElement?): Resources? {
    val json = body as? JsonObject ?: return null
    val cpu = (json.part("cpu")?.get("share") as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull?.takeIf { it.isFinite() }?.coerceIn(0.0, 1.0)
    return Resources(cpu, amountOf(json.part("memory")), amountOf(json.part("disk")), json.part("engine")?.bytes("usedBytes"))
}

/** One of the four values in the list: its [name] over its [value], and a bar as long as [share]. Without a value there is no share. */
data class ResourceMeter(val name: String, val value: String, val share: Float?)

private const val GB = 1_000_000_000L
private const val GIB = 1L shl 30
private const val STEP = 1_000L

/** At most one digit after the point, and none from a hundred on or where it is 0. */
private fun short(value: Double): String {
    val tenths = Math.round(value * 10)
    return if (tenths >= 1_000 || tenths % 10 == 0L) Math.round(value).toString() else "${tenths / 10}.${tenths % 10}"
}

/** A total is said as people know it, "16" also where Windows counts 15.8, so it has a digit after the point only below ten. */
private fun shortTotal(value: Double): String = if (value >= 9.95) Math.round(value).toString() else short(value)

/** [Amount.used] and [Amount.total] in the unit of the total. Memory counts in steps of 1024 and a disk in steps of 1000, as on their boxes. */
private fun inUnits(amount: Amount, unit: Long): Triple<String, String, String> {
    val terabytes = amount.total >= unit * STEP
    val size = (if (terabytes) unit * STEP else unit).toDouble()
    return Triple(short(amount.used / size), shortTotal(amount.total / size), if (terabytes) "TB" else "GB")
}

/** The four values and what a screen reader says instead of them, in the order of the list. The engine is measured against the memory of its computer. */
private fun <T : Any> resourceLines(resources: Resources, lang: UiLanguage, line: (name: String, value: String, share: Float?, said: String) -> T): List<T> {
    fun word(key: String, vararg args: Pair<String, String>) = I18n.t(StatusGatewaysStrings, "resource.$key", lang, *args)
    fun unknown(key: String) = word(key).let { name -> line(name, "-", null, word("unknown.said", "name" to name)) }
    fun amount(key: String, amount: Amount?, unit: Long): T {
        if (amount == null) return unknown(key)
        val (used, total, size) = inUnits(amount, unit)
        return line(word(key), "$used/$total$size", (amount.used.toDouble() / amount.total).toFloat(), word("$key.said", "used" to "$used$size", "total" to "$total$size"))
    }
    fun share(share: Double): T = Math.round(share * 100).toString().let { percent -> line(word("cpu"), "$percent%", share.toFloat(), word("cpu.said", "percent" to percent)) }
    return listOf(
        resources.cpu?.let(::share) ?: unknown("cpu"),
        amount("ram", resources.memory, GIB),
        amount("disk", resources.disk, GB),
        amount("engine", resources.engine?.let { used -> resources.memory?.let { Amount(used.coerceAtMost(it.total), it.total) } }, GIB),
    )
}

/** The four values as the list shows them. Without [resources], while the first answer is on its way, each has its name and nothing else. */
fun resourceMeters(resources: Resources?, lang: UiLanguage): List<ResourceMeter> =
    if (resources == null) resourceLines(Resources(null, null, null, null), lang) { name, _, _, _ -> ResourceMeter(name, "", null) }
    else resourceLines(resources, lang) { name, value, share, _ -> ResourceMeter(name, value, share) }

/** The words that stand in the place of the values: the gateway is old, or did not answer. */
fun resourceNote(read: ResourceRead?, lang: UiLanguage): String? = when (read) {
    ResourceRead.Old -> I18n.t(StatusGatewaysStrings, "resource.old", lang)
    ResourceRead.Lost -> I18n.t(StatusGatewaysStrings, "resource.lost", lang)
    is ResourceRead.Known, null -> null
}

/** What a screen reader says for the values: whole sentences, because it cannot say a bar. */
fun resourcesSaid(read: ResourceRead?, lang: UiLanguage): String = when (read) {
    is ResourceRead.Known -> resourceLines(read.resources, lang) { _, _, _, said -> said }.joinToString(", ")
    else -> resourceNote(read, lang) ?: I18n.t(StatusGatewaysStrings, "resource.reading", lang)
}
