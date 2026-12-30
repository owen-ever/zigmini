package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.ButtonCorner
import dev.zigmini.app.ui.ButtonKind
import dev.zigmini.app.ui.GlassButton
import dev.zigmini.app.ui.PillButton
import dev.zigmini.app.ui.SwitchWord
import dev.zigmini.app.ui.WordSwitch
import dev.zigmini.app.ui.ZigSwitch
import dev.zigmini.app.ui.ZigTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The shared button and the switch of `ui/Buttons.kt` on a screen (work 52664c6d): the liquid and the low-spec material
 * only draw, so a button has the same size and place in both, and it is a button a finger and a screen reader can use.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ButtonsScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    // Whole pixels: bounds in dp are pixels divided by the density, and do not compare exactly.
    private fun box(tag: String) = rule.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot

    private fun size(tag: String): IntSize = rule.onNodeWithTag(tag).fetchSemanticsNode().size

    private fun px(length: Dp): Int = with(rule.density) { length.roundToPx() }

    @Test
    fun aButtonHasTheSameSizeAndPlaceInTheLiquidAndTheLowSpecMaterial() {
        var lowSpec by mutableStateOf(false)
        rule.setContent {
            ZigTheme(lowSpec = lowSpec) {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (kind in ButtonKind.entries) PillButton("보내기 $kind", kind, modifier = Modifier.testTag("kind-$kind")) {}
                    PillButton("넓은 버튼", ButtonKind.Main, modifier = Modifier.fillMaxWidth().testTag("wide")) {}
                    PillButton("꺼진 버튼", ButtonKind.Plain, enabled = false, modifier = Modifier.testTag("off")) {}
                    PillButton("설명이 있는 버튼", ButtonKind.Plain, description = "둘째 줄에 서는 설명", modifier = Modifier.testTag("described")) {}
                    GlassButton(
                        ButtonKind.Plain, onClick = {}, modifier = Modifier.size(44.dp).testTag("tool"),
                        corner = ButtonCorner.Tool, padding = PaddingValues(0.dp), height = 44.dp,
                    ) { Text("＋") }
                    ZigSwitch(true, {}, Modifier.testTag("switch"))
                }
            }
        }
        val tags = ButtonKind.entries.map { "kind-$it" } + listOf("wide", "off", "described", "tool", "switch")
        val liquid = tags.associateWith(::box)
        lowSpec = true
        rule.waitForIdle()
        assertEquals(liquid, tags.associateWith(::box))
        for (tag in tags) assertTrue("$tag is at least 44dp high and wide for a finger: ${size(tag)}", size(tag).height >= px(44.dp) && size(tag).width >= px(44.dp))
        assertEquals("the tool button is its 44dp square", IntSize(px(44.dp), px(44.dp)), size("tool"))
        assertEquals("a button fills the width it is given: the 390dp screen without the two 12dp margins", px(390.dp) - 2 * px(12.dp), size("wide").width)
    }

    @Test
    fun aButtonIsOneNamedButtonThatTakesATapOnlyWhileItIsOn() {
        var taps = 0
        var on by mutableStateOf(true)
        rule.setContent { ZigTheme { PillButton("저장", ButtonKind.Main, enabled = on, modifier = Modifier.testTag("save")) { taps++ } } }
        rule.onNodeWithTag("save").assertTextEquals("저장").assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button)).assertIsEnabled().performClick()
        rule.runOnIdle { assertEquals(1, taps) }
        on = false
        rule.onNodeWithTag("save").assertIsNotEnabled().performClick()
        rule.runOnIdle { assertEquals("a button that is switched off takes no tap", 1, taps) }
    }

    @Test
    fun aLabelStaysOnOneLineWhereItIsAskedTo() {
        val long = "아주 길어서 한 줄에 다 들어가지 않는 버튼의 이름입니다"
        rule.setContent {
            ZigTheme {
                Column(Modifier.width(160.dp)) {
                    PillButton("짧게", ButtonKind.Plain, modifier = Modifier.testTag("short")) {}
                    PillButton(long, ButtonKind.Plain, singleLine = true, modifier = Modifier.testTag("one-line")) {}
                    PillButton(long, ButtonKind.Plain, modifier = Modifier.testTag("wrapped")) {}
                }
            }
        }
        assertEquals("one line is as high as a short label", size("short").height, size("one-line").height)
        assertTrue("without the limit the label takes the lines it needs: ${size("wrapped")}", size("wrapped").height > size("short").height)
        for (tag in listOf("one-line", "wrapped")) assertTrue("$tag stays inside its place: ${size(tag)}", size(tag).width <= px(160.dp))
    }

    @Test
    fun theSwitchSaysOnOrOffAndTakesNoTapWhileItCannotBeUsed() {
        var checked by mutableStateOf(false)
        var usable by mutableStateOf(true)
        rule.setContent { ZigTheme { ZigSwitch(checked, { checked = it }, Modifier.testTag("switch"), enabled = usable) } }
        val switch = rule.onNodeWithTag("switch")
        switch.assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Switch)).assertIsOff().assertIsEnabled()
        assertEquals("44dp wide, in a 44dp touch height", IntSize(px(44.dp), px(44.dp)), size("switch"))
        switch.performClick()
        switch.assertIsOn()
        switch.performClick()
        switch.assertIsOff()
        switch.performClick()
        usable = false
        switch.assertIsNotEnabled().assertIsOn().performClick()
        switch.assertIsOn()
    }

    @Test
    fun aWordSwitchIsANamedChoiceOfRadioButtonsAndThePressOnTheChosenWordDoesNothing() {
        var chosen by mutableStateOf("small-0")
        val presses = mutableListOf<String>()
        rule.setContent {
            ZigTheme {
                Column {
                    for ((frame, large) in listOf("small" to false, "large" to true)) {
                        val words = listOf("사용", "남은 것").mapIndexed { at, word ->
                            SwitchWord(word, "$frame-$at", chosen == "$frame-$at") {
                                presses += "$frame-$at"
                                chosen = "$frame-$at"
                            }
                        }
                        WordSwitch("보는 쪽", words, Modifier.testTag(frame), large)
                    }
                }
            }
        }
        for (frame in listOf("small", "large")) {
            rule.onNodeWithTag(frame).assertContentDescriptionEquals("보는 쪽")
            rule.onNodeWithTag("$frame-0").assertTextEquals("사용").assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.RadioButton)).assertIsEnabled()
        }
        assertEquals("the small one stands in a line of text, the large one is a press of its own", listOf(px(28.dp), px(44.dp)), listOf(size("small").height, size("large").height))
        rule.onNodeWithTag("small-0").assertIsSelected().performClick()
        rule.runOnIdle { assertEquals("a press on the chosen word", emptyList<String>(), presses) }
        rule.onNodeWithTag("small-1").assertIsNotSelected().performClick().assertIsSelected()
        rule.onNodeWithTag("small-0").assertIsNotSelected()
        rule.runOnIdle { assertEquals(listOf("small-1"), presses) }
    }
}
