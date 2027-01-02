package dev.zigmini.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.AppPage
import dev.zigmini.app.BuildConfig
import dev.zigmini.app.CameraHelp
import dev.zigmini.app.EnrollWait
import dev.zigmini.app.UiState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.VoiceStatusView
import dev.zigmini.core.pendingQuestionsText
import dev.zigmini.core.strings.MorePageStrings
import dev.zigmini.core.updateConfirmText
import dev.zigmini.core.voiceStatusViewOf

/*
 * Enrollment and the gateway screen (work 52664c6d divided ui/Screens.kt): the first screen of a phone without a usable
 * gateway, the wait for the computer, and the gateway screen of the More page, which has the same list and the same
 * enrollment. They are drawn with the parts of the screens of More (ui/More.kt): groups, rows and lines on the flat page.
 *
 * The two rule functions are written without inline helpers or default arguments on purpose: MorePagesMutationTest
 * mutates their bytecode, and such helpers compile to constants no input can observe.
 */

/** What the version row of the gateway screen offers beside the version: nothing, the update, a running one, or the questions that hold it. */
enum class GatewayUpdateOffer { None, Update, Busy, Held }

/**
 * The offer of the version row. [known]: the gateway named a newer version and its notice is not closed. [updatable]: the
 * gateway can update this install itself. A running update comes before the inbox questions ([waiting]) that hold a new one.
 */
internal fun gatewayUpdateOffer(known: Boolean, updatable: Boolean, busy: Boolean, waiting: Int): GatewayUpdateOffer {
    if (!known) return GatewayUpdateOffer.None
    if (!updatable) return GatewayUpdateOffer.None
    if (busy) return GatewayUpdateOffer.Busy
    if (waiting > 0) return GatewayUpdateOffer.Held
    return GatewayUpdateOffer.Update
}

/**
 * Whether the enrollment by hand can be sent: nothing else runs, there is a token, and there is an address or the token is
 * a whole `zigmini://` text, which carries its own.
 */
internal fun enrollReady(busy: Boolean, server: String, token: String): Boolean {
    if (busy) return false
    if (token.isBlank()) return false
    if (!server.isBlank()) return true
    return token.trim().startsWith("zigmini://", false)
}

/**
 * The only thing on the screen while the computer has not answered; Cancel and Back lead to the screen from before the scan.
 * The number to compare with the computer's stays the largest thing on it.
 */
@Composable
internal fun EnrollWaitScreen(wait: EnrollWait, cancel: () -> Unit) {
    BackHandler(onBack = cancel)
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp).testTag("enroll-wait"),
        verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(sx("screens.pair.approveHint"), color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp, textAlign = TextAlign.Center)
        Text(wait.code, color = Zig.strong, fontSize = 44.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 8.sp, modifier = Modifier.testTag("code"))
        wait.msLeft?.let { MoreHint(sx("screens.pair.timeLeft", "minutes" to ((it + 59_999) / 60_000).toString())) }
        wait.message?.let {
            Text(it, color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp, textAlign = TextAlign.Center, modifier = Modifier.testTag("enroll-wait-message"))
        }
        PillButton(sx("screens.cancel"), ButtonKind.Plain, modifier = Modifier.testTag("enroll-cancel"), onClick = cancel)
    }
}

/** At the top, where the wait was: how an enrollment ended must be visible without scrolling. */
@Composable
private fun PairingMessage(message: String?) {
    message?.let {
        Text(it, color = Zig.text, fontSize = 15.sp, lineHeight = 22.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().testTag("pairing-message"))
    }
}

/**
 * The whole screen while no gateway is usable: what to do as its title, and the enrollment as the gateway screen of More
 * has it. It has no page bar and no way back.
 */
@Composable
fun PairingScreen(state: UiState, actions: AppActions) {
    Column(Modifier.fillMaxSize()) {
        TitleHead(if (state.gateways.isEmpty()) sx("screens.pair.title") else sx("screens.pair.gateways"))
        Box(Modifier.weight(1f).fillMaxWidth()) {
            MorePageColumn("pairing-page") {
                PairingMessage(state.pairingMessage)
                GatewayEnrollment(state, actions)
            }
        }
        state.notice?.let { NoticeBar(it, state, actions.dismissNotice, Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) }
    }
}

