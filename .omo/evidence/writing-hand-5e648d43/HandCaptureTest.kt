package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Density
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.UsageView
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.UsageSide
import dev.zigmini.core.usageOf
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Instant

/*
 * Evidence tool of work 5e648d43, not a test of the repository: it is copied into a build copy beside HandScreenTest.kt and draws the
 * chat with invented words. It names nothing of improvement 900, so the code before it compiles it too, and the pictures of the right
 * hand (px-*) and the places in bounds-*.txt of both can be compared byte for byte. The pictures go to build/hand.
 */
abstract class HandCapture(private val device: String) {
    /** With the device's animations off the water of a pill stands still. It starts at a random place, so the pictures that are compared show the low-spec pills. */
    private val still = object : MotionDurationScale { override val scaleFactor = 0f }
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = still)
    private val kept = KeptHand()
    private val out = File("build/hand").apply { mkdirs() }

    @After fun close() = kept.close()

    private class Look(val state: UiState, val font: Float, val turn: Int)

    /** The page, and over it the window of the clip's menu where it is open; with [around] just the place of these tags and 4dp around them. */
    private fun shoot(name: String, around: List<String> = emptyList()) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        view.draw(canvas)
        rule.onAllNodesWithTag("attach-menu").fetchSemanticsNodes().firstOrNull()?.let {
            val menu = (it.root as ViewRootForTest).view.rootView
            val window = menu.layoutParams as WindowManager.LayoutParams
            canvas.translate(window.x.toFloat(), window.y.toFloat())
            menu.draw(canvas)
        }
        val places = around.map { rule.onNodeWithTag(it).fetchSemanticsNode().boundsInRoot }
        val part = if (places.isEmpty()) bitmap else {
            val room = (4 * rule.density.density).toInt()
            val left = places.minOf { it.left }.toInt() - room
            val top = places.minOf { it.top }.toInt() - room
            Bitmap.createBitmap(bitmap, left, top, places.maxOf { it.right }.toInt() + room - left, places.maxOf { it.bottom }.toInt() + room - top)
        }
        out.resolve("$name.png").outputStream().use { part.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private val tags = listOf(
        "input", "memo-open", "attach-open", "ptt", "interrupt", "send", "nav-up", "nav-down", "send-modes", "send-mode-ultra", "send-mode-swarm", "send-mode-help", "messages", "attach-menu",
    )

    private fun bounds(name: String): String = tags.joinToString("\n") { tag ->
        val node = rule.onAllNodesWithTag(tag).fetchSemanticsNodes().firstOrNull()
        val window = node?.takeIf { tag == "attach-menu" }?.let { (it.root as ViewRootForTest).view.rootView.layoutParams as WindowManager.LayoutParams }
        "$name $tag ${node?.boundsInRoot}${window?.let { " at ${it.x},${it.y}" }.orEmpty()}"
    }

    private fun draw(states: List<Pair<String, UiState>>, fonts: List<Float>, then: (String) -> Unit) {
        val look = mutableStateOf(Look(states.first().second, fonts.first(), 0))
        rule.setContent {
            val now = look.value
            // Each turn begins with an empty field and a list at its end.
            key(now.turn) {
                ZigTheme(now.state.themeChoice, now.state.lowSpec) {
                    CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, now.font)) { ZigApp(now.state, AppActions(), keyboardOpen = false) }
                }
            }
        }
        var turn = 0
        for (font in fonts) for ((name, state) in states) {
            look.value = Look(state, font, ++turn)
            rule.waitForIdle()
            then("$name-${(font * 10).toInt()}")
        }
    }

    @Test
    fun theRightHandForAPixelComparison() {
        val base = kept.started(null).copy(uiLanguage = UiLanguage.KO)
        val text = StringBuilder()
        val states = listOf(ThemeChoice.Light, ThemeChoice.Dark).flatMap { theme -> listOf(false, true).map { plain -> "${theme.wire}-${if (plain) "plain" else "glass"}" to base.copy(themeChoice = theme, lowSpec = plain) } }
        draw(states, listOf(1f, 1.5f)) { name ->
            shoot("px-$device-$name-empty")
            rule.onNodeWithTag("input").performTextInput("고쳐 줘")
            rule.onNodeWithTag("send-mode-ultra").performTouchInput { longClick() }
            rule.waitForIdle()
            if ("plain" in name) shoot("px-$device-$name-pills")
            rule.onNodeWithTag("attach-open").performClick()
            rule.waitForIdle()
            text.appendLine(bounds(name))
        }
        out.resolve("bounds-$device.txt").writeText(text.toString())
    }

    /** The switch over the usage shares its code with the two hands now. Only its own place is compared: the rows under it change with the time. */
    @Test
    fun theSwitchOverTheUsageForAPixelComparison() {
        val at = Instant.now()
        val read = usageOf(GatewayJson.parseToJsonElement("""{"readAt":"$at","accounts":[{"provider":"claude","number":1,"name":"a1","pinned":true,"state":"ok","readAt":"$at","windows":[{"label":"7d","model":null,"seconds":604800,"usedPercent":42,"resetsAt":"${at.plusSeconds(200_000)}"}]}]}"""))
        val base = kept.started(null).copy(uiLanguage = UiLanguage.KO, page = AppPage.Work, usage = UsageView(supported = true, usage = read))
        val states = listOf(ThemeChoice.Light, ThemeChoice.Dark).flatMap { theme -> UsageSide.entries.map { "${theme.wire}-${it.wire}" to base.copy(themeChoice = theme, usageSide = it) } }
        // The words have the same tags at the same place in both codes; the tag of the frame moved from inside its 3dp of room to outside it.
        val words = UsageSide.entries.map { "usage-side-${it.wire}" }
        val text = StringBuilder()
        draw(states, listOf(1f, 1.5f)) { name ->
            shoot("px-$device-$name-usage", words)
            for (word in words) text.appendLine("$name $word ${rule.onNodeWithTag(word).fetchSemanticsNode().boundsInRoot}")
        }
        out.resolve("bounds-$device-usage.txt").writeText(text.toString())
    }

    @Test
    fun bothHandsForTheEye() {
        val states = listOf(null, "left").flatMap { word ->
            val base = kept.started(word).copy(uiLanguage = UiLanguage.KO)
            listOf(ThemeChoice.Light, ThemeChoice.Dark).map { "${word ?: "right"}-${it.wire}" to base.copy(themeChoice = it) }
        }
        draw(states, listOf(1f, 1.5f)) { name ->
            shoot("eye-$device-$name-empty")
            rule.onNodeWithTag("input").performTextInput("고쳐 줘")
            shoot("eye-$device-$name-pills")
            rule.onNodeWithTag("send-mode-swarm").performTouchInput { longClick() }
            shoot("eye-$device-$name-help")
            rule.onNodeWithTag("send-mode-swarm").performTouchInput { longClick() }
            rule.onNodeWithTag("attach-open").performClick()
            shoot("eye-$device-$name-clip")
        }
    }

    @Test
    fun theRowOfTheMorePage() {
        val states = listOf(null, "left").map { word -> "${word ?: "right"}-light" to kept.started(word).copy(uiLanguage = UiLanguage.KO, themeChoice = ThemeChoice.Light, page = AppPage.More) } +
            ("left-dark-en" to kept.started("left").copy(uiLanguage = UiLanguage.EN, themeChoice = ThemeChoice.Dark, page = AppPage.More))
        draw(states, listOf(1f, 1.5f)) { name ->
            if (rule.onAllNodesWithTag("more-hand").fetchSemanticsNodes().isNotEmpty()) rule.onNodeWithTag("more-hand").performScrollTo()
            shoot("more-$device-$name")
        }
    }
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w360dp-h780dp-xhdpi")
class HandCaptureNarrowTest : HandCapture("360")

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi")
class HandCapturePhoneTest : HandCapture("390")

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w932dp-h704dp-xhdpi")
class HandCaptureFoldTest : HandCapture("932")
