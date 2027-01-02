package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.Outbox
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.OutboxState
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Bug 1105 (work 585951c5): every message of the main chat takes the bookmark, whoever wrote it. The messages come as the gateway stores
 * them, and the finger goes to their own words, also inside a table or a code block.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class BookmarkKindsScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    /** A stored message: its [type], its [data], and the [words] of it that the finger goes to. A photo has none, so there it goes to the row. */
    private class Kind(val name: String, val type: String, val data: String, val words: String? = null)

    private fun text(words: String) = "\"text\":${JsonPrimitive(words)}"

    private val wide = "| 폴더 | 겹친 사진의 개수 | 첫 날짜와 시각 | 마지막 날짜와 시각 | 원래 있던 위치 |\n|---|---|---|---|---|\n| WHERE | 3장을 그대로 둠 | 7월 2일 오전 9시 | 7월 9일 오후 6시 | 카메라의 첫 번째 카드 |"
    private val small = "| 폴더 | 사진 |\n|---|---|\n| WHERE | 61 |"
    private val code = "```sh\nWHERE for name in *.jpg; do echo \"\$name\" | sort --unique --output=names-of-every-picture.txt; done\n```"
    private val diagram = "```zigmini-diagram\n{\"version\":2,\"nodes\":[{\"id\":\"a\",\"label\":\"WHERE\"},{\"id\":\"b\",\"label\":\"다음\"}],\"edges\":[{\"from\":\"a\",\"to\":\"b\"}]}\n```"

    private fun mine(name: String, words: String, extra: String = "", at: String = words) = Kind(name, "message.user", "{${text(words)}$extra}", at)
    private fun zig(name: String, words: String, at: String = words) = Kind(name, "message.final", "{\"itemId\":\"$name\",${text(words)}}", at)
    private fun note(name: String, words: String) = Kind(name, "message.precomment", "{${text(words)}}", words)

    private val kinds = listOf(
        mine("mine-short", "짧은 부탁"),
        note("notice-with-head", "먼저 살펴보겠습니다"),
        note("notice-later", "이어서 확인하겠습니다"),
        zig("answer-later", "날짜별로 나눴습니다"),
        mine("mine-long", "긴 부탁의 처음 " + "사진을 옮기기 전에 원본이 그대로 있는지 확인해 줘. ".repeat(12), at = "긴 부탁의 처음"),
        zig("answer-with-head", "원본은 그대로 있습니다"),
        mine("mine-voice", "음성으로 한 말", ",\"trust\":\"owner-voice\""),
        Kind("report-of-a-work", "message.final", "{${text("맡긴 작업이 끝났습니다")},\"work_update_ids\":[\"u-1\"]}", "맡긴 작업이 끝났습니다"),
        Kind("mine-photo", "message.user", "{${text("")},\"images\":[\"one.png\"]}"),
        Kind("mine-document", "message.user", "{${text("trip-plan.pdf")},\"attachmentFallback\":true,\"attachments\":[{\"id\":\"11111111-1111-4111-8111-111111111111\",\"grantId\":\"22222222-2222-4222-8222-222222222222\",\"name\":\"trip-plan.pdf\",\"format\":\"pdf\",\"bytes\":48213,\"sha256\":\"${"a".repeat(64)}\",\"readMode\":\"text\"}]}", "trip-plan.pdf"),
        mine("mine-with-reference", "내일 해도 되는 일", ",\"references\":[{\"seq\":1,\"role\":\"user\",\"text\":\"인용한 글\"}]"),
        mine("mine-ultra", "울트라로 보낸 말", ",\"mode\":\"ultra\""),
        mine("mine-swarm", "스웜으로 보낸 말", ",\"mode\":\"swarm\""),
        mine("mine-on-wide-table", "표대로 나눠 줘\n\n${wide.replace("WHERE", "내 넓은 표")}", at = "내 넓은 표"),
        mine("mine-on-code", "이렇게 해 줘\n\n${code.replace("WHERE", "내코드")}", at = "내코드"),
        zig("answer-on-wide-table", "표로 적습니다.\n\n${wide.replace("WHERE", "넓은 표 칸")}", "넓은 표 칸"),
        zig("answer-on-small-table", "짧은 표입니다.\n\n${small.replace("WHERE", "작은 표 칸")}", "작은 표 칸"),
        zig("answer-on-code", "이렇게 뽑았습니다.\n\n${code.replace("WHERE", "답의코드")}", "답의코드"),
        zig("answer-on-diagram", "그림으로 봅니다.\n\n${diagram.replace("WHERE", "그림 칸")}", "그림 칸"),
    )

    private fun frame(seq: Int, kind: Kind) =
        """{"v":1,"id":"m$seq","seq":$seq,"ts":"2026-12-31T08:00:00.000Z","conv":"main","type":"${kind.type}","data":${kind.data}}"""

    private val model by lazy {
        AppModel(rule.activity.application, AppModelTestHooks(
            initialState = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.EN),
            decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null }, sendFrame = { true },
        ))
    }
    private val asked = mutableListOf<Long?>()
    private var waiting by mutableStateOf(Outbox())
    private val notes = mutableSetOf<Long>()

    private fun receive(frame: String) = model.receive(parseEnvelope(frame)!!)

    /** The gateway takes the bookmark and tells it: that of a note apart, where an app that can't mark one doesn't look. */
    private fun take(seq: Long?) {
        asked += seq
        receive("""{"type":"bookmark.updated","conv":"*","data":{"seq":${seq?.takeIf { it !in notes }},"notice":${seq?.takeIf { it in notes }}}}""")
    }

    private fun open() {
        rule.setContent {
            val ui by model.ui.collectAsState()
            ZigTheme {
                ZigApp(ui.copy(outbox = waiting), AppActions(setBookmark = ::take, openBookmark = model::openBookmark, focusHandled = model::focusHandled), keyboardOpen = false)
            }
        }
        rule.runOnIdle {
            receive("""{"type":"state.snapshot","conv":"*","data":{"bookmark":null,"bookmarkNotice":null}}""")
            kinds.forEachIndexed { i, kind -> if (kind.type == "message.precomment") notes += i + 1L }
            receive("""{"type":"history","conv":"main","data":{"conv":"main","mode":"latest","hasMore":false,"events":[${kinds.mapIndexed { i, kind -> frame(i + 1, kind) }.joinToString(",")}]}}""")
        }
        rule.waitForIdle()
    }

    /** Where the finger goes, or null while that is not on the screen. */
    private fun spot(seq: Int, words: String?): Offset? {
        val nodes = if (words == null) rule.onAllNodesWithTag("reference-message-u$seq") else rule.onAllNodesWithText(words, substring = true, useUnmergedTree = true)
        return nodes.fetchSemanticsNodes().map { it.boundsInRoot }.firstOrNull { it.height > 0f && it.width > 0f }?.center
    }

    private fun swipe(at: Offset, dp: Float = 60f) {
        // Two quick presses at one spot are the start of a selection, so each swipe stands apart from the one before.
        rule.mainClock.advanceTimeBy(1_000)
        rule.onRoot().performTouchInput {
            down(at)
            for (step in 1..10) moveTo(at + Offset(dp.dp.toPx() * step / 10, 0f))
            up()
        }
        rule.waitForIdle()
    }

    private fun shows(tag: String) = rule.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()

    private fun talkBack(seq: Int) = rule.onAllNodesWithTag("reference-action-$seq").fetchSemanticsNodes()
        .flatMap { it.config.getOrNull(SemanticsActions.CustomActions).orEmpty() }

    /** What the message with this [seq] can't do of: be marked by a swipe and by TalkBack, show its mark, be gone back to, lose the mark. */
    private fun lacks(seq: Int, words: String?, last: Int): List<String> {
        val list = rule.onNodeWithTag("messages")
        fun there() = list.performScrollToIndex(seq - 1).also { rule.waitForIdle() }
        val lacks = mutableListOf<String>()
        there()
        asked.clear()
        swipe(spot(seq, words) ?: return listOf("not on the screen"))
        if (asked != listOf<Long?>(seq.toLong())) lacks += "swipe"
        val action = talkBack(seq).singleOrNull { it.label == "Bookmark" || it.label == "Remove the bookmark" }
        if (action == null) lacks += "TalkBack"
        else if ("swipe" in lacks) {
            rule.runOnIdle { action.action() }
            rule.waitForIdle()
        }
        if (!shows("bookmark-$seq")) return lacks + "mark"
        list.performScrollToIndex(if (seq > last / 2) 0 else last - 1)
        rule.waitForIdle()
        rule.onNodeWithTag("nav-bookmark").performClick()
        rule.waitForIdle()
        if (!shows("bookmark-$seq") || spot(seq, words) == null) lacks += "way back"
        there()
        asked.clear()
        if ("swipe" in lacks) talkBack(seq).single { it.label == "Remove the bookmark" }.let { rule.runOnIdle { it.action() } } else swipe(spot(seq, words)!!)
        rule.waitForIdle()
        if (asked != listOf<Long?>(null) || shows("bookmark-$seq")) lacks += "removal"
        return lacks
    }

    /** The table for people: each message with what it can't do. */
    private fun record(found: Map<String, List<String>>) = File("build/bookmark-kinds").apply { mkdirs() }.resolve("kinds.txt")
        .writeText(found.entries.joinToString("\n", postfix = "\n") { (name, lacks) -> "$name: ${lacks.ifEmpty { listOf("all") }.joinToString(", ")}" })

    @Test fun everyMessageOfBothSidesTakesTheBookmark() {
        open()
        val found = linkedMapOf<String, List<String>>()
        kinds.forEachIndexed { i, kind -> found[kind.name] = lacks(i + 1, kind.words, kinds.size) }

        record(found)

        // The ones that come while the chat shows.
        var seq = kinds.size
        waiting = Outbox(listOf(OutboxEntry("w", "main", "기다리던 말", emptyList(), emptyList(), null, 1_766_451_600_000, OutboxState.Sending)))
        rule.waitForIdle()
        rule.runOnIdle {
            waiting = Outbox()
            receive(frame(++seq, mine("", "기다리던 말")))
        }
        rule.waitForIdle()
        found["mine-that-waited"] = lacks(seq, "기다리던 말", seq)
        rule.runOnIdle {
            notes += ++seq + 0L
            receive(frame(seq, note("", "지금 시작했습니다")))
        }
        rule.waitForIdle()
        found["notice-just-now"] = lacks(seq, "지금 시작했습니다", seq)
        // As the app applies it once it has gathered a few of these frames.
        rule.runOnIdle { model.handleEnvelope(parseEnvelope("""{"type":"message.delta","conv":"main","ts":"2026-12-31T08:00:01.000Z","data":{"itemId":"live","delta":"지금 쓰는 답"}}""")!!) }
        rule.waitForIdle()
        rule.onNodeWithTag("messages").performScrollToIndex(seq)
        rule.waitForIdle()
        asked.clear()
        swipe(spot(seq + 1, "지금 쓰는 답")!!)
        assertEquals("an answer that is still written takes none", emptyList<Long?>(), asked)
        rule.runOnIdle { receive(frame(++seq, Kind("", "message.final", """{"itemId":"live","text":"지금 쓰는 답"}"""))) }
        rule.waitForIdle()
        found["answer-just-now"] = lacks(seq, "지금 쓰는 답", seq)

        record(found)
        assertEquals("what these messages can't do", emptyMap<String, List<String>>(), found.filterValues { it.isNotEmpty() })
    }
}
