package dev.zigmini.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/** The rules of the frame (work 52664c6d, Pages.kt): the shipped functions, or a code mutant of one of them. */
internal class PageRule(
    val frame: (Boolean, Boolean, AppPage, MorePage?) -> FrameScreen,
    val rail: (Int) -> Boolean,
    val bar: (Int, Boolean) -> Boolean,
    val side: (Int, AppPage, Boolean) -> SideLook,
    val back: (AppPage, MorePage?, Boolean) -> PagePlace?,
    val withoutGatewayScreen: (AppPage, MorePage?) -> PagePlace,
    val withoutGatewayData: (AppPage, MorePage?) -> PagePlace,
    val badge: (Int) -> String?,
    val closesDetail: (AppPage, Boolean) -> Boolean,
    val headRoom: (width: Int, title: Int, switch: Int, legend: Int, gap: Int) -> HeadRoom,
)

internal val shippedPages = PageRule(
    ::frameScreenOf, ::railShown, ::barShown, ::sideLookOf, ::backFrom, ::withoutGatewayScreen, ::withoutGatewayData, ::badgeText, ::backClosesDetail, ::headRoomOf,
)

/** Every screen of More that can be open, and none. */
private val MORE_PLACES: List<MorePage?> = listOf<MorePage?>(null) + MorePage.entries

/** Mutation guard 1: below 600dp the bar stands under the page unless the keyboard is open; from 600dp the rail stands at the left and there is no bar. */
internal fun guardRailAndBar(rule: PageRule) {
    for (width in listOf(320, 390, 599)) {
        assertFalse("no rail at ${width}dp", rule.rail(width))
        assertTrue("the bar at ${width}dp", rule.bar(width, false))
        assertFalse("an open keyboard hides the bar at ${width}dp", rule.bar(width, true))
    }
    for (width in listOf(600, 601, 720, 800, 1280)) {
        assertTrue("the rail at ${width}dp", rule.rail(width))
        assertFalse("no bar beside the rail at ${width}dp", rule.bar(width, false))
        assertFalse("no bar beside the rail at ${width}dp with the keyboard open", rule.bar(width, true))
    }
}

/** Mutation guard 2: the side column, or its strip once it is folded, stands from 800dp, beside the chat and the inbox only; the work page has that drawing itself. */
internal fun guardSideColumn(rule: PageRule) {
    for (folded in listOf(false, true)) {
        for (page in AppPage.entries) {
            for (width in listOf(390, 600, 720, 799)) assertEquals("nothing at the right at ${width}dp on $page", SideLook.None, rule.side(width, page, folded))
        }
        val look = if (folded) SideLook.Strip else SideLook.Column
        for (width in listOf(800, 801, 932, 1280)) {
            assertEquals("beside the chat at ${width}dp", look, rule.side(width, AppPage.Chat, folded))
            assertEquals("beside the inbox at ${width}dp", look, rule.side(width, AppPage.Inbox, folded))
            assertEquals("the work page draws the work status itself at ${width}dp", SideLook.None, rule.side(width, AppPage.Work, folded))
            assertEquals("the More page has nothing at its right at ${width}dp", SideLook.None, rule.side(width, AppPage.More, folded))
        }
    }
}

/** Mutation guard 3: Back leaves a screen of More for its list and any other page for the chat; on the chat it is the system's. */
internal fun guardBack(rule: PageRule) {
    for (failed in listOf(false, true)) for (more in MORE_PLACES) {
        assertNull("the chat leaves the app (failed=$failed, more=$more)", rule.back(AppPage.Chat, more, failed))
        assertEquals("the inbox leads to the chat and the screen of More stays open", PagePlace(AppPage.Chat, more), rule.back(AppPage.Inbox, more, failed))
        assertEquals("the work page leads to the chat and the screen of More stays open", PagePlace(AppPage.Chat, more), rule.back(AppPage.Work, more, failed))
        assertEquals("the list of More leads to the chat (failed=$failed)", PagePlace(AppPage.Chat, null), rule.back(AppPage.More, null, failed))
    }
    for (more in MorePage.entries) {
        assertEquals("$more leads to the list of More", PagePlace(AppPage.More, null), rule.back(AppPage.More, more, false))
        // The gateway cannot be reached: only the gateway screen shows, and Back leads to the chat page, which is the failure screen.
        assertEquals("$more leads to the chat page while the gateway cannot be reached", PagePlace(AppPage.Chat, more), rule.back(AppPage.More, more, true))
    }
}

