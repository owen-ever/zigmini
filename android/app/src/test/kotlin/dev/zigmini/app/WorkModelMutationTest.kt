package dev.zigmini.app

import dev.zigmini.core.WorkModelEntry
import dev.zigmini.core.WorkStatus
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertTrue
import org.junit.Test
import org.objectweb.asm.ClassReader
import org.objectweb.asm.tree.ClassNode
import org.objectweb.asm.tree.LdcInsnNode
import org.objectweb.asm.tree.MethodInsnNode
import java.io.File
import java.lang.reflect.InvocationTargetException
import kotlin.random.Random

class WorkModelMutationTest {
    // Improvement 349: target protocol keys and reason tokens in the compiled Kotlin, not the test inputs.
    private val sites = mapOf(
        "workStatusItemOf" to setOf("model"),
        "workModelOf" to setOf("provider", "id", "thinkingLevel", "at"),
        "workModelHistoryOf" to setOf("id", "models", "reason", "start", "fallback", "fallback_revert", "changed"),
    )
    private val mutator = CodeMutator("dev.zigmini.core.WorkStatusKt", { it in sites }, emptyMap())

    @Test(timeout = 5000)
    fun workCardsRejectModelFieldMutants() = checkMutants("current", setOf("workStatusItemOf", "workModelOf")) { target ->
        val method = target.getDeclaredMethod("workStatusOf", JsonElement::class.java)
        guardCurrentModel { method.invoke(null, it) as WorkStatus? }
    }

    @Test(timeout = 5000)
    fun historyRejectsReasonTokenMutants() = checkMutants("reasons", setOf("workModelHistoryOf"),
        keys = setOf("reason", "start", "fallback", "fallback_revert", "changed"),
    ) { target -> guardHistoryReasons(historyParser(target)) }

    @Test(timeout = 5000)
    fun historyRejectsEnvelopeFieldMutants() = checkMutants("response", setOf("workModelHistoryOf"),
        keys = setOf("id", "models"),
    ) { target -> guardHistoryResponse(historyParser(target)) }

    private fun historyParser(target: Class<*>): (JsonElement, String) -> List<WorkModelEntry>? {
        val method = target.getDeclaredMethod("workModelHistoryOf", JsonElement::class.java, String::class.java)
        @Suppress("UNCHECKED_CAST")
        return { json, id -> method.invoke(null, json, id) as List<WorkModelEntry>? }
    }

    private fun checkMutants(
        group: String,
        methods: Set<String>,
        keys: Set<String>? = null,
        guard: (Class<*>) -> Unit,
    ) {
        val seed = testSeed("workModel-$group", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        val node = ClassNode().also { ClassReader(mutator.original).accept(it, 0) }
        val log = StringBuilder("seed=$seed\n")
        val candidates = node.methods.filter { it.name in methods }.flatMap { method ->
            method.instructions.toArray().withIndex().mapNotNull { (index, insn) ->
                val token = (insn as? LdcInsnNode)?.cst as? String ?: return@mapNotNull null
                if (token !in (keys ?: sites.getValue(method.name))) return@mapNotNull null
                val next = insn.next as? MethodInsnNode
                if (next?.owner == "kotlin/jvm/internal/Intrinsics" && next.name == "checkNotNullParameter") {
                    // Kotlin emits a second "id" for parameter diagnostics. It is not a wire key.
                    log.appendLine("out-of-scope ${method.name}#$index:$token names a Kotlin null-check parameter")
                    return@mapNotNull null
                }
                Triple(method, index, token)
            }
        }
        assertTrue("no mutation sites for $group", candidates.isNotEmpty())
        guard(mutator.load(mutator.original))
        val survivors = mutableListOf<String>()
        log.appendLine("candidates=${candidates.size} excluded=0")
        for ((method, index, token) in candidates.shuffled(random).take(5)) {
            val changed = "mutant_${random.nextInt().toUInt()}"
            val id = "${method.name}#$index:$token->$changed"
            val mutant = CodeMutator.Mutant(id, method.name + method.desc, index, null) { list, at ->
                list.set(at, LdcInsnNode(changed))
            }
            val verdict = try {
                guard(mutator.load(mutator.bytesOf(mutant)))
                survivors += id
                "SURVIVED"
            } catch (e: InvocationTargetException) {
                if (e.targetException !is AssertionError) throw e
                "killed: ${e.targetException.javaClass.simpleName}"
            } catch (e: AssertionError) {
                "killed: ${e.javaClass.simpleName}"
            }
            log.appendLine("$id $verdict")
        }
        log.appendLine("survivors=${survivors.size}")
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("work-model-$group.txt").writeText(log.toString())
        assertTrue("seed=$seed surviving mutants=$survivors", survivors.isEmpty())
    }
}
