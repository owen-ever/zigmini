package dev.zigmini.app

import dev.zigmini.app.ui.ImageSaves
import java.lang.reflect.InvocationTargetException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The saves of images: the shipped [ImageSaves], or a code mutant of it, on the scope it is given. */
internal class SaveRules(val isSaving: (String) -> Boolean, val start: (String, suspend (String) -> Boolean, (String) -> Unit) -> Unit)
internal typealias SavesOn = (CoroutineScope) -> SaveRules

internal val shippedSaves: SavesOn = { scope -> ImageSaves(scope).let { SaveRules(it::isSaving, it::start) } }

/** A failure inside a save is no failure of the thread: the guards see it by what was not told. */
private fun saveScope() = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined + CoroutineExceptionHandler { _, _ -> })

/** Mutation guard 1: an image is saved once at a time, other images meanwhile, and the same one again after the end. */
internal fun guardOneSaveAtATime(on: SavesOn) {
    val end = CompletableDeferred<Boolean>()
    val asked = mutableListOf<String>()
    val told = mutableListOf<String>()
    val saves = on(saveScope())
    fun press(url: String) = saves.start(url, { asked += it; end.await() }, { told += "$url $it" })
    assertFalse(saves.isSaving("a"))
    press("a")
    press("a")
    assertTrue(saves.isSaving("a"))
    assertFalse(saves.isSaving("b"))
    press("b")
    press("a")
    assertEquals(listOf("a", "b"), asked)
    assertEquals("nothing is told before the end", emptyList<String>(), told)
    end.complete(true)
    assertEquals(listOf("a images.saved", "b images.saved"), told)
    assertFalse(saves.isSaving("a"))
    press("a")
    assertEquals(listOf("a", "b", "a"), asked)
    assertEquals(3, told.size)
}

/** Mutation guard 2: a save says once how it ended, whether it took time or not. */
internal fun guardTheEndIsTold(on: SavesOn) {
    for ((saved, notice) in listOf(true to "images.saved", false to "images.saveFailed")) for (takesTime in listOf(false, true)) {
        val end = CompletableDeferred<Boolean>()
        val told = mutableListOf<String>()
        val saves = on(saveScope())
        saves.start("a", { if (takesTime) end.await() else saved }, { told += it })
        end.complete(saved)
        assertEquals("saved=$saved takesTime=$takesTime", listOf(notice), told)
        assertFalse(saves.isSaving("a"))
    }
}

internal fun imageSavesGuards(on: SavesOn) {
    guardOneSaveAtATime(on)
    guardTheEndIsTold(on)
}

private const val SAVES = "dev.zigmini.app.ui.ImageSaves"
private const val SAVE_BODY = "$SAVES\$start\$1"

/** The press, and the save that it starts: the body of `launch` is a class of its own. */
internal object ImageSavesMutator : CodeMutator(SAVES, { it == "start" }, emptyMap())
internal object ImageSaveBodyMutator : CodeMutator(
    SAVE_BODY, { it == "invokeSuspend" },
    mapOf(Regex("invokeSuspend@ARETURN#1:returnNull") to "the end of the body returns Unit, and launch ignores what its body returns"),
)

/** Both classes in one loader of their own, so the mutant of one works with the other. */
internal fun savesOf(press: ByteArray = ImageSavesMutator.original, body: ByteArray = ImageSaveBodyMutator.original): SavesOn {
    val classes = mapOf(SAVES to press, SAVE_BODY to body)
    val loader = object : ClassLoader(CodeMutator::class.java.classLoader) {
        override fun loadClass(name: String, resolve: Boolean): Class<*> {
            val bytes = classes[name] ?: return super.loadClass(name, resolve)
            return synchronized(this) { findLoadedClass(name) ?: defineClass(name, bytes, 0, bytes.size) }
        }
    }
    val type = loader.loadClass(SAVES)
    val make = type.declaredConstructors.single { it.parameterCount == 1 }
    val isSaving = type.declaredMethods.single { it.name == "isSaving" }
    val start = type.declaredMethods.single { it.name == "start" }
    fun call(block: () -> Any?): Any? = try { block() } catch (e: InvocationTargetException) { throw e.targetException }
    return { scope ->
        val saves = make.newInstance(scope)
        SaveRules({ url -> call { isSaving.invoke(saves, url) } as Boolean }, { url, save, tell -> call { start.invoke(saves, url, save, tell) } })
    }
}

class ImageSavesGuardTest {
    @Test fun anImageIsSavedOnceAtATime() = guardOneSaveAtATime(shippedSaves)

    @Test fun aSaveSaysHowItEnded() = guardTheEndIsTold(shippedSaves)

    @Test fun theUnmutatedClassesLoadedApartPassEveryGuard() = imageSavesGuards(savesOf())
}
