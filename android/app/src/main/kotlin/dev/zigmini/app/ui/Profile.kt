package dev.zigmini.app.ui

import android.content.res.Configuration
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.vectorResource
import androidx.compose.ui.unit.dp
import dev.zigmini.app.R
import dev.zigmini.app.UiState
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.agentDisplayName
import dev.zigmini.core.userDisplayName

/**
 * The active gateway's profile as the screens show it (improvement 87): the agent's name and icon (null is the built-in
 * picture) and the user's name. [ZigApp] provides it; screens shown outside it see the defaults.
 */
data class ProfileLook(val agentName: String, val agentAvatar: ImageBitmap?, val userName: String)

internal fun profileLook(state: UiState) =
    ProfileLook(agentDisplayName(state.agentName, state.uiLanguage), state.agentAvatar, userDisplayName(state.nickname, state.uiLanguage))

/** Outside [ZigApp] the language is [LocalUiLanguage]'s default, English, so the default names are English too. */
val LocalProfile = compositionLocalOf { ProfileLook(agentDisplayName(null, UiLanguage.EN), null, userDisplayName(null, UiLanguage.EN)) }

/** The built-in picture for [size] dp: at 24dp and less Zig has a larger face and no mouth, so that its eyes and its bolt still read. */
internal fun builtInPicture(size: Int): Int = if (size <= 24) R.drawable.zigmini_profile_small else R.drawable.zigmini_profile

/**
 * The built-in Zig in the colours of the app's theme: on a light page its bolt is darker (`zig_bolt` in values and values-night).
 * The user may choose a theme that the device does not have, so the theme is told to the resources here.
 */
@Composable
private fun builtInZig(size: Int): ImageVector {
    val context = LocalContext.current
    val night = if (Zig.dark) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO
    return remember(context, night, size) {
        val look = Configuration(context.resources.configuration).apply { uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or night }
        ImageVector.vectorResource(null, context.createConfigurationContext(look).resources, builtInPicture(size))
    }
}

/** The agent's picture: [image] when the gateway has a custom icon, else the built-in Zig. */
@Composable
internal fun AgentAvatar(image: ImageBitmap?, name: String, modifier: Modifier = Modifier, size: Int = 36) {
    Box(modifier.size(size.dp)) {
        if (image != null) {
            Image(image, contentDescription = name, contentScale = ContentScale.Crop, modifier = Modifier.matchParentSize().clip(CircleShape).testTag("agent-avatar-custom"))
        } else {
            Image(builtInZig(size), contentDescription = name, modifier = Modifier.matchParentSize().testTag("agent-avatar-default"))
        }
    }
}
