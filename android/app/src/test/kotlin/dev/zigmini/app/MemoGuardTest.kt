package dev.zigmini.app

import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import dev.zigmini.app.ui.withText
import dev.zigmini.core.Memo
import dev.zigmini.core.MemoDraft
import dev.zigmini.core.MemoState
import dev.zigmini.core.encoded
import dev.zigmini.core.prepared
import dev.zigmini.core.restoredMemoDraft
import dev.zigmini.core.saved
import dev.zigmini.core.taken
import dev.zigmini.core.written
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.launch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.objectweb.asm.ClassReader
import org.objectweb.asm.tree.ClassNode
import java.io.IOException
import java.lang.reflect.InvocationTargetException
import kotlin.coroutines.intrinsics.suspendCoroutineUninterceptedOrReturn

/** Bug 979, the rules of core `MemoState.kt`: the shipped functions, or a code mutant of them. */
internal class MemoStateRules(
    val written: (MemoState, String) -> MemoState,
    val taken: (MemoState, Memo, Memo?) -> MemoState,
    val prepared: (MemoState) -> MemoState,
    val saved: (MemoState, Memo) -> MemoState,
    val encoded: (MemoDraft) -> String,
    val restored: (String?) -> MemoDraft?,
)

private fun memo(text: String, second: Int) = Memo(text = text, updatedAt = "2026-12-31T05:00:%02d.000Z".format(second))

/** Mutation guard 1: what is written here is shown until it is saved, and it remembers which words it was written over. */
internal fun guardDraftRemembersItsBase(rules: MemoStateRules) {
    val milk = memo("milk", 1)
    val first = rules.written(MemoState(milk, readOn = 3), "milk\nb")
    assertEquals(MemoState(milk, MemoDraft("milk\nb", "milk"), 3), first)
    val later = rules.written(first.copy(known = memo("eggs", 2)), "milk\nbread")
    assertEquals(MemoState(memo("eggs", 2), MemoDraft("milk\nbread", "milk"), 3), later)
    assertEquals("milk\nbread", later.text)
    assertEquals("an unanswered save stays known", MemoDraft("b", "milk", "a"), rules.written(MemoState(milk, MemoDraft("a", "milk", "a")), "b").draft)
    assertEquals("before the first read", MemoDraft("x"), rules.written(MemoState(), "x").draft)
}

/** Mutation guard 2: an older memo is left out, whether an answer or a notice brings it; an answer to the newest question never is. */
internal fun guardOlderMemosAreLeftOut(rules: MemoStateRules) {
    val old = memo("milk", 1)
    val new = memo("bread", 2)
    val newest = memo("eggs", 3)
    val state = MemoState(new, MemoDraft("tea", "bread"), 3)
    assertEquals("a notice", state, rules.taken(state, old, null))
    assertEquals("an answer to an older question", state, rules.taken(state, old, old))
    assertEquals("the gateway's clock was set back", state.copy(known = old), rules.taken(state, old, new))
    for (asked in listOf(null, old, new)) assertEquals(state.copy(known = newest), rules.taken(state, newest, asked))
    val sameTime = new.copy(images = listOf("one.jpg"))
    assertEquals(state.copy(known = sameTime), rules.taken(state, sameTime, null))
    assertEquals("a gateway without a memo", MemoState(Memo()), rules.taken(MemoState(), Memo(), null))
    assertEquals(MemoState(old), rules.taken(MemoState(Memo()), old, null))
    assertEquals(MemoState(old), rules.taken(MemoState(old), Memo(), null))
}

