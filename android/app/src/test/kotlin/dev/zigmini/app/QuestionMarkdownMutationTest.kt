package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Composer
import androidx.compose.runtime.InternalComposeApi
import androidx.compose.runtime.currentComposer
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import dev.zigmini.app.ui.ZigTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.objectweb.asm.ClassReader
import org.objectweb.asm.Opcodes
import org.objectweb.asm.Type
import org.objectweb.asm.tree.ClassNode
import org.objectweb.asm.tree.InsnNode
import org.objectweb.asm.tree.LdcInsnNode
import org.objectweb.asm.tree.MethodInsnNode
import org.objectweb.asm.tree.VarInsnNode
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.random.Random

/** Statement deletion and text-value replacements at the actual changed renderer call, not a duplicate parser. */
private object QuestionMarkdownMutator : CodeMutator(
    "dev.zigmini.app.ui.QuestionMarkdownKt", { it == "QuestionMarkdown" }, emptyMap(),
) {
    fun renderMutants(): List<Mutant> {
        val node = ClassNode().also { ClassReader(original).accept(it, 0) }
        val method = node.methods.single { it.name == "QuestionMarkdown" }
        val instructions = method.instructions.toArray()
        val callIndex = instructions.indexOfFirst {
            it is MethodInsnNode && it.owner == "dev/zigmini/app/ui/TablesKt" && it.name == "AnswerMarkdown"
        }
        check(callIndex >= 0)
        val call = instructions[callIndex] as MethodInsnNode
        val textIndex = (0 until callIndex).last { instructions[it] is VarInsnNode &&
            (instructions[it] as VarInsnNode).`var` == 0 && instructions[it].opcode == Opcodes.ALOAD }
        val signature = method.name + method.desc
        return listOf(
            Mutant("QuestionMarkdown:delete-renderer-call", signature, callIndex, null) { list, at ->
                Type.getArgumentTypes(call.desc).reversed().forEach {
                    list.insertBefore(at, InsnNode(if (it.size == 2) Opcodes.POP2 else Opcodes.POP))
                }
                list.remove(at)
            },
            Mutant("QuestionMarkdown:replace-text-with-empty", signature, textIndex, null) { list, at ->
                list.set(at, LdcInsnNode(""))
            },
            Mutant("QuestionMarkdown:replace-text-with-plain", signature, textIndex, null) { list, at ->
                list.set(at, LdcInsnNode("Unformatted replacement"))
            },
        )
    }
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class QuestionMarkdownMutationTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    @OptIn(InternalComposeApi::class)
    @Test(timeout = 120_000) fun realRendererMutationsAreKilledByTheMarkdownGuard() {
        val seed = testSeed("questionMarkdownMutants", env = "ZGW_MUTATION_SEED")
        val candidates = QuestionMarkdownMutator.renderMutants()
        val mutants = candidates.shuffled(Random(seed)).take(2)
        var render by mutableStateOf<(@Composable () -> Unit)?>(null)
        var iteration by mutableStateOf(0)
        rule.setContent { ZigTheme { key(iteration) { render?.invoke() } } }
        val log = StringBuilder("seed=$seed candidates=${candidates.size} chosen=${mutants.size} excluded=0 timeoutSeconds=120\n")
        val survivors = mutableListOf<String>()
        fun show(bytes: ByteArray) {
            val method = QuestionMarkdownMutator.load(bytes).getDeclaredMethod(
                "QuestionMarkdown", String::class.java, Int::class.javaPrimitiveType, Function1::class.java,
                Composer::class.java, Int::class.javaPrimitiveType, Int::class.javaPrimitiveType,
            )
            rule.runOnIdle {
                iteration++
                render = {
                    Column {
                        Text("[**Header**]")
                        for (prefix in listOf("Question", "Detail", "Option")) {
                            method.invoke(null, questionMarkdown(prefix), Int.MAX_VALUE, null, currentComposer, 0, 0)
                        }
                        Text("**Option label**")
                    }
                }
            }
            rule.waitForIdle()
        }
        show(QuestionMarkdownMutator.original)
        guardQuestionMarkdown(rule)
        try {
            for (mutant in mutants) {
                show(QuestionMarkdownMutator.bytesOf(mutant))
                try {
                    guardQuestionMarkdown(rule)
                    survivors += mutant.id
                    log.append("${mutant.id} SURVIVED\n")
                } catch (e: AssertionError) {
                    log.append("${mutant.id} killed: ${e.javaClass.simpleName}\n")
                }
            }
        } finally {
            log.append("killed=${mutants.size - survivors.size} survived=${survivors.size}\n")
            print(log)
            File("build/mutation").apply { mkdirs() }.resolve("question-markdown.txt").writeText(log.toString())
        }
        assertEquals(3, candidates.size)
        assertEquals(2, mutants.size)
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }
}
