package dev.zigmini.core

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import dev.zigmini.core.strings.TurnStatsStrings
import java.util.Locale

/**
 * Improvement 183: one completed answer's statistics, as the gateway stores them in `message.stats` (`data.stats`).
 * Each value is null when it is unknown or invalid: [tokensPerSecond] and [modelDurationMs] (model processing time only,
 * without tool time) are positive, [cacheHitPercent] is between 0 and 100.
 */
data class TurnStats(val tokensPerSecond: Double?, val modelDurationMs: Double?, val cacheHitPercent: Double?)

/** A stored `message.stats` frame: [stats] belong to the completed answer [itemId] whose `message.final` has seq [messageSeq]. */
data class MessageStats(val itemId: String, val messageSeq: Long, val turnId: String, val stats: TurnStats)

/** The JSON string under [key]; a number or boolean is not one. */
private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

/** The finite JSON number under [key]; a quoted number is not one. */
private fun JsonObject.number(key: String): Double? {
    val value = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull ?: return null
    return if (value.isFinite()) value else null
}

/**
 * The statistics a `message.stats` frame carries, or null when this is not one, its target is malformed, or no statistic
 * is known (then no row is shown). Invalid single values are left out like unknown ones.
 */
fun Envelope.messageStats(): MessageStats? {
    if (type != "message.stats") return null
    val d = data as? JsonObject ?: return null
    val itemId = d.text("itemId")?.takeIf { it.isNotBlank() } ?: return null
    val messageSeq = (d["messageSeq"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull?.takeIf { it > 0 } ?: return null
    val turnId = d.text("turnId")?.takeIf { it.isNotBlank() } ?: return null
    val stats = d["stats"] as? JsonObject ?: return null
    val tokensPerSecond = stats.number("tokensPerSecond")?.takeIf { it > 0.0 }
    val modelDurationMs = stats.number("modelDurationMs")?.takeIf { it > 0.0 }
    val cacheHitPercent = stats.number("cacheHitPercent")?.takeIf { it >= 0.0 && it <= 100.0 }
    if (tokensPerSecond == null && modelDurationMs == null && cacheHitPercent == null) return null
    return MessageStats(itemId, messageSeq, turnId, TurnStats(tokensPerSecond, modelDurationMs, cacheHitPercent))
}

/**
 * Where [stats] go in [items]: the index of the completed answer row with the same item id and final seq, or -1. A row with
 * that id that is still streaming, is a precomment, or has another seq is not the target, and no other row takes its place.
 */
fun statsTargetIndex(items: List<ChatItem>, stats: MessageStats): Int {
    var i = items.size - 1
    while (i >= 0) {
        val item = items[i]
        if (item is ChatItem.Bot && item.key == stats.itemId) {
            return if (!item.streaming && !item.precomment && item.sourceSeq == stats.messageSeq) i else -1
        }
        i--
    }
    return -1
}

/** The early statistics a `message.final` with seq [finalSeq] takes over: only those that name that seq. */
fun statsForFinal(pending: MessageStats?, finalSeq: Long?): TurnStats? {
    if (pending == null || finalSeq == null) return null
    return if (pending.messageSeq == finalSeq) pending.stats else null
}

private fun oneDecimal(value: Double): String = String.format(Locale.ROOT, "%.1f", value)

/** The small line under a completed answer, for example `42.5 tok/s · model 3.2 s · cache hit 87.5%`; null when nothing is known. */
fun turnStatsLine(stats: TurnStats, lang: UiLanguage = UiLanguage.EN): String? {
    val parts = ArrayList<String>(3)
    stats.tokensPerSecond?.let { parts.add("${oneDecimal(it)} tok/s") }
    stats.modelDurationMs?.let { parts.add(I18n.t(TurnStatsStrings, "turnstats.model", lang, "seconds" to oneDecimal(it / 1000.0))) }
    stats.cacheHitPercent?.let { parts.add(I18n.t(TurnStatsStrings, "turnstats.cache", lang, "percent" to oneDecimal(it))) }
    return if (parts.isEmpty()) null else parts.joinToString(" · ")
}

/** What TalkBack reads for [turnStatsLine]; null when nothing is known. */
fun turnStatsDescription(stats: TurnStats, lang: UiLanguage = UiLanguage.EN): String? {
    val parts = ArrayList<String>(3)
    stats.tokensPerSecond?.let { parts.add(I18n.t(TurnStatsStrings, "turnstats.spoken.tps", lang, "value" to oneDecimal(it))) }
    stats.modelDurationMs?.let { parts.add(I18n.t(TurnStatsStrings, "turnstats.spoken.model", lang, "seconds" to oneDecimal(it / 1000.0))) }
    stats.cacheHitPercent?.let { parts.add(I18n.t(TurnStatsStrings, "turnstats.spoken.cache", lang, "percent" to oneDecimal(it))) }
    return if (parts.isEmpty()) null else I18n.t(TurnStatsStrings, "turnstats.spoken.prefix", lang, "parts" to parts.joinToString(", "))
}