/** Mutation guard 3: the words of another device and the ones written here both stay, and nothing is saved that the gateway has. */
internal fun guardWordsOfBothSidesStay(rules: MemoStateRules) {
    fun prepared(stored: String, draft: MemoDraft) = rules.prepared(MemoState(memo(stored, 5), draft, 3))
    fun ready(stored: String, text: String) = MemoState(memo(stored, 5), MemoDraft(text, stored, text), 3)
    for ((stored, draft, text) in listOf(
        Triple("milk", MemoDraft("milk\nbread", "milk"), "milk\nbread"),
        Triple("milk\ntea", MemoDraft("bread", "milk\ntea"), "bread"),
        Triple("tea", MemoDraft("tea pot", "milk", "tea"), "tea pot"),
        Triple("milk\neggs", MemoDraft("milk\nbread", "milk"), "milk\neggs\nbread"),
        Triple("milk\neggs", MemoDraft("milk\nbread", "milk\n"), "milk\neggs\nbread"),
        Triple("eggs", MemoDraft("milk\nbread\n", "milk"), "eggs\nbread\n"),
        Triple("eggs", MemoDraft("bread", "milk"), "eggs\nbread"),
        Triple("milk", MemoDraft("bread"), "milk\nbread"),
        Triple("breadcrumbs", MemoDraft("bread"), "breadcrumbs\nbread"),
        Triple("", MemoDraft("bread"), "bread"),
        Triple("", MemoDraft("milk\nbread", "milk"), "bread"),
    )) assertEquals("$draft over $stored", ready(stored, text), prepared(stored, draft))
    assertTrue("only line ends are left out", prepared("eggs", MemoDraft("milk\u0000\nbread", "milk\u0000")) == ready("eggs", "eggs\nbread"))
    for ((stored, draft) in listOf(
        "milk" to MemoDraft("milk", "milk"), "milk\nbread" to MemoDraft("milk\nbread", "milk"), "milk\nbread\neggs" to MemoDraft("milk\nbread", "milk"),
        "eggs" to MemoDraft("milk", "milk"), "eggs" to MemoDraft("", "milk"),
    )) assertEquals("$draft is in $stored", MemoState(memo(stored, 5), readOn = 3), prepared(stored, draft))
    for (state in listOf(MemoState(), MemoState(memo("milk", 1), readOn = 3), MemoState(draft = MemoDraft("bread")))) assertEquals(state, rules.prepared(state))
}

/** Mutation guard 4: an answered save ends the wait of its own words only. */
internal fun guardAnsweredSave(rules: MemoStateRules) {
    val milk = memo("milk", 1)
    val answer = memo("bread", 2)
    assertEquals(MemoState(milk, readOn = 3), rules.saved(MemoState(milk, MemoDraft("bread", "milk", "bread"), 3), answer))
    assertEquals(MemoState(milk, MemoDraft("bread and tea", "bread"), 3), rules.saved(MemoState(milk, MemoDraft("bread and tea", "milk", "bread"), 3), answer))
    assertEquals(MemoState(milk), rules.saved(MemoState(milk), answer))
}

/** Mutation guard 5: a draft comes back as it was; what cannot be read is none. */
internal fun guardKeptDraft(rules: MemoStateRules) {
    for (draft in listOf(MemoDraft("milk\n\"bread\""), MemoDraft("", "milk"), MemoDraft("b", "", "a"))) assertEquals(draft, rules.restored(rules.encoded(draft)))
    for (broken in listOf(null, "", "{", "{}", "[]")) assertNull("$broken", rules.restored(broken))
}

internal fun memoStateGuards(rules: MemoStateRules) {
    guardDraftRemembersItsBase(rules)
    guardOlderMemosAreLeftOut(rules)
    guardWordsOfBothSidesStay(rules)
    guardAnsweredSave(rules)
    guardKeptDraft(rules)
}

/** The memo with its gateway: the shipped [MemoSync], or a code mutant of it. */
internal class MemoSyncRules(
    val start: (MemoDraft?) -> Unit,
    val write: (String) -> Unit,
    val noticed: (Memo) -> Unit,
    val load: () -> Unit,
    val savePhotos: suspend ((List<String>) -> List<String>?) -> Boolean,
    val state: () -> MemoState,
)
internal typealias MemoSyncOn = (MemoPhone) -> MemoSyncRules

