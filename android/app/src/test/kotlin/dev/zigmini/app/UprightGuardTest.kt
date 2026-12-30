package dev.zigmini.app

import android.app.Activity
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.hardware.Sensor
import android.hardware.SensorManager
import android.os.Build
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSensor
import java.lang.reflect.InvocationTargetException

/** The rules of the upright phone in `Upright.kt` (improvement 927): the shipped functions or a code mutant of them. */
internal class UprightRules(
    val plainPhone: (folds: Boolean, displayWidthDp: Float) -> Boolean,
    val orientation: (plainPhone: Boolean) -> Int,
    val waits: (plainPhone: Boolean, orientation: Int, sharesScreen: Boolean) -> Boolean,
    val device: (activity: Activity, android: Int) -> Boolean,
)

internal val shippedUprightRules = UprightRules(::isPlainPhone, ::orientationOf, ::waitsForTurn, Activity::onPlainPhone)

/** Mutation guard 1: a plain phone is narrower than 600dp and does not fold; a device that folds is none at any width, closed (416dp) or open. */
internal fun guardPlainPhone(rules: UprightRules) {
    for (width in listOf(320f, 411f, 416f, 599.9f)) assertTrue("a phone of ${width}dp", rules.plainPhone(false, width))
    for (width in listOf(600f, 600.1f, 800f, Float.NaN)) assertFalse("a tablet of ${width}dp", rules.plainPhone(false, width))
    for (width in listOf(320f, 416f, 599.9f, 600f, 768f)) assertFalse("a device that folds, ${width}dp", rules.plainPhone(true, width))
}

/** Mutation guard 2: the app asks for upright on a plain phone only, and for nothing anywhere else. */
internal fun guardOrientation(rules: UprightRules) {
    assertEquals(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT, rules.orientation(true))
    assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, rules.orientation(false))
}

/** Mutation guard 3: only a plain phone that lies on its side is about to be turned, and only with the whole screen for the app. */
internal fun guardTurn(rules: UprightRules) {
    for (plainPhone in listOf(true, false)) for (sharesScreen in listOf(true, false)) for (orientation in 0..3) assertEquals(
        "plain phone $plainPhone, orientation $orientation, shares the screen $sharesScreen",
        plainPhone && !sharesScreen && orientation == Configuration.ORIENTATION_LANDSCAPE,
        rules.waits(plainPhone, orientation, sharesScreen),
    )
}

/** Mutation guard 4: a device is known by its display, upright or on its side, and by its hinge, which Android tells in two ways from API 30. */
internal fun guardDevices(rules: UprightRules) {
    fun plain(display: String, android: Int = Build.VERSION_CODES.VANILLA_ICE_CREAM, hingeFeature: Boolean = false, hingeSensor: Boolean = false): Boolean {
        RuntimeEnvironment.setQualifiers(display)
        val activity = Robolectric.buildActivity(Activity::class.java).get()
        shadowOf(activity.packageManager).setSystemFeature(PackageManager.FEATURE_SENSOR_HINGE_ANGLE, hingeFeature)
        if (hingeSensor) shadowOf(activity.getSystemService(SensorManager::class.java)).addSensor(ShadowSensor.newInstance(Sensor.TYPE_HINGE_ANGLE))
        return rules.device(activity, android)
    }
    assertTrue("a phone", plain("w411dp-h891dp-port-xxhdpi"))
    assertTrue("a phone on its side", plain("w891dp-h411dp-land-xxhdpi"))
    assertTrue("a phone with the first Android that tells of hinges", plain("w411dp-h891dp-port-xxhdpi", android = 30))
    assertFalse("a phone whose Android tells of no hinges", plain("w411dp-h891dp-port-xxhdpi", android = 29))
    assertFalse("a closed Fold, by its feature", plain("w416dp-h968dp-port-xxhdpi", hingeFeature = true))
    assertFalse("a closed Fold, by its sensor", plain("w416dp-h968dp-port-xxhdpi", hingeSensor = true))
    assertFalse("an open Fold", plain("w768dp-h856dp-port-xxhdpi", hingeFeature = true))
    assertFalse("a tablet", plain("w800dp-h1280dp-port-xhdpi"))
    assertFalse("a tablet on its side", plain("w1280dp-h800dp-land-xhdpi"))
}

internal fun uprightGuards(rules: UprightRules) {
    guardPlainPhone(rules)
    guardOrientation(rules)
    guardTurn(rules)
    guardDevices(rules)
}

private val UPRIGHT_RULES = setOf("isPlainPhone", "orientationOf", "waitsForTurn", "onPlainPhone")

internal object UprightMutator : CodeMutator("dev.zigmini.app.UprightKt", { it in UPRIGHT_RULES }, emptyMap()) {
    /** [bytes] as `UprightKt` in its own loader, called through reflection. */
    fun rules(bytes: ByteArray): UprightRules {
        val methods = load(bytes).declaredMethods.filter { it.name in UPRIGHT_RULES }.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? = try {
            methods.getValue(name).invoke(null, *args)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        return UprightRules(
            { folds, width -> call("isPlainPhone", folds, width) as Boolean },
            { plainPhone -> call("orientationOf", plainPhone) as Int },
            { plainPhone, orientation, sharesScreen -> call("waitsForTurn", plainPhone, orientation, sharesScreen) as Boolean },
            { activity, android -> call("onPlainPhone", activity, android) as Boolean },
        )
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class UprightGuardTest {
    @Test fun aPlainPhoneIsNarrowAndDoesNotFold() = guardPlainPhone(shippedUprightRules)

    @Test fun onlyAPlainPhoneAsksForUpright() = guardOrientation(shippedUprightRules)

    @Test fun onlyAPlainPhoneOnItsSideWaitsForTheTurn() = guardTurn(shippedUprightRules)

    @Test fun aHingeOrAWideDisplayIsNoPlainPhone() = guardDevices(shippedUprightRules)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = uprightGuards(UprightMutator.rules(UprightMutator.original))
}
