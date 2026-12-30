package dev.zigmini.app

import dev.zigmini.app.ui.AccountCheck
import dev.zigmini.app.ui.AccountLogin
import dev.zigmini.app.ui.AccountRemoval
import dev.zigmini.app.ui.AccountTest
import dev.zigmini.app.ui.AccountsState
import dev.zigmini.app.ui.FontSample
import dev.zigmini.app.ui.WorkDetailView
import dev.zigmini.core.ManualLang
import dev.zigmini.core.ManualView
import dev.zigmini.core.SecurityAllowedValues
import dev.zigmini.core.WorkChatState
import dev.zigmini.core.WorkDraft
import org.junit.Assert.assertEquals
import org.junit.Test
import org.objectweb.asm.ClassReader
import org.objectweb.asm.Opcodes
import org.objectweb.asm.Type
import org.objectweb.asm.tree.AbstractInsnNode
import org.objectweb.asm.tree.ClassNode
import org.objectweb.asm.tree.InsnList
import org.objectweb.asm.tree.InsnNode
import org.objectweb.asm.tree.IntInsnNode
import org.objectweb.asm.tree.JumpInsnNode
import org.objectweb.asm.tree.LdcInsnNode
import org.objectweb.asm.tree.MethodInsnNode
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Modifier

/** The state after a page is shown (bug 902, `pageShown` of Pages.kt): the shipped function, or a code mutant of it. */
internal typealias PageShown = (UiState, AppPage) -> UiState

/** The state after a screen of More, or its list for null, is shown from any page (`moreShown` of Pages.kt), like [PageShown]. */
internal typealias MoreShown = (UiState, MorePage?) -> UiState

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

/** What stays of [held] once its screen closed: a sign-in that runs, and what was read. */
private fun closed(held: UiState) = held.copy(
    morePage = null, manual = null, fontSample = null, allowedValues = SecurityAllowedValues(open = false, revision = 4),
    accounts = AccountsState(open = false, supported = true, ready = true, login = login("prompt")),
)

/** The work page under the conversation of a work and the detail over it, with a text that was not sent. */
private val detailOpen = UiState(
    page = AppPage.Work, nickname = "Nick", workDetail = WorkDetailView("w1", loading = true),
    talk = WorkTalk(WorkChatState(workId = "w1", drafts = mapOf("w1" to WorkDraft("half a text"))), detail = true, opening = 2),
)

/** What stays of [detailOpen] once both closed: the text. */
private val detailClosed = detailOpen.copy(workDetail = null, talk = WorkTalk(WorkChatState(drafts = mapOf("w1" to WorkDraft("half a text"))), opening = 2))

/** Mutation guard 1: another page closes the open screen of More with everything it held, and changes nothing else. */
internal fun guardAnotherPageClosesTheScreen(shown: PageShown) {
    for (page in OTHER_PAGES) for (more in MorePage.entries) {
        assertEquals("$more closes for $page", closed(held(more)).copy(page = page), shown(held(more), page))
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

/** Mutation guard 4: every other page closes the detail and the conversation of a work, and the work page pressed again keeps both. */
internal fun guardAnotherPageClosesTheDetail(shown: PageShown) {
    for (page in AppPage.entries - AppPage.Work) assertEquals("the detail closes for $page", detailClosed.copy(page = page), shown(detailOpen, page))
    assertEquals("the work page again", detailOpen, shown(detailOpen, AppPage.Work))
}

/** Mutation guard 5: a screen of More that opens straight from another page or from another screen of More closes what was open there. */
internal fun guardAScreenOfMoreOpensAlone(more: MoreShown) {
    for (to in listOf<MorePage?>(null) + MorePage.entries) {
        assertEquals("$to from the detail of a work", detailClosed.copy(page = AppPage.More, morePage = to), more(detailOpen, to))
        for (from in MorePage.entries) assertEquals("$to from $from", closed(held(from)).copy(morePage = to), more(held(from), to))
    }
}

internal fun moreFirstScreenGuards(shown: PageShown, more: MoreShown) {
    guardAnotherPageClosesTheScreen(shown)
    guardMoreKeepsItsScreen(shown)
    guardARunningSignInStays(shown)
    guardAnotherPageClosesTheDetail(shown)
    guardAScreenOfMoreOpensAlone(more)
}

private val PAGE_SHOWN_FUNCTIONS = setOf("pageShown", "moreShown", "leftMoreScreen", "closed")

/**
 * Code mutants of the functions that change the state for another page. They are made of copies of a state, so a mutant leaves out
 * one step of them: a value that a copy sets (it then keeps the old one), a call that closes something, or it turns a
 * condition around or returns null. The int constants of [CodeMutator] are not used here: a copy pushes a placeholder for
 * every value it keeps, and no input can observe those.
 */
internal object PageShownMutator : CodeMutator("dev.zigmini.app.PagesKt", { it in PAGE_SHOWN_FUNCTIONS }, emptyMap()) {
    /** `pageShown` and `moreShown` of [bytes] as `PagesKt` in its own loader, with the functions they call from the same bytes. */
    fun waysOf(bytes: ByteArray): Pair<PageShown, MoreShown> {
        val methods = load(bytes).declaredMethods
        fun call(name: String, state: UiState, to: Any?): UiState = try {
            methods.single { it.name == name }.invoke(null, state, to) as UiState
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        return Pair({ state, page -> call("pageShown", state, page) }, { state, more -> call("moreShown", state, more) })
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
                    insn.owner == node.name && insn.name in PAGE_SHOWN_FUNCTIONS -> listOf(mutant("without ${insn.name}", insn) { list, at ->
                        // The state it was called with stands for its answer; its other arguments go.
                        repeat(Type.getArgumentTypes(insn.desc).size - 1) { list.insertBefore(at, InsnNode(Opcodes.POP)) }
                        list.remove(at)
                    })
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
    fun valuesSetBy(call: MethodInsnNode): List<Triple<AbstractInsnNode, Int, String>> {
        val size = Type.getArgumentTypes(call.desc).size - 2
        val masks = (1..size).first { (size - it + 31) / 32 == it }
        val constants = generateSequence(call.previous) { it.previous }.filter { it.opcode >= 0 }.drop(1).take(masks).toList().reversed()
        val names = Class.forName(call.owner.replace('/', '.')).declaredFields.filter { !Modifier.isStatic(it.modifiers) }.map { it.name }
        return (0 until size - masks).filter { (intOf(constants[it / 32]) ushr (it % 32)) and 1 == 0 }.map { Triple(constants[it / 32], 1 shl (it % 32), names[it]) }
    }

    fun intOf(insn: AbstractInsnNode): Int = when (insn) {
        is IntInsnNode -> insn.operand
        is LdcInsnNode -> insn.cst as Int
        else -> insn.opcode - Opcodes.ICONST_0
    }
}

class MoreFirstScreenGuardTest {
    @Test fun anotherPageClosesTheScreenOfMoreWithWhatItHeld() = guardAnotherPageClosesTheScreen(::pageShown)

    @Test fun moreShownAgainKeepsItsScreen() = guardMoreKeepsItsScreen(::pageShown)

    @Test fun aSignInThatRunsStaysAndOneThatEndedGoes() = guardARunningSignInStays(::pageShown)

    @Test fun anotherPageClosesTheDetailOfAWorkAndTheWorkPageKeepsIt() = guardAnotherPageClosesTheDetail(::pageShown)

    @Test fun aScreenOfMoreThatOpensStraightClosesWhatWasOpen() = guardAScreenOfMoreOpensAlone(::moreShown)
}
