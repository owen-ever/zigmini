package dev.zigmini.app.ui

import android.os.Build

/**
 * Bug 84: Android 13 (API 33) and newer confirm every clipboard write with their own system notice, so the app shows
 * its own copy notice only below that (the Android guidance). The clipboard write itself happens on every version.
 */
fun showsAppCopyNotice(sdk: Int = Build.VERSION.SDK_INT): Boolean = sdk < Build.VERSION_CODES.TIRAMISU