/** What the app model gives to [MemoSync], with a pause in the typing that ends when the guard says so. */
internal class MemoPhone(on: MemoSyncOn) {
    val gateway = MemoGateway()
    var connected: Long? = 1
    val failures = mutableListOf<String?>()
    /** How many runs of [io] came to their end, and what broke outside of a request. */
    var done = 0
    val broken = mutableListOf<Throwable>()
    var shown = MemoState()
    var photosSaved: Boolean? = null
    private var typing = CompletableDeferred<Unit>()
    private val jobs = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined + CoroutineExceptionHandler { _, e -> broken += e })

    val calls = object : MemoCalls {
        override suspend fun read() = gateway.read()
        override suspend fun save(text: String?, images: List<String>?) = gateway.save(text, images)
    }
    val connection: () -> Long? = { connected }
    val scope: () -> CoroutineScope = { jobs }
    val io: (suspend () -> Unit) -> Job = { requests -> jobs.launch { try { requests(); done++ } catch (e: IOException) { failures += e.message } } }
    val changed: (MemoState) -> Unit = { shown = it }
    val pause: suspend () -> Unit = { typing.await() }
    val sync = on(this)

    fun pauses() {
        val ended = typing
        typing = CompletableDeferred()
        ended.complete(Unit)
    }

    fun write(text: String) {
        sync.write(text)
        pauses()
    }

    fun savePhotos(next: (List<String>) -> List<String>?): Boolean? {
        photosSaved = null
        jobs.launch { photosSaved = sync.savePhotos(next) }
        return photosSaved
    }

    /** Another gateway is chosen: whatever still runs for this one ends. */
    fun leaves() = jobs.coroutineContext.cancelChildren()

    /** The memo with [text] has been read on connection 1. */
    fun opened(text: String) = apply {
        gateway.set(text)
        sync.load()
        assertEquals(MemoState(gateway.memo, readOn = 1), shown)
    }

    fun words() = gateway.saves.map { it.first }
}

/** Mutation guard 6: words written without a connection stay, the failure is told, and they are saved once on the next connection. */
internal fun guardOfflineWordsAreSavedLater(on: MemoSyncOn) {
    val phone = MemoPhone(on).opened("milk")
    phone.connected = null
    phone.gateway.reachable = false
    phone.sync.write("milk\nbread")
    assertTrue("nothing is asked while someone types", phone.failures.isEmpty())
    phone.pauses()
    assertEquals(listOf("offline"), phone.failures)
    assertEquals("milk\nbread", phone.shown.text)
    phone.sync.load()
    assertEquals(listOf("offline", "offline"), phone.failures)
    phone.connected = 2
    phone.gateway.reachable = true
    phone.sync.load()
    assertEquals(listOf("milk\nbread" to null), phone.gateway.saves)
    assertEquals(MemoState(phone.gateway.memo, readOn = 2), phone.shown)
    assertEquals(phone.shown, phone.sync.state())
    phone.sync.load()
    assertEquals("nothing is left to save", 1, phone.gateway.saves.size)
    assertEquals(emptyList<Throwable>(), phone.broken)
}

/** Mutation guard 7: a save reads first when the gateway may have other words than the phone knows, and only then. */
internal fun guardNothingIsSavedOverUnseenWords(on: MemoSyncOn) {
    val phone = MemoPhone(on).opened("milk")
    phone.write("milk\nbread")
    assertEquals("the notices of this connection keep it up to date", 1, phone.gateway.reads)
    phone.connected = 2
    phone.gateway.set("milk\nbread\neggs")
    phone.write("milk\nbread\ntea")
    assertEquals(2, phone.gateway.reads)
    assertEquals("milk\nbread\neggs\ntea", phone.gateway.memo.text)
    phone.connected = null
    phone.write("one")
    phone.write("two")
    assertEquals("without a connection no notice comes", 4, phone.gateway.reads)
    phone.connected = 3
    phone.sync.load()
    phone.gateway.losesAnswer = true
    phone.write("two\nthree")
    assertEquals(listOf("the answer is lost"), phone.failures)
    assertEquals("only what the gateway has now is unsure", phone.shown.copy(readOn = null), phone.sync.state())
    phone.gateway.losesAnswer = false
    phone.write("two\nthree four")
    assertEquals("the lost save may have arrived", 6, phone.gateway.reads)
    assertEquals("two\nthree four", phone.gateway.memo.text)
    assertEquals(emptyList<Throwable>(), phone.broken)
}

