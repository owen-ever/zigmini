package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.LocalUiLanguage
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.UsagePanel
import dev.zigmini.app.ui.UsageView
import dev.zigmini.app.ui.Zig
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageAccount
import dev.zigmini.core.UsageProvider
import dev.zigmini.core.UsageSide
import dev.zigmini.core.UsageState
import dev.zigmini.core.UsageWindow
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Instant

/*
 * Pictures for bug 1065, not part of the app's tests: copy this file beside them, and into the code before the change (beb9e9923), where it compiles too. The
 * accounts are invented. The five hours of ChatGPT account 1 were used up and have reset three seconds ago; no new answer has come. The pictures go to build/usage-reset.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi")
class UsageResetCaptureTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val now = Instant.parse("2026-12-29T03:00:00Z").toEpochMilli()
    private fun at(seconds: Long) = Instant.ofEpochMilli(now + seconds * 1_000).toString()
    private fun account(provider: UsageProvider, number: Int, session: Int?, resetsIn: Long, week: Int) = UsageAccount(
        provider, number, if (number == 1) "default" else "login-$number", number == 1, UsageState.Ok,
        listOfNotNull(session?.let { UsageWindow("5h", null, 18_000, it, at(resetsIn)) }, UsageWindow("7d", null, 604_800, week, at(number * 90_000L))), at(-240),
    )

    private fun shoot(name: String, lang: UiLanguage, theme: ThemeChoice, accounts: Int, width: Dp, details: Boolean = false) {
        val chatGpt = (1..accounts).map { account(UsageProvider.ChatGpt, it, if (it == 1) 100 else 12 * it, if (it == 1) -3 else it * 3_000L, 9 * it) }
        val view = UsageView(supported = true, usage = Usage(listOf(account(UsageProvider.Claude, 1, null, 0, 42)) + chatGpt, at(-240)))
        rule.setContent {
            ZigTheme(theme, lowSpec = true) {
                CompositionLocalProvider(LocalUiLanguage provides lang) {
                    Box(Modifier.fillMaxSize().background(Zig.bg).padding(12.dp)) {
                        Box(Modifier.width(width)) { UsagePanel(view, UsageSide.Left, online = true, actions = AppActions(), compact = true, clock = { now }) }
                    }
                }
            }
        }
        if (details) rule.onAllNodesWithTag("usage-details-chatgpt")[0].performClick()
        rule.waitForIdle()
        val whole = rule.activity.window.decorView
        val picture = Bitmap.createBitmap(whole.width, whole.height, Bitmap.Config.ARGB_8888).also { whole.draw(Canvas(it)) }
        File("build/usage-reset").apply { mkdirs() }.resolve("$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun koreanLight() = shoot("ko-light", UiLanguage.KO, ThemeChoice.Light, accounts = 2, width = 364.dp)
    @Test fun koreanDark() = shoot("ko-dark", UiLanguage.KO, ThemeChoice.Dark, accounts = 2, width = 364.dp)
    @Test fun englishLight() = shoot("en-light", UiLanguage.EN, ThemeChoice.Light, accounts = 2, width = 364.dp)
    @Test fun fiveAccountsOnANarrowScreen() = shoot("ko-light-five-310", UiLanguage.KO, ThemeChoice.Light, accounts = 5, width = 310.dp)
    @Test fun details() = shoot("ko-light-details", UiLanguage.KO, ThemeChoice.Light, accounts = 2, width = 364.dp, details = true)
}
