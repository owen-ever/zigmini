package dev.zigmini.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.zigmini.app.BuildConfig
import dev.zigmini.app.MorePage
import dev.zigmini.app.UiState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.NotificationMode
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.manualLangOf
import dev.zigmini.core.strings.AccountsStrings
import dev.zigmini.core.strings.ManualUiStrings
import dev.zigmini.core.strings.NotificationSettingsStrings
import dev.zigmini.core.strings.SettingsStrings
import dev.zigmini.core.voiceStatusViewOf

/*
 * The More page (work 52664c6d): the list of what is no page of its own, the screens that open from it under a back arrow
 * and their title, and the parts those screens are made of. A screen is one flat page: groups under a quiet name, rows
 * divided by thin lines, a chip for a state and a round mark for a choice, as in the approved mockups. Nothing here is a
 * box around a row.
 */

/** A row of the list is at least this high. */
private val ROW_HEIGHT = 60.dp

/** A row that is one of several choices is at least this high. */
private val CHOICE_ROW_HEIGHT = 56.dp

/** The corners of the ground that a press shows behind a row (the web's `--r-row`). */
internal val MORE_ROW_CORNER = 11.dp

/** The corners of a field to write in on a screen of More, as in the mockup of the enrollment. */
internal val MoreFieldShape = RoundedCornerShape(12.dp)

/** A choice that cannot be made now fades as a switch does (ui/Buttons.kt). */
private const val CHOICE_OFF_ALPHA = 0.5f

/** The glass of the large button of the enrollment and the room around its 15sp label on a 21sp line. */
private val LARGE_HEIGHT = 48.dp
private val LARGE_PADDING = PaddingValues(horizontal = 16.dp, vertical = 12.dp)

/** The More page: its list, or the screen that is open. Each keeps its place while the other shows, and a notice stands under either. */
@Composable
internal fun MoreScreen(state: UiState, actions: AppActions, goBack: () -> Unit) {
    val screens = rememberSaveableStateHolder()
    val open = state.morePage
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            screens.SaveableStateProvider(open?.name ?: "list") {
                if (open == null) MoreList(state, actions) else MoreSubScreen(open, state, actions, goBack)
            }
        }
        state.notice?.let {
            NoticeBar(it, state, actions.dismissNotice, Modifier.padding(horizontal = 16.dp, vertical = 8.dp).semantics { liveRegion = LiveRegionMode.Polite })
        }
    }
}

/**
 * Leaves the screen of More that is open for the list. The accounts, the security lists and the manual close through their
 * own actions, which also let go of what they read.
 */
internal fun closeMoreScreen(open: MorePage, actions: AppActions) = when (open) {
    MorePage.Accounts -> actions.closeAccounts()
    MorePage.Security -> actions.closeAllowedValues()
    MorePage.Manual -> actions.closeManual()
    MorePage.Gateway, MorePage.Language, MorePage.Version -> actions.openMore(null)
}

