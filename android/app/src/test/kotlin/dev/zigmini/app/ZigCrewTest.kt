package dev.zigmini.app

import android.graphics.Paint
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Canvas
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.drawscope.CanvasDrawScope
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import dev.zigmini.app.ui.HubMotion
import dev.zigmini.app.ui.IncomingReports
import dev.zigmini.app.ui.ZigCrew
import dev.zigmini.app.ui.ZigDots
import dev.zigmini.app.ui.ZigFigure
import dev.zigmini.app.ui.ZigPose
import dev.zigmini.app.ui.ZigState
import dev.zigmini.app.ui.incomingReports
import dev.zigmini.app.ui.keyOf
import dev.zigmini.app.ui.newCards
import dev.zigmini.app.ui.sampleIcon
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs
import kotlin.math.roundToInt

/** Zig, the minis and the bolts between them (ui/ZigCrew.kt). The test is their clock: nothing here waits. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35])
class ZigCrewTest {
    private val crew = ZigCrew()
    private var board: WorkStatus? = null
    private var connected = false
    private var arrived = 0

    private fun work(id: String, state: WorkItemState, reported: Long = 0) =
        WorkStatusItem(WorkItemKind.Work, id, "main", id, state, "2026-12-30T00:00:00Z", reported = reported)

    /** The gateway sends these works, or, with [still], a phone whose animations are off gets them. */
    private fun show(vararg works: WorkStatusItem, still: Boolean = false) {
        val next = WorkStatus((board?.rev ?: 0) + 1, works.toList(), List(6) { works.getOrNull(it) })
        val before = board.takeIf { connected }
        val reports = before?.let { incomingReports(it, next) } ?: IncomingReports()
        val returned = reports.slotIndexes.map { keyOf(next.slots[it]!!) } + List(reports.offBoard) { null }
        board = next
        connected = true
        crew.onArrive = { arrived++ }
        crew.update(next.slots, null, newCards(before, next), returned, lost = false, still = still, dotted = false)
    }

    private fun loseTheConnection() {
        connected = false
        crew.update(board!!.slots, null, emptySet(), emptyList(), lost = true, still = false, dotted = false)
    }

    private fun run(seconds: Double) = repeat((seconds * 30).roundToInt()) { crew.step(1 / 30f) }

    private fun mini(id: String) = crew.minis.getValue("Work:$id").zig

    @Test
    fun zigThrowsABoltToANewRunningCardWhichSleepsUntilItComes() {
        show()
        show(work("a", WorkItemState.Running))
        run(0.6)
        assertTrue("Zig still holds the bolt", crew.flights.isEmpty())
        assertEquals(ZigState.Work, crew.hub.state)
        assertEquals(ZigState.Rest, mini("a").state)
        assertFalse(mini("a").hasBolt)
        run(0.2)
        assertEquals(listOf("Work:a" to false), crew.flights.map { it.key to it.back })
        run(0.65)
        assertTrue("the bolt has landed", crew.flights.isEmpty())
        assertEquals(ZigState.Work, mini("a").state)
        assertTrue(mini("a").hasBolt)
        assertEquals("Zig keeps its pose a moment longer", ZigState.Work, crew.hub.state)
        run(0.4)
        assertEquals(ZigState.Hand, crew.hub.state)
    }

    @Test
    fun severalNewCardsGetTheirBoltsOneAfterTheOther() {
        show()
        show(work("a", WorkItemState.Running), work("b", WorkItemState.Running))
        run(0.8)
        assertEquals(1, crew.flights.size)
        run(0.15)
        assertEquals(listOf<String?>("Work:a", "Work:b"), crew.flights.map { it.key })
    }

    @Test
    fun aCardThatChangesWhileItSleepsWakesUpInItsNewState() {
        show()
        show(work("a", WorkItemState.Running))
        run(0.8)
        show(work("a", WorkItemState.WaitingInput))
        assertEquals(ZigState.Rest, mini("a").state)
        run(0.7)
        assertEquals(ZigState.Call, mini("a").state)
    }

    @Test
    fun theFirstBoardAndTheFirstOneAfterAReconnectThrowNothing() {
        show(work("a", WorkItemState.Running))
        run(0.9)
        assertTrue(crew.flights.isEmpty())
        assertEquals(ZigState.Work, mini("a").state)
        loseTheConnection()
        run(1.0)
        show(work("a", WorkItemState.Running), work("b", WorkItemState.Running))
        assertEquals("b is there at once, with its bolt", ZigState.Work to true, mini("b").state to mini("b").hasBolt)
        run(0.9)
        assertTrue(crew.flights.isEmpty())
    }

    @Test
    fun zigKeepsItsPoseUntilTheBoltOfAReportIsBackAndThenShowsAFinishedWork() {
        show(work("a", WorkItemState.Running))
        run(2.0)
        assertEquals(ZigState.Hand, crew.hub.state)
        show(work("a", WorkItemState.Completed, reported = 1))
        assertEquals(listOf("Work:a" to true), crew.flights.map { it.key to it.back })
        run(0.5)
        assertEquals("the board is at rest, the bolt is not back", ZigState.Hand, crew.hub.state)
        assertEquals(0, arrived)
        run(0.2)
        assertEquals(ZigState.Done, crew.hub.state)
        assertEquals(1, arrived)
        run(1.5)
        assertEquals(ZigState.Done, crew.hub.state)
        run(0.3)
        assertEquals(ZigState.Rest, crew.hub.state)
    }

    @Test
    fun aLostConnectionClearsWhatIsOnItsWayAndEveryPose() {
        show(work("a", WorkItemState.Running))
        run(2.0)
        show(work("a", WorkItemState.Running, reported = 1), work("b", WorkItemState.Running), work("c", WorkItemState.Running))
        run(0.75)
        show(work("a", WorkItemState.Running, reported = 2), work("b", WorkItemState.Running), work("c", WorkItemState.Running))
        assertEquals("one bolt goes, one comes, one waits", 2, crew.flights.size)
        loseTheConnection()
        assertTrue(crew.flights.isEmpty())
        val poses = { listOf(crew.hub.state) + crew.minis.values.map { it.zig.state } }
        assertEquals(List(4) { ZigState.Lost }, poses())
        assertTrue("nobody waits for a bolt", crew.minis.values.all { it.zig.hasBolt && !it.asleep })
        run(3.0)
        assertTrue("the bolt that waited is not thrown", crew.flights.isEmpty())
        assertEquals(List(4) { ZigState.Lost }, poses())
    }

    @Test
    fun withAnimationsOffNothingFliesAndABoltInTheAirIsGone() {
        show()
        show(work("a", WorkItemState.Running))
        run(0.8)
        assertEquals(1, crew.flights.size)
        show(work("a", WorkItemState.Running, reported = 1), work("b", WorkItemState.Running), still = true)
        assertTrue(crew.flights.isEmpty())
        assertEquals(ZigState.Hand, crew.hub.state)
        for (id in listOf("a", "b")) assertEquals(id, ZigState.Work to true, mini(id).state to mini(id).hasBolt)
    }

    @Test
    fun aQuietBoardStandsAlsoWithFewPicturesASecond() {
        show()
        run(2.0)
        assertTrue(crew.quiet())
        repeat(300) { crew.step(0.1f) }
        assertEquals("the head of a sleeping Zig", -0.47f, crew.hub.pose.top, 0.03f)
        show(work("a", WorkItemState.Running))
        assertFalse(crew.quiet())
    }

    @Test
    fun aFigureThatStandsStillStopsNoOther() {
        val (stands, moves) = List(2) { ZigFigure(ZigState.Work) }
        stands.settle()
        val stood = stands.pose
        val before = moves.pose
        repeat(10) { moves.step(1 / 30f) }
        assertNotEquals(before, moves.pose)
        assertEquals(stood, stands.pose)
        repeat(10) { stands.step(1 / 30f) }
        assertNotEquals("it moves again as soon as it is told to", stood, stands.pose)
    }

    @Test
    fun aReportOfAWorkWithoutACardComesFromBelowTheDrawing() {
        show(work("a", WorkItemState.Waiting))
        crew.update(board!!.slots, null, emptySet(), listOf(null), lost = false, still = false, dotted = false)
        assertNull(crew.flights.single().key)
        assertFalse(crew.flights.single().back)
    }

    @Test
    fun noPictureOfTheHubHasMoreThan2325Dots() {
        val dots = ZigDots(ZigPose())
        val motion = HubMotion().apply { settle(working = false) }
        fun drawn(): Int {
            CanvasDrawScope().draw(Density(1f), LayoutDirection.Ltr, Canvas(ImageBitmap(200, 200)), Size(200f, 200f)) { dots.draw(this, motion, Paint(), 100f, 100f, 100f) }
            return dots.drawn
        }
        for (state in ZigState.entries) {
            dots.shapeTo(state, jump = false)
            assertTrue("on the way to $state: ${drawn()}", drawn() in 1..2325)
            dots.shapeTo(state, jump = true)
            assertTrue("$state: ${drawn()}", drawn() in 1900..2325)
        }
        assertTrue("a picture of the user's own", sampleIcon(IntArray(96 * 96) { -1 }, 96, 96).count in 1..2325)
    }

    @Test
    fun dotsThatTurnBackOnTheirWayDoNotJump() {
        val figure = ZigFigure(ZigState.Wait).apply { settle() }
        val dots = ZigDots(ZigPose()).apply { shapeTo(ZigState.Wait, jump = true) }
        fun height(): Float {
            val picture = ImageBitmap(200, 200)
            CanvasDrawScope().draw(Density(1f), LayoutDirection.Ltr, Canvas(picture), Size(200f, 200f)) {
                dots.draw(this, HubMotion().apply { settle(working = false) }, Paint().apply { strokeCap = Paint.Cap.ROUND }, 100f, 100f, 100f)
            }
            val pixels = IntArray(200 * 200).also { picture.readPixels(it) }
            return pixels.indices.filter { pixels[it] ushr 24 > 100 }.map { it / 200 }.average().toFloat()
        }
        dots.shapeTo(ZigState.Call, jump = false)
        repeat(10) { dots.step(1 / 30f, figure) }
        val before = height()
        dots.shapeTo(ZigState.Wait, jump = false)
        assertTrue("the middle of the figure went from $before to ${height()}", abs(height() - before) < 1.5f)
    }
}
