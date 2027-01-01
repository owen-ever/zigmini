package dev.zigmini.app

import dev.zigmini.core.UiLanguage
import dev.zigmini.core.screenLanguage
import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** Which language the screens have (core I18n.kt): the shipped function or one code mutant, (saved, phone) -> language. */
internal typealias LanguageRule = (String?, String) -> UiLanguage?

/** Mutation guard 1: the language a gateway has told wins over the phone's, whatever that is. */
internal fun guardSavedLanguage(rule: LanguageRule) {
    for (phone in listOf("ko", "en", "ja")) {
        assertEquals("en on a phone in $phone", UiLanguage.EN, rule("en", phone))
        assertEquals("ko on a phone in $phone", UiLanguage.KO, rule("ko", phone))
    }
}

/** Mutation guard 2: without a saved language it is the phone's, and English where zigmini does not have that one. */
internal fun guardPhoneLanguage(rule: LanguageRule) {
    for (saved in listOf(null, "", "fr")) {
        assertEquals("saved: $saved", UiLanguage.KO, rule(saved, "ko"))
        assertEquals("saved: $saved", UiLanguage.EN, rule(saved, "en"))
        for (phone in listOf("ja", "kok", "")) assertEquals("saved: $saved, phone: $phone", UiLanguage.EN, rule(saved, phone))
    }
}

internal fun firstLanguageGuards(rule: LanguageRule) {
    guardSavedLanguage(rule)
    guardPhoneLanguage(rule)
}

internal object FirstLanguageMutator : CodeMutator("dev.zigmini.core.I18nKt", { it == "screenLanguage" }, emptyMap()) {
    /** [bytes] as `I18nKt` in its own loader, called through reflection. */
    fun ruleOf(bytes: ByteArray): LanguageRule {
        val method = load(bytes).declaredMethods.single { it.name == "screenLanguage" }
        return { saved, phone ->
            try {
                method.invoke(null, saved, phone) as UiLanguage?
            } catch (e: InvocationTargetException) {
                throw e.targetException
            }
        }
    }
}

class FirstLanguageGuardTest {
    @Test fun theLanguageOfTheGatewayWins() = guardSavedLanguage(::screenLanguage)

    @Test fun withoutOneThePhonesLanguageCounts() = guardPhoneLanguage(::screenLanguage)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = firstLanguageGuards(FirstLanguageMutator.ruleOf(FirstLanguageMutator.original))
}
