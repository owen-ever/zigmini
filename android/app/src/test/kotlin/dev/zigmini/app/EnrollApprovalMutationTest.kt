package dev.zigmini.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

/**
 * Mutation run of the answers of an enrollment, local only like [EnrollmentMutationTest]: [MUTANTS] bytecode mutants picked at
 * random (ZGW_MUTATION_SEED replays; ZGW_MUTANTS=all runs every one). A survivor fails the run; log:
 * build/mutation/enroll-approval.txt.
 */
class EnrollApprovalMutationTest {
    @Test
    fun seededCodeMutantsOfTheEnrollmentAnswersAreKilledByTheGuardTests() {
        val seed = testSeed("enrollApprovalMutants", env = "ZGW_MUTATION_SEED")
        val (excluded, candidates) = ApprovalMutator.all().partition { ApprovalMutator.excludedReason(it) != null }
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(Random(seed)).take(MUTANTS)
        approvalGuards(approvalRuleOf(ApprovalMutator.original))
        val log = StringBuilder("seed=$seed excluded=${excluded.size} candidates=${candidates.size} chosen=${chosen.size}\n")
        for (mutant in excluded) log.append("excluded ${mutant.id}: ${ApprovalMutator.excludedReason(mutant)}\n")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val result = try {
                approvalGuards(approvalRuleOf(ApprovalMutator.bytesOf(mutant)))
                survivors += mutant.id
                "SURVIVED"
            } catch (e: Throwable) {
                "killed: ${e.javaClass.simpleName}: ${e.message?.lineSequence()?.first()}"
            }
            log.append("${mutant.id} $result\n")
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("enroll-approval.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 15
    }
}