@Composable
private fun MoreList(state: UiState, actions: AppActions) {
    val lang = LocalUiLanguage.current
    val manualLang = manualLangOf(lang)
    Column(Modifier.fillMaxSize().testTag("more")) {
        TitleHead(sx("screens.page.more"))
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 18.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            MoreGroup(sx("screens.more.connection")) {
                row {
                    val active = state.gateways.firstOrNull { it.gatewayId == state.activeGateway }
                    MoreRow(ZigIcons.Monitor, sx("screens.more.gateway"), moreGatewayLine(active, state.connection, lang), "more-gateway") { actions.openMore(MorePage.Gateway) }
                }
            }
            MoreGroup(sx("screens.more.settings")) {
                // An older gateway has no accounts routes (404): the row is then left out.
                if (state.accounts.supported) row {
                    val notice = accountsNoticeKind(state.accounts.ready, state.accounts.engineUnsupported, state.accounts.attention)
                    MoreRow(
                        ZigIcons.KeyRound, tr(AccountsStrings, "accounts.title"), moreAccountsLine(state.accounts, lang), "settings-accounts",
                        alert = notice?.let { accountsNoticeText(it, state.accounts.attention, lang) }, onClick = actions.openAccounts,
                    )
                }
                row {
                    MoreRow(ZigIcons.Languages, sx("screens.more.language"), moreLanguageLine(state.uiLanguage, state.notificationMode, lang), "more-language") { actions.openMore(MorePage.Language) }
                }
                row {
                    val line = moreSecurityLine(state.securitySettings.engineCheck, state.securitySettings.outputCheck, lang)
                    MoreRow(ZigIcons.ShieldCheck, tr(SettingsStrings, "settings.section.title"), line, "gateways-security-allowed", onClick = actions.openAllowedValues)
                }
                // Left out while the gateway's voice setting is off, as the toggle of the chat's head was.
                if (state.voiceAvailable) row {
                    MoreSwitchRow(ZigIcons.Volume2, sx("screens.more.voice"), sx("screens.more.voice.hint"), state.ttsEnabled, "tts", actions.setTts)
                }
                row {
                    MoreSwitchRow(ZigIcons.Gauge, sx("screens.more.lowSpec"), sx("screens.more.lowSpec.hint"), state.lowSpec, "more-low-spec", actions.setLowSpec)
                }
                row { MoreHandRow(state.hand, actions.setHand) }
            }
            MoreGroup(sx("screens.more.help")) {
                row {
                    val languages = "${tr(ManualUiStrings, "manual.lang.ko")} · ${tr(ManualUiStrings, "manual.lang.en")}"
                    MoreRow(ZigIcons.BookOpen, tr(ManualUiStrings, "manual.title"), languages, "gateways-manual") { actions.openManual(manualLang) }
                }
                row {
                    MoreRow(ZigIcons.Smartphone, sx("screens.appVersion"), BuildConfig.VERSION_NAME, "more-version") { actions.openMore(MorePage.Version) }
                }
            }
        }
    }
}

/** The head of a page without a way back: its title on at least 56dp and the line under it. The More list and the first screen have it. */
@Composable
internal fun TitleHead(title: String) {
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 18.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            title, color = Zig.strong, fontSize = 22.sp, lineHeight = 29.sp, letterSpacing = (-0.3).sp, fontWeight = FontWeight.ExtraBold,
            modifier = Modifier.semantics { heading() },
        )
    }
    MoreLine()
}

/** The 1dp line that divides two areas of a page or two rows of a group. */
@Composable
internal fun MoreLine() {
    Box(Modifier.fillMaxWidth().height(1.dp).background(Zig.line))
}

/** The inside of a screen of More: one scrolling column of groups, 18dp from every edge and 20dp apart, as in the mockups. */
@Composable
internal fun MorePageColumn(tag: String, content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp).testTag(tag),
        verticalArrangement = Arrangement.spacedBy(20.dp),
        content = content,
    )
}

/** The rows of one group, in the order they are named. */
internal class MoreRows {
    val rows = mutableListOf<@Composable () -> Unit>()

    fun row(content: @Composable () -> Unit) {
        rows += content
    }
}

/** The quiet name over a group of rows. A screen reader knows it as a heading. */
@Composable
internal fun MoreGroupTitle(title: String, modifier: Modifier = Modifier) {
    Text(title, color = Zig.muted, fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.ExtraBold, modifier = modifier.semantics { heading() })
}

/** A group of rows under its name. A line stands between two of its rows. */
@Composable
internal fun MoreGroup(title: String, modifier: Modifier = Modifier, build: MoreRows.() -> Unit) {
    val rows = MoreRows().apply(build).rows
    Column(modifier.fillMaxWidth()) {
        MoreGroupTitle(title, Modifier.padding(bottom = 8.dp))
        rows.forEachIndexed { index, row ->
            if (index > 0) MoreLine()
            row()
        }
    }
}

/** A row that leads somewhere: its icon, its name over its present state, and an arrow. The whole row is the press. [alert]: what asks for the user, under the state in the danger ink. */
@Composable
private fun MoreRow(icon: ImageVector, title: String, line: String?, tag: String, alert: String? = null, onClick: () -> Unit) {
    DisableSelection {
        Row(
            Modifier.fillMaxWidth().heightIn(min = ROW_HEIGHT).pressable(MORE_ROW_CORNER, onClick = onClick).padding(vertical = 8.dp).testTag(tag),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            MoreRowIcon(icon)
            MoreRowText(title, line, alert, Modifier.weight(1f))
            Icon(ZigIcons.ChevronRight, contentDescription = null, tint = Zig.icon, modifier = Modifier.size(18.dp))
        }
    }
}

