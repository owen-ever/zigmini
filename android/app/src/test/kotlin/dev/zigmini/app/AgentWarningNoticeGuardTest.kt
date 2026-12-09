package dev.zigmini.app

import dev.zigmini.core.UiLanguage
import dev.zigmini.core.noticeText
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** F4-B3: the notice row text, the shipped `noticeText` in `Chat.kt` or a code mutant of it. */
internal typealias NoticeText = (data: JsonObject, lang: UiLanguage) -> String

internal val shippedNoticeText: NoticeText = ::noticeText

private fun notice(text: String): JsonObject = Json.parseToJsonElement(text).jsonObject

/** Mutation guard 1: a skill_missing_sdk agent warning reads in plain words, in both languages, with the web's wording. */
internal fun guardSdkWarningInPlainWords(text: NoticeText) {
    val data = notice("""{"kind":"agent-warning","level":"warning","code":"skill_missing_sdk:ulw-loop","message":"M"}""")
    assertEquals("Notice: The ulw-loop skill can't run: it needs an engine toolkit that agents aren't given.", text(data, UiLanguage.EN))
    assertEquals("알림: ulw-loop 스킬은 실행할 수 없습니다. 에이전트에게 주지 않는 엔진 도구 모음이 필요합니다.", text(data, UiLanguage.KO))
}

/** Mutation guard 2: any other notice keeps its own message (another code, no agent-warning kind, no code, an empty name). */
internal fun guardOtherNoticesKeepTheirMessage(text: NoticeText) {
    assertEquals("Notice: M", text(notice("""{"kind":"agent-warning","code":"skill_changed:ulw-loop","message":"M"}"""), UiLanguage.EN))
    assertEquals("Notice: M", text(notice("""{"code":"skill_missing_sdk:ulw-loop","message":"M"}"""), UiLanguage.EN))
    assertEquals("Notice: M", text(notice("""{"kind":"agent-warning","message":"M"}"""), UiLanguage.EN))
    assertEquals("Notice: M", text(notice("""{"kind":"agent-warning","code":"skill_missing_sdk:","message":"M"}"""), UiLanguage.EN))
    assertEquals("알림: ", text(notice("""{"level":"info"}"""), UiLanguage.KO))
}

internal object NoticeTextMutator : CodeMutator("dev.zigmini.core.ChatKt", { it == "noticeText" }, emptyMap()) {
    fun textOf(bytes: ByteArray): NoticeText {
        val method = load(bytes).declaredMethods.single { it.name == "noticeText" }
        return { data, lang ->
            try {
                method.invoke(null, data, lang) as String
            } catch (e: InvocationTargetException) {
                throw e.targetException
            }
        }
    }
}

class AgentWarningNoticeGuardTest {
    @Test fun sdkWarningReadsInPlainWords() = guardSdkWarningInPlainWords(shippedNoticeText)

    @Test fun otherNoticesKeepTheirMessage() = guardOtherNoticesKeepTheirMessage(shippedNoticeText)
}
