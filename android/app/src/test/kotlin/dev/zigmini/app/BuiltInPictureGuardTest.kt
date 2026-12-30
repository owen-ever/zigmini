package dev.zigmini.app

import dev.zigmini.app.ui.builtInPicture
import org.junit.Assert.assertEquals
import org.junit.Test

/** Mutation guard (improvement 933): at 24dp and less the built-in picture is the small drawing of Zig, above that the whole one. */
internal fun guardBuiltInPicture(picture: (Int) -> Int) {
    for (size in listOf(1, 16, 22, 23, 24)) assertEquals("${size}dp", R.drawable.zigmini_profile_small, picture(size))
    for (size in listOf(25, 26, 36, 64, 512)) assertEquals("${size}dp", R.drawable.zigmini_profile, picture(size))
}

/** Code mutants of `builtInPicture` in `ProfileKt`, for [BuiltInPictureMutationTest]. */
internal object BuiltInPictureMutator : CodeMutator("dev.zigmini.app.ui.ProfileKt", { it == "builtInPicture" }, emptyMap()) {
    /** [bytes] as `ProfileKt` in its own loader; `builtInPicture` is called through reflection. */
    fun pictureOf(bytes: ByteArray): (Int) -> Int {
        val method = load(bytes).declaredMethods.single { it.name == "builtInPicture" }.also { it.isAccessible = true }
        return { size ->
            try {
                method.invoke(null, size) as Int
            } catch (e: java.lang.reflect.InvocationTargetException) {
                throw e.targetException
            }
        }
    }
}

class BuiltInPictureGuardTest {
    @Test fun theDrawingFollowsTheSizeOfThePicture() = guardBuiltInPicture(::builtInPicture)

    @Test fun theUnmutatedClassLoadedApartPassesTheGuard() = guardBuiltInPicture(BuiltInPictureMutator.pictureOf(BuiltInPictureMutator.original))
}