/**
 * The gateway screen of the More page: the enrolled gateways and a new enrollment, then the versions with the update of
 * the gateway in use, and its voice where it can have one.
 */
@Composable
internal fun GatewayPage(state: UiState, actions: AppActions) {
    MorePageColumn("gateway-page") {
        PairingMessage(state.pairingMessage)
        GatewayEnrollment(state, actions)
        GatewayVersions(state, actions)
        voiceStatusViewOf(state.voiceInstall, state.voiceAvailable, state.onWindows)?.let { VoiceStatusGroup(it, "voice-status", install = true) }
    }
}

/**
 * Why the QR code cannot be scanned, how to change that and how to enroll without it, with the button that leads there under each (improvement 1064).
 * The hint about the enrollment by hand gives it its place, so its words are the last part here. TalkBack reads it when it comes.
 */
@Composable
private fun CameraHelpBox(help: CameraHelp, busy: Boolean, actions: AppActions, byHand: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().background(Zig.deep, RoundedCornerShape(12.dp)).padding(14.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag("camera-help"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            sx("screens.pair.camera.title"), color = Zig.strong, fontSize = 15.sp, lineHeight = 21.sp, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.semantics { heading() },
        )
        when (help) {
            CameraHelp.Ask -> {
                CameraHelpText(sx("screens.pair.camera.ask"))
                PillButton(sx("screens.pair.camera.ask.button"), ButtonKind.Plain, enabled = !busy, modifier = Modifier.testTag("camera-ask"), onClick = actions.scanQr)
            }
            CameraHelp.Settings -> {
                CameraHelpText(sx("screens.pair.camera.settings"))
                PillButton(sx("screens.pair.camera.settings.button"), ButtonKind.Plain, modifier = Modifier.testTag("camera-settings"), onClick = actions.openCameraSettings)
            }
            CameraHelp.NoCamera -> CameraHelpText(sx("screens.pair.camera.none"))
        }
        CameraHelpText(sx("screens.pair.manualHint"))
        PillButton(sx("screens.pair.camera.manual.button"), ButtonKind.Plain, modifier = Modifier.testTag("camera-manual"), onClick = byHand)
    }
}

@Composable
private fun CameraHelpText(text: String) = Text(text, color = Zig.text, fontSize = 13.sp, lineHeight = 20.sp)

/**
 * The enrolled gateways (switch, remove), QR enrollment and enrollment by hand (address and a pasted token). It stands in
 * the column of the first screen and in that of the gateway screen of More.
 */
@Composable
private fun GatewayEnrollment(state: UiState, actions: AppActions) {
    var server by rememberSaveable(state.serverUrl) { mutableStateOf(state.serverUrl) }
    var token by rememberSaveable { mutableStateOf("") }
    var removing by rememberSaveable { mutableStateOf<String?>(null) }
    val tokenField = remember { FocusRequester() }
    if (state.gateways.isNotEmpty()) {
        MoreGroup(tr(MorePageStrings, "more.gateway.list")) {
            for (entry in state.gateways) row {
                GatewayRow(
                    entry, state, removing == entry.gatewayId,
                    select = { actions.selectGateway(entry.gatewayId) },
                    askRemove = { removing = entry.gatewayId },
                    remove = {
                        removing = null
                        actions.removeGateway(entry.gatewayId)
                    },
                )
            }
        }
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        MoreGroupTitle(tr(MorePageStrings, "more.gateway.enroll"))
        MoreLabelButton(sx("screens.pair.scan"), ButtonKind.Main, Modifier.fillMaxWidth().testTag("scan"), ZigIcons.QrCode, enabled = !state.busy, large = true) { actions.scanQr() }
        Swapping(state.cameraHelp, opens = state.cameraHelp != null) { help ->
            if (help == null) MoreHint(sx("screens.pair.manualHint")) else CameraHelpBox(help, state.busy, actions) { tokenField.requestFocus() }
        }
        DisableSelection {
            OutlinedTextField(
                value = server,
                onValueChange = { server = it },
                label = { Text(sx("screens.pair.address")) },
                singleLine = true,
                colors = fieldColors(),
                shape = MoreFieldShape,
                modifier = Modifier.fillMaxWidth().testTag("server"),
            )
        }
        SecretField {
            OutlinedTextField(
                value = token,
                onValueChange = { token = it },
                label = { Text(sx("screens.pair.token")) },
                singleLine = true,
                colors = fieldColors(),
                shape = MoreFieldShape,
                modifier = Modifier.fillMaxWidth().focusRequester(tokenField).testTag("token"),
            )
        }
        MoreLabelButton(
            sx("screens.pair.enroll"), ButtonKind.Plain, Modifier.fillMaxWidth().testTag("enroll"),
            enabled = enrollReady(state.busy, server, token), large = true,
        ) { actions.addGateway(server, token) }
    }
}

