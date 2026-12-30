package dev.zigmini.app

import androidx.compose.ui.unit.Density
import dev.zigmini.app.ui.Hand
import dev.zigmini.app.ui.RadialSkills
import dev.zigmini.app.ui.arcFits
import dev.zigmini.app.ui.bandShows
import dev.zigmini.app.ui.plainShows
import dev.zigmini.app.ui.restShows
import dev.zigmini.app.ui.skillAbove
import dev.zigmini.app.ui.skillAside
import dev.zigmini.app.ui.skillReach
import dev.zigmini.app.ui.skillScale
import dev.zigmini.app.ui.skillShows
import dev.zigmini.app.ui.skillWay
import dev.zigmini.core.SendMode
import java.lang.reflect.InvocationTargetException
import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The places and the ways of the radial skill buttons in `ui/RadialSkills.kt`: the shipped functions or a code mutant of them. */
internal class RadialRules(
    val fits: (above: Float) -> Boolean,
    val aside: (place: Int, arc: Boolean) -> Float,
    val above: (place: Int, arc: Boolean) -> Float,
    val way: (shown: Float, place: Int, count: Int) -> Float,
    val reach: (way: Float) -> Float,
    val scale: (way: Float, picked: Boolean, gone: Float) -> Float,
    val shows: (way: Float, picked: Boolean, gone: Float) -> Float,
    val rest: (gone: Float) -> Float,
    val band: (shown: Float, gone: Float) -> Float,
    val plain: (shown: Float, gone: Float) -> Float,
)

internal val shippedRadialRules = RadialRules(
    ::arcFits, ::skillAside, ::skillAbove, ::skillWay, ::skillReach, ::skillScale, ::skillShows, ::restShows, ::bandShows, ::plainShows,
)

private fun near(what: String, expected: Float, found: Float) = assertEquals(what, expected, found, 0.006f)

/** Mutation guard 1: on the arc the buttons stand 124dp from the send button at 102 and 138 degrees, and in a row beside it past the stop button. */
internal fun guardPlaces(rules: RadialRules) {
    near("the first one, aside", 25.781f, rules.aside(0, true))
    near("the first one, above", 121.290f, rules.above(0, true))
    near("the next one, aside", 92.150f, rules.aside(1, true))
    near("the next one, above", 82.972f, rules.above(1, true))
    assertEquals("the row", listOf(124f, 200f), listOf(0, 1).map { rules.aside(it, false) })
    assertEquals("the row is level with the send button", listOf(0f, 0f), listOf(0, 1).map { rules.above(it, false) })
}

/** Mutation guard 2: the arc needs its first button and 4dp over it between the send button and the top. */
internal fun guardRoom(rules: RadialRules) {
    assertTrue("room to spare", rules.fits(400f))
    // The rule's own sum, in the rule's own order, so that the last bit is the same.
    val enough = 124f * sin(102f * PI.toFloat() / 180f) + 30f + 4f
    assertTrue("just enough room", rules.fits(enough))
    assertFalse("a little too low", rules.fits(155.27f))
    assertFalse("no room", rules.fits(0f))
}

/** Mutation guard 3: the second button sets out later and arrives with the first; both run a little past their places. */
internal fun guardWay(rules: RadialRules) {
    for (place in 0..1) {
        near("button $place at the start", 0f, rules.way(0f, place, 2))
        near("button $place at the end", 1f, rules.way(1f, place, 2))
    }
    near("the first one half way", 0.575f, rules.way(0.5f, 0, 2))
    near("the second one half way", 0.425f, rules.way(0.5f, 1, 2))
    near("one button alone waits for nothing", 0.5f, rules.way(0.5f, 0, 1))
    near("out of the send button", 0.3f, rules.reach(0f))
    near("half way", 1.0175f, rules.reach(0.5f))
    near("past its place", 1.0340f, rules.reach(0.7f))
    near("at its place", 1f, rules.reach(1f))
}

