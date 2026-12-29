package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.assertTouchHeightIsEqualTo
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.FontSample
import dev.zigmini.app.ui.PretendardFamily
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.openFontFamily
import dev.zigmini.core.ChatState
import dev.zigmini.core.FontLimits
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayFont
import dev.zigmini.core.GatewayFonts
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import dev.zigmini.core.parseEnvelope
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Work 2818469f: the font choice in the settings, and that every text of a screen takes the theme's font. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class FontSettingsScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val gateway = GatewayEntry("a".repeat(32), "https://gateway.example.com", 1, name = "Zig")
    private val id = "1".repeat(32)
    private val fonts = GatewayFonts(null, listOf(GatewayFont(id, "Wide A", "ttf", 652, null)), FontLimits(20_971_520, 10))
    private val sampled = mutableListOf<String?>()
    private val used = mutableListOf<String?>()
    private val actions = AppActions(sampleFont = { sampled += it }, useFont = { used += it })
    private val wide: FontFamily by lazy {
        openFontFamily(rule.activity, File.createTempFile("font", null, rule.activity.cacheDir).apply { writeBytes(wideFont) }, null)!!
    }
    private var state by mutableStateOf(UiState())

    private fun settings(fonts: GatewayFonts?, sample: FontSample? = null, lang: UiLanguage = UiLanguage.EN, connection: GatewaySocket.State = GatewaySocket.State.OPEN) = UiState(
        screen = Screen.Chat, gatewaysOpen = true, activeGateway = gateway.gatewayId, gateways = listOf(gateway),
        connection = connection, uiLanguage = lang, fonts = fonts, fontSample = sample,
    )

    private fun show(first: UiState, font: FontFamily = PretendardFamily) {
        state = first
        rule.setContent { ZigTheme(font) { ZigApp(state, actions) } }
    }

    private fun capture(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    /** The font families of every text on the screen, with one text of each. */
    private fun families(): Map<FontFamily?, String> =
        rule.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.GetTextLayoutResult), useUnmergedTree = true).fetchSemanticsNodes().associate { node ->
            val results = mutableListOf<TextLayoutResult>()
            node.config.getOrNull(SemanticsActions.GetTextLayoutResult)!!.action!!(results)
            results.single().layoutInput.let { it.style.fontFamily to it.text.text }
        }

    @Test fun theFontInUseIsMarkedAndATapOnlyAsksForASample() {
        show(settings(fonts))
        rule.onNodeWithTag("font-default").performScrollTo().assertIsSelected().assertTextContains("In use").assertHeightIsAtLeast(48.dp)
        rule.onNodeWithTag("font-$id").performScrollTo().assertIsNotSelected().assertTextEquals("Wide A").assertTouchHeightIsEqualTo(48.dp).performClick()
        rule.onNodeWithTag("font-web-note").assertTextEquals("Add and delete fonts in the web settings on the computer.")
        rule.onNodeWithTag("font-sample").assertDoesNotExist()
        rule.runOnIdle {
            assertEquals(listOf<String?>(id), sampled)
            assertEquals(emptyList<String?>(), used)
        }
    }

    @Test fun aSampleShowsLoadingThenItsFontAndTheButtonPicksIt() {
        show(settings(fonts, FontSample(id)))
        rule.onNodeWithTag("font-loading").performScrollTo().assertTextEquals("Loading the font…")
        state = settings(fonts, FontSample(id, wide))
        rule.onNodeWithTag("font-loading").assertDoesNotExist()
        rule.onNodeWithTag("font-sample-text").performScrollTo()
        assertTrue("the sample has its own font", wide in families())
        rule.onNodeWithTag("font-use").performScrollTo().assertIsEnabled().performClick()
        rule.runOnIdle { assertEquals(listOf<String?>(id), used) }
        state = settings(fonts.copy(selected = id), FontSample(id, wide))
        rule.onNodeWithTag("font-use").assertDoesNotExist()
        rule.onNodeWithTag("font-$id").assertIsSelected()
        rule.onNodeWithTag("font-default").assertIsNotSelected()
    }

    @Test fun aFailedSampleSaysSoAndCanBeTriedAgain() {
        show(settings(fonts, FontSample(id, failed = true), UiLanguage.KO))
        rule.onNodeWithTag("font-failed").performScrollTo().assertTextEquals("이 폰트를 표시하지 못했습니다.")
        rule.onNodeWithTag("font-retry").performScrollTo().performClick()
        rule.runOnIdle { assertEquals(listOf<String?>(id), sampled) }
    }

    @Test fun anOlderGatewayHasNoFontSettingAndALostConnectionDisablesIt() {
        show(settings(null))
        rule.onNodeWithTag("setting-language").assertExists()
        rule.onNodeWithTag("setting-font").assertDoesNotExist()
        state = settings(fonts, connection = GatewaySocket.State.CLOSED)
        rule.onNodeWithTag("font-$id").assertIsNotEnabled()
    }

    @Test fun everyTextOfTheSettingsAndTheirFieldsHasTheThemesFont() {
        show(settings(fonts), wide)
        assertEquals(setOf(wide), families().keys)
    }

    @Test fun everyTextOfTheChatHasTheThemesFont() {
        val history = listOf(
            parseEnvelope("""{"v":1,"id":"e1","seq":1,"ts":"2026-12-18T01:00:00.000Z","conv":"main","type":"message.user","data":{"text":"Hello","trust":"owner"}}""")!!,
            parseEnvelope("""{"v":1,"id":"e2","seq":2,"ts":"2026-12-18T01:00:00.000Z","conv":"main","type":"message.final","data":{"itemId":"m2","text":"# Title\n\n| a | b |\n|---|---|\n| 1 | **2** |\n\ntext `code`"}}""")!!,
        )
        show(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready").withHistory(history)), wide)
        rule.waitForIdle()
        val shown = families()
        assertTrue("the table is on the screen: $shown", rule.onAllNodes(androidx.compose.ui.test.hasText("2")).fetchSemanticsNodes().isNotEmpty())
        assertEquals(shown.toString(), setOf(wide), shown.keys)
    }

    @Test fun aWorkCardHasTheThemesFontExceptItsMonospaceState() {
        val work = WorkStatusItem(WorkItemKind.Work, "w1", "main", "Card title", WorkItemState.Running, "2026-12-18T01:00:00Z")
        show(UiState(screen = Screen.Chat, statusOpen = true, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), workStatus = WorkStatus(1, listOf(work))), wide)
        rule.waitForIdle()
        val shown = families()
        assertEquals(shown.toString(), setOf(wide, FontFamily.Monospace), shown.keys)
    }

    @Test fun picturesOfTheFontSetting() {
        show(settings(fonts))
        rule.onNodeWithTag("setting-font").performScrollTo()
        capture("font-settings-en")
        state = settings(fonts, FontSample(id, wide), UiLanguage.KO)
        rule.onNodeWithTag("font-use").performScrollTo()
        capture("font-settings-ko-sample")
    }
}
