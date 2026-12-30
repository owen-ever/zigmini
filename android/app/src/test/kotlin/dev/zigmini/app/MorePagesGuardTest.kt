package dev.zigmini.app

import dev.zigmini.app.ui.GatewayUpdateOffer
import dev.zigmini.app.ui.ProviderDot
import dev.zigmini.app.ui.enrollReady
import dev.zigmini.app.ui.gatewayUpdateOffer
import dev.zigmini.app.ui.providerDot
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/** The rules of the screens of More (work 52664c6d): the shipped functions, or a code mutant of one of them. */
internal class MorePageRule(
    val offer: (Boolean, Boolean, Boolean, Int) -> GatewayUpdateOffer,
    val enroll: (Boolean, String, String) -> Boolean,
    val dot: (String) -> ProviderDot,
)

internal val shippedMorePages = MorePageRule(::gatewayUpdateOffer, ::enrollReady, ::providerDot)

/** Mutation guard 1: the version row offers the update only for a newer version the gateway installs itself; a running update comes before waiting questions. */
internal fun guardUpdateOffer(rule: MorePageRule) {
    assertEquals("no newer version", GatewayUpdateOffer.None, rule.offer(false, true, false, 0))
    assertEquals("no newer version, whatever else is so", GatewayUpdateOffer.None, rule.offer(false, true, true, 3))
    assertEquals("an install the gateway cannot update", GatewayUpdateOffer.None, rule.offer(true, false, false, 0))
    assertEquals("an install the gateway cannot update, whatever else is so", GatewayUpdateOffer.None, rule.offer(true, false, true, 2))
    assertEquals("the update", GatewayUpdateOffer.Update, rule.offer(true, true, false, 0))
    assertEquals("a count below zero holds nothing", GatewayUpdateOffer.Update, rule.offer(true, true, false, -1))
    assertEquals("one waiting question holds it", GatewayUpdateOffer.Held, rule.offer(true, true, false, 1))
    assertEquals("many waiting questions hold it", GatewayUpdateOffer.Held, rule.offer(true, true, false, 12))
    assertEquals("a running update", GatewayUpdateOffer.Busy, rule.offer(true, true, true, 0))
    assertEquals("a running update comes before the questions", GatewayUpdateOffer.Busy, rule.offer(true, true, true, 4))
}

/** Mutation guard 2: Enroll needs a token, and an address or a whole zigmini:// text in the token; nothing is sent while something else runs. */
internal fun guardEnrollReady(rule: MorePageRule) {
    assertTrue("an address and a token", rule.enroll(false, "https://mac.example", "token-1"))
    assertTrue("a whole enrollment text needs no address", rule.enroll(false, "", "zigmini://enroll?x=1"))
    assertTrue("blanks around either change nothing", rule.enroll(false, "  ", "  zigmini://enroll?x=1 "))
    assertFalse("no token", rule.enroll(false, "https://mac.example", ""))
    assertFalse("a blank token", rule.enroll(false, "https://mac.example", "   "))
    assertFalse("a token without an address", rule.enroll(false, "", "token-1"))
    assertFalse("a token with a blank address", rule.enroll(false, "   ", "token-1"))
    assertFalse("the scheme is told by its exact letters", rule.enroll(false, "", "ZIGMINI://enroll?x=1"))
    assertFalse("busy with an address", rule.enroll(true, "https://mac.example", "token-1"))
    assertFalse("busy with an enrollment text", rule.enroll(true, "", "zigmini://enroll?x=1"))
}

/** Mutation guard 3: the two subscriptions have their own dot, and every other provider the common one. */
internal fun guardProviderDot(rule: MorePageRule) {
    assertEquals(ProviderDot.Claude, rule.dot("anthropic-subscription"))
    assertEquals(ProviderDot.ChatGpt, rule.dot("chatgpt-subscription"))
    assertEquals(ProviderDot.Other, rule.dot("github-copilot"))
    assertEquals("an id is told by its exact letters", ProviderDot.Other, rule.dot("Anthropic-Subscription"))
    assertEquals(ProviderDot.Other, rule.dot(""))
}

private const val GATEWAY_PAGE_TARGET = "dev.zigmini.app.ui.PairingKt"
private const val ACCOUNTS_PAGE_TARGET = "dev.zigmini.app.ui.AccountsSettingsKt"
private val GATEWAY_PAGE_RULES = setOf("gatewayUpdateOffer", "enrollReady")
private const val ACCOUNTS_PAGE_RULE = "providerDot"

private fun isGatewayPageRule(name: String) = name in GATEWAY_PAGE_RULES

/**
 * Mutants left out of the run, each derived from the compiled class with its reason: a constant whose only reader asks
 * "zero or not", and an ill-typed value handed to a boolean parameter (`startsWith(prefix, ignoreCase)` of enrollReady).
 */
private val GATEWAY_PAGE_EQUIVALENT: Map<Regex, String> by lazy {
    zeroTestedSites(GATEWAY_PAGE_TARGET, ::isGatewayPageRule) + illTypedBooleanArguments(GATEWAY_PAGE_TARGET, ::isGatewayPageRule)
}

internal object GatewayPageMutator : CodeMutator(GATEWAY_PAGE_TARGET, ::isGatewayPageRule, GATEWAY_PAGE_EQUIVALENT)

internal object AccountsPageMutator : CodeMutator(ACCOUNTS_PAGE_TARGET, { it == ACCOUNTS_PAGE_RULE }, emptyMap())

private fun Method.callStatic(vararg args: Any?): Any? = try {
    invoke(null, *args)
} catch (e: InvocationTargetException) {
    throw e.targetException
}

/**
 * The rules with the functions of [gateway] (`PairingKt` as a mutant made it) or of [accounts] (`AccountsSettingsKt`) in
 * the place of the shipped ones; null keeps the shipped ones of that file.
 */
internal fun morePageRuleOf(gateway: ByteArray?, accounts: ByteArray?): MorePageRule {
    var rule = shippedMorePages
    if (gateway != null) {
        val methods = GatewayPageMutator.load(gateway).declaredMethods.filter { it.name in GATEWAY_PAGE_RULES }.associateBy { it.name }
        rule = MorePageRule(
            { known, updatable, busy, waiting -> methods.getValue("gatewayUpdateOffer").callStatic(known, updatable, busy, waiting) as GatewayUpdateOffer },
            { busy, server, token -> methods.getValue("enrollReady").callStatic(busy, server, token) as Boolean },
            rule.dot,
        )
    }
    if (accounts != null) {
        val dot = AccountsPageMutator.load(accounts).declaredMethods.single { it.name == ACCOUNTS_PAGE_RULE }
        rule = MorePageRule(rule.offer, rule.enroll, { id -> dot.callStatic(id) as ProviderDot })
    }
    return rule
}

class MorePagesGuardTest {
    @Test fun theVersionRowOffersTheUpdateOnlyWhenItCanRun() = guardUpdateOffer(shippedMorePages)

    @Test fun enrollNeedsATokenAndAnAddressOrAWholeEnrollmentText() = guardEnrollReady(shippedMorePages)

    @Test fun theTwoSubscriptionsHaveTheirOwnDot() = guardProviderDot(shippedMorePages)
}
