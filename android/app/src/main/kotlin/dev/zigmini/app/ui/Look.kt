package dev.zigmini.app.ui

import android.app.UiModeManager
import androidx.compose.runtime.staticCompositionLocalOf

/*
 * The look this device chose (work 52664c6d): its theme and its low-spec switch. Both belong to the device and not to a
 * gateway, so they are kept beside the gateway list (GatewayStore.KEY_THEME, KEY_LOW_SPEC) and stay through a gateway switch.
 *
 * The rule functions are written without inline helpers or default arguments on purpose: LookMutationTest mutates their
 * bytecode, and such helpers compile to constants no input can observe.
 */

/** The theme the user picked. [wire] is the word it is stored as, the same words as the web page's (web/look.js). */
enum class ThemeChoice(val wire: String) { System("system"), Light("light"), Dark("dark") }

/** The stored theme choice. No word, and a word this app does not know, is the device's own theme. */
internal fun themeChoiceOf(stored: String?): ThemeChoice {
    if (stored == ThemeChoice.Light.wire) return ThemeChoice.Light
    if (stored == ThemeChoice.Dark.wire) return ThemeChoice.Dark
    return ThemeChoice.System
}

/** Whether the dark palette shows: the user's choice decides, and the device's own setting only for [ThemeChoice.System]. */
internal fun darkThemeOf(choice: ThemeChoice, systemDark: Boolean): Boolean {
    if (choice == ThemeChoice.Light) return false
    if (choice == ThemeChoice.Dark) return true
    return systemDark
}

/**
 * The night mode the system is told for [choice]. The system draws the splash screen before the app runs, so it has to know
 * the choice itself; [UiModeManager.MODE_NIGHT_AUTO] leaves the app with the device's own setting.
 */
internal fun nightModeOf(choice: ThemeChoice): Int {
    if (choice == ThemeChoice.Light) return UiModeManager.MODE_NIGHT_NO
    if (choice == ThemeChoice.Dark) return UiModeManager.MODE_NIGHT_YES
    return UiModeManager.MODE_NIGHT_AUTO
}

/**
 * The low-spec switch of this device: a button is one plain colour with a line, and nothing moves on its own. [ZigTheme]
 * provides it from [dev.zigmini.app.UiState.lowSpec].
 */
val LocalLowSpec = staticCompositionLocalOf { false }