/**
 * An enrolled gateway. A press on its picture and its words switches to it; the gateway in use has the chip instead and no
 * press. Delete asks once more in the place of its button, as before.
 */
@Composable
private fun GatewayRow(entry: GatewayEntry, state: UiState, removing: Boolean, select: () -> Unit, askRemove: () -> Unit, remove: () -> Unit) {
    val id = entry.gatewayId
    val active = id == state.activeGateway
    Row(
        Modifier.fillMaxWidth().heightIn(min = 64.dp).testTag("gateway-$id"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        val press = if (active) Modifier else Modifier.pressable(MORE_ROW_CORNER, enabled = !state.busy, onClick = select).testTag("select-$id")
        PressedWords(!active) {
            GatewayLabel(entry, state, Modifier.weight(1f).heightIn(min = 64.dp).then(press).padding(vertical = 8.dp), address = true, avatarTag = "gateway-avatar-$id")
        }
        if (active) InUseChip()
        if (removing) {
            PillButton(sx("screens.pair.confirmRemove"), ButtonKind.Stop, modifier = Modifier.testTag("confirm-remove-$id"), onClick = remove)
        } else {
            PillButton(sx("screens.delete"), ButtonKind.Danger, modifier = Modifier.testTag("remove-$id"), onClick = askRemove)
        }
    }
}

/** Improvement 114: the gateway screen also shows the versions. The gateway's row has its update, as in the mockup. */
@Composable
private fun GatewayVersions(state: UiState, actions: AppActions) {
    MoreGroup(tr(MorePageStrings, "more.gateway.version"), Modifier.testTag("gateways-version")) {
        row { GatewayVersionRow(state, actions) }
        row { MoreValueRow(sx("screens.appVersion"), "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})", "gateways-app-version") }
    }
}

/**
 * The version of the gateway in use and, while it names a newer one, the update the chat's notice also offers: the button
 * asks for a confirmation first, waits while an update runs, and is held while inbox questions wait (2026-10-18). The line
 * of a running update and of its end stands under it.
 */
@Composable
private fun GatewayVersionRow(state: UiState, actions: AppActions) {
    val lang = LocalUiLanguage.current
    val notice = state.versionNotice
    val offer = gatewayUpdateOffer(notice != null, notice?.updatable == true, state.updateBusy, state.confirmationBadge)
    var confirming by remember { mutableStateOf(false) }
    if (confirming && notice != null) {
        ZigDialog(
            close = { confirming = false },
            title = sx("screens.update.title"),
            text = { Text(updateConfirmText(notice.current, notice.latest, lang), modifier = Modifier.testTag("gateway-update-confirm-text")) },
            confirmButton = {
                TextButton(onClick = { confirming = false; actions.updateGateway() }, modifier = Modifier.testTag("gateway-update-confirm")) { Text(sx("screens.update.button")) }
            },
            dismissButton = {
                TextButton(onClick = { confirming = false }, modifier = Modifier.testTag("gateway-update-cancel")) { Text(sx("screens.cancel")) }
            },
        )
    }
    val current = state.gatewayVersion ?: sx("screens.unknown")
    Column(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(sx("screens.gatewayVersion"), color = Zig.strong, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)
                Text(
                    if (notice == null) current else tr(MorePageStrings, "more.gateway.newVersion", "current" to current, "latest" to notice.latest),
                    color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.testTag("gateways-gateway-version"),
                )
            }
            if (offer != GatewayUpdateOffer.None) {
                PillButton(
                    sx(if (offer == GatewayUpdateOffer.Busy) "screens.update.busy" else "screens.update.button"), ButtonKind.Plain,
                    enabled = offer == GatewayUpdateOffer.Update, modifier = Modifier.testTag("gateway-update"),
                ) { confirming = true }
            }
        }
        if (offer == GatewayUpdateOffer.Held) {
            pendingQuestionsText(state.confirmationBadge, lang)?.let { held ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    MoreHint(held, Modifier.weight(1f).testTag("gateway-update-questions"))
                    PillButton(sx("screens.update.openInbox"), ButtonKind.Plain, modifier = Modifier.testTag("gateway-update-open-inbox")) { actions.openPage(AppPage.Inbox) }
                }
            }
        }
        state.updateLine?.let {
            MoreHint(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("gateway-update-line"), Zig.text)
        }
    }
}

