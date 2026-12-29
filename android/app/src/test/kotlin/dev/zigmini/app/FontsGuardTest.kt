package dev.zigmini.app

import dev.zigmini.core.FontLimits
import dev.zigmini.core.GatewayFont
import dev.zigmini.core.GatewayFonts
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.fontPath
import dev.zigmini.core.fontWeights
import dev.zigmini.core.gatewayFontsOf
import dev.zigmini.core.isFontId
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException

internal class FontRules(
    val state: (JsonElement?) -> GatewayFonts?,
    val id: (String) -> Boolean,
    val weights: (List<Int>) -> List<Int>,
    val path: (String, String) -> String?,
)
internal val shippedFonts = FontRules(::gatewayFontsOf, ::isFontId, ::fontWeights, ::fontPath)

private val ID = "0123456789abcdef".repeat(2)
private val FONT = """{"id":"$ID","name":"Nanum","format":"ttf","size":9,"weights":null}"""
private fun fontsJson(selected: String = "null", fonts: String = FONT, limits: String = """{"maxBytes":1,"maxFonts":10}""") =
    GatewayJson.parseToJsonElement("""{"selected":$selected,"fonts":[$fonts],"limits":$limits}""")

internal fun guardFontState(rule: FontRules) {
    val font = GatewayFont(ID, "Nanum", "ttf", 9, null)
    assertEquals(GatewayFonts(null, listOf(font), FontLimits(1, 10)), rule.state(fontsJson()))
    assertEquals(GatewayFonts(ID, emptyList(), FontLimits(1, 10)), rule.state(fontsJson("\"$ID\"", "")))
    val variable = FONT.replace("\"weights\":null", "\"weights\":[100,900]").replace("ttf", "otf")
    assertEquals(listOf(font, font.copy(format = "otf", weights = listOf(100, 900))), rule.state(fontsJson(fonts = "$FONT,$variable"))?.fonts)
}

internal fun guardFontStateShape(rule: FontRules) {
    assertNull(rule.state(null))
    for (text in listOf("null", "[]", "1", "\"x\"", "{}", """{"selected":null}""", """{"selected":null,"fonts":[]}""")) {
        assertNull(text, rule.state(GatewayJson.parseToJsonElement(text)))
    }
    for (bad in listOf("\"\"", "\"../x\"", "\"${ID.uppercase()}\"", "[]")) assertNull(bad, rule.state(fontsJson(bad)))
    for (bad in listOf("0", "-1", "\"x\"")) assertNull(bad, rule.state(fontsJson(limits = """{"maxBytes":$bad,"maxFonts":10}""")))
}

/** One bad font spoils the state, wherever it stands in the list. */
internal fun guardFontEntries(rule: FontRules) {
    val bad = listOf(
        FONT.replace(ID, "../x"), FONT.replace("Nanum", " "), FONT.replace("ttf", "woff2"), FONT.replace("\"size\":9,", ""),
        FONT.replace("null", "[]"), FONT.replace("null", "[400]"), FONT.replace("null", "[900,100]"), FONT.replace("null", "[1,2,3]"),
    )
    for (font in bad) {
        assertNull(font, rule.state(fontsJson(fonts = font)))
        assertNull("after a good one: $font", rule.state(fontsJson(fonts = "$FONT,$font")))
    }
    assertNotNull("one weight as a range", rule.state(fontsJson(fonts = FONT.replace("null", "[400,400]"))))
}

internal fun guardFontIds(rule: FontRules) {
    assertTrue(rule.id(ID))
    for (bad in listOf("", ID.dropLast(1), ID + "0", ID.uppercase(), "g".repeat(32), "$ID\n", "../" + ID.drop(3))) assertFalse(bad, rule.id(bad))
}

internal fun guardFontPaths(rule: FontRules) {
    val gateway = "a".repeat(32)
    assertEquals("$gateway/$ID", rule.path(gateway, ID))
    assertNull(rule.path("../x", ID))
    assertNull(rule.path(gateway, "../x"))
}

