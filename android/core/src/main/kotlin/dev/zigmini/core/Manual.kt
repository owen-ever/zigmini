package dev.zigmini.core

/** The user manual's language, as the `lang` query of `GET /api/manual`. */
enum class ManualLang(val query: String) { Ko("ko"), En("en") }

/** What `GET /api/manual` gave: the Markdown text, no manual on this gateway, or a failure line. */
sealed interface ManualResult {
    data class Loaded(val text: String) : ManualResult
    data object Missing : ManualResult
    data class Failed(val message: String) : ManualResult
}

/** The manual screen: [text] once loaded, [message] when it could not be shown, neither while it loads. */
data class ManualView(val lang: ManualLang, val text: String? = null, val message: String? = null)

const val MANUAL_MISSING_TEXT = "이 게이트웨이 버전에는 매뉴얼이 없습니다. 게이트웨이를 업데이트하면 볼 수 있습니다."

/**
 * [status] and body [text] of a `GET /api/manual` answer. A gateway from before the manual answers its unknown `/api/` path
 * with 404, the same as a gateway whose install has no manual file, so both are [ManualResult.Missing].
 */
fun manualResultOf(status: Int, text: String): ManualResult = when {
    status in 200..299 && text.isNotBlank() -> ManualResult.Loaded(manualBody(text))
    status in 200..299 || status == 404 -> ManualResult.Missing
    else -> ManualResult.Failed("매뉴얼을 불러오지 못했습니다 (HTTP $status)")
}

/** The manual without its first-line language links (`English | [한국어](manual.ko.md)`); the screen has its own switch. */
fun manualBody(text: String): String {
    val first = text.lineSequence().firstOrNull().orEmpty()
    if ("](manual.md)" !in first && "](manual.ko.md)" !in first) return text
    return text.substringAfter('\n', "").trimStart('\n', '\r')
}

fun otherManualLang(lang: ManualLang): ManualLang = if (lang == ManualLang.Ko) ManualLang.En else ManualLang.Ko
