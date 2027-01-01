package dev.zigmini.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** What is in the way of the camera (CameraHelp.kt): the shipped function or one code mutant, (camera, allowed, asks again) -> help. */
internal typealias CameraRule = (Boolean, Boolean, Boolean) -> CameraHelp?

private val EITHER = listOf(false, true)

/** Mutation guard 1: a phone without a camera has nothing to allow, whatever Android says of the permission. */
internal fun guardNoCamera(rule: CameraRule) {
    for (allowed in EITHER) for (asksAgain in EITHER) assertEquals("allowed: $allowed, asks again: $asksAgain", CameraHelp.NoCamera, rule(false, allowed, asksAgain))
}

/** Mutation guard 2: an allowed camera needs no help, so a fault of it is never called a missing permission; without the permission it counts whether the phone asks again. */
internal fun guardCameraPermission(rule: CameraRule) {
    for (asksAgain in EITHER) assertNull("asks again: $asksAgain", rule(true, true, asksAgain))
    assertEquals(CameraHelp.Ask, rule(true, false, true))
    assertEquals(CameraHelp.Settings, rule(true, false, false))
}

internal fun cameraHelpGuards(rule: CameraRule) {
    guardNoCamera(rule)
    guardCameraPermission(rule)
}

private const val CAMERA_TARGET = "dev.zigmini.app.CameraHelpKt"

internal object CameraHelpMutator : CodeMutator(CAMERA_TARGET, { it == "cameraHelpOf" }, nullReturns(CAMERA_TARGET) { it == "cameraHelpOf" }) {
    /** [bytes] as `CameraHelpKt` in its own loader, called through reflection. */
    fun ruleOf(bytes: ByteArray): CameraRule {
        val method = load(bytes).declaredMethods.single { it.name == "cameraHelpOf" }
        return { camera, allowed, asksAgain ->
            try {
                method.invoke(null, camera, allowed, asksAgain) as CameraHelp?
            } catch (e: InvocationTargetException) {
                throw e.targetException
            }
        }
    }
}

class CameraHelpGuardTest {
    @Test fun aPhoneWithoutACameraHasNothingToAllow() = guardNoCamera(::cameraHelpOf)

    @Test fun thePermissionCountsOnlyWhileItIsMissing() = guardCameraPermission(::cameraHelpOf)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = cameraHelpGuards(CameraHelpMutator.ruleOf(CameraHelpMutator.original))
}