/** Mutation guard 4: a button grows as it comes, and only the picked one swells as it goes. */
internal fun guardScale(rules: RadialRules) {
    near("at the start", 0.5f, rules.scale(0f, false, 0f))
    near("half way", 0.75f, rules.scale(0.5f, true, 0f))
    near("at rest", 1f, rules.scale(1f, false, 0.3125f))
    near("picked, at its largest", 1.14f, rules.scale(1f, true, 0.3125f))
    near("picked, gone", 1f, rules.scale(1f, true, 1f))
}

/** Mutation guard 5: a button is there early on its way, what was not picked leaves at once, and the picked one last. */
internal fun guardShows(rules: RadialRules) {
    near("on its way", 0.45f, rules.shows(0.25f, false, 0f))
    near("at rest", 1f, rules.shows(1f, false, 0f))
    near("not picked, a quarter gone", 0.45f, rules.shows(1f, false, 0.25f))
    near("not picked, half gone", 0f, rules.shows(1f, false, 0.5f))
    near("picked, a third gone", 1f, rules.shows(1f, true, 0.35f))
    near("picked, further", 0.5f, rules.shows(1f, true, 0.725f))
    near("picked, gone", 0f, rules.shows(1f, true, 1f))
    near("picked on its way", 0.45f, rules.shows(0.25f, true, 0f))
    for ((gone, left) in listOf(0f to 1f, 0.25f to 0.45f, 0.5f to 0f, 1f to 0f)) near("the rest at $gone", left, rules.rest(gone))
}

/** Mutation guard 6: the band comes and goes with the menu, and so do Plain and the way that the two scroll buttons make. */
internal fun guardAround(rules: RadialRules) {
    for ((at, seen) in listOf((0f to 0f) to 0f, (0.25f to 0f) to 0.5f, (1f to 0f) to 1f, (1f to 0.25f) to 0.45f)) near("the band at $at", seen, rules.band(at.first, at.second))
    for ((at, seen) in listOf((0f to 0f) to 0f, (0.5f to 0f) to 0.875f, (1f to 0f) to 1f, (1f to 0.5f) to 0.125f, (1f to 1f) to 0f)) near("Plain at $at", seen, rules.plain(at.first, at.second))
}

/** The state of the menu in `ui/RadialSkills.kt` on a screen where a dp is a px: the shipped class or a code mutant of it. */
internal class RadialMenu(
    val tell: (offers: List<SendMode>, send: (SendMode?) -> Unit) -> Unit,
    val press: () -> Unit,
    val pick: (SendMode?) -> Unit,
    val close: () -> Unit,
    val open: () -> Boolean,
    val present: () -> Boolean,
    val modes: () -> List<SendMode>,
    val isPicked: (SendMode?) -> Boolean,
)

/** [plain]: the look where nothing moves, so a menu is gone as soon as it closes. */
internal fun shippedRadialMenu(plain: Boolean = true): RadialMenu {
    val menu = RadialSkills(plain, Density(1f), top = 0)
    return RadialMenu(
        { offers, send -> menu.tell(offers, Hand.Right, null, send) }, { menu.press() }, { menu.pick(it) }, { menu.close() },
        { menu.open }, { menu.present }, { menu.modes }, { menu.isPicked(it) },
    )
}

private val BOTH_MODES = listOf(SendMode.Ultra, SendMode.Swarm)

/** Mutation guard 7: the first press opens and sends nothing, and only the first press after that sends, however many follow. */
internal fun guardSendsOnce(menu: RadialMenu) {
    val sent = mutableListOf<SendMode?>()
    menu.tell(BOTH_MODES) { sent += it }
    assertFalse("closed at first", menu.open() || menu.present())
    menu.press()
    assertTrue("the first press opens", menu.open() && menu.present())
    assertTrue("and sends nothing", sent.isEmpty())
    menu.press()
    assertEquals("the second press on the same place is the plain send", listOf<SendMode?>(null), sent)
    assertFalse("it closes the menu", menu.open() || menu.present())
    menu.pick(null)
    menu.pick(SendMode.Swarm)
    assertEquals("a closed menu sends nothing", 1, sent.size)
    menu.press()
    menu.pick(SendMode.Swarm)
    menu.pick(SendMode.Ultra)
    assertEquals("the next opening sends once again", listOf(null, SendMode.Swarm), sent)
}