/** Mutation guard 8: one save at a time; words written meanwhile go next, but not while someone still types. */
internal fun guardOneSaveOfTheMemoAtATime(on: MemoSyncOn) {
    val phone = MemoPhone(on).opened("milk")
    for (stillTyping in listOf(false, true)) {
        val first = CompletableDeferred<Unit>()
        phone.gateway.saves.clear()
        phone.gateway.saveAnswer = first
        phone.write("one $stillTyping")
        phone.sync.write("two $stillTyping")
        if (!stillTyping) phone.pauses()
        assertEquals(listOf("one $stillTyping"), phone.words())
        phone.gateway.saveAnswer = null
        first.complete(Unit)
        assertEquals(if (stillTyping) 1 else 2, phone.gateway.saves.size)
        assertEquals("two $stillTyping", phone.shown.text)
        phone.pauses()
        assertEquals(listOf("one $stillTyping", "two $stillTyping"), phone.words())
        assertEquals(MemoState(phone.gateway.memo, readOn = 1), phone.shown)
    }
    phone.write("two true")
    assertEquals("the same words are no change", 2, phone.gateway.saves.size)
    phone.sync.write("a")
    phone.sync.write("ab")
    phone.pauses()
    assertEquals("one save for one pause", listOf("one true", "two true", "ab"), phone.words())
    val last = CompletableDeferred<Unit>().also { phone.gateway.saveAnswer = it }
    phone.write("ab\ncd")
    phone.sync.write("ab\ncd\nef")
    phone.gateway.saveAnswer = null
    last.complete(Unit)
    phone.sync.noticed(phone.gateway.set("ab\ncd\nweb"))
    phone.pauses()
    assertEquals("words written during a save stand on the saved ones", "ab\ncd\nweb\nef", phone.gateway.memo.text)
    assertEquals(emptyList<Throwable>(), phone.broken)
}

/** Mutation guard 9: a save that hung is made again only when a newer connection is open; else its failure is told. */
internal fun guardAHungSaveIsMadeAgain(on: MemoSyncOn) {
    for ((next, again) in listOf(2L to true, 1L to false, null to false)) {
        val phone = MemoPhone(on).opened("milk")
        val hangs = CompletableDeferred<Unit>()
        phone.gateway.saveAnswer = hangs
        phone.write("bread")
        phone.gateway.set("milk")
        phone.gateway.saveAnswer = null
        phone.connected = next
        hangs.completeExceptionally(IOException("timeout"))
        assertEquals("$next", if (again) listOf("bread", "bread") else listOf("bread"), phone.words())
        assertEquals("$next", if (again) emptyList() else listOf("timeout"), phone.failures)
        assertEquals("$next", !again, phone.shown.draft != null)
        assertEquals("$next", "bread", phone.shown.text)
        assertEquals("$next", emptyList<Throwable>(), phone.broken)
    }
}

/** Mutation guard 10: photos are saved from the list the gateway has now, without the words; a refusal saves nothing. */
internal fun guardPhotosOfNow(on: MemoSyncOn) {
    val phone = MemoPhone(on).opened("milk")
    assertEquals(true, phone.savePhotos { it + "one.jpg" })
    assertEquals(1, phone.gateway.reads)
    assertEquals(listOf("one.jpg"), phone.shown.images)
    phone.connected = 2
    phone.gateway.set(images = listOf("one.jpg", "web.jpg"))
    assertEquals(false, phone.savePhotos { null })
    assertEquals(listOf("one.jpg", "web.jpg"), phone.shown.images)
    assertEquals(true, phone.savePhotos { it - "one.jpg" })
    assertEquals(2, phone.gateway.reads)
    assertEquals(listOf(null to listOf("one.jpg"), null to listOf("web.jpg")), phone.gateway.saves)
    assertEquals(MemoState(phone.gateway.memo, readOn = 2), phone.shown)
    assertEquals(emptyList<Throwable>(), phone.broken)
}