/** The English hint; the screens show it in the UI language. */
internal val VOICE_STATUS_HINT: String = sl(UiLanguage.EN, "screens.voiceStatus.hint")

internal fun voiceStatusText(view: VoiceStatusView, lang: UiLanguage): String = when (view) {
    is VoiceStatusView.NotInstalled -> sl(lang, "screens.voiceStatus.notInstalled", "size" to view.sizeGb.toString())
    is VoiceStatusView.Installing -> sl(lang, "screens.voiceStatus.installing", "percent" to view.percent.toString())
    is VoiceStatusView.Installed -> sl(lang, if (view.on) "screens.voiceStatus.installedOn" else "screens.voiceStatus.installedOff")
    is VoiceStatusView.HostManaged -> sl(lang, if (view.on) "screens.voiceStatus.hostOn" else "screens.voiceStatus.hostOff")
}

/**
 * The voice of the gateway in use, read only (plan Todo 45): no control here changes it. Its state stands in words with
 * "View only" where a switch would be, and under the row where it is changed. [install] also shows how an install goes: the
 * gateway screen has that, the language screen the line alone. [tag] names the group; its state and its hint carry it too.
 */
@Composable
internal fun VoiceStatusGroup(view: VoiceStatusView, tag: String, install: Boolean) {
    Column(Modifier.fillMaxWidth().testTag(tag), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        MoreGroup(sx("screens.voiceStatus.title")) {
            row {
                Column(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                            Text(tr(MorePageStrings, "more.voice.mac"), color = Zig.strong, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)
                            Text(voiceStatusText(view, LocalUiLanguage.current), color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.testTag("$tag-state"))
                        }
                        MoreChip(tr(MorePageStrings, "more.readOnly"), Zig.chip, Zig.text)
                    }
                    if (install) VoiceInstallLines(view)
                }
            }
        }
        MoreHint(sx("screens.voiceStatus.hint"), Modifier.testTag("$tag-hint"))
    }
}

/** How an install of the voice goes: its bar and its step while it runs, and why the last one failed. */
@Composable
private fun VoiceInstallLines(view: VoiceStatusView) {
    when (view) {
        is VoiceStatusView.Installing -> {
            LinearProgressIndicator(
                progress = { view.percent / 100f },
                modifier = Modifier.fillMaxWidth().testTag("voice-install-progress"),
                color = Zig.accent,
                trackColor = Zig.track,
            )
            MoreHint(view.stage, Modifier.testTag("voice-status-stage"))
        }
        is VoiceStatusView.NotInstalled -> view.failure?.let {
            MoreHint(sx("screens.voiceStatus.lastFailure", "error" to it), Modifier.testTag("voice-status-failure"), Zig.warnInk)
        }
        else -> Unit
    }
}
