package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.WindowManager
import android.view.inspector.WindowInspector
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.Bookmark
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Pictures of the bookmark on a phone, a small phone and an open fold, by day and by night: on an answer, on my message, each with the button. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi")
class BookmarkCaptureTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var theme by mutableStateOf(ThemeChoice.Light)
    private var lowSpec by mutableStateOf(false)
    private var bookmark by mutableStateOf(Bookmark(null))

    private val items = listOf(
        ChatItem.User("u1", "2026-12-31T08:20:00.000Z", "이번 주에 바뀐 점을 정리해 줘", voice = false, sourceSeq = 1),
        ChatItem.Bot("b2", "2026-12-31T08:21:00.000Z", "정리했습니다. 로그인 화면은 끝났습니다.", streaming = false, sourceSeq = 2),
        ChatItem.Bot("b3", "2026-12-31T08:21:30.000Z", "검색 속도는 **측정이 끝나면** 다시 알려 드립니다.", streaming = false, sourceSeq = 3),
        ChatItem.User("u4", "2026-12-31T08:26:00.000Z", "남은 측정은 작업으로 맡겨 줘", voice = false, sourceSeq = 4),
    )

    /** The screen with the clip's menu over it, which has a window of its own. */
    private fun screen(name: String): Bitmap {
        rule.waitForIdle()
        val base = rule.activity.window.decorView
        val picture = Bitmap.createBitmap(base.width, base.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(picture).also(base::draw)
        for (view in WindowInspector.getGlobalWindowViews()) {
            if (view === base || view.width == 0) continue
            val at = view.layoutParams as WindowManager.LayoutParams
            canvas.save()
            canvas.translate(at.x.toFloat(), at.y.toFloat())
            view.draw(canvas)
            canvas.restore()
        }
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
        return picture
    }

    /** The colour in the middle of the bookmark that the node with this [tag] draws. */
    private fun Bitmap.colourOf(tag: String): Int {
        val node = rule.onNodeWithTag(tag).getUnclippedBoundsInRoot()
        return with(rule.density) { getPixel(((node.left + node.right) / 2).roundToPx(), ((node.top + node.bottom) / 2).roundToPx()) }
    }

    private fun pictures(size: String) {
        rule.setContent {
            val state = UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.KO, bookmark = bookmark,
                chat = ChatState(items = items, omo = "ready", lang = UiLanguage.KO),
            )
            ZigTheme(theme) { ZigApp(state, AppActions(), keyboardOpen = false) }
        }
        val page = rule.onRoot().getBoundsInRoot()
        for (choice in listOf(ThemeChoice.Light, ThemeChoice.Dark)) {
            theme = choice
            for ((what, seq) in listOf("head" to 2L, "reply" to 3L, "mine" to 4L)) {
                bookmark = Bookmark(seq)
                rule.waitForIdle()
                rule.onNodeWithTag("nav-bookmark").assertIsDisplayed()
                val mark = rule.onNodeWithTag("bookmark-$seq").assertIsDisplayed().getBoundsInRoot()
                assertTrue("$size $what: the whole press $mark lies on the page $page", mark.left >= page.left && mark.right <= page.right)
                val picture = screen("bookmark-$size-$what-${choice.name.lowercase()}")
                if (what == "head") assertEquals("$size $choice: the button has the colour of the mark", picture.colourOf("bookmark-$seq"), picture.colourOf("nav-bookmark"))
            }
            rule.onNodeWithTag("attach-open").performClick()
            rule.onNodeWithTag("attach-bookmark").assertIsDisplayed()
            screen("bookmark-$size-menu-${choice.name.lowercase()}")
            rule.onNodeWithTag("attach-bookmark").performClick()
        }
    }

    private val notices = listOf(
        ChatItem.User("n1", "2027-01-02T08:20:00.000Z", "이번 여행 사진을 정리해 줘", voice = false, sourceSeq = 1),
        ChatItem.Bot("n2", "2027-01-02T08:20:00.000Z", "사진 폴더를 먼저 살펴보겠습니다.", streaming = false, sourceSeq = 2, precomment = true),
        ChatItem.Bot("n3", "2027-01-02T08:20:00.000Z", "겹친 사진이 있는지 이어서 확인하겠습니다. 사진이 많아서 몇 분쯤 걸립니다.", streaming = false, sourceSeq = 3, precomment = true),
        ChatItem.Bot("n4", "2027-01-02T08:20:00.000Z", "사진 209장을 **날짜별로** 나눴습니다.", streaming = false, sourceSeq = 4),
    )

    /** The bookmark on main's notices before an answer (bug 1105): with the head of the reply and under it, in both languages. */
    @Test fun theNoticesOfAPhone() {
        var language by mutableStateOf(UiLanguage.KO)
        rule.setContent {
            val state = UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = language, bookmark = bookmark,
                chat = ChatState(items = notices, omo = "ready", lang = language),
            )
            ZigTheme(theme) { ZigApp(state, AppActions(), keyboardOpen = false) }
        }
        for (choice in listOf(ThemeChoice.Light, ThemeChoice.Dark)) for (lang in listOf(UiLanguage.KO, UiLanguage.EN)) for (seq in listOf(null, 2L, 3L)) {
            theme = choice
            language = lang
            bookmark = Bookmark(seq, notices = true)
            rule.waitForIdle()
            if (seq != null) rule.onNodeWithTag("bookmark-$seq").assertIsDisplayed()
            screen("bookmark-notices-${seq ?: "none"}-${choice.name.lowercase()}-${lang.name.lowercase()}")
        }
    }

    private val long = List(12) { n ->
        ChatItem.Bot("w$n", "2026-12-31T08:21:00.000Z", "${n + 1}번째 답입니다." + " 이 글은 화면의 끝까지 이어져서 단추 뒤로 지나갑니다.".repeat(6), streaming = false, sourceSeq = n + 1L)
    }

    /** On the marked message in a long chat, where the words of the next ones lie behind the three buttons. */
    private fun words(size: String) {
        rule.setContent {
            val state = UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.KO, bookmark = Bookmark(3L), focusBookmark = 3L,
                chat = ChatState(items = long, omo = "ready", lang = UiLanguage.KO),
            )
            ZigTheme(theme, lowSpec = lowSpec) { ZigApp(state, AppActions(), keyboardOpen = false) }
        }
        for (choice in listOf(ThemeChoice.Light, ThemeChoice.Dark)) {
            theme = choice
            lowSpec = false
            rule.waitForIdle()
            for (tag in listOf("bookmark-3", "nav-bookmark", "nav-up", "nav-down")) rule.onNodeWithTag(tag).assertIsDisplayed()
            val picture = screen("bookmark-$size-words-${choice.name.lowercase()}")
            lowSpec = true
            val plain = screen("bookmark-$size-words-${choice.name.lowercase()}-lowspec")
            assertEquals("$size $choice: low-spec has the same colour", picture.colourOf("nav-bookmark"), plain.colourOf("nav-bookmark"))
        }
    }

    @Test fun wordsBehindTheButtonsOfAPhone() = words("390x844")

    @Test @Config(qualifiers = "w932dp-h927dp-xhdpi")
    fun wordsBehindTheButtonsOfAnOpenFold() = words("fold932x927")

    @Test fun aPhone() = pictures("390x844")

    @Test @Config(qualifiers = "w320dp-h640dp-xhdpi")
    fun aSmallPhone() = pictures("320x640")

    @Test @Config(qualifiers = "w932dp-h927dp-xhdpi")
    fun anOpenFold() = pictures("fold932x927")
}