/** Mutation guard 11: a kept draft is shown at once and saved by the first load; another gateway starts without it; a notice shows only when it is newer. */
internal fun guardStartAndNotices(on: MemoSyncOn) {
    val phone = MemoPhone(on)
    val older = phone.gateway.set("eggs")
    phone.gateway.set("milk")
    phone.sync.start(MemoDraft("milk\nbread", "milk"))
    assertEquals(MemoState(draft = MemoDraft("milk\nbread", "milk")), phone.shown)
    phone.sync.load()
    assertEquals("milk\nbread", phone.gateway.memo.text)
    phone.sync.noticed(older)
    assertEquals("milk\nbread", phone.shown.text)
    phone.sync.noticed(phone.gateway.set("tea"))
    assertEquals(MemoState(phone.gateway.memo, readOn = 1), phone.shown)
    phone.sync.start(null)
    assertEquals(MemoState(), phone.shown)
    assertEquals(emptyList<Throwable>(), phone.broken)
}

/** Mutation guard 12: while a read hangs nothing is saved and nothing starts twice; its answer lets each request go on where it stood. */
internal fun guardAHungReadIsWaitedFor(on: MemoSyncOn) {
    val phone = MemoPhone(on).opened("milk")
    fun hangs() = CompletableDeferred<Unit>().also { phone.gateway.readAnswer = it }
    fun CompletableDeferred<Unit>.answers() {
        phone.gateway.readAnswer = null
        complete(Unit)
    }
    val load = hangs()
    val ended = phone.done
    phone.sync.load()
    assertEquals("a load ends with its answer", ended, phone.done)
    load.answers()
    assertTrue(phone.done > ended)
    assertEquals(2, phone.gateway.reads)

    phone.connected = 2
    phone.gateway.set("eggs")
    val beforeSave = hangs()
    phone.write("bread")
    phone.write("bread and tea")
    assertEquals(3, phone.gateway.reads)
    phone.sync.write("bread and milk")
    beforeSave.answers()
    assertEquals("other words don't go in while someone types", "bread and milk", phone.shown.text)
    assertEquals(emptyList<String>(), phone.words())
    phone.pauses()
    assertEquals(listOf("eggs\nbread and milk"), phone.words())
    assertEquals(3, phone.gateway.reads)

    phone.connected = null
    val withoutConnection = hangs()
    phone.write("tea")
    withoutConnection.answers()
    assertEquals(listOf("eggs\nbread and milk", "tea"), phone.words())
    assertEquals("one read for one save", 4, phone.gateway.reads)

    phone.connected = 3
    val beforePhotos = hangs()
    val photos = CompletableDeferred<Unit>().also { phone.gateway.saveAnswer = it }
    phone.savePhotos { it + "one.jpg" }
    assertEquals(2, phone.gateway.saves.size)
    beforePhotos.answers()
    assertEquals(null to listOf("one.jpg"), phone.gateway.saves.last())
    assertNull("a save ends with its answer", phone.photosSaved)
    photos.complete(Unit)
    assertEquals(true, phone.photosSaved)
    assertEquals(5, phone.gateway.reads)
    assertEquals(3, phone.gateway.saves.size)
    assertEquals(MemoState(phone.gateway.memo, readOn = 3), phone.shown)
    assertEquals(emptyList<Throwable>(), phone.broken)
}

/** Mutation guard 13: when someone changes the gateway while typing, the next one still gets what waits for it. */
internal fun guardTypingEndsWithItsGateway(on: MemoSyncOn) {
    val phone = MemoPhone(on).opened("milk")
    phone.sync.write("milk\nbread")
    phone.leaves()
    phone.sync.start(MemoDraft("milk\ntea", "milk"))
    phone.sync.load()
    assertEquals(listOf("milk\ntea"), phone.words())
    phone.pauses()
    assertEquals(listOf("milk\ntea"), phone.words())
    assertEquals(emptyList<Throwable>(), phone.broken)
}

internal fun memoSyncGuards(on: MemoSyncOn) {
    guardOfflineWordsAreSavedLater(on)
    guardNothingIsSavedOverUnseenWords(on)
    guardOneSaveOfTheMemoAtATime(on)
    guardAHungSaveIsMadeAgain(on)
    guardPhotosOfNow(on)
    guardStartAndNotices(on)
    guardAHungReadIsWaitedFor(on)
    guardTypingEndsWithItsGateway(on)
}

internal typealias FieldWithText = (TextFieldValue, String) -> TextFieldValue

