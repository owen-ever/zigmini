package dev.zigmini.app.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.compositionLocalOf
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage

val LocalUiLanguage = compositionLocalOf { UiLanguage.EN }

@Composable
@ReadOnlyComposable
fun tr(dict: Map<String, Pair<String, String>>, key: String, vararg params: Pair<String, String>): String =
    I18n.t(dict, key, LocalUiLanguage.current, *params)