/** A row that is a switch: its icon, its name over what the switch does, and the switch, which TalkBack names like the row. */
@Composable
private fun MoreSwitchRow(icon: ImageVector, title: String, line: String, checked: Boolean, tag: String, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = ROW_HEIGHT).padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        MoreRowIcon(icon)
        MoreRowText(title, line, null, Modifier.weight(1f))
        ZigSwitch(checked, onChange, Modifier.semantics { contentDescription = title }.testTag(tag))
    }
}

/** The row of the hand that holds the phone (ui/Hand.kt): under its name and what it does the two hands, each on its own side. */
@Composable
private fun MoreHandRow(hand: Hand, choose: (Hand) -> Unit) {
    val title = sx("screens.more.hand")
    val words = Hand.entries.map { SwitchWord(sx("screens.more.hand.${it.wire}"), "hand-${it.wire}", it == hand) { choose(it) } }
    Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        MoreRowIcon(ZigIcons.Hand)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            MoreRowText(title, sx("screens.more.hand.hint"), null, Modifier)
            WordSwitch(title, words, Modifier.testTag("more-hand"), large = true)
        }
    }
}

@Composable
private fun MoreRowIcon(icon: ImageVector) {
    Icon(icon, contentDescription = null, tint = Zig.text, modifier = Modifier.padding(2.dp).size(20.dp))
}

/** The name of a row on one line with an ellipsis, and under it the line of its state and what asks for the user, which wrap instead of being cut. */
@Composable
internal fun MoreRowText(title: String, line: String?, alert: String?, modifier: Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(1.dp)) {
        Text(title, color = Zig.strong, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (!line.isNullOrBlank()) Text(line, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp)
        if (alert != null) Text(alert, color = Zig.dangerInk, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold)
    }
}

/** A row that only says a value: its name over the value, which carries [valueTag]. */
@Composable
internal fun MoreValueRow(title: String, value: String, valueTag: String) {
    Column(Modifier.fillMaxWidth().heightIn(min = ROW_HEIGHT).padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(1.dp, Alignment.CenterVertically)) {
        Text(title, color = Zig.strong, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)
        Text(value, color = Zig.muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.testTag(valueTag))
    }
}

/**
 * One of several choices on a row: its name and the round mark at the end, filled with the accent for the chosen one. The
 * whole row is the press and says "selected" like a radio button. A press and the focus show as on a row of the list.
 */
@Composable
internal fun MoreChoiceRow(title: String, chosen: Boolean, tag: String, enabled: Boolean = true, onChoose: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val focused by source.collectIsFocusedAsState()
    val ring = if (focused) Modifier.focusRing(Zig.focus, MORE_ROW_CORNER) else Modifier
    DisableSelection {
        Row(
            ring.fillMaxWidth().heightIn(min = CHOICE_ROW_HEIGHT).background(if (pressed) Zig.hover else Color.Transparent, RoundedCornerShape(MORE_ROW_CORNER))
                .selectable(selected = chosen, interactionSource = source, indication = null, enabled = enabled, role = Role.RadioButton, onClick = onChoose)
                .alpha(if (enabled) 1f else CHOICE_OFF_ALPHA).padding(vertical = 8.dp).testTag(tag),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(title, color = Zig.strong, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Box(
                Modifier.size(22.dp).clip(CircleShape).background(if (chosen) Zig.accent else Color.Transparent).border(1.5.dp, if (chosen) Zig.accent else Zig.neutral, CircleShape),
                contentAlignment = Alignment.Center,
            ) { if (chosen) Box(Modifier.size(10.dp).clip(CircleShape).background(Zig.onFill)) }
        }
    }
}

/** A state in a word or two, as in the mockups: 12sp Bold in the ink of its meaning on the wash of that meaning, with the corners of a chip. */
@Composable
internal fun MoreChip(text: String, wash: Color, ink: Color, modifier: Modifier = Modifier) {
    Text(
        text, color = ink, fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold, maxLines = 1,
        modifier = modifier.clip(RoundedCornerShape(8.dp)).background(wash).padding(horizontal = 9.dp, vertical = 4.dp),
    )
}

/** A quiet line under a group: what its rows are for, or how they stand now. */
@Composable
internal fun MoreHint(text: String, modifier: Modifier = Modifier, color: Color = Zig.muted) {
    Text(text, color = color, fontSize = 12.sp, lineHeight = 18.sp, modifier = modifier)
}

/**
 * A button with the icon of what it does before its label, as the mockups have it: "Add account" on the glass of a text
 * button, and the two buttons of the enrollment on 48dp of glass with a 15sp label ([large]).
 */
@Composable
internal fun MoreLabelButton(
    label: String,
    kind: ButtonKind,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    enabled: Boolean = true,
    large: Boolean = false,
    onClick: () -> Unit,
) {
    val content: @Composable RowScope.() -> Unit = {
        if (icon != null) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(7.dp))
        }
        Text(
            label, fontSize = if (large) 15.sp else 13.sp, lineHeight = if (large) 21.sp else 18.sp, letterSpacing = 0.sp,
            fontWeight = if (kind == ButtonKind.Main) FontWeight.Bold else FontWeight.SemiBold,
        )
    }
    if (large) GlassButton(kind, onClick, modifier, enabled, ButtonCorner.Tool, LARGE_PADDING, LARGE_HEIGHT, content)
    else GlassButton(kind, onClick, modifier, enabled, content = content)
}

