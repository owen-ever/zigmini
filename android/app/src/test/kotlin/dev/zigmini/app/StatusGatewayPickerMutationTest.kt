package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Composer
import androidx.compose.runtime.InternalComposeApi
import androidx.compose.runtime.currentComposer
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import dev.zigmini.app.ui.LocalUiLanguage
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.objectweb.asm.ClassReader
import org.objectweb.asm.Opcodes
import org.objectweb.asm.tree.AbstractInsnNode
import org.objectweb.asm.tree.ClassNode
import org.objectweb.asm.tree.InsnList
import org.objectweb.asm.tree.InsnNode
import org.objectweb.asm.tree.LdcInsnNode
import org.objectweb.asm.tree.MethodInsnNode
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.lang.reflect.Method
import kotlin.random.Random

private const val PICKER = "StatusGatewayPicker"

/** Mutants of the row of the gateway in use: the calls in it and in its lambdas that decide what shows and what a press does. */
private object StatusGatewayPickerMutator : CodeMutator("dev.zigmini.app.ui.StatusGatewaysKt", { it.startsWith(PICKER) }, emptyMap()) {
    private fun before(vararg insns: AbstractInsnNode): (InsnList, AbstractInsnNode) -> Unit = { list, at -> insns.forEach { list.insertBefore(at, it) } }
    private fun after(vararg insns: AbstractInsnNode): (InsnList, AbstractInsnNode) -> Unit = { list, at -> insns.reversed().forEach { list.insert(at, it) } }
    private fun instead(insn: AbstractInsnNode): (InsnList, AbstractInsnNode) -> Unit = { list, at -> list.set(at, insn) }

    /** The call left out: its receiver goes, and nothing stands for its answer. */
    private fun left(): (InsnList, AbstractInsnNode) -> Unit = { list, at ->
        list.insertBefore(at, InsnNode(Opcodes.POP))
        list.set(at, InsnNode(Opcodes.ACONST_NULL))
    }

    /** The call of a composable left out: its [arguments], with the composer and the change bits, go from the stack. */
    private fun undrawn(arguments: Int): (InsnList, AbstractInsnNode) -> Unit = { list, at ->
        repeat(arguments - 1) { list.insertBefore(at, InsnNode(Opcodes.POP)) }
        list.set(at, InsnNode(Opcodes.POP))
    }

    private fun negation() = arrayOf<AbstractInsnNode>(InsnNode(Opcodes.ICONST_1), InsnNode(Opcodes.IXOR))

    /** The mutations of a call by its name. Each makes new instructions, because a list takes an instruction once. */
    val operators: Map<String, List<Pair<String, () -> (InsnList, AbstractInsnNode) -> Unit>>> = mapOf(
        "getBusy" to listOf("negate" to { after(*negation()) }),
        "setSelected" to listOf("negate" to { before(*negation()) }),
        "areEqual" to listOf("negate" to { after(*negation()) }),
        "statusGatewaysShown" to listOf("negate" to { after(*negation()) }),
        "statusGatewayWord" to listOf("empty" to { after(InsnNode(Opcodes.POP), LdcInsnNode("")) }),
        "statusSwitchTarget" to listOf(
            "neverSwitches" to { after(InsnNode(Opcodes.POP), InsnNode(Opcodes.ACONST_NULL)) },
            "alsoForTheOneInUse" to { instead(InsnNode(Opcodes.POP)) },
        ),
        "invoke" to listOf("delete" to { left() }),
        "RowResources" to listOf("delete" to { undrawn(3) }),
    )

    fun screenMutants(): List<Mutant> = ClassNode().also { ClassReader(original).accept(it, 0) }.methods.filter { it.name.startsWith(PICKER) }.flatMap { method ->
        val seen = mutableMapOf<String, Int>()
        method.instructions.toArray().withIndex().flatMap { (index, insn) ->
            // The only call of a function without arguments is close(): the list goes before the switch.
            val call = (insn as? MethodInsnNode)?.takeIf { it.name in operators && (it.name != "invoke" || it.owner == "kotlin/jvm/functions/Function0") } ?: return@flatMap emptyList<Mutant>()
            val n = seen.merge(call.name, 1, Int::plus)!! - 1
            operators.getValue(call.name).map { (name, replace) ->
                Mutant("${method.name}@${call.name}#$n:$name", method.name + method.desc, index, null) { list, at -> replace()(list, at) }
            }
        }
    }
}

/**
 * The mutation run of the row of the gateway in use (improvement 959): each run draws [MUTANTS] of its code mutants at random
 * (ZGW_MUTATION_SEED replays, ZGW_MUTANTS=all runs every mutant) and works the row with the screen guards of
 * [StatusGatewaysScreenTest]. A surviving mutant fails the run; log: build/mutation/status-gateway-picker.txt.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class StatusGatewayPickerMutationTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var picker by mutableStateOf<Method?>(null)
    private var state by mutableStateOf(UiState())
    private var iteration by mutableStateOf(0)
    private val picked = mutableListOf<String>()
    private val stage = GatewayStage(rule, picked) { next ->
        rule.runOnUiThread { state = next }
        rule.waitForIdle()
    }

    private fun work(bytes: ByteArray) {
        val method = StatusGatewayPickerMutator.load(bytes).getDeclaredMethod(
            PICKER, UiState::class.java, Function1::class.java, Modifier::class.java, Boolean::class.javaPrimitiveType, Composer::class.java,
            Int::class.javaPrimitiveType, Int::class.javaPrimitiveType,
        )
        for (guard in listOf(::guardTheRowOpensTheList, ::guardAPickSwitchesOnce, ::guardABusyAppTakesNoPress, ::guardTheConnectionIsTold, ::guardTheListTellsWhatEachComputerUses)) {
            rule.runOnUiThread {
                state = UiState()
                picker = method
                iteration++
            }
            guard(stage)
        }
    }

    @OptIn(InternalComposeApi::class)
    @Test(timeout = 240_000)
    fun seededCodeMutantsOfTheRowAreKilledByTheScreenGuards() {
        val seed = testSeed("statusGatewayPickerMutants", env = "ZGW_MUTATION_SEED")
        val candidates = StatusGatewayPickerMutator.screenMutants()
        assertEquals("every operator finds its call", StatusGatewayPickerMutator.operators.keys, candidates.map { it.id.substringAfter('@').substringBefore('#') }.toSet())
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        val select: (String) -> Unit = { picked.add(it) }
        rule.setContent {
            ZigTheme {
                CompositionLocalProvider(LocalUiLanguage provides UiLanguage.EN) {
                    key(iteration) { picker?.invoke(null, state, select, Modifier, true, currentComposer, 0, 0) }
                }
            }
        }
        work(StatusGatewayPickerMutator.original)
        val log = StringBuilder("seed=$seed mutants=${candidates.size} excluded=0 chosen=${chosen.size}\n")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val result = try {
                work(StatusGatewayPickerMutator.bytesOf(mutant))
                survivors.add(mutant.id)
                "SURVIVED"
            } catch (e: AssertionError) {
                "killed: ${e.javaClass.simpleName}: ${e.message?.lineSequence()?.first()}"
            }
            log.append("${mutant.id} $result\n")
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("status-gateway-picker.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 6
    }
}
