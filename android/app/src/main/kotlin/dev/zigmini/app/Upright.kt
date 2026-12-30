package dev.zigmini.app

import android.app.Activity
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.hardware.Sensor
import android.hardware.SensorManager
import android.os.Build
import com.journeyapps.barcodescanner.CaptureActivity

// A plain phone keeps the app upright (improvement 927). On its side with the keyboard open it has about 147dp left, and the header and the
// composer need about 190dp, so Send is out of reach (bug 926). A device that folds turns as before, closed too (the operator's decision of
// 2026-12-30), and so does a tablet.

/** A phone that does not fold. From 600dp Android speaks of a large screen, and Android 16 ignores there what an app asks for. */
internal fun isPlainPhone(folds: Boolean, displayWidthDp: Float): Boolean = !folds && displayWidthDp < 600f

/** What the app asks of the system. "Unspecified" is the same as not asking. */
internal fun orientationOf(plainPhone: Boolean): Int =
    if (plainPhone) ActivityInfo.SCREEN_ORIENTATION_PORTRAIT else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED

/** Whether the system is about to turn the app upright. It does not turn an app that shares the screen with another one. */
internal fun waitsForTurn(plainPhone: Boolean, orientation: Int, sharesScreen: Boolean): Boolean =
    plainPhone && orientation == Configuration.ORIENTATION_LANDSCAPE && !sharesScreen

/**
 * Whether this device is a plain phone. A closed Fold is as narrow as one (416dp), so the width alone does not tell; its hinge does. Android 10
 * and older cannot tell of a hinge: nothing is known there, and the app turns as before. The width is the display's, not the window's: beside
 * another app the window is narrow on a tablet too.
 */
internal fun Activity.onPlainPhone(android: Int = Build.VERSION.SDK_INT): Boolean {
    if (android < Build.VERSION_CODES.R) return false
    val folds = packageManager.hasSystemFeature(PackageManager.FEATURE_SENSOR_HINGE_ANGLE) ||
        getSystemService(SensorManager::class.java).getSensorList(Sensor.TYPE_HINGE_ANGLE).isNotEmpty()
    val display = windowManager.maximumWindowMetrics.bounds
    return isPlainPhone(folds, minOf(display.width(), display.height()) / resources.displayMetrics.density)
}

/** The QR scan of a plain phone. The library's own [CaptureActivity] lies on its side on every device; the manifest keeps this one upright. */
class PhoneScanActivity : CaptureActivity()
