package dev.zigmini.app

import dev.zigmini.app.ui.AccountsState
import dev.zigmini.app.ui.accountLoginRunning

/*
 * The pages of the app and the rules of its frame (work 52664c6d): what fills the screen, what stands beside a page at which
 * width, and where Back leads. They are plain functions, so they are tested without a device.
 *
 * The rule functions are written without inline helpers or default arguments on purpose: PagesMutationTest mutates their
 * bytecode, and such helpers compile to constants no input can observe. The last four change the state itself; they have a
 * mutation test of their own (MoreFirstScreenMutationTest).
 */

/** A page of the app, in the order of the bar and the rail. */
enum class AppPage { Chat, Inbox, Work, More }

/** A screen that opens from the list of the More page and leads back to it. */
enum class MorePage { Gateway, Accounts, Language, Security, Manual, Version }

/** A page, with the screen of More that is open on the More page; null is the list of More. */
data class PagePlace(val page: AppPage, val more: MorePage?)

/** What fills the screen once a gateway is enrolled. */
enum class FrameScreen { EnrollWait, Unreachable, Pages }

/** What stands at the right of a page: nothing, the side column, or the strip that the folded column leaves in its place. */
enum class SideLook { None, Column, Strip }

/** From this width the four pages stand in a rail at the left; below it they are a bar under the page. */
const val RAIL_MIN_DP = 600

/** From this width the side column stands beside the chat and the inbox: the rail, a chat of 360dp and the column, as the unfolded mockup has them. */
const val SIDE_MIN_DP = 800

/** The count badge shows a count up to this one, and this one with a plus above it. */
const val BADGE_MAX = 99

/**
 * A wait for the computer covers everything. A gateway that cannot be reached shows its own screen, except under the gateway
 * screen of More, where the phone is enrolled again.
 */
internal fun frameScreenOf(waiting: Boolean, failed: Boolean, page: AppPage, more: MorePage?): FrameScreen {
    if (waiting) return FrameScreen.EnrollWait
    if (!failed) return FrameScreen.Pages
    if (page == AppPage.More && more == MorePage.Gateway) return FrameScreen.Pages
    return FrameScreen.Unreachable
}

/** Whether the pages stand in the rail at the left. */
internal fun railShown(widthDp: Int): Boolean = widthDp >= RAIL_MIN_DP

/** Whether the bar stands under the page: on a width without the rail, and not while the keyboard is open, so the composer keeps its room. */
internal fun barShown(widthDp: Int, keyboardOpen: Boolean): Boolean {
    if (railShown(widthDp)) return false
    return !keyboardOpen
}

/**
 * What stands at the right of [page]: the side column (the usage and the work status drawing), or its strip once the user
 * [folded] it, beside the chat and the inbox only. The work page has that drawing itself, so it is never drawn twice.
 */
internal fun sideLookOf(widthDp: Int, page: AppPage, folded: Boolean): SideLook {
    if (widthDp < SIDE_MIN_DP) return SideLook.None
    if (page != AppPage.Chat && page != AppPage.Inbox) return SideLook.None
    if (folded) return SideLook.Strip
    return SideLook.Column
}

/**
 * Where Back leads from [page] with [more] open on the More page, or null where it leaves the app. A screen of More leads to
 * the list of More, and every other page to the chat, where no screen of More is open ([pageShown]). While the gateway cannot
 * be reached ([failed]) only its screen of More shows: Back leads from there to the chat page, which is the failure screen
 * until the gateway answers again.
 */
internal fun backFrom(page: AppPage, more: MorePage?, failed: Boolean): PagePlace? = when {
    page == AppPage.Chat -> null
    page == AppPage.More && more != null && !failed -> PagePlace(AppPage.More, null)
    else -> PagePlace(AppPage.Chat, null)
}

/** Whether the detail of a work stands beside its conversation: where the side column stands beside the chat. A narrower screen has it over the conversation. */
internal fun detailBeside(widthDp: Int): Boolean = widthDp >= SIDE_MIN_DP

/**
 * Whether Back closes what covers the work page: the detail of a work, or its conversation. Back leads to that page before any other
 * place. Every other page closes both itself ([pageShown]), and Back leaves that page by [backFrom].
 */
internal fun backClosesDetail(page: AppPage, detailOpen: Boolean): Boolean {
    if (page != AppPage.Work) return false
    return detailOpen
}

/** The place with the gateway screen of More closed for the chat, as the connection screen closed. Any other place stays. */
internal fun withoutGatewayScreen(page: AppPage, more: MorePage?): PagePlace =
    if (page == AppPage.More && more == MorePage.Gateway) PagePlace(AppPage.Chat, null) else PagePlace(page, more)

/**
 * The place that is left when the connection of a gateway ends: its inbox and its work status close for the chat, and the
 * screens of More that show its data (the accounts, the security lists, the manual) close for the list.
 */
internal fun withoutGatewayData(page: AppPage, more: MorePage?): PagePlace = PagePlace(
    if (page == AppPage.Inbox || page == AppPage.Work) AppPage.Chat else page,
    if (more == MorePage.Accounts || more == MorePage.Security || more == MorePage.Manual) null else more,
)

/** What the count badge of the inbox shows: nothing without a count, the count up to [BADGE_MAX], and "99+" above it. */
internal fun badgeText(count: Int): String? = when {
    count <= 0 -> null
    count > BADGE_MAX -> "$BADGE_MAX+"
    else -> count.toString()
}

/** Whether the switch of the usage has room beside its title, [gap] apart; it goes under the title else. [width] is what the fold button leaves of the line. */
fun switchBeside(width: Int, title: Int, switch: Int, gap: Int): Boolean {
    return width - title - gap >= switch
}

/** The accounts screen as closing leaves it: a sign-in that still runs stays (the user comes back to it from the browser), an ended one, a test and a removal go. */
internal fun AccountsState.closed(): AccountsState =
    copy(open = false, error = null, savedKey = null, test = null, removal = null, login = login.takeIf(::accountLoginRunning))

/** [state] with the screen of More closed that is open: what that screen held open for itself (the accounts, the security lists, the manual) closes with it. */
private fun leftMoreScreen(state: UiState): UiState = state.copy(
    morePage = null, manual = null, fontSample = null, allowedValues = state.allowedValues.copy(open = false),
    accounts = if (state.accounts.open) state.accounts.closed() else state.accounts,
)

/**
 * [state] with [page] shown. Every way to another page comes through here (the bar and the rail, Back, a notification, a
 * question's card, the detail of a work, a screen of More by [moreShown]), so what was open on the page that is left closes, and
 * that page starts at its first screen the next time: More at its list (bug 902), the work page without the detail and the
 * conversation of a work.
 * The page that shows, pressed again, keeps what is open on it; an app that was only away changes no page and keeps it too.
 */
internal fun pageShown(state: UiState, page: AppPage): UiState {
    val left = if (page == AppPage.Work) state else state.copy(workDetail = null, talk = state.talk.closed())
    if (page == AppPage.More) return left.copy(page = page)
    return leftMoreScreen(left).copy(page = page)
}

/** [state] with the screen [more] of the More page shown, or its list for null, from whatever page and in place of the screen of More that was open. */
internal fun moreShown(state: UiState, more: MorePage?): UiState = pageShown(leftMoreScreen(state), AppPage.More).copy(morePage = more)
