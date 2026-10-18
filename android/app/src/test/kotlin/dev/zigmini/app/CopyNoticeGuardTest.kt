package dev.zigmini.app

import dev.zigmini.app.ui.showsAppCopyNotice
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Bug 84 rule: the shipped `showsAppCopyNotice`, or a code mutant of it. */
internal typealias CopyNoticeRule = (Int) -> Boolean

internal val shippedCopyNotice: CopyNoticeRule = { showsAppCopyNotice(it) }

/** Mutation guard 1: below Android 13 the app shows its own copy notice. */
internal fun guardOldAndroidShowsTheAppNotice(rule: CopyNoticeRule) {
    for (sdk in listOf(26, 30, 31, 32)) assertTrue("SDK $sdk shows the app notice", rule(sdk))
}

/** Mutation guard 2: Android 13 and newer show only the system notice. */
internal fun guardAndroid13AndNewerShowOnlyTheSystemNotice(rule: CopyNoticeRule) {
    for (sdk in listOf(33, 34, 35, 36)) assertFalse("SDK $sdk leaves the notice to the system", rule(sdk))
}

internal object CopyNoticeMutator : CodeMutator("dev.zigmini.app.ui.CopyNoticeKt", { it == "showsAppCopyNotice" }, emptyMap())

internal fun copyNoticeRuleOf(bytes: ByteArray): CopyNoticeRule {
    val method = CopyNoticeMutator.load(bytes).declaredMethods.single { it.name == "showsAppCopyNotice" && it.parameterCount == 1 }
    return { sdk -> invoke(method, sdk) as Boolean }
}

internal fun copyNoticeGuards(rule: CopyNoticeRule) {
    guardOldAndroidShowsTheAppNotice(rule)
    guardAndroid13AndNewerShowOnlyTheSystemNotice(rule)
}

class CopyNoticeGuardTest {
    @Test fun belowAndroid13TheAppShowsItsCopyNotice() = guardOldAndroidShowsTheAppNotice(shippedCopyNotice)

    @Test fun fromAndroid13OnlyTheSystemNoticeIsShown() = guardAndroid13AndNewerShowOnlyTheSystemNotice(shippedCopyNotice)

    @Test fun theMutantLoaderReproducesTheShippedRule() = copyNoticeGuards(copyNoticeRuleOf(CopyNoticeMutator.original))

    @Test
    fun theMutatorFindsMutantsInTheRule() {
        assertTrue(CopyNoticeMutator.all().isNotEmpty())
    }
}
