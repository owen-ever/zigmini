package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AccountAttention
import dev.zigmini.app.ui.AccountCheck
import dev.zigmini.app.ui.AccountEntry
import dev.zigmini.app.ui.AccountLogin
import dev.zigmini.app.ui.AccountPrompt
import dev.zigmini.app.ui.AccountProvider
import dev.zigmini.app.ui.AccountRemoval
import dev.zigmini.app.ui.AccountRemovalStep
import dev.zigmini.app.ui.AccountTest
import dev.zigmini.app.ui.AccountsListing
import dev.zigmini.app.ui.AccountsNoticeKind
import dev.zigmini.app.ui.AccountsState
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.accountErrorText
import dev.zigmini.app.ui.accountsNoticeText
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.AccountsStrings
import dev.zigmini.core.strings.ScreensStrings
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

private val CLAUDE_ROW = AccountProvider(
    CLAUDE_ACCOUNTS, "Anthropic Subscription (Claude Pro/Max)", "oauth", true, null, false, true,
    listOf(AccountEntry("default", false, true, false, true), AccountEntry("work", true, false, false, true, canTest = true, canRemove = true)),
)
private val CHATGPT_ROW = AccountProvider(CHATGPT_ACCOUNTS, "ChatGPT Subscription (Plus/Pro)", "oauth", false, null, false, true, emptyList())
private val MAC_ONLY_ROW = AccountProvider("zgw-fake-oauth", "Fake OAuth", "oauth", false, null, false, false, emptyList())
private val DEVICE_CODE_ROW = AccountProvider("github-copilot", "GitHub Copilot", "oauth", false, null, true, false, emptyList())
private val KEY_ROW = AccountProvider("zgw-fake-key", "Fake Key", "api_key", false, null, false, false, emptyList())
private val SAVED_KEY_ROW = AccountProvider("xai", "xAI", "api_key", true, "3a91", true, false, emptyList())
private const val SIGN_IN_PAGE = "https://example.com/sign-in?state=1"

/** The accounts screen and its row on the More page, drawn from a given state at one screen width. */
abstract class AccountsScreenCase {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    protected abstract val width: Int
    private val gateway = GatewayEntry("a".repeat(32), ACCOUNTS_FAKE_BASE, 1, name = "Zig")
    protected val calls = mutableListOf<String>()
    private val actions = AppActions(
        send = { calls += "send:$it"; true },
        openAccounts = { calls += "open" },
        closeAccounts = { calls += "close" },
        reloadAccounts = { calls += "reload" },
        startAccountLogin = { provider, account -> calls += "start:$provider:$account" },
        openAccountLoginPage = { calls += "page" },
        answerAccountLogin = { calls += "answer:$it" },
        cancelAccountLogin = { calls += "cancel" },
        saveAccountKey = { provider, key -> calls += "key:$provider:$key" },
        pinAccount = { provider, name -> calls += "pin:$provider:$name" },
        testAccount = { provider, name -> calls += "test:$provider:$name" },
        askAccountRemoval = { provider, name -> calls += "ask-remove:$provider:$name" },
        removeAccount = { calls += "remove" },
        keepAccount = { calls += "keep" },
    )
    protected var shown by mutableStateOf<UiState?>(null)
    protected lateinit var inputs: InputModeManager

    protected fun listing(keyAllowed: Boolean = true) =
        AccountsListing(listOf(CLAUDE_ROW, CHATGPT_ROW, MAC_ONLY_ROW, DEVICE_CODE_ROW, KEY_ROW, SAVED_KEY_ROW), keyAllowed, null)

    protected fun screen(login: AccountLogin? = null, keyAllowed: Boolean = true) =
        AccountsState(open = true, supported = true, ready = true, listing = listing(keyAllowed), login = login)

    protected fun claudeLogin(phase: String, prompt: AccountPrompt? = null, error: String? = null, message: String? = null, page: String? = SIGN_IN_PAGE) =
        AccountLogin(CLAUDE_ACCOUNTS, phase, page, "Waiting for the sign-in to finish", prompt, error, message)

    /** An open accounts screen shows as the screen of More it is, as AppModel.openAccounts leaves it; [more] shows the list of More with its accounts row. */
    protected fun state(
        accounts: AccountsState,
        lang: UiLanguage = UiLanguage.EN,
        more: Boolean = false,
        connection: GatewaySocket.State = GatewaySocket.State.OPEN,
    ) = UiState(
        screen = Screen.Chat, connection = connection, chat = ChatState(omo = "ready"), uiLanguage = lang,
        page = if (accounts.open || more) AppPage.More else AppPage.Chat, morePage = if (accounts.open) MorePage.Accounts else null,
        activeGateway = gateway.gatewayId, gateways = listOf(gateway), accounts = accounts,
    )

