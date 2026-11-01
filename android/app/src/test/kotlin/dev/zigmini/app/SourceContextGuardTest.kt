package dev.zigmini.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.SourceContext
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ContextMessage
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.sourceContext
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.lang.reflect.InvocationTargetException

internal fun decisionWithPayload(payload: String) = DecisionInfo(id = "d1", revision = 1, payload = Json.parseToJsonElement(payload))

/** Mutation guard: only entries with a positive seq, a user/assistant role and text are quoted, in order; older payloads give none. */
internal fun guardSourceContext(parse: (DecisionInfo) -> List<ContextMessage>) {
    val refs = """{"sourceReferences":[
        {"seq":5,"role":"assistant","text":"실행할까요?"},
        {"seq":6,"role":"user","text":"확인함으로"},
        {"seq":0,"role":"user","text":"zero"},
        {"seq":-1,"role":"user","text":"negative"},
        {"seq":7,"role":"system","text":"role"},
        {"seq":8,"role":"user"},
        {"role":"user","text":"no seq"},
        "not an object"
    ]}"""
    assertEquals(
        listOf(ContextMessage(5, false, "실행할까요?"), ContextMessage(6, true, "확인함으로")),
        parse(decisionWithPayload(refs)),
    )
    assertEquals(listOf(ContextMessage(1, true, "")), parse(decisionWithPayload("""{"sourceReferences":[{"seq":1,"role":"user","text":""}]}""")))
    assertEquals(emptyList<ContextMessage>(), parse(decisionWithPayload("""{"title":"older"}""")))
    assertEquals(emptyList<ContextMessage>(), parse(decisionWithPayload("""{"sourceReferences":{"seq":1}}""")))
}

internal object SourceContextMutator : CodeMutator("dev.zigmini.core.DecisionsKt", { it == "sourceContext" }, emptyMap())

internal fun sourceContextOf(bytes: ByteArray): (DecisionInfo) -> List<ContextMessage> {
    val method = SourceContextMutator.load(bytes).declaredMethods.single { it.name == "sourceContext" }
    return { decision ->
        try {
            @Suppress("UNCHECKED_CAST")
            method.invoke(null, decision) as List<ContextMessage>
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class SourceContextGuardTest {
    @get:Rule val compose = createComposeRule()

    @Test fun onlyWellFormedChatMessagesAreQuoted() = guardSourceContext { it.sourceContext() }

    @Test fun theInboxShowsTheQuotedContextOnlyWhenOpened() {
        compose.setContent { ZigTheme { SourceContext(listOf(ContextMessage(5, false, "sudo pfctl 5개를 실행할까요?"), ContextMessage(6, true, "확인함으로 물어봐"))) } }
        compose.onNodeWithText("Conversation context (2) Show").assertIsDisplayed()
        compose.onNodeWithTag("decision-context-5").assertDoesNotExist()
        compose.onNodeWithTag("decision-context-toggle").performClick()
        compose.onNodeWithText("sudo pfctl 5개를 실행할까요?").assertIsDisplayed()
        compose.onNodeWithText("확인함으로 물어봐").assertIsDisplayed()
        compose.onNodeWithText("Conversation context (2) Collapse").assertIsDisplayed()
    }

    @Test fun noContextShowsNothing() {
        compose.setContent { ZigTheme { SourceContext(emptyList()) } }
        compose.onNodeWithTag("decision-context-toggle").assertDoesNotExist()
    }
}