/** Mutation guard 14: the cursor and a selection stay before the words that follow them when the text changes from elsewhere. */
internal fun guardCursorStaysAtItsWords(withText: FieldWithText) {
    fun moved(text: String, from: TextRange, next: String) = withText(TextFieldValue(text, from), next).also { assertEquals(next, it.text) }.selection
    assertEquals(TextRange(15), moved("milk\nbread", TextRange(10), "eggs\nmilk\nbread"))
    assertEquals(TextRange(10), moved("milk\nbread", TextRange(5), "milk\neggs\nbread"))
    assertEquals(TextRange(10, 15), moved("milk\nbread", TextRange(5, 10), "eggs\nmilk\nbread"))
    assertEquals(TextRange(3, 0), moved("milk\nbread", TextRange(10, 0), "tea"))
    assertEquals(TextRange(0, 3), moved("milk\nbread", TextRange(0, 10), "tea"))
    assertEquals("other words follow it now", TextRange(2), moved("milk", TextRange(2), "bread"))
    assertEquals("an empty field has no words to stay at", TextRange(0), moved("", TextRange(0), "milk"))
}

internal val shippedMemoState = MemoStateRules(
    { state, text -> state.written(text) }, { state, memo, asked -> state.taken(memo, asked) }, { it.prepared() },
    { state, memo -> state.saved(memo) }, { it.encoded() }, ::restoredMemoDraft,
)

internal val shippedMemoSync: MemoSyncOn = { phone ->
    val sync = MemoSync(phone.calls, phone.connection, phone.scope, phone.io, phone.changed, phone.pause)
    MemoSyncRules(sync::start, sync::write, sync::noticed, sync::load, sync::savePhotos, { sync.state })
}

private fun <T> call(block: () -> Any?): T {
    val result = try { block() } catch (e: InvocationTargetException) { throw e.targetException }
    @Suppress("UNCHECKED_CAST")
    return result as T
}

private const val MEMO_STATE_TARGET = "dev.zigmini.core.MemoStateKt"
private val MEMO_STATE_RULES = setOf("written", "taken", "prepared", "saved", "over", "encoded", "restoredMemoDraft")
private const val SAME_DEFAULT = "the mask that says which arguments were left out: "

/** Mutants no input can tell apart. */
private val MEMO_STATE_EQUIVALENT = mapOf(
    Regex("(?:written|saved)@ICONST_4#0:4to5") to SAME_DEFAULT + "bit 0 is for the text of a draft, which has no default",
    Regex("saved@ICONST_1#0:1to2") to "the answer of the condition, kept in a local that is only asked whether it is zero",
    Regex("over@ICONST_0#2:0to(?:1|-1)") to SAME_DEFAULT + "`contains` takes its own ignoreCase and never reads this one",
    Regex("over@ICONST_2#0:2to(?:1|3)") to SAME_DEFAULT + "`contains` then reads the ignoreCase passed along, which is false like its own, or gets a bit without a default",
)

internal object MemoStateMutator : CodeMutator(MEMO_STATE_TARGET, { it in MEMO_STATE_RULES }, MEMO_STATE_EQUIVALENT) {
    /** [bytes] as `MemoStateKt` in its own loader, called through reflection. */
    fun rulesOf(bytes: ByteArray): MemoStateRules {
        val methods = load(bytes).declaredMethods.filter { it.name in MEMO_STATE_RULES }.associateBy { it.name }
        fun rule(name: String) = methods.getValue(name)
        return MemoStateRules(
            { state, text -> call { rule("written").invoke(null, state, text) } },
            { state, memo, asked -> call { rule("taken").invoke(null, state, memo, asked) } },
            { state -> call { rule("prepared").invoke(null, state) } },
            { state, memo -> call { rule("saved").invoke(null, state, memo) } },
            { draft -> call { rule("encoded").invoke(null, draft) } },
            { saved -> call { rule("restoredMemoDraft").invoke(null, saved) } },
        )
    }
}

private const val MEMO_SYNC = "dev.zigmini.app.MemoSync"

private fun classBytes(name: String): ByteArray =
    CodeMutator::class.java.classLoader!!.getResourceAsStream(name.replace('.', '/') + ".class")!!.use { it.readBytes() }

private fun classNode(name: String) = ClassNode().also { ClassReader(classBytes(name)).accept(it, 0) }

