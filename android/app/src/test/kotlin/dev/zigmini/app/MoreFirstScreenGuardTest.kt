package dev.zigmini.app

import dev.zigmini.app.ui.AccountCheck
import dev.zigmini.app.ui.AccountLogin
import dev.zigmini.app.ui.AccountRemoval
import dev.zigmini.app.ui.AccountTest
import dev.zigmini.app.ui.AccountsState
import dev.zigmini.app.ui.FontSample
import dev.zigmini.core.ManualLang
import dev.zigmini.core.ManualView
import dev.zigmini.core.SecurityAllowedValues
import org.junit.Assert.assertEquals
import org.junit.Test
import org.objectweb.asm.ClassReader
import org.objectweb.asm.Opcodes
import org.objectweb.asm.Type
import org.objectweb.asm.tree.AbstractInsnNode
import org.objectweb.asm.tree.ClassNode
import org.objectweb.asm.tree.InsnList
import org.objectweb.asm.tree.IntInsnNode
import org.objectweb.asm.tree.JumpInsnNode
import org.objectweb.asm.tree.LdcInsnNode
import org.objectweb.asm.tree.MethodInsnNode
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Modifier

/** The state after a page is shown (bug 902, `pageShown` of Pages.kt): the shipped function, or a code mutant of it. */
internal typealias PageShown = (UiState, AppPage) -> UiState

private val OTHER_PAGES = AppPage.entries - AppPage.More

private fun login(phase: String) = AccountLogin("anthropic-subscription", phase, "https://example.com/sign-in", null, null, null, null)

/** The More page with something in every place that a screen of More fills. */
private fun held(more: MorePage?) = UiState(
    page = AppPage.More, morePage = more, nickname = "Nick", lowSpec = true, manual = ManualView(ManualLang.Ko, text = "# Manual"),
    fontSample = FontSample("font-1"), allowedValues = SecurityAllowedValues(open = true, revision = 4),
    accounts = AccountsState(
        open = true, supported = true, ready = true, login = login("prompt"), error = "the last error", savedKey = "xai",
        test = AccountTest("anthropic-subscription", "work", AccountCheck("ok", null)), removal = AccountRemoval("anthropic-subscription", "work"),
    ),
)

/** Mutation guard 1: another page closes the open screen of More with everything it held, and changes nothing else. */
internal fun guardAnotherPageClosesTheScreen(shown: PageShown) {
    for (page in OTHER_PAGES) for (more in MorePage.entries) {
        val before = held(more)
        val closed = before.copy(
            page = page, morePage = null, manual = null, fontSample = null, allowedValues = SecurityAllowedValues(open = false, revision = 4),
            accounts = AccountsState(open = false, supported = true, ready = true, login = login("prompt")),
        )
        assertEquals("$more closes for $page", closed, shown(before, page))
    }
    // What happened to a sign-in while its screen was closed is still told when the screen opens.
    val chat = UiState(page = AppPage.Chat, accounts = AccountsState(supported = true, error = "a later error", savedKey = "xai", login = login("failed")))
    for (page in OTHER_PAGES) assertEquals("from the chat to $page", chat.copy(page = page), shown(chat, page))
}

/** Mutation guard 2: More keeps the screen that is open when it is shown again, and opens at its list from another page. */
internal fun guardMoreKeepsItsScreen(shown: PageShown) {
    for (more in listOf<MorePage?>(null) + MorePage.entries) assertEquals("More again on $more", held(more), shown(held(more), AppPage.More))
    for (page in OTHER_PAGES) assertEquals("More from $page", UiState(page = AppPage.More, nickname = "Nick"), shown(UiState(page = page, nickname = "Nick"), AppPage.More))
}

/** Mutation guard 3: a sign-in that runs goes on under the other page, and one that ended goes with its screen. */
internal fun guardARunningSignInStays(shown: PageShown) {
    fun left(login: AccountLogin?) = shown(UiState(page = AppPage.More, morePage = MorePage.Accounts, accounts = AccountsState(open = true, login = login)), AppPage.Chat).accounts
    for (phase in listOf("starting", "url", "prompt")) assertEquals("a sign-in at '$phase'", AccountsState(login = login(phase)), left(login(phase)))
    for (phase in listOf("done", "failed")) assertEquals("a sign-in at '$phase'", AccountsState(), left(login(phase)))
    assertEquals("no sign-in", AccountsState(), left(null))
}

