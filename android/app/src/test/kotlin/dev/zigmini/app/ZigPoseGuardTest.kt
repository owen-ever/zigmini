package dev.zigmini.app

import dev.zigmini.app.ui.ZigPose
import dev.zigmini.app.ui.ZigState
import dev.zigmini.app.ui.zigPose
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.float
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The numbers of the poses (ui/ZigFigure.kt): the shipped `zigPose`, or a code mutant of it. */
internal typealias PoseRule = (ZigState, Float, Boolean) -> ZigPose

internal val shippedPoses: PoseRule = { state, q, calm -> zigPose(state, q, calm, ZigPose()) }

/** What `poseOf` of web/zig.js gives, field by field: the still pose of every state, and those that move at some seconds of their state. */
private val poses: JsonObject by lazy { Json.parseToJsonElement(File("../core/src/test/resources/zig-poses.json").readText()).jsonObject }

private fun guardPoses(list: String, rule: PoseRule) {
    val fields = poses.getValue("fields").jsonArray.map { it.jsonPrimitive.content }
    for (row in poses.getValue(list).jsonArray.map { it.jsonObject }) {
        val state = ZigState.entries.single { it.name.equals(row.getValue("state").jsonPrimitive.content, ignoreCase = true) }
        val q = row["q"]?.jsonPrimitive?.float
        val pose = rule(state, q ?: 9f, q == null).values()
        assertEquals(fields.size, pose.size)
        row.getValue("pose").jsonArray.forEachIndexed { i, number -> assertEquals("$state at $q s: ${fields[i]}", number.jsonPrimitive.float, pose[i], 0.0005f) }
    }
}

/** Mutation guard 1: the still pose of every state has the numbers of the web page. */
internal fun guardStillPoses(rule: PoseRule) = guardPoses("still", rule)

/** Mutation guard 2: so has every pose that moves, at eleven moments of it. */
internal fun guardMovingPoses(rule: PoseRule) = guardPoses("moving", rule)

internal fun poseGuards(rule: PoseRule) {
    guardStillPoses(rule)
    guardMovingPoses(rule)
}

internal object PoseMutator : CodeMutator("dev.zigmini.app.ui.ZigFigureKt", { it == "zigPose" }, mapOf(
    Regex("zigPose@LDC#\\d+:1\\.9to-1\\.9") to "the remainder of a division has the sign of the dividend, so q % -1.9 equals q % 1.9",
)) {
    /** The numbers written in the poses. The zeros beside them are mostly what the compiler hands `copy` in place of a field that keeps its value. */
    fun numbers() = all().filter { it.id.startsWith("zigPose@LDC") }
}

internal fun poseRuleOf(bytes: ByteArray): PoseRule {
    val method = PoseMutator.load(bytes).declaredMethods.single { it.name == "zigPose" }
    return { state, q, calm -> invoke(method, state, q, calm, ZigPose()) as ZigPose }
}

class ZigPoseGuardTest {
    @Test fun theStillPosesHaveTheNumbersOfTheWebPage() = guardStillPoses(shippedPoses)

    @Test fun theMovingPosesHaveTheNumbersOfTheWebPage() = guardMovingPoses(shippedPoses)

    @Test
    fun theMutantLoaderReproducesTheShippedPoses() {
        poseGuards(poseRuleOf(PoseMutator.original))
        assertTrue(PoseMutator.numbers().size > 100)
    }
}