/** [MemoSync] and the classes the compiler makes of its suspending bodies. */
internal val memoSyncClasses: Set<String> by lazy {
    val found = linkedSetOf<String>()
    fun add(name: String) {
        if (name != MEMO_SYNC && !name.startsWith("$MEMO_SYNC\$") || !found.add(name)) return
        classNode(name).innerClasses.forEach { add(it.name.replace('/', '.')) }
    }
    add(MEMO_SYNC)
    found
}

private const val UNREAD_END = "the body ends with Unit, and nobody reads what it returns"

/** Mutants of [memoSyncMutators] no input can tell apart, by class; most stand in code the compiler adds to a suspending function. */
private val MEMO_SYNC_EQUIVALENT = mapOf(
    MEMO_SYNC to mapOf(
        Regex("(?:ask|savePhotos)@LDC#0:.*") to "asks whether the function goes on: its own continuation then has the top bit and a place to go on, so each of these masks finds it",
        Regex("(?:ask|savePhotos)@ISUB#0:toIADD") to "the top bit of 32 is the same added or subtracted",
        Regex("savePhotos@ICONST_1#1:1to2") to "becomes a Boolean, which only asks whether it is zero",
        Regex("write@ICONST_1#0:1to(?:0|2)") to SAME_DEFAULT + "`cancel` then reads the cause passed along, which is null like its own",
        Regex("start@ICONST_5#0:5to4") to SAME_DEFAULT + "the state then reads the memo passed along, which is null like its own",
        Regex("catchUp@ARETURN#[12]:returnNull") to "returns Unit, and its callers only ask whether it was suspended",
    ),
    "$MEMO_SYNC\$save\$1" to mapOf(Regex("invokeSuspend@ARETURN#2:returnNull") to UNREAD_END),
    "$MEMO_SYNC\$load\$1" to mapOf(Regex("invokeSuspend@ARETURN#1:returnNull") to UNREAD_END),
    "$MEMO_SYNC\$write\$1" to mapOf(Regex("invokeSuspend@ARETURN#1:returnNull") to UNREAD_END),
)

/** One mutator for each class of [memoSyncClasses] with code of ours. The others only hold the place where a function goes on. */
internal val memoSyncMutators: Map<String, CodeMutator> by lazy {
    memoSyncClasses.filter { classNode(it).superName != "kotlin/coroutines/jvm/internal/ContinuationImpl" }
        .associateWith { name -> CodeMutator(name, { if (name == MEMO_SYNC) !it.startsWith("<") else it == "invokeSuspend" }, MEMO_SYNC_EQUIVALENT[name].orEmpty()) }
}

/** All of [memoSyncClasses] in one loader of their own, one of them as [mutant] has it. */
internal fun memoSyncOf(mutant: Pair<String, ByteArray>? = null): MemoSyncOn {
    val loader = object : ClassLoader(CodeMutator::class.java.classLoader) {
        override fun loadClass(name: String, resolve: Boolean): Class<*> {
            if (name !in memoSyncClasses) return super.loadClass(name, resolve)
            val bytes = if (name == mutant?.first) mutant.second else classBytes(name)
            return synchronized(this) { findLoadedClass(name) ?: defineClass(name, bytes, 0, bytes.size) }
        }
    }
    val type = loader.loadClass(MEMO_SYNC)
    val make = type.declaredConstructors.single()
    fun method(name: String) = type.declaredMethods.single { it.name == name }
    return { phone ->
        val sync = call<Any> { make.newInstance(phone.calls, phone.connection, phone.scope, phone.io, phone.changed, phone.pause) }
        MemoSyncRules(
            { draft -> call<Any?> { method("start").invoke(sync, draft) } },
            { text -> call<Any?> { method("write").invoke(sync, text) } },
            { memo -> call<Any?> { method("noticed").invoke(sync, memo) } },
            { call<Any?> { method("load").invoke(sync) } },
            { next -> suspendCoroutineUninterceptedOrReturn { goOn -> call<Any?> { method("savePhotos").invoke(sync, next, goOn) } } },
            { call { method("getState").invoke(sync) } },
        )
    }
}