internal fun moreFirstScreenGuards(shown: PageShown) {
    guardAnotherPageClosesTheScreen(shown)
    guardMoreKeepsItsScreen(shown)
    guardARunningSignInStays(shown)
}

private val PAGE_SHOWN_FUNCTIONS = setOf("pageShown", "leftMoreScreen", "closed")

/**
 * Code mutants of the functions that change the state for another page. They are made of copies of a state, so a mutant leaves out
 * one step of them: a value that a copy sets (it then keeps the old one), a call that closes something, or it turns a
 * condition around or returns null. The int constants of [CodeMutator] are not used here: a copy pushes a placeholder for
 * every value it keeps, and no input can observe those.
 */
internal object PageShownMutator : CodeMutator("dev.zigmini.app.PagesKt", { it in PAGE_SHOWN_FUNCTIONS }, emptyMap()) {
    /** `pageShown` of [bytes] as `PagesKt` in its own loader, with the functions it calls from the same bytes. */
    fun shownOf(bytes: ByteArray): PageShown {
        val method = load(bytes).declaredMethods.single { it.name == "pageShown" }
        return { state, page ->
            try {
                method.invoke(null, state, page) as UiState
            } catch (e: InvocationTargetException) {
                throw e.targetException
            }
        }
    }

    fun mutants(): List<Mutant> {
        val node = ClassNode().also { ClassReader(original).accept(it, 0) }
        val steps = node.methods.filter { it.name in PAGE_SHOWN_FUNCTIONS }.flatMap { method ->
            fun mutant(what: String, at: AbstractInsnNode, replace: (InsnList, AbstractInsnNode) -> Unit): Mutant {
                val index = method.instructions.indexOf(at)
                return Mutant("${method.name}@$index:$what", method.name + method.desc, index, null, replace)
            }
            method.instructions.toArray().flatMap { insn ->
                when {
                    insn.opcode == Opcodes.IF_ACMPEQ || insn.opcode == Opcodes.IF_ACMPNE -> listOf(mutant("negate", insn) { list, at ->
                        list.set(at, JumpInsnNode(if (at.opcode == Opcodes.IF_ACMPEQ) Opcodes.IF_ACMPNE else Opcodes.IF_ACMPEQ, (at as JumpInsnNode).label))
                    })
                    insn !is MethodInsnNode -> emptyList()
                    insn.owner == node.name && insn.name in PAGE_SHOWN_FUNCTIONS -> listOf(mutant("without ${insn.name}", insn) { list, at -> list.remove(at) })
                    insn.name == "copy\$default" -> valuesSetBy(insn).map { (mask, bit, name) ->
                        mutant("keeps $name", mask) { list, at -> list.set(at, LdcInsnNode(intOf(at) or bit)) }
                    }
                    else -> emptyList()
                }
            }
        }
        return steps + all().filter { it.id.endsWith(":negate") || it.id.endsWith(":returnNull") }
    }

    /**
     * The values that the copy at [call] sets: the mask constant that holds their bit, the bit, and their name. After the copied
     * state and its values, `copy$default` takes one mask for every 32 values, where a set bit means "keep", and a last marker.
     */
    private fun valuesSetBy(call: MethodInsnNode): List<Triple<AbstractInsnNode, Int, String>> {
        val size = Type.getArgumentTypes(call.desc).size - 2
        val masks = (1..size).first { (size - it + 31) / 32 == it }
        val constants = generateSequence(call.previous) { it.previous }.filter { it.opcode >= 0 }.drop(1).take(masks).toList().reversed()
        val names = Class.forName(call.owner.replace('/', '.')).declaredFields.filter { !Modifier.isStatic(it.modifiers) }.map { it.name }
        return (0 until size - masks).filter { (intOf(constants[it / 32]) ushr (it % 32)) and 1 == 0 }.map { Triple(constants[it / 32], 1 shl (it % 32), names[it]) }
    }

    private fun intOf(insn: AbstractInsnNode): Int = when (insn) {
        is IntInsnNode -> insn.operand
        is LdcInsnNode -> insn.cst as Int
        else -> insn.opcode - Opcodes.ICONST_0
    }
}

class MoreFirstScreenGuardTest {
    @Test fun anotherPageClosesTheScreenOfMoreWithWhatItHeld() = guardAnotherPageClosesTheScreen(::pageShown)

    @Test fun moreShownAgainKeepsItsScreen() = guardMoreKeepsItsScreen(::pageShown)

    @Test fun aSignInThatRunsStaysAndOneThatEndedGoes() = guardARunningSignInStays(::pageShown)
}