/** Mutation guard 4: a wait for the computer covers everything; a gateway that cannot be reached shows its own screen, except under the gateway screen of More. */
internal fun guardFrameScreen(rule: PageRule) {
    for (page in AppPage.entries) for (more in MORE_PLACES) {
        for (failed in listOf(false, true)) {
            assertEquals("waiting on $page/$more (failed=$failed)", FrameScreen.EnrollWait, rule.frame(true, failed, page, more))
        }
        assertEquals("a gateway that answers shows the pages on $page/$more", FrameScreen.Pages, rule.frame(false, false, page, more))
        val enrollingAgain = page == AppPage.More && more == MorePage.Gateway
        assertEquals(
            "a gateway that cannot be reached on $page/$more",
            if (enrollingAgain) FrameScreen.Pages else FrameScreen.Unreachable, rule.frame(false, true, page, more),
        )
    }
}

/**
 * Mutation guard 5: a new failure closes only the gateway screen of More. The end of a gateway's connection closes its inbox,
 * its work page and the screens of More that show its data; the gateway, language and version screens stay.
 */
internal fun guardGatewayPlaces(rule: PageRule) {
    for (page in AppPage.entries) for (more in MORE_PLACES) {
        val gatewayScreen = page == AppPage.More && more == MorePage.Gateway
        assertEquals(
            "without the gateway screen from $page/$more",
            if (gatewayScreen) PagePlace(AppPage.Chat, null) else PagePlace(page, more), rule.withoutGatewayScreen(page, more),
        )
    }
    assertEquals("the inbox closes for the chat", PagePlace(AppPage.Chat, null), rule.withoutGatewayData(AppPage.Inbox, null))
    assertEquals("the work page closes for the chat", PagePlace(AppPage.Chat, null), rule.withoutGatewayData(AppPage.Work, null))
    assertEquals("the chat stays", PagePlace(AppPage.Chat, null), rule.withoutGatewayData(AppPage.Chat, null))
    assertEquals("the list of More stays", PagePlace(AppPage.More, null), rule.withoutGatewayData(AppPage.More, null))
    for (more in listOf(MorePage.Accounts, MorePage.Security, MorePage.Manual)) {
        assertEquals("$more closes for the list of More", PagePlace(AppPage.More, null), rule.withoutGatewayData(AppPage.More, more))
        assertEquals("$more closes under the inbox too", PagePlace(AppPage.Chat, null), rule.withoutGatewayData(AppPage.Inbox, more))
    }
    for (more in listOf(MorePage.Gateway, MorePage.Language, MorePage.Version)) {
        assertEquals("$more stays open", PagePlace(AppPage.More, more), rule.withoutGatewayData(AppPage.More, more))
        assertEquals("$more stays open under the work page", PagePlace(AppPage.Chat, more), rule.withoutGatewayData(AppPage.Work, more))
    }
}

/** Mutation guard 6: the badge shows nothing without a count, the count up to 99, and 99+ above it. */
internal fun guardBadge(rule: PageRule) {
    assertNull("no count", rule.badge(0))
    assertNull("a count below zero", rule.badge(-1))
    assertEquals("1", rule.badge(1))
    assertEquals("98", rule.badge(98))
    assertEquals("99", rule.badge(99))
    assertEquals("99+", rule.badge(100))
    assertEquals("99+", rule.badge(12345))
}

/** Mutation guard 7: Back closes the detail of a work only on the work page, which it covers; under another page the detail stays open and Back leaves that page. */
internal fun guardDetailBack(rule: PageRule) {
    for (page in AppPage.entries) {
        assertFalse("no detail is open on $page", rule.closesDetail(page, false))
        assertEquals("an open detail on $page", page == AppPage.Work, rule.closesDetail(page, true))
    }
}

private val PAGE_FUNCTIONS = setOf(
    "frameScreenOf", "railShown", "barShown", "sideLookOf", "backFrom", "withoutGatewayScreen", "withoutGatewayData", "badgeText", "backClosesDetail",
    "headRoomOf",
)

