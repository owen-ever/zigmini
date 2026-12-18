package dev.zigmini.app.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import dev.zigmini.app.R
import dev.zigmini.app.UiState
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.agentDisplayName
import dev.zigmini.core.avatarLetter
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

/** The agent's picture: [image] when the gateway has a custom icon, else the built-in `zigmini_profile`. */
@Composable
internal fun AgentAvatar(image: ImageBitmap?, name: String, modifier: Modifier = Modifier, size: Int = 36) {
    Box(modifier.size(size.dp)) {
        if (image != null) {
            Image(image, contentDescription = name, contentScale = ContentScale.Crop, modifier = Modifier.matchParentSize().clip(CircleShape).testTag("agent-avatar-custom"))
        } else {
            Image(painterResource(R.drawable.zigmini_profile), contentDescription = name, modifier = Modifier.matchParentSize().testTag("agent-avatar-default"))
        }
    }
}

@Composable
internal fun LetterAvatar(name: String, color: Color, size: Int = 36) {
    Box(Modifier.size(size.dp).clip(CircleShape).background(color), contentAlignment = Alignment.Center) {
        Text(avatarLetter(name), color = Color.White, fontWeight = FontWeight.Bold)
    }
}