    protected fun show(state: UiState, fontScale: Float = 1f) {
        val first = shown == null
        shown = state
        if (first) {
            rule.setContent {
                CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale)) {
                    inputs = LocalInputModeManager.current
                    ZigTheme(lowSpec = shown?.lowSpec == true) { shown?.let { ZigApp(it, actions) } }
                }
            }
        }
        rule.waitForIdle()
    }

    protected fun text(key: String, lang: UiLanguage = UiLanguage.EN, vararg params: Pair<String, String>): String =
        I18n.t(AccountsStrings, key, lang, *params)

    protected fun shoot(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val file = File("build/screenshots/accounts-$name-$width.png")
        file.parentFile!!.mkdirs()
        file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    protected fun assertEmptyField(tag: String) {
        rule.onNodeWithTag(tag).assert(SemanticsMatcher.expectValue(SemanticsProperties.EditableText, AnnotatedString("")))
    }

    protected fun assertCalls(vararg expected: String) {
        rule.runOnIdle { assertEquals(expected.toList(), calls) }
    }
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class AccountsScreenTest : AccountsScreenCase() {
    override val width = 390

    @Test
    fun theMorePageListsModelAccountsOnlyWhenTheGatewayHasThem() {
        show(state(AccountsState(), more = true))
        rule.onNodeWithTag("gateways-manual").performScrollTo().assertIsDisplayed()
        rule.onNodeWithTag("settings-accounts").assertDoesNotExist()

        show(state(AccountsState(supported = true, ready = true), more = true))
        rule.onNodeWithTag("settings-accounts").performScrollTo().assertIsDisplayed()
        // The list of the mockup (work 52664c6d): the gateway, then the settings with the accounts first, then the help with the manual.
        val rows = listOf("more-gateway", "settings-accounts", "more-language", "gateways-security-allowed", "gateways-manual")
            .map { rule.onNodeWithTag(it).getUnclippedBoundsInRoot() }
        assertTrue("the entry sits between the gateway and the language rows: $rows", rows.zipWithNext().all { (above, below) -> above.bottom <= below.top })
        shoot("entry")
        rule.onNodeWithTag("settings-accounts").performClick()
        assertCalls("open")
    }

    /** Work c9818246: the chat and the work status view carry no accounts row; a not-ready gateway still sends. */
    @Test
    fun theChatHeaderShowsNoAccountsNoticeAndSendingStaysOpen() {
        val attention = listOf(AccountAttention(CLAUDE_ACCOUNTS, CLAUDE_ROW.name))
        val notices = listOf(
            AccountsState(supported = true, ready = false) to text("accounts.notice.signIn"),
            AccountsState(supported = true, ready = false, attention = attention) to accountsNoticeText(AccountsNoticeKind.ATTENTION, attention, UiLanguage.EN),
        )
        for ((accounts, notice) in notices) {
            show(state(accounts))
            rule.onNodeWithTag("input").assertIsDisplayed()
            rule.onAllNodes(hasText(notice, substring = true), useUnmergedTree = true).assertCountEquals(0)
            show(state(accounts).copy(page = AppPage.Work))
            rule.onAllNodes(hasText(notice, substring = true), useUnmergedTree = true).assertCountEquals(0)
        }
        show(state(notices.last().first))
        rule.onNodeWithTag("input").performTextInput("still works")
        rule.onNodeWithTag("send").assertIsEnabled().performClick()
        assertCalls("send:still works")
        shoot("no-header-notice")
    }

    @Test
    fun theModelAccountsEntryCarriesTheNoticeWithAnAccountThatMustSignInAgainFirst() {
        val attention = listOf(AccountAttention(CLAUDE_ACCOUNTS, CLAUDE_ROW.name), AccountAttention("zgw-fake-oauth", "Fake OAuth"))
        val notice = accountsNoticeText(AccountsNoticeKind.ATTENTION, attention, UiLanguage.EN)
        assertTrue("the notice names the providers, the known ones by their short label", "Claude, Fake OAuth" in notice)
        show(state(AccountsState(supported = true, ready = false, attention = attention), more = true))
        rule.onNodeWithTag("settings-accounts").performScrollTo().assert(hasText(notice, substring = true))
        shoot("entry-attention")

        show(state(AccountsState(supported = true, ready = false), more = true))
        rule.onNodeWithTag("settings-accounts").performScrollTo().assert(hasText(text("accounts.notice.signIn"), substring = true))
        show(state(AccountsState(supported = true, ready = true), more = true))
        rule.onNodeWithTag("settings-accounts").performScrollTo().assertTextEquals(text("accounts.title")).performClick()
        assertCalls("open")
    }

    @Test
    fun theScreenOffersOnlyPhoneSafeMethodsAndExplainsEveryLimit() {
        show(state(screen()))
        rule.onNodeWithTag("accounts-screen").assertIsDisplayed()
        rule.onNodeWithTag("accounts-help-manage").assertTextEquals(text("accounts.help.manage"))
        // Bug 609: "work" must sign in again but "default" serves, so Claude stays usable and only the "work" row says so.
        rule.onNodeWithTag("account-state-$CLAUDE_ACCOUNTS").assertTextEquals(text("accounts.state.ok"))
        rule.onNodeWithTag("account-state-$CHATGPT_ACCOUNTS").assertTextEquals(text("accounts.state.none"))
        rule.onNodeWithTag("account-row-$CLAUDE_ACCOUNTS-default").performScrollTo().assertIsDisplayed()
        // An account shows its number in the provider's order over its name; a chip stands beside the number only for what asks for the user.
        val served = hasAnyAncestor(hasTestTag("account-row-$CLAUDE_ACCOUNTS-default"))
        rule.onNode(served and hasText(text("accounts.account", UiLanguage.EN, "number" to "1"))).assertExists()
        rule.onNode(served and hasText("default")).assertExists()
        rule.onAllNodes(served and hasText(text("accounts.state.attention"))).assertCountEquals(0)
        val again = hasAnyAncestor(hasTestTag("account-row-$CLAUDE_ACCOUNTS-work"))
        rule.onNode(again and hasText(text("accounts.account", UiLanguage.EN, "number" to "2"))).assertExists()
        rule.onNode(again and hasText("work")).assertExists()
        rule.onNode(again and hasText(text("accounts.state.attention"))).assertExists()
        rule.onNodeWithTag("account-again-$CLAUDE_ACCOUNTS-work").performScrollTo().assertTextEquals(text("accounts.signInAgain")).performClick()
        rule.onNodeWithTag("account-sign-in-$CLAUDE_ACCOUNTS").performScrollTo().assertTextEquals(text("accounts.addAccount")).performClick()
        rule.onNodeWithTag("account-sign-in-$CHATGPT_ACCOUNTS").performScrollTo().assertTextEquals(text("accounts.signIn")).performClick()
        assertCalls("start:$CLAUDE_ACCOUNTS:work", "start:$CLAUDE_ACCOUNTS:null", "start:$CHATGPT_ACCOUNTS:null")
        shoot("screen")

        rule.onNodeWithTag("account-other-zgw-fake-oauth").assertDoesNotExist()
        rule.onNodeWithTag("accounts-other-toggle").performScrollTo()
            .assertTextEquals(text("accounts.other", UiLanguage.EN, "count" to "4"), text("accounts.other.hint")).performClick()
        rule.onNodeWithTag("account-help-zgw-fake-oauth").performScrollTo().assertTextEquals(text("accounts.error.mac_only_method"))
        rule.onNodeWithTag("account-help-github-copilot").performScrollTo().assertTextEquals(text("accounts.error.device_code_unsupported"))
        for (provider in listOf("zgw-fake-oauth", "github-copilot", "zgw-fake-key", "xai")) {
            rule.onNodeWithTag("account-sign-in-$provider").assertDoesNotExist()
            rule.onNodeWithTag("account-provider-$provider").assertDoesNotExist()
        }
        shoot("other")
    }

    /** Work d682191c: every account row shows its pin and a pin or unpin button, on the sign-in cards and under other providers. */
    @Test
    fun everyAccountShowsItsPinAndPinsOrUnpinsFromThePhone() {
        val claude = CLAUDE_ROW.copy(
            accounts = listOf(
                AccountEntry("default", false, true, false, true), AccountEntry("work", false, true, false, true), AccountEntry("env-1", false, true, false, false),
            ),
        )
        val other = MAC_ONLY_ROW.copy(configured = true, accounts = listOf(AccountEntry("login-1", false, true, false, true)))
        fun pinScreen(claudeRow: AccountProvider, otherRow: AccountProvider, busy: Boolean = false, lang: UiLanguage = UiLanguage.EN) = state(
            AccountsState(open = true, supported = true, ready = true, listing = AccountsListing(listOf(claudeRow, CHATGPT_ROW, otherRow, KEY_ROW), true, null), busy = busy),
            lang,
        )
        show(pinScreen(claude, other))
        rule.onNodeWithTag("accounts-help-manage").assertTextEquals(text("accounts.help.manage"))
        rule.onNodeWithTag("accounts-help-pin").assertTextEquals(text("accounts.help.pin"))
        for (name in listOf("default", "work")) {
            rule.onNodeWithTag("account-pin-$CLAUDE_ACCOUNTS-$name").performScrollTo().assertIsEnabled().assertTextEquals(text("accounts.pin"))
            rule.onNodeWithTag("account-pinned-$CLAUDE_ACCOUNTS-$name").assertDoesNotExist()
        }
        rule.onNodeWithTag("account-row-$CLAUDE_ACCOUNTS-env-1").performScrollTo().assertIsDisplayed()
        rule.onNodeWithTag("account-pin-$CLAUDE_ACCOUNTS-env-1").assertDoesNotExist()
        rule.onNodeWithTag("accounts-other-toggle").performScrollTo().performClick()
        rule.onNodeWithTag("account-help-zgw-fake-oauth").performScrollTo().assertTextEquals(text("accounts.error.mac_only_method"))
        rule.onNodeWithTag("account-again-zgw-fake-oauth-login-1").assertDoesNotExist()
        shoot("pin-before")
        rule.onNodeWithTag("account-pin-zgw-fake-oauth-login-1").performScrollTo().assertTextEquals(text("accounts.pin")).performClick()
        rule.onNodeWithTag("account-pin-$CLAUDE_ACCOUNTS-work").performScrollTo().performClick()
        assertCalls("pin:zgw-fake-oauth:login-1", "pin:$CLAUDE_ACCOUNTS:work")

        val pinnedClaude = claude.copy(accounts = claude.accounts.map { if (it.name == "work") it.copy(pinned = true) else it })
        val pinnedOther = other.copy(accounts = listOf(other.accounts.single().copy(pinned = true)))
        show(pinScreen(pinnedClaude, pinnedOther))
        rule.onNodeWithTag("account-pinned-$CLAUDE_ACCOUNTS-work").performScrollTo().assertTextEquals(text("accounts.pinned"))
        rule.onNodeWithTag("account-pinned-$CLAUDE_ACCOUNTS-default").assertDoesNotExist()
        rule.onNodeWithTag("account-pin-$CLAUDE_ACCOUNTS-default").performScrollTo().assertTextEquals(text("accounts.pin"))
        rule.onNodeWithTag("account-pin-$CLAUDE_ACCOUNTS-work").performScrollTo().assertTextEquals(text("accounts.unpin"))
        shoot("pin-after")
        rule.onNodeWithTag("account-pin-$CLAUDE_ACCOUNTS-work").performClick()
        rule.onNodeWithTag("account-pinned-zgw-fake-oauth-login-1").performScrollTo().assertTextEquals(text("accounts.pinned"))
        rule.onNodeWithTag("account-pin-zgw-fake-oauth-login-1").performScrollTo().assertTextEquals(text("accounts.unpin")).performClick()
        assertCalls("pin:zgw-fake-oauth:login-1", "pin:$CLAUDE_ACCOUNTS:work", "pin:$CLAUDE_ACCOUNTS:null", "pin:zgw-fake-oauth:null")

        show(pinScreen(pinnedClaude, pinnedOther, busy = true))
        rule.onNodeWithTag("account-pin-$CLAUDE_ACCOUNTS-work").performScrollTo().assertIsNotEnabled()
        show(pinScreen(pinnedClaude, pinnedOther, lang = UiLanguage.KO))
        rule.onNodeWithTag("accounts-help-pin").performScrollTo().assertTextEquals(text("accounts.help.pin", UiLanguage.KO))
        rule.onNodeWithTag("account-pinned-$CLAUDE_ACCOUNTS-work").performScrollTo().assertTextEquals(text("accounts.pinned", UiLanguage.KO))
        rule.onNodeWithTag("account-pin-$CLAUDE_ACCOUNTS-work").assertTextEquals(text("accounts.unpin", UiLanguage.KO))
        shoot("pin-korean")
    }

    /**
     * Improvement 903: an account the gateway marks has the test, whatever its provider, and no other account has it. While one test
     * runs no button takes a press; how the test went stands under its own account.
     */
    @Test
    fun aMarkedAccountOffersATestAndShowsHowItWent() {
        val claude = CLAUDE_ROW.copy(
            accounts = listOf(AccountEntry("default", false, true, false, true, canTest = true), AccountEntry("file", false, true, false, true)),
        )
        val chatgpt = CHATGPT_ROW.copy(configured = true, accounts = listOf(AccountEntry("default", false, true, false, true, canTest = true)))
        val other = MAC_ONLY_ROW.copy(configured = true, accounts = listOf(AccountEntry("login-1", false, true, false, true, canTest = true)))
        fun testScreen(test: AccountTest? = null, lang: UiLanguage = UiLanguage.EN) = state(
            AccountsState(
                open = true, supported = true, ready = true, listing = AccountsListing(listOf(claude, chatgpt, other, KEY_ROW), true, null),
                busy = test != null && test.check == null && test.error == null, test = test,
            ),
            lang,
        )
        val marked = listOf("$CLAUDE_ACCOUNTS-default", "$CHATGPT_ACCOUNTS-default", "zgw-fake-oauth-login-1")
        show(testScreen())
        rule.onNodeWithTag("accounts-other-toggle").performScrollTo().performClick()
        for (account in marked) {
            rule.onNodeWithTag("account-test-$account").performScrollTo().assertTextEquals(text("accounts.test")).performClick()
            rule.onNodeWithTag("account-test-state-$account").assertDoesNotExist()
        }
        rule.onNodeWithTag("account-row-$CLAUDE_ACCOUNTS-file").performScrollTo().assertIsDisplayed()
        rule.onNodeWithTag("account-test-$CLAUDE_ACCOUNTS-file").assertDoesNotExist()
        val pressed = arrayOf("test:$CLAUDE_ACCOUNTS:default", "test:$CHATGPT_ACCOUNTS:default", "test:zgw-fake-oauth:login-1")
        assertCalls(*pressed)

        show(testScreen(AccountTest(CHATGPT_ACCOUNTS, "default")))
        rule.onNodeWithTag("account-test-state-$CHATGPT_ACCOUNTS-default").performScrollTo().assertTextEquals(text("accounts.test.running"))
        for (account in marked) rule.onNodeWithTag("account-test-$account").performScrollTo().assertIsNotEnabled().performClick()
        assertCalls(*pressed)
        rule.onNodeWithTag("account-test-state-$CLAUDE_ACCOUNTS-default").assertDoesNotExist()

        fun result(name: String, outcome: String, lang: UiLanguage = UiLanguage.EN) = text("accounts.test.result", lang, "name" to name, "outcome" to outcome)
        show(testScreen(AccountTest(CHATGPT_ACCOUNTS, "default", AccountCheck("failed", "auth_error"))))
        rule.onNodeWithTag("account-test-state-$CHATGPT_ACCOUNTS-default").performScrollTo().assertTextEquals(result("default", "failed \u00b7 auth_error"))
        rule.onNodeWithTag("account-test-$CHATGPT_ACCOUNTS-default").performScrollTo().assertIsEnabled()
        show(testScreen(AccountTest("zgw-fake-oauth", "login-1", AccountCheck("ok", null)), UiLanguage.KO))
        rule.onNodeWithTag("account-test-state-zgw-fake-oauth-login-1").performScrollTo().assertTextEquals(result("login-1", "ok", UiLanguage.KO))
        rule.onNodeWithTag("account-test-zgw-fake-oauth-login-1").assertTextEquals(text("accounts.test", UiLanguage.KO))
        val refused = accountErrorText("accounts_busy", null, UiLanguage.EN)
        show(testScreen(AccountTest(CLAUDE_ACCOUNTS, "default", null, refused)))
        rule.onNodeWithTag("account-test-state-$CLAUDE_ACCOUNTS-default").performScrollTo().assertTextEquals(refused)
        rule.onNodeWithTag("account-test-state-$CLAUDE_ACCOUNTS-file").assertDoesNotExist()
    }

    private val removable = CLAUDE_ROW.copy(
        accounts = listOf(AccountEntry("default", false, true, true, true, canTest = true, canRemove = true), AccountEntry("env-1", false, true, false, false)),
    )
    private val removableElsewhere = MAC_ONLY_ROW.copy(configured = true, accounts = listOf(AccountEntry("login-1", false, true, false, true, canRemove = true)))

    private fun removalScreen(
        removal: AccountRemoval? = null,
        providers: List<AccountProvider> = listOf(removable, CHATGPT_ROW, removableElsewhere, KEY_ROW),
        states: Map<String, String> = emptyMap(),
        lang: UiLanguage = UiLanguage.EN,
    ) = state(
        AccountsState(
            open = true, supported = true, ready = true, listing = AccountsListing(providers, true, null), states = states,
            busy = removal?.step == AccountRemovalStep.RUNNING, removal = removal,
        ),
        lang,
    )

    /**
     * Improvement 913: an account the gateway marks has Remove at the end of its buttons, whatever its provider. The web's question
     * stands in the row of that account and warns before the last usable one; while the removal runs, no button of it takes a press.
     */
    @Test
    fun aMarkedAccountOffersItsRemovalBehindTheWebsQuestion() {
        show(removalScreen())
        rule.onNodeWithTag("accounts-other-toggle").performScrollTo().performClick()
        for (account in listOf("$CLAUDE_ACCOUNTS-default", "zgw-fake-oauth-login-1")) {
            rule.onNodeWithTag("account-remove-$account").performScrollTo().assertTextEquals(text("accounts.remove")).performClick()
            val last = rule.onNodeWithTag("account-remove-$account").getUnclippedBoundsInRoot()
            val pin = rule.onNodeWithTag("account-pin-$account").getUnclippedBoundsInRoot()
            assertTrue("after the other buttons: $last, $pin", last.top > pin.top || last.top == pin.top && last.left > pin.left)
        }
        rule.onNodeWithTag("account-row-$CLAUDE_ACCOUNTS-env-1").performScrollTo().assertIsDisplayed()
        rule.onNodeWithTag("account-remove-$CLAUDE_ACCOUNTS-env-1").assertDoesNotExist()
        rule.onNodeWithTag("account-remove-consequence").assertDoesNotExist()
        val asked = arrayOf("ask-remove:$CLAUDE_ACCOUNTS:default", "ask-remove:zgw-fake-oauth:login-1")
        assertCalls(*asked)

        val question = AccountRemoval(CLAUDE_ACCOUNTS, "default")
        show(removalScreen(question))
        rule.onNodeWithTag("account-remove-consequence").performScrollTo().assertTextEquals(text("accounts.remove.shared"))
            .assert(hasAnyAncestor(hasTestTag("account-row-$CLAUDE_ACCOUNTS-default")))
        rule.onNodeWithTag("account-remove-confirm").performScrollTo().assertTextEquals(text("accounts.remove")).performClick()
        rule.onNodeWithTag("account-remove-keep").performScrollTo().assertTextEquals(text("accounts.keep")).performClick()
        assertCalls(*asked, "remove", "keep")

        val alone = listOf(removable.copy(accounts = removable.accounts.take(1)), CHATGPT_ROW, removableElsewhere, KEY_ROW)
        val states = mapOf(CLAUDE_ACCOUNTS to "ok", "zgw-fake-oauth" to "needs_attention")
        show(removalScreen(question, alone, states))
        rule.onNodeWithTag("account-remove-consequence").assertTextEquals(text("accounts.remove.shared") + " " + text("accounts.remove.last"))
        show(removalScreen(question, alone, states, UiLanguage.KO))
        rule.onNodeWithTag("account-remove-consequence")
            .assertTextEquals(text("accounts.remove.shared", UiLanguage.KO) + " " + text("accounts.remove.last", UiLanguage.KO))
        rule.onNodeWithTag("account-remove-keep").assertTextEquals(text("accounts.keep", UiLanguage.KO))

        show(removalScreen(question.copy(step = AccountRemovalStep.RUNNING)))
        for (tag in listOf("account-remove-confirm", "account-remove-keep", "account-remove-$CLAUDE_ACCOUNTS-default", "account-remove-zgw-fake-oauth-login-1")) {
            rule.onNodeWithTag(tag).performScrollTo().assertIsNotEnabled().performClick()
        }
        assertCalls(*asked, "remove", "keep")
    }

    /** Improvement 913: why an account is still there stands in its row; what happened to one without a row stands under its provider, never under another. */
    @Test
    fun theEndOfARemovalStandsAtItsAccountOrUnderItsProvider() {
        val refused = AccountRemoval(CLAUDE_ACCOUNTS, "default", AccountRemovalStep.REFUSED, accountErrorText("accounts_busy", null, UiLanguage.EN))
        show(removalScreen(refused))
        val line = "account-removal-$CLAUDE_ACCOUNTS-default"
        rule.onNodeWithTag(line).performScrollTo().assertTextEquals(refused.error!!).assert(hasAnyAncestor(hasTestTag("account-row-$CLAUDE_ACCOUNTS-default")))
        rule.onNodeWithTag("account-remove-consequence").assertDoesNotExist()
        rule.onNodeWithTag("account-remove-$CLAUDE_ACCOUNTS-default").assertIsEnabled()

        val gone = listOf(removable.copy(accounts = removable.accounts.drop(1)), CHATGPT_ROW, removableElsewhere, KEY_ROW)
        fun underProvider(tag: String, words: String) {
            rule.onNodeWithTag(tag).performScrollTo().assertTextEquals(words).assert(hasAnyAncestor(hasTestTag("account-provider-$CLAUDE_ACCOUNTS")))
                .assert(hasAnyAncestor(hasTestTag("account-row-$CLAUDE_ACCOUNTS-env-1")).not())
        }
        show(removalScreen(refused, gone))
        underProvider(line, refused.error!!)
        show(removalScreen(refused.copy(step = AccountRemovalStep.REMOVED, error = null), gone))
        underProvider(line, text("accounts.removed", UiLanguage.EN, "name" to "default"))
        show(removalScreen(AccountRemoval("zgw-fake-oauth", "login-1", AccountRemovalStep.REMOVED), listOf(removable, MAC_ONLY_ROW), lang = UiLanguage.KO))
        rule.onNodeWithTag("accounts-other-toggle").performScrollTo().performClick()
        rule.onNodeWithTag("account-removal-zgw-fake-oauth-login-1").performScrollTo()
            .assertTextEquals(text("accounts.removed", UiLanguage.KO, "name" to "login-1")).assert(hasAnyAncestor(hasTestTag("account-other-zgw-fake-oauth")))
        rule.onNodeWithTag(line).assertDoesNotExist()
    }

    /** Improvement 913: as on the web, Keep has the focus, so the key that opened the question does not remove the account. */
    @OptIn(ExperimentalComposeUiApi::class)
    @Test
    fun withAKeyboardTheQuestionGivesKeepTheFocus() {
        show(removalScreen())
        rule.runOnIdle { assertTrue(inputs.requestInputMode(InputMode.Keyboard)) }
        for (again in 1..2) {
            show(removalScreen(AccountRemoval(CLAUDE_ACCOUNTS, "default")))
            rule.onNodeWithTag("account-remove-keep").assertIsFocused()
            show(removalScreen())
            rule.onNodeWithTag("account-remove-keep").assertDoesNotExist()
        }
    }

    /** Improvement 913: the question unfolds and folds with the app's one motion, and at once in the low-spec look. */
    @Test
    fun theQuestionUnfoldsUnderItsAccountAndAtOnceInTheLowSpecLook() {
        show(removalScreen())
        fun heights(state: UiState): List<Float> {
            rule.mainClock.autoAdvance = false
            shown = state
            return List(22) {
                Snapshot.sendApplyNotifications()
                rule.mainClock.advanceTimeByFrame()
                rule.onNodeWithTag("account-row-$CLAUDE_ACCOUNTS-default").getUnclippedBoundsInRoot().let { (it.bottom - it.top).value }
            }
        }
        val question = AccountRemoval(CLAUDE_ACCOUNTS, "default")
        val opens = heights(removalScreen(question))
        assertEquals("it only grows: $opens", opens.sorted(), opens)
        assertTrue("it passes the heights between: $opens", opens.count { it > opens.first() && it < opens.last() } > 5)
        val closes = heights(removalScreen())
        assertEquals("it only shrinks: $closes", closes.sortedDescending(), closes)
        assertTrue("it passes the heights between: $closes", closes.count { it < closes.first() && it > closes.last() } > 5)
        assertEquals("the row is as high as before", closes.last(), heights(removalScreen().copy(lowSpec = true)).last(), 0.5f)
        assertEquals("at once", setOf(opens.last()), heights(removalScreen(question).copy(lowSpec = true)).drop(1).toSet())
        assertEquals("at once", setOf(closes.last()), heights(removalScreen().copy(lowSpec = true)).drop(1).toSet())
    }

    @Test
    fun aKeyFieldShowsOnlyOnASecureLinkAndAPlainWifiLinkSaysWhy() {
        show(state(screen(keyAllowed = true)))
        rule.onNodeWithTag("accounts-other-toggle").performScrollTo().performClick()
        rule.onNodeWithTag("accounts-help-key-link").assertDoesNotExist()
        rule.onNodeWithTag("account-key-field").assertDoesNotExist()
        rule.onNodeWithTag("account-key-state-zgw-fake-key").performScrollTo().assertTextEquals(text("accounts.key.none"))
        rule.onNodeWithTag("account-key-state-xai").performScrollTo().assertTextEquals(text("accounts.key.saved", UiLanguage.EN, "hint" to "3a91"))
        rule.onNodeWithTag("account-key-open-xai").assertTextEquals(text("accounts.key.replace"))
        rule.onNodeWithTag("account-key-open-zgw-fake-key").performScrollTo().assertTextEquals(text("accounts.key.enter")).performClick()
        rule.onNodeWithTag("account-key-save").performScrollTo().assertIsNotEnabled()
        rule.onNodeWithTag("account-key-field").performScrollTo().performTextInput(ACCOUNTS_FAKE_KEY)
        shoot("key")
        rule.onNodeWithTag("account-key-save").assertIsEnabled().performClick()
        assertCalls("key:zgw-fake-key:$ACCOUNTS_FAKE_KEY")
        rule.onNodeWithTag("account-key-field").assertDoesNotExist()
        rule.onAllNodes(hasText(ACCOUNTS_FAKE_KEY, substring = true)).assertCountEquals(0)
        rule.onNodeWithTag("account-key-open-zgw-fake-key").performScrollTo().performClick()
        assertEmptyField("account-key-field")
        rule.onNodeWithTag("account-key-cancel").performScrollTo().performClick()
        rule.onNodeWithTag("account-key-field").assertDoesNotExist()

        show(state(screen(keyAllowed = false)))
        rule.onNodeWithTag("accounts-help-key-link").performScrollTo().assertIsDisplayed().assertTextEquals(text("accounts.error.key_needs_secure_link"))
        for (provider in listOf("zgw-fake-key", "xai")) rule.onNodeWithTag("account-key-open-$provider").assertDoesNotExist()
        rule.onNodeWithTag("account-key-field").assertDoesNotExist()
        rule.onNodeWithTag("account-key-state-xai").performScrollTo().assertIsDisplayed()
        shoot("plain-wifi")
    }

    @Test
    fun theSignInPanelFollowsTheStepsAndNeverKeepsWhatWasPasted() {
        show(state(screen(claudeLogin("starting", page = null))))
        rule.onNodeWithTag("account-login-starting").performScrollTo().assertIsDisplayed()
        rule.onNodeWithTag("account-login-open").assertDoesNotExist()
        rule.onNodeWithTag("account-login-field").assertDoesNotExist()
        rule.onNodeWithTag("account-sign-in-$CHATGPT_ACCOUNTS").performScrollTo().assertIsNotEnabled()

        show(state(screen(claudeLogin("url"))))
        rule.onNodeWithTag("account-login-help").performScrollTo().assertTextEquals(text("accounts.login.help.$CLAUDE_ACCOUNTS"))
        rule.onNodeWithTag("account-login-open").performScrollTo().assertTextEquals(text("accounts.login.openPage")).performClick()
        rule.onNodeWithTag("account-login-field").assertDoesNotExist()
        assertCalls("page")

        show(state(screen(claudeLogin("prompt", AccountPrompt("d1", "input", "Paste the code from the sign-in page here:", null, null)))))
        rule.onNodeWithTag("account-login-title").performScrollTo().assertTextEquals("Paste the code from the sign-in page here:")
        rule.onNodeWithTag("account-login-open").assertExists()
        rule.onNodeWithTag("account-login-submit").performScrollTo().assertIsNotEnabled()
        rule.onNodeWithTag("account-login-field").performScrollTo().performTextInput("  $ACCOUNTS_FAKE_CODE ")
        shoot("paste")
        rule.onNodeWithTag("account-login-submit").assertIsEnabled().performClick()
        assertCalls("page", "answer:$ACCOUNTS_FAKE_CODE")
        assertEmptyField("account-login-field")
        rule.onAllNodes(hasText(ACCOUNTS_FAKE_CODE, substring = true)).assertCountEquals(0)

        rule.onNodeWithTag("account-login-field").performTextInput("typed for the first prompt")
        show(state(screen(claudeLogin("prompt", AccountPrompt("d2", "input", "Name for this account (existing: default)", null, "account-2")))))
        rule.onNodeWithTag("account-login-title").performScrollTo().assertTextEquals("Name for this account (existing: default)")
        assertEmptyField("account-login-field")
        rule.onNodeWithTag("account-login-cancel").performScrollTo().performClick()
        assertCalls("page", "answer:$ACCOUNTS_FAKE_CODE", "cancel")
    }

    @Test
    fun anEndedOrMacOnlySignInSaysSoWithoutAPasteField() {
        show(state(screen(claudeLogin("done"))))
        rule.onNodeWithTag("account-login-done").performScrollTo().assertTextEquals(text("accounts.login.done"))
        for (tag in listOf("account-login-field", "account-login-submit", "account-login-cancel", "account-login-open")) {
            rule.onNodeWithTag(tag).assertDoesNotExist()
        }
        rule.onNodeWithTag("account-sign-in-$CHATGPT_ACCOUNTS").performScrollTo().assertIsEnabled()

        show(state(screen(claudeLogin("failed", error = "login_failed", message = "The pasted code was not accepted"))))
        rule.onNodeWithTag("account-login-error").performScrollTo()
            .assertTextEquals(accountErrorText("login_failed", "The pasted code was not accepted", UiLanguage.EN))
        rule.onNodeWithTag("account-login-field").assertDoesNotExist()
        shoot("failed")

        show(state(screen(claudeLogin("prompt", AccountPrompt("d3", "select", "Pick a method", null, null)))))
        rule.onNodeWithTag("account-login-mac-only").performScrollTo().assertTextEquals(text("accounts.error.mac_only_method"))
        rule.onNodeWithTag("account-login-field").assertDoesNotExist()
        rule.onNodeWithTag("account-login-cancel").performScrollTo().assertIsEnabled()
    }

    @Test
    fun offlineBusyAndAFailedReadDisableSignInAndSayWhy() {
        show(state(screen(), connection = GatewaySocket.State.CLOSED))
        rule.onNodeWithTag("accounts-offline").assertTextEquals(text("accounts.offline"))
        rule.onNodeWithTag("account-sign-in-$CHATGPT_ACCOUNTS").performScrollTo().assertIsNotEnabled()
        rule.onNodeWithTag("account-again-$CLAUDE_ACCOUNTS-work").performScrollTo().assertIsNotEnabled()

        show(state(screen().copy(busy = true)))
        rule.onNodeWithTag("accounts-offline").assertDoesNotExist()
        rule.onNodeWithTag("account-sign-in-$CHATGPT_ACCOUNTS").performScrollTo().assertIsNotEnabled()

        val failed = accountErrorText("accounts_busy", null, UiLanguage.EN)
        show(state(screen().copy(readError = failed, error = accountErrorText("key_rejected", null, UiLanguage.EN), loading = true)))
        rule.onNodeWithTag("accounts-loading").performScrollTo().assertTextEquals(text("accounts.loading"))
        rule.onNodeWithTag("accounts-read-error").performScrollTo().assertTextEquals(failed)
        rule.onNodeWithTag("accounts-error").performScrollTo().assertTextEquals(accountErrorText("key_rejected", null, UiLanguage.EN))
        rule.onNodeWithTag("accounts-refresh").performScrollTo().performClick()
        assertCalls("reload")
        shoot("errors")
    }

    @Test
    fun anEngineWithoutAccountSupportSaysSoAndOffersNoSignIn() {
        show(state(AccountsState(open = true, supported = true, engineUnsupported = true)))
        rule.onNodeWithTag("accounts-unsupported").assertTextEquals(text("accounts.unsupported"))
        rule.onNodeWithTag("account-provider-$CLAUDE_ACCOUNTS").assertDoesNotExist()
        rule.onNodeWithTag("accounts-other-toggle").assertDoesNotExist()
    }

    @Test
    fun koreanShowsTheKoreanHelpAndNotice() {
        show(state(screen(keyAllowed = false), lang = UiLanguage.KO))
        rule.onNodeWithTag("accounts-help-manage").assertTextEquals(text("accounts.help.manage", UiLanguage.KO))
        rule.onNodeWithTag("accounts-other-toggle").performScrollTo().performClick()
        rule.onNodeWithTag("accounts-help-key-link").performScrollTo().assertTextEquals(text("accounts.error.key_needs_secure_link", UiLanguage.KO))
        rule.onNodeWithTag("account-help-zgw-fake-oauth").performScrollTo().assertTextEquals(text("accounts.error.mac_only_method", UiLanguage.KO))
        rule.onNodeWithTag("account-help-github-copilot").performScrollTo().assertTextEquals(text("accounts.error.device_code_unsupported", UiLanguage.KO))
        shoot("korean")

        show(state(AccountsState(supported = true, ready = false), lang = UiLanguage.KO, more = true))
        rule.onNodeWithTag("settings-accounts").performScrollTo().assert(hasText(text("accounts.notice.signIn", UiLanguage.KO), substring = true))
    }

    /** The screen stands under the head of every screen of More: its back arrow has the tag of the Close button it replaced. */
    @Test
    fun theBackArrowAndTheBackKeyLeaveTheScreen() {
        show(state(screen()))
        rule.onNodeWithTag("accounts-close").assertContentDescriptionEquals(I18n.t(ScreensStrings, "screens.back", UiLanguage.EN)).performClick()
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        assertCalls("close", "close")
    }
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w320dp-h640dp-xxhdpi")
class AccountsNarrowScreenTest : AccountsScreenCase() {
    override val width = 320

    @Test
    fun aNarrowPhoneWithLargeTextKeepsEveryControlInsideTheScreen() {
        val attention = listOf(AccountAttention(CLAUDE_ACCOUNTS, CLAUDE_ROW.name))
        show(state(AccountsState(supported = true, ready = false, attention = attention)), fontScale = 1.5f)
        for (tag in listOf("inbox-open", "connection-status")) {
            val bounds = rule.onNodeWithTag(tag).assertIsDisplayed().getBoundsInRoot()
            assertTrue("$tag stays inside the screen: $bounds", bounds.left >= 0.dp && bounds.right <= width.dp)
        }
        shoot("attention-large-text")

        val prompt = AccountPrompt("d1", "input", "Complete login in your browser, or paste the authorization code / redirect URL here:", null, null)
        val login = AccountLogin(CHATGPT_ACCOUNTS, "prompt", SIGN_IN_PAGE, "Waiting for the sign-in to finish", prompt, null, null)
        show(state(screen(login).copy(removal = AccountRemoval(CLAUDE_ACCOUNTS, "work"))))
        val close = rule.onNodeWithTag("accounts-close").assertIsDisplayed().getBoundsInRoot()
        assertTrue("accounts-close stays inside the screen: $close", close.left >= 0.dp && close.right <= width.dp)
        val scrolled = listOf(
            "accounts-help-manage", "accounts-help-pin", "account-pin-$CLAUDE_ACCOUNTS-work", "account-again-$CLAUDE_ACCOUNTS-work",
            "account-test-$CLAUDE_ACCOUNTS-work", "account-remove-$CLAUDE_ACCOUNTS-work", "account-remove-consequence", "account-remove-confirm",
            "account-remove-keep", "account-sign-in-$CLAUDE_ACCOUNTS", "account-login-help",
            "account-login-open", "account-login-title", "account-login-field", "account-login-submit", "account-login-cancel", "accounts-other-toggle",
        )
        for (tag in scrolled) {
            val bounds = rule.onNodeWithTag(tag).performScrollTo().assertIsDisplayed().getBoundsInRoot()
            assertTrue("$tag stays inside the screen: $bounds", bounds.left >= 0.dp && bounds.right <= width.dp)
        }
        rule.onNodeWithTag("account-login-help").assertTextEquals(text("accounts.login.help.$CHATGPT_ACCOUNTS"))
        rule.onNodeWithTag("account-login-field").performScrollTo()
        shoot("paste-large-text")
    }

    /** Improvement 913: a question that opens under the edge of the screen comes into view whole, as the web's focus brings it there. */
    @Test
    fun theQuestionOfTheLowestAccountComesIntoView() {
        show(state(screen()), fontScale = 1.5f)
        val button = rule.onNodeWithTag("account-remove-$CLAUDE_ACCOUNTS-work").performScrollTo().assertIsDisplayed().getUnclippedBoundsInRoot()
        assertTrue("the button stands low: $button", button.bottom > 400.dp)
        show(state(screen().copy(removal = AccountRemoval(CLAUDE_ACCOUNTS, "work"))))
        for (tag in listOf("account-remove-consequence", "account-remove-confirm", "account-remove-keep")) {
            val seen = rule.onNodeWithTag(tag).assertIsDisplayed().getBoundsInRoot()
            assertEquals("$tag is not cut off", rule.onNodeWithTag(tag).getUnclippedBoundsInRoot(), seen)
        }
        shoot("removal-large-text")
    }
}
