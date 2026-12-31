package dev.zigmini.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.GatewayFailure
import dev.zigmini.app.MorePage
import dev.zigmini.app.UiState
import dev.zigmini.core.I18n
import dev.zigmini.core.strings.GatewayFailureStrings
import dev.zigmini.core.strings.ScreensStrings

/**
 * The whole screen while the gateway in use cannot be reached: what happened as its title, why, the row that names this
 * gateway and opens the list of the others, and the two ways on, which stay on the screen whatever failed and however many
 * gateways there are: to try again, and to enroll this device again, because nothing else leads to the enrollment from here.
 * A quiet line under them says when to enroll again, and that the enrollment of now stays until then.
 * It is the flat page of the other screens, with the title of a page.
 */
@Composable
internal fun UnreachableGateway(state: UiState, actions: AppActions, failure: GatewayFailure) {
    val language = LocalUiLanguage.current
    val reason = when (failure) {
        is GatewayFailure.Http -> I18n.t(GatewayFailureStrings, "gateway.failure.Http", language, "status" to failure.status.toString())
        is GatewayFailure.Reason -> I18n.t(GatewayFailureStrings, "gateway.failure.${failure.name}", language)
    }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            I18n.t(GatewayFailureStrings, "gateway.failure.title", language),
            color = Zig.strong, fontSize = 22.sp, lineHeight = 29.sp, letterSpacing = (-0.3).sp, fontWeight = FontWeight.ExtraBold, textAlign = TextAlign.Center,
            modifier = Modifier.semantics { heading() },
        )
        Text(reason, color = Zig.muted, fontSize = 15.sp, lineHeight = 22.sp, textAlign = TextAlign.Center)
        // A place as wide as the list: the list opens in the middle of the page, under the row.
        StatusGatewayPicker(state, actions.selectGateway, Modifier.width(GATEWAY_LIST_WIDTH))
        PillButton(
            I18n.t(ScreensStrings, "screens.retry", language), ButtonKind.Main,
            modifier = Modifier.testTag("gateway-unreachable-retry"), onClick = actions.refresh,
        )
        PillButton(I18n.t(GatewayFailureStrings, "gateway.failure.enrollAgain", language), ButtonKind.Plain, modifier = Modifier.testTag("gateway-unreachable-enroll")) {
            actions.openMore(MorePage.Gateway)
        }
        Text(
            I18n.t(GatewayFailureStrings, "gateway.failure.enrollHint", language), color = Zig.muted, fontSize = 12.sp, lineHeight = 18.sp,
            textAlign = TextAlign.Center, modifier = Modifier.testTag("gateway-unreachable-hint"),
        )
    }
}
