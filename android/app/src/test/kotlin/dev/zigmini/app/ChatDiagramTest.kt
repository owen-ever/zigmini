package dev.zigmini.app

import android.content.ClipboardManager
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.round
import androidx.compose.ui.unit.width
import dev.zigmini.app.ui.AnswerMarkdown
import dev.zigmini.app.ui.AnswerDiagramText
import dev.zigmini.app.ui.CopyOnSelect
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.LocalUiLanguage
import dev.zigmini.app.ui.Zig
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.diagramDescription
import dev.zigmini.app.ui.diagramInvalidReason
import dev.zigmini.app.ui.parseChatDiagram
import dev.zigmini.core.ChatState
import dev.zigmini.core.ChatItem
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.strings.DiagramsStrings
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

private const val CACHE_READ = "v2 groups labels and both ways"

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ChatDiagramTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val linked = I18n.t(DiagramsStrings, "diagram.state.linked", UiLanguage.EN)
    private val unlinked = I18n.t(DiagramsStrings, "diagram.state.unlinked", UiLanguage.EN)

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

    private fun show(markdown: String, lang: UiLanguage = UiLanguage.EN) = rule.setContent {
        CompositionLocalProvider(LocalUiLanguage provides lang) {
            ZigTheme { Box(Modifier.fillMaxSize().background(Zig.bg)) { CopyOnSelect { AnswerMarkdown(markdown) } } }
        }
    }

    private fun nodes() = rule.onAllNodesWithTag("md-diagram-node")
    private fun edges() = rule.onAllNodesWithTag("md-diagram-edge")
    private fun SemanticsNodeInteraction.picked(): Boolean = fetchSemanticsNode().config[SemanticsProperties.Selected]
    private fun SemanticsNodeInteraction.state(): String? = fetchSemanticsNode().config.getOrNull(SemanticsProperties.StateDescription)
    private fun SemanticsNodeInteraction.described(): String? =
        fetchSemanticsNode().config.getOrNull(SemanticsProperties.ContentDescription)?.joinToString()
    private fun picks(all: SemanticsNodeInteractionCollection, count: Int) = (0 until count).map { all[it].picked() }
    private fun states(all: SemanticsNodeInteractionCollection, count: Int) = (0 until count).map { all[it].state() }
    private fun status(): String = rule.onNodeWithTag("md-diagram-status").described().orEmpty()

    /** Two taps on one text within the double-tap time are the word selection gesture of the message, not two taps. */
    private fun later() = rule.mainClock.advanceTimeBy(1_000)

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
        val invalid = valid.replace("\"version\":1", "\"version\":3")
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
        rule.onAllNodesWithTag("md-diagram-invalid").assertCountEquals(1)
        rule.onAllNodesWithTag("md-diagram-source-toggle")[1].performClick()
        rule.onNodeWithTag("md-diagram-source").assertTextEquals(invalid)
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

    @Test fun invalidFencesGetTheNoticeAndOrdinaryFencesAndTablesStayReadable() {
        val invalid = diagramFence("{}")
        rule.setContent { ZigTheme { CopyOnSelect { AnswerMarkdown("$invalid\n\n```kotlin\nval x = 1\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |") } } }
        rule.onNodeWithTag("md-diagram").assertDoesNotExist()
        rule.onNodeWithTag("md-diagram-invalid").assertIsDisplayed()
        rule.onNodeWithText("{}", substring = true).assertDoesNotExist()
        rule.onNodeWithTag("md-diagram-source-toggle").performClick()
        rule.onNodeWithTag("md-diagram-source").assertTextEquals(invalid)
        rule.onNodeWithText("val x = 1", substring = true).assertIsDisplayed()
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

    @Test @Config(qualifiers = "w800dp-h1280dp-xxhdpi")
    fun tappingANodeMarksItsRelationsAndTheSameTapClears() {
        show(diagramFence(sharedDiagramBody(CACHE_READ)))
        nodes().assertCountEquals(5)
        edges().assertCountEquals(4)
        assertEquals(List(5) { false }, picks(nodes(), 5))
        assertEquals(List<String?>(5) { null }, states(nodes(), 5))
        assertEquals("", status())
        nodes()[1].performClick()
        assertEquals(listOf(false, true, false, false, false), picks(nodes(), 5))
        assertEquals(listOf(linked, null, linked, linked, unlinked), states(nodes(), 5))
        assertEquals(List(4) { false }, picks(edges(), 4))
        assertEquals(listOf(linked, linked, linked, unlinked), states(edges(), 4))
        assertEquals("Selected: API (changed), group Gateway. Goes to: Cache, Database (miss). Comes from: Client (request).", status())
        nodes()[4].performClick()
        assertEquals(listOf(false, false, false, false, true), picks(nodes(), 5))
        assertEquals(listOf(unlinked, unlinked, unlinked, unlinked, null), states(nodes(), 5))
        assertEquals(List(4) { unlinked }, states(edges(), 4))
        assertEquals("Selected: Log.", status())
        later()
        nodes()[4].performClick()
        assertEquals(List(5) { false }, picks(nodes(), 5))
        assertEquals(List<String?>(5) { null }, states(nodes(), 5))
        assertEquals(List<String?>(4) { null }, states(edges(), 4))
        assertEquals("Selection cleared.", status())
    }

    @Test @Config(qualifiers = "w800dp-h1280dp-xxhdpi")
    fun tappingAnEdgeHandleOrItsLabelCellSelectsThatEdgeAndItsEnds() {
        show(diagramFence(sharedDiagramBody(CACHE_READ)))
        val viewport = rule.onNodeWithTag("md-diagram")
        val reach = viewport.fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange].maxValue()
        viewport.performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, reach) }
        edges()[3].performClick()
        assertEquals(listOf(false, false, false, true), picks(edges(), 4))
        assertEquals(listOf(unlinked, unlinked, unlinked, null), states(edges(), 4))
        assertEquals(List(5) { false }, picks(nodes(), 5))
        assertEquals(listOf(unlinked, unlinked, linked, linked, unlinked), states(nodes(), 5))
        assertEquals("Selected: Database → Cache (both ways). Ends: Database, Cache.", status())
        viewport.performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, -reach) }
        rule.onAllNodesWithTag("md-diagram-edge-label")[0].performClick()
        assertEquals(listOf(true, false, false, false), picks(edges(), 4))
        assertEquals(listOf(linked, linked, unlinked, unlinked, unlinked), states(nodes(), 5))
        assertEquals("Selected: Client → API (request). Ends: Client, API.", status())
        later()
        rule.onAllNodesWithTag("md-diagram-edge-label")[0].performClick()
        assertEquals(List(4) { false }, picks(edges(), 4))
        assertEquals("Selection cleared.", status())
    }

    @Test fun aTapWithinTwelveDpOfALineSelectsTheEdgeAndEmptySpaceClears() {
        show(diagramFence())
        val viewport = rule.onNodeWithTag("md-diagram")
        val frame = viewport.getBoundsInRoot()
        val upper = rule.onNodeWithText("Node 0").getBoundsInRoot()
        val lower = rule.onNodeWithText("Node 1").getBoundsInRoot()
        val x = (upper.left + upper.right) / 2 - frame.left
        val y = (upper.bottom + lower.top) / 2 - frame.top
        fun tap(aside: Dp) = viewport.performTouchInput { click(Offset((x + aside).toPx(), y.toPx())) }
        tap(11.dp)
        assertEquals(listOf(true), picks(edges(), 1))
        assertEquals(listOf(linked, linked), states(nodes(), 2))
        assertEquals("Selected: Node 0 → Node 1. Ends: Node 0, Node 1.", status())
        tap(13.dp)
        assertEquals(listOf(false), picks(edges(), 1))
        assertEquals("Selection cleared.", status())
        tap((-11).dp)
        assertEquals(listOf(true), picks(edges(), 1))
        tap(0.dp)
        assertEquals(listOf(false), picks(edges(), 1))
    }

    @OptIn(ExperimentalComposeUiApi::class, ExperimentalTestApi::class)
    @Test fun enterAndSpaceToggleAFocusedNodeOrEdgeAndEscapeClears() {
        lateinit var inputs: InputModeManager
        rule.setContent {
            inputs = LocalInputModeManager.current
            ZigTheme { CopyOnSelect { AnswerMarkdown(diagramFence()) } }
        }
        rule.runOnIdle { assertTrue(inputs.requestInputMode(InputMode.Keyboard)) }
        nodes()[0].performSemanticsAction(SemanticsActions.RequestFocus)
        nodes()[0].assertIsFocused()
        nodes()[0].performKeyInput { pressKey(Key.Enter) }
        assertEquals(listOf(true, false), picks(nodes(), 2))
        nodes()[0].performKeyInput { pressKey(Key.Spacebar) }
        assertEquals(listOf(false, false), picks(nodes(), 2))
        edges()[0].performSemanticsAction(SemanticsActions.RequestFocus)
        edges()[0].assertIsFocused()
        edges()[0].performKeyInput { pressKey(Key.Spacebar) }
        assertEquals(listOf(true), picks(edges(), 1))
        edges()[0].performKeyInput { pressKey(Key.Escape) }
        assertEquals(listOf(false), picks(edges(), 1))
        assertEquals("Selection cleared.", status())
    }

    @Test fun highlightingMovesNothingAndKeepsBothScrollPositions() {
        val wideThenDeep = (1..5).joinToString(",") { """{"from":"n0","to":"n$it"}""" } + "," +
            (5..14).joinToString(",") { """{"from":"n$it","to":"n${it + 1}"}""" }
        show(diagramFence(diagramJson(16, wideThenDeep)))
        val viewport = rule.onNodeWithTag("md-diagram")
        rule.onNodeWithTag("md-diagram-right").performClick()
        viewport.performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, 200f) }
        fun scroll() = viewport.fetchSemanticsNode().config.let {
            it[SemanticsProperties.HorizontalScrollAxisRange].value() to it[SemanticsProperties.VerticalScrollAxisRange].value()
        }
        fun placed(): List<Pair<Offset, IntSize>> =
            (nodes().fetchSemanticsNodes() + edges().fetchSemanticsNodes() + rule.onNodeWithTag("md-diagram-grid").fetchSemanticsNode())
                .map { it.positionInRoot to it.size }
        val scrolled = scroll()
        val before = placed()
        assertTrue("both axes are scrolled: $scrolled", scrolled.first > 0f && scrolled.second > 0f)
        assertEquals(16 + 15 + 1, before.size)
        nodes()[5].performSemanticsAction(SemanticsActions.OnClick)
        assertTrue(nodes()[5].picked())
        assertEquals(before, placed())
        assertEquals(scrolled, scroll())
        edges()[3].performSemanticsAction(SemanticsActions.OnClick)
        assertTrue(edges()[3].picked())
        assertEquals(before, placed())
        assertEquals(scrolled, scroll())
        edges()[3].performSemanticsAction(SemanticsActions.OnClick)
        assertFalse(edges()[3].picked())
        assertEquals(before, placed())
        assertEquals(scrolled, scroll())
    }

    @Test fun versionOneLevelsStayCentredWithTheSameGapsAndGutter() {
        val edges = """{"from":"n0","to":"n1"},{"from":"n0","to":"n2"},{"from":"n1","to":"n3"},{"from":"n0","to":"n3"}"""
        show(diagramFence(diagramJson(4, edges).replace("Node 2", "A much longer label")))
        val grid = rule.onNodeWithTag("md-diagram-grid").fetchSemanticsNode()
        val boxes = nodes().fetchSemanticsNodes().map { IntRect((it.positionInRoot - grid.positionInRoot).round(), it.size) }
        val gap = with(rule.density) { 24.dp.roundToPx() }
        val levelGap = with(rule.density) { 48.dp.roundToPx() }
        val w = boxes.map { it.width }
        val h = boxes.map { it.height }
        assertTrue("the long label makes the middle level the widest", w[2] > w[1])
        // The drawing before this work: every level centred on the widest one, 48dp between levels, a 48dp gutter for the skipped level.
        val middle = w[1] + gap + w[2]
        val second = h[0] + levelGap
        val third = second + maxOf(h[1], h[2]) + levelGap
        assertEquals(
            listOf(IntOffset((middle - w[0]) / 2, 0), IntOffset(0, second), IntOffset(w[1] + gap, second), IntOffset((middle - w[3]) / 2, third)),
            boxes.map { it.topLeft },
        )
        assertEquals(IntSize(middle + levelGap, third + h[3]), grid.size)
    }

    @Test @Config(qualifiers = "w800dp-h1280dp-xxhdpi")
    fun versionTwoPlacesLanesLabelRowsAndGroupNamesAndNamesEveryItem() {
        val body = sharedDiagramBody(CACHE_READ)
        show(diagramFence(body))
        val grid = rule.onNodeWithTag("md-diagram-grid").fetchSemanticsNode()
        fun box(node: SemanticsNode) = IntRect((node.positionInRoot - grid.positionInRoot).round(), node.size)
        val (client, api, cache, db, log) = nodes().fetchSemanticsNodes().map(::box)
        val (request, miss) = rule.onAllNodesWithTag("md-diagram-edge-label").fetchSemanticsNodes().map(::box)
        val groups = rule.onAllNodesWithTag("md-diagram-group").fetchSemanticsNodes()
        assertEquals(listOf("Client", "Gateway", "Storage"), groups.map { it.config[SemanticsProperties.Text].single().text })
        assertTrue(client.bottom < request.top && request.bottom < api.top && api.bottom < miss.top && miss.bottom < db.top && db.bottom < cache.top)
        assertEquals(client.top, log.top)
        assertTrue(client.right < api.left && api.right < db.left && db.right < log.left)
        assertTrue(cache.left < api.right && cache.right > api.left)
        assertTrue(request.left < client.right && request.right > client.left)
        assertTrue(miss.left < api.right && miss.right > api.left)
        val strip = with(rule.density) { 32.dp.roundToPx() }
        val gateway = box(groups[1])
        assertTrue("the group name sits in the strip above its first member row", gateway.top >= api.top - strip && gateway.bottom <= api.top)
        assertEquals("API (changed), group Gateway", nodes()[1].described())
        assertNull(nodes()[4].described())
        assertEquals(
            listOf("Client → API (request)", "API → Cache", "API → Database (miss)", "Database → Cache (both ways)"),
            (0..3).map { edges()[it].described() },
        )
        assertEquals(diagramDescription(parseChatDiagram(body)!!, UiLanguage.EN), rule.onNodeWithTag("md-diagram").described())
    }

    @Test @Config(shadows = [ChatCopyTest.NoMagnifierPopup::class])
    fun aLongPressStillSelectsAndCopiesNodeTextWithoutTogglingTheHighlight() {
        show(diagramFence())
        rule.onNodeWithText("Node 0").performTouchInput { longClick(Offset(8.dp.toPx() + 4f, height / 2f)) }
        rule.waitForIdle()
        assertEquals("Node", rule.activity.getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.text?.toString())
        assertEquals(listOf(false, false), picks(nodes(), 2))
        assertEquals("", status())
    }

    @Test fun theSelectionSurvivesTextThatStreamsInAfterTheDiagram() {
        val fence = diagramFence()
        var text by mutableStateOf(fence)
        rule.setContent { ZigTheme { CopyOnSelect { AnswerMarkdown(text, streaming = true) } } }
        nodes()[0].performClick()
        assertEquals(listOf(true, false), picks(nodes(), 2))
        rule.runOnIdle { text = "$fence\n\nMore text arrives." }
        rule.onNodeWithText("More text arrives.", substring = true).assertIsDisplayed()
        assertEquals(listOf(true, false), picks(nodes(), 2))
    }

    @Test fun aCompleteRefusedFenceShowsWhyAndKeepsItsExactSource() {
        val fence = diagramFence(diagramJson(edges = """{"from":"n0","to":"n1","label":"yes"}"""))
        show("Before\n\n$fence\n\nAfter")
        rule.onNodeWithTag("md-diagram").assertDoesNotExist()
        rule.onNodeWithTag("md-diagram-invalid-title").assertTextEquals(I18n.t(DiagramsStrings, "diagram.invalid.title", UiLanguage.EN))
        rule.onNodeWithTag("md-diagram-invalid-reason").assertTextEquals(diagramInvalidReason("key", "edges[0].label", null, null, UiLanguage.EN))
        rule.onNodeWithText("edges[0].label", substring = true).assertIsDisplayed()
        rule.onNodeWithTag("md-diagram-source").assertDoesNotExist()
        rule.onNodeWithText("Before").assertIsDisplayed()
        rule.onNodeWithText("After").assertIsDisplayed()
        capture("android-diagram-invalid-notice")
        rule.onNodeWithTag("md-diagram-source-toggle").performClick()
        rule.onNodeWithTag("md-diagram-source").assertTextEquals(fence)
        capture("android-diagram-invalid-source")
    }

    @Test fun theNoticeFollowsTheLanguageAndFillsTheBounds() {
        show(diagramFence(diagramV2("")), UiLanguage.KO)
        val title = I18n.t(DiagramsStrings, "diagram.invalid.title", UiLanguage.KO)
        val reason = diagramInvalidReason("count", "nodes", 1, 16, UiLanguage.KO)
        assertNotEquals(I18n.t(DiagramsStrings, "diagram.invalid.title", UiLanguage.EN), title)
        assertNotEquals(diagramInvalidReason("count", "nodes", 1, 16, UiLanguage.EN), reason)
        rule.onNodeWithTag("md-diagram-invalid-title").assertTextEquals(title)
        rule.onNodeWithTag("md-diagram-invalid-reason").assertTextEquals(reason)
    }

    @Test fun anUnfinishedFenceStaysTextUntilItsClosingLineArrives() {
        val fence = diagramFence(diagramV2(""))
        var source by mutableStateOf(fence.removeSuffix("\n```"))
        rule.setContent { ZigTheme { CopyOnSelect { AnswerMarkdown(source, streaming = true) } } }
        rule.onNodeWithTag("md-diagram-invalid").assertDoesNotExist()
        rule.onNodeWithText("\"nodes\":[]", substring = true).assertIsDisplayed()
        rule.runOnIdle { source = fence }
        rule.onNodeWithTag("md-diagram-invalid").assertIsDisplayed()
        rule.onNodeWithTag("md-diagram-invalid-reason").assertTextEquals(diagramInvalidReason("count", "nodes", 1, 16, UiLanguage.EN))
    }

    @Test fun versionTwoCapturesBeforeAndAfterSelectingANodeAndAnEdge() {
        show(diagramFence(RETRY_DIAGRAM))
        rule.onNodeWithTag("md-diagram").assertIsDisplayed()
        capture("android-diagram-v2-idle")
        nodes()[1].performClick()
        assertEquals(listOf(linked, null, linked, unlinked), states(nodes(), 4))
        assertEquals(listOf(linked, linked, linked, unlinked), states(edges(), 4))
        capture("android-diagram-v2-node-selected")
        rule.onAllNodesWithTag("md-diagram-edge-label")[1].performClick()
        assertEquals(listOf(false, false, true, false), picks(edges(), 4))
        assertEquals(listOf(linked, linked, unlinked, unlinked), states(nodes(), 4))
        capture("android-diagram-v2-edge-selected")
        val viewport = rule.onNodeWithTag("md-diagram")
        viewport.performSemanticsAction(SemanticsActions.ScrollBy) {
            it(0f, viewport.fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange].maxValue())
        }
        capture("android-diagram-v2-edge-selected-lower")
    }

    @Test fun versionTwoGroupsCaptureAtPhoneWidth() {
        show(diagramFence(sharedDiagramBody(CACHE_READ)))
        rule.onNodeWithTag("md-diagram").assertIsDisplayed()
        rule.onAllNodesWithTag("md-diagram-group").assertCountEquals(3)
        capture("android-diagram-v2-groups-idle")
        nodes()[1].performClick()
        assertTrue(nodes()[1].picked())
        capture("android-diagram-v2-groups-node-selected")
    }

    @Test fun versionTwoInTheChatStaysClearOfTheFloatingNavigationAndTakesSelection() {
        val fence = diagramFence(RETRY_DIAGRAM)
        val envelope = parseEnvelope("""{"v":1,"id":"diagram-v2","seq":9,"ts":"2026-12-18T00:00:00.000Z","conv":"main","type":"message.final","data":{"itemId":"diagram-v2-answer","text":${JsonPrimitive(fence)}}}""")!!
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready").withHistory(listOf(envelope)))
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        rule.onNodeWithTag("md-diagram").assertIsDisplayed()
        assertTrue(rule.onNodeWithTag("md-diagram").getBoundsInRoot().right <= rule.onNodeWithTag("nav-down").getBoundsInRoot().left)
        capture("android-diagram-v2-chat-idle")
        nodes()[1].performClick()
        assertEquals(listOf(false, true, false, false), picks(nodes(), 4))
        capture("android-diagram-v2-chat-node-selected")
    }
}