/** Mutation guard: the legend leaves the line of the title first, then the switch; what fits to the pixel stays. */
internal fun guardHeadRoom(rule: PageRule) {
    fun at(width: Int, title: Int = 100) = rule.headRoom(width, title, 90, 60, 10)
    assertEquals("all of it", listOf(HeadRoom.All, HeadRoom.All), listOf(at(270), at(900)))
    assertEquals("the switch alone", listOf(HeadRoom.Switch, HeadRoom.Switch), listOf(at(269), at(200)))
    assertEquals("neither", listOf(HeadRoom.None, HeadRoom.None, HeadRoom.None), listOf(at(199), at(50), at(270, title = 300)))
}

internal object PagesMutator : CodeMutator("dev.zigmini.app.PagesKt", { it in PAGE_FUNCTIONS }, emptyMap())

private fun Method.callStatic(vararg args: Any?): Any? = try {
    invoke(null, *args)
} catch (e: InvocationTargetException) {
    throw e.targetException
}

internal fun pageRuleOf(bytes: ByteArray?): PageRule {
    val methods = bytes?.let { b -> PagesMutator.load(b).declaredMethods.filter { it.name in PAGE_FUNCTIONS }.associateBy { it.name } }
        ?: return shippedPages
    return PageRule(
        { waiting, failed, page, more -> methods.getValue("frameScreenOf").callStatic(waiting, failed, page, more) as FrameScreen },
        { width -> methods.getValue("railShown").callStatic(width) as Boolean },
        { width, keyboardOpen -> methods.getValue("barShown").callStatic(width, keyboardOpen) as Boolean },
        { width, page, folded -> methods.getValue("sideLookOf").callStatic(width, page, folded) as SideLook },
        { page, more, failed -> methods.getValue("backFrom").callStatic(page, more, failed) as PagePlace? },
        { page, more -> methods.getValue("withoutGatewayScreen").callStatic(page, more) as PagePlace },
        { page, more -> methods.getValue("withoutGatewayData").callStatic(page, more) as PagePlace },
        { count -> methods.getValue("badgeText").callStatic(count) as String? },
        { page, detailOpen -> methods.getValue("backClosesDetail").callStatic(page, detailOpen) as Boolean },
        { width, title, switch, legend, gap -> methods.getValue("headRoomOf").callStatic(width, title, switch, legend, gap) as HeadRoom },
    )
}

class PagesGuardTest {
    @Test fun theBarStandsBelow600dpTheRailFromThereAndAnOpenKeyboardHidesTheBar() = guardRailAndBar(shippedPages)

    @Test fun theSideColumnOrItsStripStandsFrom800dpBesideTheChatAndTheInboxOnly() = guardSideColumn(shippedPages)

    @Test fun backLeavesAScreenOfMoreForItsListAndEveryOtherPageForTheChat() = guardBack(shippedPages)

    @Test fun aWaitAndAFailureTakeTheWholeScreenExceptUnderTheGatewayScreen() = guardFrameScreen(shippedPages)

    @Test fun aFailureAndAnEndedConnectionCloseOnlyWhatBelongsToTheGateway() = guardGatewayPlaces(shippedPages)

    @Test fun theBadgeShowsTheCountUpTo99AndAPlusAboveIt() = guardBadge(shippedPages)

    @Test fun backClosesTheDetailOfAWorkOnlyOnTheWorkPage() = guardDetailBack(shippedPages)

    @Test fun theLegendAndThenTheSwitchGiveTheLineToTheTitleOfTheUsage() = guardHeadRoom(shippedPages)

    /** The three widths of the approved mockups: the phone (390dp), a width between the two limits, and the unfolded phone (800dp). */
    @Test fun theWidthsOfTheMockupsGiveTheirThreeLayouts() {
        assertEquals(600, RAIL_MIN_DP)
        assertEquals(800, SIDE_MIN_DP)
        fun layout(width: Int) = Triple(barShown(width, false), railShown(width), sideLookOf(width, AppPage.Chat, false))
        assertEquals("a phone: the bar", Triple(true, false, SideLook.None), layout(390))
        assertEquals("between the limits: the rail without the side column", Triple(false, true, SideLook.None), layout(720))
        assertEquals("the unfolded phone: the rail, a chat of 360dp and the side column", Triple(false, true, SideLook.Column), layout(800))
    }
}