/** The gateway row: the gateway in use by its name (its address without one) and its connection, as its row of the work page says it. */
internal fun moreGatewayLine(active: GatewayEntry?, connection: GatewaySocket.State, lang: UiLanguage): String =
    listOfNotNull(active?.let { it.name ?: it.baseUrl }, statusGatewayLine(true, connection, lang)).joinToString(" · ")

/**
 * The accounts row: how many accounts each provider has. Null until the gateway has listed them, and while no provider has
 * an account. Who must sign in stands under it in the words the old entry had.
 */
internal fun moreAccountsLine(accounts: AccountsState, lang: UiLanguage): String? {
    val counts = accounts.listing?.providers.orEmpty().filter { it.accounts.isNotEmpty() }.groupBy { PROVIDER_LABELS[it.id] ?: it.name }
    if (counts.isEmpty()) return null
    return counts.entries.joinToString(" · ") { (name, rows) ->
        sl(lang, "screens.more.accountCount", "name" to name, "count" to rows.sumOf { it.accounts.size }.toString())
    }
}

/** The language row: the language of the screens, and which notifications come once the gateway has said so. */
internal fun moreLanguageLine(language: UiLanguage, mode: NotificationMode?, lang: UiLanguage): String = listOfNotNull(
    I18n.t(SettingsStrings, "settings.language.${language.wire}", lang),
    mode?.let { I18n.t(NotificationSettingsStrings, if (it == NotificationMode.INBOX_ONLY) "notif.inbox" else "notif.all", lang) },
).joinToString(" · ")

/** The security row: whether each check is on, for the checks the gateway has answered. Null before any answer. */
internal fun moreSecurityLine(engineCheck: Boolean?, outputCheck: Boolean?, lang: UiLanguage): String? = listOfNotNull(
    engineCheck?.let { sl(lang, if (it) "screens.more.engineCheck.on" else "screens.more.engineCheck.off") },
    outputCheck?.let { sl(lang, if (it) "screens.more.outputCheck.on" else "screens.more.outputCheck.off") },
).joinToString(" · ").ifEmpty { null }

/** The screen of More that is open, under the head every such screen has. */
@Composable
private fun MoreSubScreen(open: MorePage, state: UiState, actions: AppActions, goBack: () -> Unit) {
    when (open) {
        MorePage.Gateway -> SubPage(sx("screens.more.gateway"), "close-gateways", goBack) { GatewayPage(state, actions) }
        MorePage.Accounts -> SubPage(tr(AccountsStrings, "accounts.title"), "accounts-close", goBack) { AccountsPanel(state, actions) }
        MorePage.Language -> SubPage(sx("screens.more.language"), "language-close", goBack) { LanguagePage(state, actions) }
        MorePage.Security -> SubPage(tr(SettingsStrings, "settings.section.title"), "security-allowed-close", goBack) { SecurityPage(state, actions) }
        MorePage.Manual -> state.manual?.let { manual ->
            SubPage(tr(ManualUiStrings, "manual.title"), "manual-close", goBack, action = { ManualLanguageButton(manual, actions.openManual) }) { ManualPanel(manual) }
        }
        MorePage.Version -> SubPage(sx("screens.appVersion"), "app-version-close", goBack) { VersionPage() }
    }
}

