package dev.zigmini.app

import dev.zigmini.app.ui.QuestionInputLock
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.lang.reflect.InvocationTargetException
import kotlin.random.Random

private object QuestionInputMutator : CodeMutator("dev.zigmini.app.ui.QuestionInputKt", { it == "questionInputLock" }, emptyMap())

class QuestionInputMutationTest {
    @Test(timeout = 120_000) fun lockRuleMutantsAreKilledByTheRuleGuard() {
        val seed = testSeed("questionInputMutants", env = "ZGW_MUTATION_SEED")
        val all = QuestionInputMutator.all()
        val candidates = all.filter { QuestionInputMutator.excludedReason(it) == null }
        val mutants = candidates.shuffled(Random(seed)).take(minOf(12, candidates.size))
        val log = StringBuilder("seed=$seed candidates=${candidates.size} chosen=${mutants.size} excluded=${all.size - candidates.size} timeoutSeconds=120\n")
        for (excluded in all - candidates.toSet()) log.append("${excluded.id} EXCLUDED: ${QuestionInputMutator.excludedReason(excluded)}\n")
        val survivors = mutableListOf<String>()
        try {
            for (mutant in mutants) {
                val method = QuestionInputMutator.load(QuestionInputMutator.bytesOf(mutant)).getDeclaredMethod(
                    "questionInputLock", Boolean::class.javaPrimitiveType, List::class.java, String::class.java,
                )
                try {
                    guardQuestionInputLock { hasOptions, selected, text -> method.invoke(null, hasOptions, selected, text) as QuestionInputLock }
                    survivors += mutant.id
                    log.append("${mutant.id} SURVIVED\n")
                } catch (e: AssertionError) {
                    log.append("${mutant.id} killed: ${e.javaClass.simpleName}\n")
                } catch (e: InvocationTargetException) {
                    log.append("${mutant.id} killed: ${e.targetException.javaClass.simpleName}\n")
                } catch (e: NullPointerException) {
                    log.append("${mutant.id} killed: null result\n")
                }
            }
        } finally {
            log.append("killed=${mutants.size - survivors.size} survived=${survivors.size}\n")
            print(log)
            File("build/mutation").apply { mkdirs() }.resolve("question-input.txt").writeText(log.toString())
        }
        assertTrue("candidates exist", mutants.isNotEmpty())
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }
}