private val MEMO_CURSOR_EQUIVALENT = mapOf(
    Regex("withText@ICONST_0#1:0to(?:1|-1)") to SAME_DEFAULT + "`endsWith` takes its own ignoreCase and never reads this one",
    Regex("withText@ICONST_2#0:2to(?:1|3)") to SAME_DEFAULT + "`endsWith` then reads the ignoreCase passed along, which is false like its own, or gets a bit without a default",
)

internal object MemoCursorMutator : CodeMutator("dev.zigmini.app.ui.ComposerKt", { it == "withText" }, MEMO_CURSOR_EQUIVALENT) {
    fun fieldOf(bytes: ByteArray): FieldWithText {
        val method = load(bytes).declaredMethods.single { it.name == "withText" }
        return { field, text -> call { method.invoke(null, field, text) } }
    }
}

class MemoGuardTest {
    @Test fun aDraftRemembersTheWordsItWasWrittenOver() = guardDraftRemembersItsBase(shippedMemoState)

    @Test fun anOlderMemoIsLeftOut() = guardOlderMemosAreLeftOut(shippedMemoState)

    @Test fun theWordsOfBothSidesStay() = guardWordsOfBothSidesStay(shippedMemoState)

    @Test fun anAnsweredSaveEndsTheWaitOfItsOwnWords() = guardAnsweredSave(shippedMemoState)

    @Test fun aKeptDraftComesBackAsItWas() = guardKeptDraft(shippedMemoState)

    @Test fun wordsWrittenWithoutAConnectionAreSavedOnceItIsBack() = guardOfflineWordsAreSavedLater(shippedMemoSync)

    @Test fun nothingIsSavedOverWordsThePhoneHasNotSeen() = guardNothingIsSavedOverUnseenWords(shippedMemoSync)

    @Test fun oneSaveRunsAtATime() = guardOneSaveOfTheMemoAtATime(shippedMemoSync)

    @Test fun aSaveThatHungOnALostConnectionIsMadeAgain() = guardAHungSaveIsMadeAgain(shippedMemoSync)

    @Test fun photosAreSavedFromTheListOfNow() = guardPhotosOfNow(shippedMemoSync)

    @Test fun aKeptDraftIsShownAtOnceAndANoticeOnlyWhenItIsNewer() = guardStartAndNotices(shippedMemoSync)

    @Test fun aReadThatHangsIsWaitedFor() = guardAHungReadIsWaitedFor(shippedMemoSync)

    @Test fun aGatewayChangeWhileTypingDoesNotHoldTheNextSaveBack() = guardTypingEndsWithItsGateway(shippedMemoSync)

    @Test fun theCursorStaysAtItsWords() = guardCursorStaysAtItsWords(TextFieldValue::withText)

    @Test
    fun theUnmutatedClassesLoadedApartPassEveryGuard() {
        memoStateGuards(MemoStateMutator.rulesOf(MemoStateMutator.original))
        memoSyncGuards(memoSyncOf())
        guardCursorStaysAtItsWords(MemoCursorMutator.fieldOf(MemoCursorMutator.original))
    }

    @Test
    fun theMutatorsFindMutantsInEveryRuleAndInTheSaveItself() {
        assertEquals(MEMO_STATE_RULES, MemoStateMutator.all().map { it.method.substringBefore('(') }.toSet())
        assertTrue("$memoSyncClasses", memoSyncMutators.filterValues { it.all().isNotEmpty() }.keys.any { it.startsWith("$MEMO_SYNC\$save\$") })
        assertTrue(MemoCursorMutator.all().isNotEmpty())
    }

    @Test
    fun everyExcludedMutantStillExists() {
        val excluded = memoSyncMutators.map { (name, mutator) -> mutator to MEMO_SYNC_EQUIVALENT[name].orEmpty() } +
            listOf(MemoStateMutator to MEMO_STATE_EQUIVALENT, MemoCursorMutator to MEMO_CURSOR_EQUIVALENT)
        for ((mutator, sites) in excluded) for (site in sites.keys) assertTrue("$site", mutator.all().any { site.matches(it.id) })
        assertTrue(memoSyncMutators.keys.containsAll(MEMO_SYNC_EQUIVALENT.keys))
    }
}