internal fun guardFontWeights(rule: FontRules) {
    assertEquals(listOf(100, 200, 300, 400, 500, 600, 700, 800, 900), rule.weights(listOf(100, 900)))
    assertEquals(listOf(300, 400, 500, 600, 700), rule.weights(listOf(300, 700)))
    assertEquals(listOf(350, 400, 450), rule.weights(listOf(350, 450)))
    assertEquals(listOf(400), rule.weights(listOf(400, 400)))
    assertEquals("an axis wider than the steps", 100 to 900, rule.weights(listOf(1, 1000)).let { it.first() to it.last() })
}

internal fun guardFonts(rule: FontRules) {
    guardFontState(rule); guardFontStateShape(rule); guardFontEntries(rule); guardFontIds(rule); guardFontPaths(rule); guardFontWeights(rule)
}

/** [current]: the picked font of a state with this pick and these fonts. */
internal fun guardCurrentFont(current: (String?, List<GatewayFont>) -> GatewayFont?) {
    val first = GatewayFont(ID, "First", "ttf", 9, null)
    val second = first.copy(id = "f".repeat(32), name = "Second")
    assertEquals(first, current(first.id, listOf(first, second)))
    assertEquals(second, current(second.id, listOf(first, second)))
    assertNull("no pick", current(null, listOf(first, second)))
    assertNull("a pick that the list lacks", current(second.id, listOf(first)))
    assertNull(current(first.id, emptyList()))
}

/** Code mutants of the font rules in core `Fonts.kt`, for [FontsMutationTest]. */
internal object FontsMutator : CodeMutator(
    "dev.zigmini.core.FontsKt",
    { it in setOf("gatewayFontsOf", "isFontId", "isUsableFont", "isWeightRange", "fontWeights", "fontPath") },
    mapOf(
        Regex("gatewayFontsOf@IFEQ#1:negate") to "skips the empty-list shortcut inside all(); its loop also gives true for an empty list",
        Regex("fontWeights@BIPUSH#1:10to(9|11)") to "only the first capacity of the list that map() fills; the list grows as needed",
    ),
) {
    fun rules(bytes: ByteArray): FontRules {
        val methods = load(bytes).declaredMethods.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? = try {
            methods.getValue(name).invoke(null, *args)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        @Suppress("UNCHECKED_CAST")
        return FontRules(
            { call("gatewayFontsOf", it) as GatewayFonts? },
            { call("isFontId", it) as Boolean },
            { call("fontWeights", it) as List<Int> },
            { gateway, id -> call("fontPath", gateway, id) as String? },
        )
    }
}

/** Code mutants of [GatewayFonts.current], for [FontsMutationTest]. */
internal object CurrentFontMutator : CodeMutator("dev.zigmini.core.GatewayFonts", { it == "getCurrent" }, emptyMap()) {
    fun current(bytes: ByteArray): (String?, List<GatewayFont>) -> GatewayFont? {
        val type = load(bytes)
        val make = type.getConstructor(String::class.java, List::class.java, FontLimits::class.java)
        val read = type.getMethod("getCurrent")
        return { selected, fonts ->
            try {
                read.invoke(make.newInstance(selected, fonts, FontLimits(1, 10))) as GatewayFont?
            } catch (e: InvocationTargetException) {
                throw e.targetException
            }
        }
    }
}

class FontsGuardTest {
    @Test fun aStateKeepsItsPickItsFontsAndTheirWeights() = guardFontState(shippedFonts)
    @Test fun anAnswerThatIsNotAStateIsRefused() = guardFontStateShape(shippedFonts)
    @Test fun oneBadFontRefusesTheState() = guardFontEntries(shippedFonts)
    @Test fun onlyThirtyTwoHexDigitsAreAFontId() = guardFontIds(shippedFonts)
    @Test fun onlySafeIdsMakeAFileName() = guardFontPaths(shippedFonts)
    @Test fun thePickIsTheListedFontOrTheDefault() = guardCurrentFont { selected, fonts -> GatewayFonts(selected, fonts, FontLimits(1, 10)).current }
    @Test fun weightsStayInsideTheFontsOwnRange() = guardFontWeights(shippedFonts)
    @Test fun theUnmutatedClassesLoadedApartPassTheGuards() {
        guardFonts(FontsMutator.rules(FontsMutator.original))
        guardCurrentFont(CurrentFontMutator.current(CurrentFontMutator.original))
    }
}
