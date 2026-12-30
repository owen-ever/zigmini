package dev.zigmini.app

import androidx.compose.ui.Alignment
import dev.zigmini.app.ui.Hand
import dev.zigmini.app.ui.clipMenuX
import dev.zigmini.app.ui.handCorner
import dev.zigmini.app.ui.handOf
import dev.zigmini.app.ui.handX
import dev.zigmini.app.ui.mineRoom
import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** The rules of the hand in `ui/Hand.kt` (improvement 900): the shipped functions or a code mutant of them. */
internal class HandRules(
    val stored: (String?) -> Hand,
    val x: (hand: Hand, x: Int, size: Int, width: Int) -> Int,
    val corner: (Hand) -> Alignment,
    val menu: (hand: Hand, clipLeft: Int, clipRight: Int, menu: Int, window: Int) -> Int,
    val mine: (hand: Hand, side: Hand, page: Float, nav: Float, size: Float) -> Float,
)

internal val shippedHandRules = HandRules(::handOf, ::handX, ::handCorner, ::clipMenuX, ::mineRoom)

/** Mutation guard 1: a stored word is the hand it names; no word and a word this app does not know are the right hand, as before the choice was there. */
internal fun guardStoredHand(rules: HandRules) {
    assertEquals(Hand.Left, rules.stored("left"))
    for (word in listOf("right", null, "", "Left", "LEFT", " left", "left ", "both", "1")) assertEquals("stored: $word", Hand.Right, rules.stored(word))
    for (kept in Hand.entries) assertEquals("what was stored reads back", kept, rules.stored(kept.wire))
}

/** Mutation guard 2: the right hand leaves a place as it is, and the left hand has as much room before it as the right hand has after it. */
internal fun guardMirroredPlace(rules: HandRules) {
    for ((x, size, width) in listOf(Triple(0, 77, 304), Triple(85, 44, 304), Triple(260, 44, 304), Triple(3, 5, 8), Triple(0, 304, 304))) {
        assertEquals("right hand, $size at $x of $width", x, rules.x(Hand.Right, x, size, width))
        val left = rules.x(Hand.Left, x, size, width)
        assertEquals("left hand, $size at $x of $width", width - (x + size), left)
        assertEquals("the mirror image of the mirror image", x, rules.x(Hand.Left, left, size, width))
    }
}

/** Mutation guard 3: what floats over the messages stands in the lower corner on the side of the hand. */
internal fun guardCorner(rules: HandRules) {
    assertEquals(Alignment.BottomEnd, rules.corner(Hand.Right))
    assertEquals(Alignment.BottomStart, rules.corner(Hand.Left))
}

/** Mutation guard 4: the menu keeps to the edge of the clip that the hand names, and to the window where it would leave it. */
internal fun guardClipMenu(rules: HandRules) {
    fun at(hand: Hand, clip: IntRange, menu: Int = 280, window: Int = 900) = rules.menu(hand, clip.first, clip.last, menu, window)
    assertEquals("room on both sides, right hand", 400, at(Hand.Right, 400..444))
    assertEquals("room on both sides, left hand", 164, at(Hand.Left, 400..444))
    assertEquals("right hand near the right edge", 80, at(Hand.Right, 113..157, window = 360))
    assertEquals("left hand near the left edge", 0, at(Hand.Left, 203..247, window = 360))
    assertEquals("the right hand's menu has its room to the last pixel", listOf(619, 620, 620), listOf(619, 620, 621).map { at(Hand.Right, it..it + 44) })
    assertEquals("the left hand's menu has its room to the last pixel", listOf(1, 0, 0), listOf(281, 280, 279).map { at(Hand.Left, it - 44..it) })
    assertEquals("a window narrower than the menu shows its beginning", listOf(0, 0), Hand.entries.map { at(it, 100..144, window = 200) })
}

/** Mutation guard 5 (improvement 919): on the side of the hand my messages go to the middle of the scroll buttons, on the other side to the page. */
internal fun guardMineRoom(rules: HandRules) {
    for ((nav, size) in listOf(16f to 44f, 0f to 44f, 16f to 2f, 5f to 60f)) for ((hand, other) in listOf(Hand.Left to Hand.Right, Hand.Right to Hand.Left)) {
        val line = rules.mine(hand, hand, 18f, nav, size)
        assertEquals("$hand, a button of $size at $nav: as much of it before the line as after it", line - nav, nav + size - line, 0f)
        assertEquals("$hand, the other side, a button of $size at $nav", 18f, rules.mine(hand, other, 18f, nav, size), 0f)
    }
}

internal fun handGuards(rules: HandRules) {
    guardStoredHand(rules)
    guardMirroredPlace(rules)
    guardCorner(rules)
    guardClipMenu(rules)
    guardMineRoom(rules)
}

private val HAND_RULES = setOf("handOf", "handX", "handCorner", "clipMenuX", "mineRoom")

internal object HandMutator : CodeMutator("dev.zigmini.app.ui.HandKt", { it in HAND_RULES }, emptyMap()) {
    /** [bytes] as `HandKt` in its own loader, called through reflection; [Hand] comes from the test class path. */
    fun rules(bytes: ByteArray): HandRules {
        val methods = load(bytes).declaredMethods.filter { it.name in HAND_RULES }.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? = try {
            methods.getValue(name).invoke(null, *args)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        return HandRules(
            { call("handOf", it) as Hand }, { hand, x, size, width -> call("handX", hand, x, size, width) as Int }, { call("handCorner", it) as Alignment },
            { hand, clipLeft, clipRight, menu, window -> call("clipMenuX", hand, clipLeft, clipRight, menu, window) as Int },
            { hand, side, page, nav, size -> call("mineRoom", hand, side, page, nav, size) as Float },
        )
    }
}

class HandGuardTest {
    @Test fun aStoredWordIsItsHandAndAnyOtherWordIsTheRightOne() = guardStoredHand(shippedHandRules)

    @Test fun thePlacesOfTheLeftHandAreTheMirrorImageOfTheRightOnes() = guardMirroredPlace(shippedHandRules)

    @Test fun whatFloatsStandsInTheCornerOfTheHand() = guardCorner(shippedHandRules)

    @Test fun theMenuOfTheClipKeepsToTheEdgeOfTheHandAndToTheWindow() = guardClipMenu(shippedHandRules)

    @Test fun myMessagesGoToTheMiddleOfTheScrollButtonsOnTheirSide() = guardMineRoom(shippedHandRules)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = handGuards(HandMutator.rules(HandMutator.original))
}