/** Mutation guard 8: with nothing on offer the press sends at once, and a menu that loses its offer closes without sending. */
internal fun guardOffer(menu: RadialMenu) {
    val sent = mutableListOf<SendMode?>()
    menu.tell(emptyList()) { sent += it }
    menu.press()
    assertFalse("nothing to open", menu.open())
    assertEquals("the press sends", listOf<SendMode?>(null), sent)
    menu.tell(BOTH_MODES) { sent += it }
    assertFalse("an offer alone opens nothing", menu.open())
    menu.press()
    assertEquals("Swarm stands first", listOf(SendMode.Swarm, SendMode.Ultra), menu.modes())
    menu.tell(listOf(SendMode.Ultra)) { sent += it }
    assertEquals("the one left takes the first place", listOf(SendMode.Ultra), menu.modes())
    menu.pick(SendMode.Swarm)
    assertTrue("a mode that is no longer on offer sends nothing and leaves the menu open", menu.open() && sent.size == 1)
    menu.tell(emptyList()) { sent += it }
    assertFalse("nothing is left to pick", menu.open())
    assertEquals("the buttons that leave stay as they were", listOf(SendMode.Ultra), menu.modes())
    assertEquals("and nothing was sent", 1, sent.size)
}

/** Mutation guard 9: a menu knows which button was picked, until it opens again. */
internal fun guardPicked(menu: RadialMenu) {
    fun picked() = (listOf<SendMode?>(null) + SendMode.entries).filter { menu.isPicked(it) }
    menu.tell(BOTH_MODES) {}
    menu.press()
    assertTrue("nothing yet", picked().isEmpty())
    menu.pick(SendMode.Ultra)
    assertEquals(listOf<SendMode?>(SendMode.Ultra), picked())
    menu.press()
    assertTrue("a new opening starts anew", picked().isEmpty())
    menu.pick(null)
    assertEquals(listOf<SendMode?>(null), picked())
    menu.press()
    menu.close()
    assertFalse("a menu that only closes", menu.open())
    assertTrue("has nothing picked", picked().isEmpty())
}

/** Mutation guard 10: the glass is still there to leave after its menu has closed, and takes nothing any more. */
internal fun guardLeaves(menu: RadialMenu) {
    val sent = mutableListOf<SendMode?>()
    menu.tell(BOTH_MODES) { sent += it }
    assertFalse("nothing to draw at first", menu.present())
    menu.press()
    assertTrue(menu.open() && menu.present())
    menu.close()
    assertFalse(menu.open())
    assertTrue("it is on its way back", menu.present())
    menu.pick(null)
    assertTrue("and sends nothing", sent.isEmpty())
}

internal fun menuGuards(menu: (plain: Boolean) -> RadialMenu) {
    guardSendsOnce(menu(true))
    guardOffer(menu(true))
    guardPicked(menu(true))
    guardLeaves(menu(false))
}

private val MENU_METHODS = setOf("tell", "press", "pick", "close", "leave", "isPicked", "getPresent")

/** Why a mutant of the menu changes nothing: `true` is stored by `Boolean.valueOf`, which only asks whether its argument is zero. */
private val MENU_EQUIVALENT = mapOf(Regex("press@ICONST_1#\\d+:1to2") to "2 is stored as true")

