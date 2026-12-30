package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.toSize
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.HUB_R
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.orbitRadius
import dev.zigmini.core.ChildWorkModel
import dev.zigmini.core.HeavyUse
import dev.zigmini.core.HeavyWorkStatus
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkModel
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant
import kotlin.math.hypot

/** One screen of the work page: its cards, the language, the size of the letters and whether the gateway has work chat. */
internal data class TextScene(val name: String, val cards: List<WorkStatusItem?>, val lang: UiLanguage = UiLanguage.EN, val fontScale: Float = 1f, val talks: Boolean = false)

private val at: String = Instant.now().minusSeconds(12 * 60 + 10).toString()

private fun work(id: String, title: String, state: WorkItemState, waitingFor: String? = null, stopped: Boolean = false) =
    WorkStatusItem(WorkItemKind.Work, id, "main", title, state, at, waitingFor = waitingFor, stopped = stopped, model = WorkModel("fixture", "claude-opus-5-5", "high", at))

private fun WorkStatusItem.loaded() = copy(
    childModels = listOf(ChildWorkModel("fixture", "claude-sonnet-5-5", 12)),
    heavy = HeavyWorkStatus(listOf(HeavyUse("mutation", null, null), HeavyUse("test", null, null)), emptyList()),
)

/** The reason a gateway gives such a work, with a long name in it. */
private const val TAKEN_OVER = "남은 일을 다른 작업이 맡았습니다: 지난해 여행 사진을 날짜와 장소별로 나누고 앨범마다 이름 붙이기"

/** Every state once, and the cards that say everything at the same time: long names with and without a space, in both languages. */
internal val TEXT_BOARDS: Map<String, List<WorkStatusItem?>> = mapOf(
    "states-1" to listOf(
        work("a", "Sort photos", WorkItemState.Running), work("b", "Weekly report", WorkItemState.Waiting, waitingFor = "children"),
        work("c", "Translate notes", WorkItemState.Waiting), work("d", "Meeting minutes", WorkItemState.WaitingInput),
        work("e", "Household budget", WorkItemState.Completed), work("f", "Reading list", WorkItemState.Broken),
    ),
    "states-2" to listOf(
        work("a", "Sort photos", WorkItemState.Failed), work("b", "Weekly report", WorkItemState.Cancelled),
        work("c", "Translate notes", WorkItemState.Unresponsive), work("d", "Meeting minutes", WorkItemState.Unresponsive, stopped = true),
        work("e", "Household budget", WorkItemState.Unknown), null,
    ),
    // Bug 931: another work took over the rest. Its words are the longest of a state, beside a short name and beside all that a card can say.
    "waits-on-work" to listOf(
        work("a", "Packing list", WorkItemState.Waiting, waitingFor = "work"),
        work("b", "Sort last year's holiday photos by date and place and give every album a name", WorkItemState.Waiting, waitingFor = "work").loaded().copy(note = TAKEN_OVER),
        work("c", "지난해 여행 사진을 날짜와 장소별로 나누고 앨범마다 이름 붙이기", WorkItemState.Waiting, waitingFor = "work").loaded().copy(note = TAKEN_OVER),
        null, null, null,
    ),
    "full" to listOf(
        work("a", "Sort last year's holiday photos by date and place and give every album a name", WorkItemState.Waiting, waitingFor = "children").loaded(),
        work("b", "android/app/src/main/kotlin/dev/zigmini/app/ui/WorkStatus.kt", WorkItemState.WaitingInput).loaded(),
        work("c", "지난해 여행 사진을 날짜와 장소별로 나누고 앨범마다 이름 붙이기", WorkItemState.Unresponsive).loaded(),
        work("d", "Sort last year's holiday photos by date and place", WorkItemState.Completed).loaded(),
        work("e", "Reading list", WorkItemState.Running).loaded(), null,
    ),
)

/** The work page of the app as [scene] shows it. */
@Composable
internal fun TextScenePage(scene: TextScene) {
    val density = LocalDensity.current
    CompositionLocalProvider(LocalDensity provides Density(density.density, scene.fontScale)) {
        val main = work("main", "main", WorkItemState.Running).copy(kind = WorkItemKind.Session, heavy = HeavyWorkStatus(emptyList(), listOf(HeavyUse("mutation", null, null))))
        val state = UiState(
            screen = Screen.Chat, page = AppPage.Work, uiLanguage = scene.lang, workTalks = scene.talks,
            workStatus = WorkStatus(1, listOf(main) + scene.cards.filterNotNull(), scene.cards, queued = 12),
        )
        ZigTheme { ZigApp(state, AppActions()) }
    }
}