/**
 * A screen over a page, a screen of More or the detail of a work: the back arrow and the title in its heading, what [action]
 * puts at the end of the heading, a line, and the screen itself. In More the arrow carries the tag of the Close button the
 * screen had.
 */
@Composable
internal fun SubPage(
    title: String, backTag: String, goBack: () -> Unit, modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null, content: @Composable () -> Unit,
) {
    val backLabel = sx("screens.back")
    Column(modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Box(
                Modifier.size(44.dp).pressable(ButtonCorner.Tool, onClick = goBack).semantics { contentDescription = backLabel }.testTag(backTag),
                contentAlignment = Alignment.Center,
            ) { Icon(ZigIcons.ChevronLeft, contentDescription = null, tint = Zig.strong, modifier = Modifier.size(22.dp)) }
            Text(
                title, color = Zig.strong, fontSize = 19.sp, lineHeight = 25.sp, letterSpacing = (-0.3).sp, fontWeight = FontWeight.ExtraBold,
                maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).semantics { heading() },
            )
            action?.invoke()
        }
        MoreLine()
        Box(Modifier.weight(1f).fillMaxWidth()) { content() }
    }
}

/** The app version: the installed build's name and code. It asks no server. */
@Composable
private fun VersionPage() {
    MorePageColumn("app-version") {
        Column(Modifier.fillMaxWidth()) {
            MoreValueRow(sx("screens.versionName"), BuildConfig.VERSION_NAME, "app-version-name")
            MoreLine()
            MoreValueRow(sx("screens.versionCode"), BuildConfig.VERSION_CODE.toString(), "app-version-code")
        }
    }
}

/**
 * Language and notifications, as in the mockup: the language of the screens, which notifications come and the voice of the
 * Mac, which this screen only reads and a Windows gateway does not have. The theme of this device and the font of the gateway
 * (ui/FontSettings.kt) stand under them; the mockup was drawn before they existed.
 */
@Composable
private fun LanguagePage(state: UiState, actions: AppActions) {
    val connected = state.connection == GatewaySocket.State.OPEN
    MorePageColumn("language-page") {
        LanguageChoice(state.uiLanguage, connected, actions.setUiLanguage)
        NotificationSettingsControl(state, actions.setNotificationMode, actions.reloadNotifications)
        voiceStatusViewOf(state.voiceInstall, state.voiceAvailable, state.onWindows)?.let { VoiceStatusGroup(it, "language-voice", install = false) }
        ThemeChoiceControl(state.themeChoice, actions.setThemeChoice)
        state.fonts?.let { FontChoice(it, state.fontSample, connected, actions) }
    }
}

/** The themes in the order of their rows: the two a user picks by name, then the device's own. */
private val THEME_ROWS = listOf(ThemeChoice.Light, ThemeChoice.Dark, ThemeChoice.System)

/** The theme of this device: light, dark or the device's own. A choice shows at once. What else belongs to the look of this device follows it on the language screen. */
@Composable
private fun ThemeChoiceControl(choice: ThemeChoice, choose: (ThemeChoice) -> Unit) {
    MoreGroup(sx("screens.theme.title"), Modifier.testTag("theme-settings")) {
        for (option in THEME_ROWS) row {
            MoreChoiceRow(sx("screens.theme.${option.wire}"), option == choice, "theme-${option.wire}") { if (option != choice) choose(option) }
        }
    }
}

/**
 * Security and verification in one scroll: the two checks, then the values the user allowed and the terms of the
 * repository's baseline (ui/SecurityHolds.kt), which bring their own room at the sides and between them.
 */
@Composable
private fun SecurityPage(state: UiState, actions: AppActions) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("security-page")) {
        Box(Modifier.padding(start = 18.dp, top = 18.dp, end = 18.dp)) { SecuritySettingsSection(state, actions) }
        SecurityAllowedPanel(state.allowedValues, state.connection == GatewaySocket.State.OPEN, actions, state.securityBaseline)
    }
}