internal object RadialMenuMutator : CodeMutator("dev.zigmini.app.ui.RadialSkills", { it in MENU_METHODS }, MENU_EQUIVALENT) {
    /** A new menu of the class [bytes] in its own loader, called through reflection. */
    fun menu(bytes: ByteArray, plain: Boolean): RadialMenu {
        val type = load(bytes)
        val menu = type.constructors.single { it.parameterCount == 3 }.newInstance(plain, Density(1f), 0)
        fun call(name: String, vararg args: Any?): Any? = try {
            type.methods.single { it.name == name }.invoke(menu, *args)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        @Suppress("UNCHECKED_CAST")
        return RadialMenu(
            { offers, send -> call("tell", offers, Hand.Right, null, send) }, { call("press") }, { call("pick", it) }, { call("close") },
            { call("getOpen") as Boolean }, { call("getPresent") as Boolean }, { call("getModes") as List<SendMode> }, { call("isPicked", it) as Boolean },
        )
    }
}

internal fun radialGuards(rules: RadialRules) {
    guardPlaces(rules)
    guardRoom(rules)
    guardWay(rules)
    guardScale(rules)
    guardShows(rules)
    guardAround(rules)
}

private val RADIAL_RULES = setOf("arcFits", "skillAside", "skillAbove", "skillWay", "skillReach", "skillScale", "skillShows", "restShows", "bandShows", "plainShows")
private val RADIAL_PARTS = setOf("sine", "share", "eased")

private val RADIAL_EQUIVALENT = mapOf(
    Regex("arcFits@FCMP[LG]#\\d+:toFCMP[LG]") to "FCMPL and FCMPG differ only when an operand is NaN; a place on the screen is a finite number",
)

internal object RadialMutator : CodeMutator("dev.zigmini.app.ui.RadialSkillsKt", { it in RADIAL_RULES || it in RADIAL_PARTS }, RADIAL_EQUIVALENT) {
    /** [bytes] as `RadialSkillsKt` in its own loader, called through reflection. */
    fun rules(bytes: ByteArray): RadialRules {
        val methods = load(bytes).declaredMethods.filter { it.name in RADIAL_RULES }.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? = try {
            methods.getValue(name).invoke(null, *args)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        fun pair(name: String): (Float, Float) -> Float = { shown, gone -> call(name, shown, gone) as Float }
        return RadialRules(
            { call("arcFits", it) as Boolean }, { place, arc -> call("skillAside", place, arc) as Float }, { place, arc -> call("skillAbove", place, arc) as Float },
            { shown, place, count -> call("skillWay", shown, place, count) as Float }, { call("skillReach", it) as Float },
            { way, picked, gone -> call("skillScale", way, picked, gone) as Float }, { way, picked, gone -> call("skillShows", way, picked, gone) as Float },
            { call("restShows", it) as Float }, pair("bandShows"), pair("plainShows"),
        )
    }
}

class RadialSkillsGuardTest {
    @Test fun theButtonsStandOnTheArcOrInARow() = guardPlaces(shippedRadialRules)

    @Test fun theArcOpensOnlyWhereItHasRoom() = guardRoom(shippedRadialRules)

    @Test fun theSecondButtonFollowsTheFirst() = guardWay(shippedRadialRules)

    @Test fun onlyThePickedButtonSwells() = guardScale(shippedRadialRules)

    @Test fun whatWasNotPickedLeavesFirst() = guardShows(shippedRadialRules)

    @Test fun whatLiesAroundComesAndGoesWithTheMenu() = guardAround(shippedRadialRules)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = radialGuards(RadialMutator.rules(RadialMutator.original))

    @Test fun onlyTheFirstPressAfterAnOpeningSends() = guardSendsOnce(shippedRadialMenu())

    @Test fun withNothingOnOfferThePressSendsAtOnce() = guardOffer(shippedRadialMenu())

    @Test fun aMenuKnowsWhatWasPickedUntilItOpensAgain() = guardPicked(shippedRadialMenu())

    @Test fun theGlassIsThereUntilItHasLeft() = guardLeaves(shippedRadialMenu(plain = false))

    @Test fun theUnmutatedMenuLoadedApartPassesEveryGuard() = menuGuards { RadialMenuMutator.menu(RadialMenuMutator.original, it) }

    @Test
    fun theMutatorsFindMutantsInEveryRule() {
        val rules = RadialMutator.all().map { it.method.substringBefore('(') }.toSet()
        assertTrue("every rule has mutants: $rules", rules.containsAll(RADIAL_RULES))
        val menu = RadialMenuMutator.all().map { it.method.substringBefore('(') }.toSet()
        assertTrue("the presses have mutants: $menu", menu.containsAll(setOf("tell", "press", "pick", "close", "leave")))
    }
}
