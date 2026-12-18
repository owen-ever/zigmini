package dev.zigmini.app

import dev.zigmini.app.ui.ProfileLook
import dev.zigmini.app.ui.profileLook
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Mutation guard (bug 630): the names the screens show for the active gateway's profile follow the gateway's UI language.
 * Without a nickname the Korean screen names the user "나" and the agent "지그", like the web; before the fix it showed
 * "Me" and "Zig", because `profileLook` left out the language and the name functions fell back to English.
 */
internal fun guardProfileLook(look: (UiState) -> ProfileLook) {
    assertEquals("Korean defaults", ProfileLook("지그", null, "나"), look(UiState(uiLanguage = UiLanguage.KO)))
    assertEquals("English defaults", ProfileLook("Zig", null, "Me"), look(UiState(uiLanguage = UiLanguage.EN)))
    assertEquals("blank names take the Korean defaults", ProfileLook("지그", null, "나"), look(UiState(uiLanguage = UiLanguage.KO, nickname = " ", agentName = "")))
    assertEquals("profile names win in either language", ProfileLook("바리", null, "재노스"), look(UiState(uiLanguage = UiLanguage.KO, nickname = " 재노스 ", agentName = "바리")))
    assertEquals(ProfileLook("바리", null, "재노스"), look(UiState(uiLanguage = UiLanguage.EN, nickname = "재노스", agentName = " 바리")))
}

private const val PROFILE_LOOK_TARGET = "dev.zigmini.app.ui.ProfileKt"

/** Code mutants of `profileLook` in `ProfileKt`, for [ProfileLookMutationTest]. */
internal object ProfileLookMutator : CodeMutator(PROFILE_LOOK_TARGET, { it.startsWith("profileLook") }, emptyMap()) {
    /** [bytes] as `ProfileKt` in its own loader; `profileLook` is called through reflection. */
    fun lookOf(bytes: ByteArray): (UiState) -> ProfileLook {
        val method = load(bytes).declaredMethods.single { it.name.startsWith("profileLook") }.also { it.isAccessible = true }
        return { state ->
            try {
                method.invoke(null, state) as ProfileLook
            } catch (e: java.lang.reflect.InvocationTargetException) {
                throw e.targetException
            }
        }
    }
}

class ProfileLookGuardTest {
    @Test fun theScreensNamesFollowTheUiLanguage() = guardProfileLook(::profileLook)

    @Test fun theUnmutatedClassLoadedApartPassesTheGuard() = guardProfileLook(ProfileLookMutator.lookOf(ProfileLookMutator.original))
}
