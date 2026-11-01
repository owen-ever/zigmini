package dev.zigmini.app

import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/** The failed-request notice rules: the shipped functions in `ErrorNotice.kt` or a code mutant of them. */
internal class NoticeRule(
    val httpText: (String?, Int, String) -> String,
    val repeatCount: (String?, Int, String) -> Int,
    val clears: (String?, String?) -> Boolean,
)

internal val shippedNotice = NoticeRule({ action, status, error -> noticeHttpText(action, status, error, UiLanguage.KO) }, ::noticeRepeatCount, ::noticeClearsOnRecovery)

/** Mutation guard 1: a non-JSON 5xx reads as a proxy error, a JSON error keeps the gateway's code, and the action leads. */
internal fun guardNoticeText(rule: NoticeRule) {
    assertEquals("중간 프록시 오류 502 (게이트웨이 응답 아님)", rule.httpText(null, 502, "http_502"))
    assertEquals("중간 프록시 오류 500 (게이트웨이 응답 아님)", rule.httpText(null, 500, "http_500"))
    assertEquals("게이트웨이 오류 499: http_499", rule.httpText(null, 499, "http_499"))
    assertEquals("게이트웨이 오류 502: summary_timeout", rule.httpText(null, 502, "summary_timeout"))
    assertEquals("게이트웨이 오류 502: http_503", rule.httpText(null, 502, "http_503"))
    assertEquals("음성 답변 요약 실패 · 게이트웨이 오류 502: summary_timeout", rule.httpText("음성 답변 요약", 502, "summary_timeout"))
    assertEquals("음성 답변 합성 실패 · 중간 프록시 오류 502 (게이트웨이 응답 아님)", rule.httpText("음성 답변 합성", 502, "http_502"))
}

/** Mutation guard 2: the same error counts up from the shown count; a different or no shown error starts at 1. */
internal fun guardNoticeRepeat(rule: NoticeRule) {
    assertEquals(1, rule.repeatCount(null, 0, "a"))
    assertEquals(2, rule.repeatCount("a", 1, "a"))
    assertEquals(5, rule.repeatCount("a", 4, "a"))
    assertEquals(1, rule.repeatCount("b", 4, "a"))
}

/** Mutation guard 3: recovery clears only the still-shown error notice, never a notice set since or nothing. */
internal fun guardNoticeClears(rule: NoticeRule) {
    assertTrue(rule.clears("a", "a"))
    assertFalse("another path's notice stays", rule.clears("pairing", "a"))
    assertFalse("a notice without a stored error stays", rule.clears("pairing", null))
    assertFalse("nothing shown", rule.clears(null, null))
    assertFalse("nothing shown, stale error", rule.clears(null, "a"))
}

/** The in-house bytecode mutator ([CodeMutator]) on the notice rules in `ErrorNoticeKt`. */
internal object ErrorNoticeMutator : CodeMutator("dev.zigmini.app.ErrorNoticeKt", { it.startsWith("notice") && !it.endsWith("\$default") }, emptyMap()) {
    fun ruleOf(bytes: ByteArray): NoticeRule {
        val methods = load(bytes).declaredMethods
        fun m(name: String) = methods.single { it.name == name }
        val text = m("noticeHttpText")
        val repeat = m("noticeRepeatCount")
        val clears = m("noticeClearsOnRecovery")
        return NoticeRule(
            { a, s, e -> call(text, a, s, e, UiLanguage.KO) as String },
            { e, c, t -> call(repeat, e, c, t) as Int },
            { n, e -> call(clears, n, e) as Boolean },
        )
    }

    private fun call(method: Method, vararg args: Any?): Any = try {
        method.invoke(null, *args)
    } catch (e: InvocationTargetException) {
        throw e.targetException
    }
}

class ErrorNoticeGuardTest {
    @Test fun noticeTextSeparatesProxyGatewayAndAction() = guardNoticeText(shippedNotice)

    @Test fun repeatCountCountsOnlyTheSameShownError() = guardNoticeRepeat(shippedNotice)

    @Test fun recoveryClearsOnlyTheShownErrorNotice() = guardNoticeClears(shippedNotice)
}
