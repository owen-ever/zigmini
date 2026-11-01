package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import dev.zigmini.app.ui.AnswerMarkdown
import dev.zigmini.app.ui.AnswerDiagramText
import dev.zigmini.app.ui.CopyOnSelect
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.core.ChatState
import dev.zigmini.core.ChatItem
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ChatDiagramTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun capture(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use {
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)
        }
        bitmap.recycle()
    }

    @Test fun historyUsesTheChatRendererAndReferenceRetainsTheOriginalMessage() {
        val fence = diagramFence(diagramJson(3, """{"from":"n0","to":"n1"},{"from":"n1","to":"n2"},{"from":"n0","to":"n2"}"""))
        val envelope = parseEnvelope("""{"v":1,"id":"diagram-history","seq":7,"ts":"2026-10-23T00:00:00.000Z","conv":"main","type":"message.final","data":{"itemId":"diagram-answer","text":${JsonPrimitive(fence)}}}""")!!
        val chat = ChatState(omo = "ready").withHistory(listOf(envelope))
        val references = mutableListOf<Long>()
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat)
        rule.setContent { ZigTheme { ZigApp(state, AppActions(addReference = { references += it })) } }
        rule.onNodeWithTag("md-diagram").assertIsDisplayed()
        assertTrue(rule.onNodeWithTag("md-diagram").getBoundsInRoot().right <=
            rule.onNodeWithTag("nav-down").getBoundsInRoot().left)
        assertTrue(rule.onNodeWithTag("md-diagram-source-toggle").getBoundsInRoot().right <=
            rule.onNodeWithTag("nav-down").getBoundsInRoot().left)
        capture("android-diagram-skipped-depth")
        rule.onNodeWithTag("md-diagram-source-toggle").performClick()
        rule.onNodeWithTag("md-diagram-source").assertTextEquals(fence)
        val reference = rule.onNodeWithTag("reference-action-7")
            .fetchSemanticsNode().config[SemanticsActions.CustomActions].single { it.label == "Reference" }
        rule.runOnIdle { assertTrue(reference.action()) }
        assertEquals(listOf(7L), references)
        assertEquals(fence, (chat.items.single() as ChatItem.Bot).text)
        capture("android-diagram-history-source")
    }

    @Test fun diagramLabelsNeverReachTheImageLoaderEvenWhenInvalidOrUnfinished() {
        val label = "![x](https://example.invalid/a.png)"
        val valid = diagramFence(diagramJson().replace("Node 0", label))
        val invalid = valid.replace("\"version\":1", "\"version\":2")
        val partial = valid.removeSuffix("\n```")
        val requests = mutableListOf<String>()
        val loader = ImageLoader { url -> requests += url; null }
        rule.setContent {
            CompositionLocalProvider(LocalImageLoader provides loader) {
                ZigTheme { CopyOnSelect { AnswerDiagramText("$valid\n$invalid\n$partial", "https://example.invalid", false) } }
            }
        }
        rule.onNodeWithText(label).assertIsDisplayed()
        rule.onAllNodesWithTag("md-diagram").assertCountEquals(1)
        rule.runOnIdle { assertTrue(requests.isEmpty()) }
    }

    @Test fun completedStreamingDiagramUsesNativeLabelsAndSelectableExactSource() {
        val fence = diagramFence()
        var source by mutableStateOf(fence.removeSuffix("\n```"))
        var streaming by mutableStateOf(true)
        rule.setContent { ZigTheme { CopyOnSelect { AnswerMarkdown(source, streaming) } } }
        rule.onNodeWithTag("md-diagram").assertDoesNotExist()
        rule.runOnIdle { source = fence }
        rule.onNodeWithTag("md-diagram").assertIsDisplayed()
        rule.onNodeWithText("Node 0").assertIsDisplayed()
        rule.onNodeWithText(" ▍").assertExists()
        rule.onNodeWithTag("md-diagram-source").assertDoesNotExist()
        rule.onNodeWithTag("md-diagram-source-toggle").performClick()
        val nativeSource = rule.onNodeWithTag("md-diagram-source")
        nativeSource.assertTextEquals(fence)
        assertTrue(nativeSource.fetchSemanticsNode().config.contains(SemanticsActions.GetTextLayoutResult))
        rule.runOnIdle { streaming = false }
        rule.onNodeWithText(" ▍").assertDoesNotExist()
        nativeSource.assertTextEquals(fence)
    }

    @Test fun enlargedLabelsStayInsideViewportAndNavigationDoesNotOverlayGraphics() {
        rule.setContent {
            val density = LocalDensity.current.density
            CompositionLocalProvider(LocalDensity provides Density(density, 1.5f)) {
                ZigTheme { Column(Modifier.width(240.dp)) { CopyOnSelect {
                    AnswerMarkdown(diagramFence(diagramJson(4, "").replace("Node 0", "Long diagram label ".repeat(2))))
                } } }
            }
        }
        val viewport = rule.onNodeWithTag("md-diagram")
        val range = viewport.fetchSemanticsNode().config[SemanticsProperties.HorizontalScrollAxisRange]
        assertTrue(range.maxValue() > 0)
        assertTrue(viewport.getBoundsInRoot().width <= 240.dp)
        val layouts = mutableListOf<androidx.compose.ui.text.TextLayoutResult>()
        rule.onNodeWithText("Long diagram label ".repeat(2))
            .performSemanticsAction(SemanticsActions.GetTextLayoutResult) { assertTrue(it(layouts)) }
        assertTrue(layouts.single().lineCount > 1)
        assertTrue(layouts.single().size.width <= with(rule.density) {
            (viewport.getBoundsInRoot().width - 24.dp).toPx()
        })
        val before = range.value()
        rule.onNodeWithTag("md-diagram-right").performClick()
        rule.runOnIdle { assertTrue(range.value() > before) }
        assertTrue(rule.onNodeWithTag("md-diagram-left").getBoundsInRoot().top >= viewport.getBoundsInRoot().bottom)
        rule.onNodeWithTag("md-diagram-left").performClick()
        rule.runOnIdle { assertEquals(0f, range.value(), 0f) }
        rule.onAllNodesWithTag("md-diagram-node").assertCountEquals(4)
        capture("android-diagram-font-scale-150")
    }

    @Test fun invalidAndOrdinaryFencesRemainReadableWithTables() {
        val invalid = diagramFence("{}")
        rule.setContent { ZigTheme { CopyOnSelect { AnswerMarkdown("$invalid\n\n| a | b |\n| - | - |\n| 1 | 2 |") } } }
        rule.onNodeWithTag("md-diagram").assertDoesNotExist()
        rule.onNodeWithText("{}", substring = true).assertIsDisplayed()
        rule.onNodeWithTag("md-table").assertIsDisplayed()
    }

    @Test fun deepGraphAndSourceHaveBoundedIndependentVerticalViewports() {
        val edges = (0..14).joinToString(",") { """{"from":"n$it","to":"n${it + 1}"}""" }
        rule.setContent { ZigTheme { CopyOnSelect { AnswerMarkdown(diagramFence(diagramJson(16, edges))) } } }
        val viewport = rule.onNodeWithTag("md-diagram")
        assertTrue(viewport.getBoundsInRoot().height <= 360.dp)
        val range = viewport.fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange]
        assertTrue(range.maxValue() > 0)
        viewport.performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, range.maxValue()) }
        rule.onNodeWithText("Node 15").assertIsDisplayed()
        rule.onNodeWithTag("md-diagram-source-toggle").performClick()
        assertTrue(rule.onNodeWithTag("md-diagram-source").fetchSemanticsNode().config.contains(SemanticsActions.GetTextLayoutResult))
    }
}