/**
 * The text of the work status drawing fits its places, whatever it says: measured on the lines as they are laid out, never by their
 * words. On a phone, a folded and an unfolded Galaxy Z Fold8, with letters of the normal size and half as big again.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class WorkStatusTextTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    /** A laid out text: where each of its lines is drawn, in the pixels of the window. */
    private class Words(val node: SemanticsNode, val layout: TextLayoutResult) {
        val text = layout.layoutInput.text.text
        val lines = List(layout.lineCount) { i -> Rect(layout.getLineLeft(i), layout.getLineTop(i), layout.getLineRight(i), layout.getLineBottom(i)).translate(node.positionInRoot) }
        val last = layout.lineCount - 1
        val ellipsized = layout.isLineEllipsized(last)
        /** The characters that can be read. */
        val shown = layout.getLineEnd(last, visibleEnd = true)
        override fun toString() = "'$text' $lines"
    }

    private fun placeOf(node: SemanticsNode) = Rect(node.positionInRoot, node.size.toSize())

    private fun wordsOf(node: SemanticsNode): Words? = node.config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.let { read ->
        Words(node, mutableListOf<TextLayoutResult>().also { read(it) }.single())
    }

    private fun wordsIn(node: SemanticsNode): List<Words> = listOfNotNull(wordsOf(node)) + node.children.flatMap(::wordsIn)

    private fun find(node: SemanticsNode, tag: String): SemanticsNode? =
        if (node.config.getOrNull(SemanticsProperties.TestTag) == tag) node else node.children.firstNotNullOfOrNull { find(it, tag) }

    private fun nodes(tag: String) = rule.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes()

    private val problems = mutableListOf<String>()

    private fun check(ok: Boolean, problem: () -> String) {
        if (!ok) problems += problem()
    }

    /** Every line of [words] is drawn inside [place], on no other line, and what is cut ends in an ellipsis after some readable letters. */
    private fun checkWords(at: String, place: Rect, words: List<Words>) {
        for (word in words) {
            for (line in word.lines) check(line.left >= place.left - 1 && line.right <= place.right + 1 && line.top >= place.top - 1 && line.bottom <= place.bottom + 1) { "$at: a line of $word leaves $place" }
            check(word.lines.last().bottom <= placeOf(word.node).bottom + 1 && word.lines.all { it.right <= placeOf(word.node).right + 1 }) { "$at: $word is cut by its own box ${placeOf(word.node)}" }
            check(word.shown == word.text.length || word.ellipsized) { "$at: $word ends after ${word.shown} letters without an ellipsis" }
            check(word.shown >= minOf(3, word.text.length)) { "$at: only ${word.shown} letters of $word are left" }
        }
        for ((i, one) in words.withIndex()) for (other in words.drop(i + 1)) for (a in one.lines) for (b in other.lines) {
            val both = a.intersect(b)
            check(both.width <= 1 || both.height <= 1) { "$at: $one and $other lie on each other" }
        }
    }

    /** No line of [title] ends inside a word, unless the word is wider than the line even at 11dp, and only a title with a word too wide for 14sp has smaller letters. */
    private fun checkTitle(at: String, title: Words) {
        val input = title.layout.layoutInput
        val room = input.constraints.maxWidth
        val measurer = TextMeasurer(input.fontFamilyResolver, input.density, input.layoutDirection)
        fun wide(word: String, size: TextUnit) = measurer.measure(word, input.style.copy(fontSize = size), softWrap = false).size.width
        val floor = with(input.density) { 11.dp.toSp() }
        for (line in 0 until title.last) {
            val end = title.layout.getLineEnd(line)
            if (title.text[end - 1].isWhitespace() || title.text[end].isWhitespace()) continue
            val word = title.text.substring(0, end).takeLastWhile { !it.isWhitespace() } + title.text.substring(end).takeWhile { !it.isWhitespace() }
            check(wide(word, floor) >= room - 1) { "$at: a line ends inside '$word', which is ${wide(word, floor)} wide at 11dp in $room" }
        }
        if (title.text.split(' ').all { wide(it, 14.sp) < room - 1 }) check(input.style.fontSize == 14.sp) { "$at: every word of $title fits at 14sp, and it has ${input.style.fontSize}" }
        check(with(input.density) { input.style.fontSize.toPx() >= 11.dp.toPx() - 0.1f }) { "$at: $title has letters under 11dp" }
    }

    private fun checkScene(scene: TextScene): List<Rect> {
        val at = "${scene.name} ${scene.lang} x${scene.fontScale} talks=${scene.talks}"
        val density = rule.density.density
        val drawing = placeOf(nodes("work-status-diagram").single())
        val cards = nodes("work-status-item")
        assertEquals(at, scene.cards.count { it != null }, cards.size)
        for ((card, item) in cards.zip(scene.cards.filterNotNull())) {
            val place = placeOf(card)
            val name = "$at ${item.id}"
            checkWords(name, place, wordsIn(card))
            checkTitle(name, wordsIn(card).first { it.text == item.title })
            val parts = listOfNotNull("work-status-chip", "work-status-model", "work-status-model-extra".takeIf { item.childModels.isNotEmpty() }, "work-status-heavy-holding".takeIf { item.heavy != null })
            for (tag in parts) check(find(card, tag)?.size?.let { it.width > 0 && it.height > 0 } == true) { "$name: $tag is missing" }
            val state = wordsOf(find(card, "work-status-chip")!!)!!
            if (item.waitingFor == "work") check(state.shown == state.text.length) { "$name: the state '${state.text}' is cut after ${state.shown} letters" }
            for (line in 0 until state.last) check(state.text[state.layout.getLineEnd(line) - 1] in " -") { "$name: the state '${state.text}' breaks inside a word" }
            // The figure of the mini reaches this far down in its place: the ring around the dot of one that calls.
            val mini = placeOf(find(card, "work-status-mini")!!)
            check(state.lines.first().top >= mini.top + 53 * density - 1) { "$name: the mini $mini reaches into the state $state" }
        }
        val places = cards.map(::placeOf) + nodes("work-status-empty").map(::placeOf)
        val hub = Offset(drawing.center.x, places.let { all -> (all.minOf { it.top } + all.maxOf { it.bottom }) / 2 })
        for ((i, place) in places.withIndex()) {
            check(place.left >= drawing.left - 1 && place.right <= drawing.right + 1 && place.bottom <= drawing.bottom + 1) { "$at: the card $place leaves the drawing $drawing" }
            check(places.drop(i + 1).none { it.overlaps(place) }) { "$at: $place lies on another card" }
            val far = hypot(maxOf(place.left - hub.x, 0f, hub.x - place.right), maxOf(place.top - hub.y, 0f, hub.y - place.bottom))
            check(far >= orbitRadius(HUB_R) * density) { "$at: the card $place reaches Zig" }
        }
        for (empty in nodes("work-status-empty")) checkWords("$at empty slot", placeOf(empty), wordsIn(empty))
        for (tag in listOf("work-status-publisher", "work-status-legend", "work-status-caption", "work-status-more", "work-status-heavy-waiting")) {
            for (node in nodes(tag)) checkWords("$at $tag", placeOf(node), wordsIn(node))
        }
        // The head of the page may take a line more in one language, so the places count from the drawing.
        return places.map { it.translate(-drawing.topLeft) }
    }

    private fun checkBubbles(scene: TextScene) {
        for (index in scene.cards.filterNotNull().indices) {
            val card = rule.onAllNodesWithTag("work-status-item")[index]
            card.performScrollTo().performTouchInput { longClick() }
            rule.waitForIdle()
            val bubble = nodes("work-status-name").single()
            // A bubble higher than the drawing scrolls, so only its sides hold the text.
            val place = placeOf(bubble)
            checkWords("${scene.name} ${scene.lang} x${scene.fontScale} bubble $index", place.copy(bottom = Float.MAX_VALUE), wordsIn(bubble))
            rule.onNodeWithTag("work-status-name").performTouchInput { down(center); up() }
            rule.waitForIdle()
        }
    }

    private fun verify() {
        var scene by mutableStateOf(TextScene("states-1", TEXT_BOARDS.getValue("states-1")))
        rule.setContent { TextScenePage(scene) }
        for (fontScale in listOf(1f, 1.5f)) for (talks in listOf(false, true)) for ((name, cards) in TEXT_BOARDS) {
            val (korean, english) = listOf(UiLanguage.KO, UiLanguage.EN).map { lang ->
                rule.runOnIdle { scene = TextScene(name, cards, lang, fontScale, talks) }
                rule.waitForIdle()
                checkScene(scene)
            }
            check(korean == english) { "$name x$fontScale: the cards stand at $korean in Korean and at $english in English" }
            if (name == "full" || name == "waits-on-work") checkBubbles(scene)
        }
        assertTrue(problems.size.toString() + " problems\n" + problems.joinToString("\n"), problems.isEmpty())
    }

    @Test fun everyTextFitsOnAPhone() = verify()

    @Test
    @Config(qualifiers = "w416dp-h968dp-port-xxhdpi")
    fun everyTextFitsOnAFoldedPhone() = verify()

    @Test
    @Config(qualifiers = "w932dp-h1085dp-xhdpi")
    fun everyTextFitsOnAnUnfoldedPhone() = verify()
}
