package dev.zigmini.app

import androidx.compose.foundation.text.contextmenu.data.TextContextMenuData
import androidx.compose.foundation.text.contextmenu.data.TextContextMenuItem
import androidx.compose.foundation.text.contextmenu.data.TextContextMenuKeys
import androidx.compose.foundation.text.contextmenu.data.TextContextMenuSeparator
import androidx.compose.foundation.text.contextmenu.provider.TextContextMenuDataProvider
import androidx.compose.foundation.text.contextmenu.provider.TextContextMenuProvider
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.LayoutCoordinates
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

internal typealias ToolbarFactory = (onCopied: () -> Unit) -> TextContextMenuProvider

private const val TOOLBAR_TARGET = "dev.zigmini.app.ui.AutoCopyToolbar"

internal val shippedToolbar: ToolbarFactory = toolbarFactory(Class.forName(TOOLBAR_TARGET))

internal fun toolbarFactory(toolbar: Class<*>): ToolbarFactory {
    val make = toolbar.declaredConstructors.single().apply { isAccessible = true }
    return { onCopied -> make.newInstance(onCopied) as TextContextMenuProvider }
}

private val labels = mapOf(
    TextContextMenuKeys.CutKey to "cut", TextContextMenuKeys.CopyKey to "copy",
    TextContextMenuKeys.PasteKey to "paste", TextContextMenuKeys.SelectAllKey to "selectAll",
)

private fun menu(events: MutableList<String>, vararg keys: Any) = object : TextContextMenuDataProvider {
    private val data = TextContextMenuData(keys.map { key ->
        if (key === TextContextMenuSeparator) TextContextMenuSeparator
        else TextContextMenuItem(key, labels.getValue(key), 0) { events.add(labels.getValue(key)) }
    })
    override fun data() = data
    override fun position(destinationCoordinates: LayoutCoordinates): Offset = error("the toolbar is never placed")
    override fun contentBounds(destinationCoordinates: LayoutCoordinates): Rect = error("the toolbar is never placed")
}

private fun show(make: ToolbarFactory, vararg keys: Any, cancelBeforeResume: Boolean = false): List<String> {
    val events = mutableListOf<String>()
    val toolbar = make { events.add("toast") }
    runBlocking {
        val job = launch(start = CoroutineStart.UNDISPATCHED) { toolbar.showTextContextMenu(menu(events, *keys)) }
        assertEquals("the toolbar acts only after the gesture callback that opened it returns", emptyList<String>(), events)
        if (cancelBeforeResume) job.cancel()
        job.join()
    }
    return events
}

/** Mutation guard 1: the selection is copied once through the Copy item, then the "copied" callback runs once. */
internal fun guardCopiesOnce(make: ToolbarFactory) {
    assertEquals(listOf("copy", "toast"), show(make, TextContextMenuKeys.CutKey, TextContextMenuKeys.CopyKey, TextContextMenuKeys.PasteKey, TextContextMenuKeys.SelectAllKey))
}

/** Mutation guard 2: Copy is found wherever it sits in the menu, and no other item (or separator) is clicked. */
internal fun guardOnlyCopyIsClicked(make: ToolbarFactory) {
    assertEquals(listOf("copy", "toast"), show(make, TextContextMenuKeys.SelectAllKey, TextContextMenuSeparator, TextContextMenuKeys.PasteKey, TextContextMenuKeys.CopyKey))
    assertEquals(listOf("copy", "toast"), show(make, TextContextMenuKeys.CopyKey))
}

/** Mutation guard 3: a menu without Copy copies nothing and says nothing. */
internal fun guardNoCopyItemNoToast(make: ToolbarFactory) {
    assertEquals(emptyList<String>(), show(make, TextContextMenuKeys.CutKey, TextContextMenuKeys.PasteKey, TextContextMenuKeys.SelectAllKey))
    assertEquals(emptyList<String>(), show(make))
}

/** Mutation guard 4: hiding the toolbar before it resumes (a new gesture started) cancels the copy. */
internal fun guardHidingCancelsTheCopy(make: ToolbarFactory) {
    assertEquals(emptyList<String>(), show(make, TextContextMenuKeys.CopyKey, cancelBeforeResume = true))
}

internal fun toolbarGuards(make: ToolbarFactory) {
    guardCopiesOnce(make)
    guardOnlyCopyIsClicked(make)
    guardNoCopyItemNoToast(make)
    guardHidingCancelsTheCopy(make)
}

/** The in-house bytecode mutator ([CodeMutator]) on `AutoCopyToolbar.showTextContextMenu`. */
internal object ToolbarMutator : CodeMutator(
    TOOLBAR_TARGET, { it == "showTextContextMenu" },
    mapOf(
        Regex("showTextContextMenu@LDC#0:.*") to "the continuation-reuse mask (label & MIN_VALUE) only meets this function's own continuation on resume, " +
            "where label is MIN_VALUE|1, which MIN_VALUE+1 and MAX_VALUE also leave non-zero; the function never calls itself",
        Regex("showTextContextMenu@ISUB#0:toIADD") to "label - MIN_VALUE and label + MIN_VALUE are the same 32-bit value",
        Regex("showTextContextMenu@ARETURN#[12]:returnNull") to "returns Unit on the no-Copy path and after the copy; Kotlin callers never read " +
            "a Unit result (they push Unit themselves) and the launching coroutine ignores it",
    ),
) {
    /**
     * [bytes] as the toolbar class in a child-first loader that also loads the toolbar's own nested classes (its coroutine
     * continuation and the no-op menu session), so a resumed continuation calls back into the mutant, not the shipped class.
     */
    fun factoryOf(bytes: ByteArray): ToolbarFactory {
        val parent = ToolbarMutator::class.java.classLoader!!
        val loader = object : ClassLoader(parent) {
            override fun loadClass(name: String, resolve: Boolean): Class<*> =
                if (name != TOOLBAR_TARGET && !name.startsWith("$TOOLBAR_TARGET\$")) super.loadClass(name, resolve)
                else synchronized(this) {
                    findLoadedClass(name) ?: (if (name == TOOLBAR_TARGET) bytes else parent.getResourceAsStream(name.replace('.', '/') + ".class")!!.readBytes())
                        .let { defineClass(name, it, 0, it.size) }
                }
        }
        return toolbarFactory(loader.loadClass(TOOLBAR_TARGET))
    }
}

class AutoCopyGuardTest {
    @Test fun theCopyItemRunsOnceThenTheToastCallback() = guardCopiesOnce(shippedToolbar)

    @Test fun onlyTheCopyItemIsClickedWhereverItSits() = guardOnlyCopyIsClicked(shippedToolbar)

    @Test fun aMenuWithoutCopyCopiesNothing() = guardNoCopyItemNoToast(shippedToolbar)

    @Test fun hidingBeforeTheToolbarResumesCancelsTheCopy() = guardHidingCancelsTheCopy(shippedToolbar)

    @Test fun theMutantLoaderReproducesTheShippedToolbar() = toolbarGuards(ToolbarMutator.factoryOf(ToolbarMutator.original))

    @Test
    fun everyMutantSiteIsInsideTheToolbar() {
        val all = ToolbarMutator.all()
        assertTrue("the mutator finds mutants in showTextContextMenu", all.isNotEmpty())
        assertTrue(all.all { it.id.startsWith("showTextContextMenu@") })
    }
}
