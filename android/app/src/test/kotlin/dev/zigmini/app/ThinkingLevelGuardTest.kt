package dev.zigmini.app

import dev.zigmini.app.ui.headerIsTight
import dev.zigmini.app.ui.headerLevelMaxWidth
import dev.zigmini.app.ui.thinkingLevelLabel
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.lang.reflect.InvocationTargetException

internal typealias OfferedLevels = (ModelInfo?, String) -> List<String>
internal typealias ReplacedLevel = (ModelInfo?, ModelInfo) -> String?
internal typealias LevelWidth = (Int, Int, Int) -> Int
internal typealias TightHead = (Boolean, Float, Float) -> Boolean
internal typealias LevelName = (String, UiLanguage) -> String

private val opus = ModelChoice("fixture", "opus", "Opus")
private val haiku = ModelChoice("fixture", "haiku", "Haiku")

private fun info(model: ModelChoice?, level: String?, vararg levels: String) =
    ModelInfo(current = model, thinkingLevel = level, thinkingLevels = levels.toList(), options = listOf(opus, haiku))

internal fun guardOfferedLevels(offered: OfferedLevels) {
    assertEquals("the engine's order", listOf("high", "off", "low"), offered(info(opus, "low", "high", "off", "low"), "main"))
    assertEquals("two are a choice", listOf("off", "high"), offered(info(opus, "off", "off", "high"), "main"))
    assertEquals("one is no choice", emptyList<String>(), offered(info(opus, "off", "off"), "main"))
    assertEquals("an older gateway sends none", emptyList<String>(), offered(info(opus, "high"), "main"))
    assertEquals("nothing is known yet", emptyList<String>(), offered(null, "main"))
    assertEquals("an agent has its own editor", emptyList<String>(), offered(info(opus, "low", "low", "high"), "agent-1"))
}

internal fun guardReplacedLevel(replaced: ReplacedLevel) {
    val before = info(opus, "max", "high", "max")
    assertEquals("the new model cannot use it", "high", replaced(before, info(haiku, "high", "low", "high")))
    assertEquals("also where no choice is left", "off", replaced(before, info(haiku, "off", "off")))
    assertNull("somebody chose another level", replaced(before, info(opus, "high", "high", "max")))
    assertNull("the same model lost the level", replaced(before, info(opus, "high", "low", "high")))
    assertNull("the new model can use the old level", replaced(before, info(haiku, "high", "high", "max")))
    assertNull("the level is the same", replaced(before, info(haiku, "max")))
    assertNull("the new model has no level", replaced(before, info(haiku, null)))
    assertNull("there was no level", replaced(info(opus, null), info(haiku, "high", "low", "high")))
    assertNull("the first answer changes nothing", replaced(null, info(haiku, "high", "low", "high")))
}

internal fun guardLevelWidth(budget: LevelWidth) {
    for (width in listOf(288, 328, 358, 688)) for (kept in listOf(0, 120, 217)) {
        assertEquals("width=$width kept=$kept", width - kept, budget(width, kept, 44))
    }
    assertEquals("one pixel above the least", 45, budget(262, 217, 44))
    assertEquals("the least for a finger", 44, budget(260, 217, 44))
    assertEquals("never less, also without any room", 44, budget(100, 217, 44))
}

internal fun guardTightHead(tight: TightHead) {
    assertEquals("a phone", true, tight(true, 390f, 1f))
    assertEquals("the boundary of the web", true, tight(true, 480f, 1f))
    assertEquals("above it", false, tight(true, 481f, 1f))
    assertEquals("larger text needs more room", true, tight(true, 720f, 1.5f))
    assertEquals("above that", false, tight(true, 721f, 1.5f))
    assertEquals("without a level there is room", false, tight(false, 390f, 1f))
}

internal fun guardLevelNames(name: LevelName) {
    val names = mapOf(
        "off" to ("Off" to "끄기"), "minimal" to ("Minimal" to "최소"), "low" to ("Low" to "낮음"), "medium" to ("Medium" to "보통"),
        "high" to ("High" to "높음"), "xhigh" to ("Very high" to "매우 높음"), "max" to ("Maximum" to "최대"),
    )
    for ((level, words) in names) assertEquals(level, words, name(level, UiLanguage.EN) to name(level, UiLanguage.KO))
    assertEquals("a level of a newer engine keeps its own word", "ultra", name("ultra", UiLanguage.KO))
}

private fun call(type: Class<*>, name: String, vararg args: Any?): Any? = try {
    type.declaredMethods.single { it.name == name }.invoke(null, *args)
} catch (e: InvocationTargetException) {
    throw e.targetException
}

private const val LEVELS = "dev.zigmini.app.ThinkingLevelKt"
private const val CHAT = "dev.zigmini.app.ui.ChatScreenKt"

/** One changed function of this feature with the guard that has to notice a change in it. */
internal class LevelMutator(
    target: String, name: String, equivalent: Map<Regex, String> = emptyMap(), private val check: (Class<*>) -> Unit,
) : CodeMutator(target, { it == name }, equivalent) {
    fun guard(bytes: ByteArray) = check(load(bytes))
}

@Suppress("UNCHECKED_CAST")
internal val OfferedLevelsMutator = LevelMutator(LEVELS, "offeredThinkingLevels") { type ->
    guardOfferedLevels { info, conv -> call(type, "offeredThinkingLevels", info, conv) as List<String> }
}
internal val ReplacedLevelMutator = LevelMutator(
    LEVELS, "replacedThinkingLevel",
    mapOf(Regex("""replacedThinkingLevel@ARETURN#[01]:returnNull""") to "these two are the early `return null`: they return the constant null already"),
) { type ->
    guardReplacedLevel { before, after -> call(type, "replacedThinkingLevel", before, after) as String? }
}
internal val LevelWidthMutator = LevelMutator(CHAT, "headerLevelMaxWidth") { type ->
    guardLevelWidth { width, kept, least -> call(type, "headerLevelMaxWidth", width, kept, least) as Int }
}
internal val LevelNameMutator = LevelMutator(CHAT, "thinkingLevelLabel") { type ->
    guardLevelNames { level, lang -> call(type, "thinkingLevelLabel", level, lang) as String }
}
internal val TightHeadMutator = LevelMutator(
    CHAT, "headerIsTight",
    mapOf(Regex("""headerIsTight@FCMP[LG]#0:toFCMP[LG]""") to "FCMPL and FCMPG differ only for NaN, and a measured width and a font scale are numbers"),
) { type ->
    guardTightHead { level, width, scale -> call(type, "headerIsTight", level, width, scale) as Boolean }
}

class ThinkingLevelGuardTest {
    @Test fun levelsAreOfferedInTheMainChatWhereThereIsAChoice() = guardOfferedLevels(::offeredThinkingLevels)
    @Test fun aLevelTheNewModelCannotUseIsToldAbout() = guardReplacedLevel(::replacedThinkingLevel)
    @Test fun theLevelKeepsRoomForAFinger() = guardLevelWidth(::headerLevelMaxWidth)
    @Test fun aNarrowHeadWithALevelIsTight() = guardTightHead(::headerIsTight)
    @Test fun theLevelsHaveTheNamesOfTheWeb() = guardLevelNames(::thinkingLevelLabel)
}
