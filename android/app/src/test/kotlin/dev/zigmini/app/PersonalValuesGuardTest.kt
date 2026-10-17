package dev.zigmini.app

import android.content.Context
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.lang.reflect.InvocationTargetException

private object ServerUrlMutator : CodeMutator("dev.zigmini.app.AppModelKt", { it == "defaultServer" }, emptyMap())

private fun invokeDefaultServer(method: java.lang.reflect.Method, stored: String?): String = try {
    method.invoke(null, stored) as String
} catch (e: InvocationTargetException) {
    throw e.targetException
}

internal fun guardServerUrlResolver(resolve: (String?) -> String) {
    assertEquals("a fresh install has no server address", "", resolve(null))
    assertEquals("a saved server address takes precedence", "http://127.0.0.1:18121", resolve("http://127.0.0.1:18121"))
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PersonalValuesGuardTest {
    @Test
    fun freshInstallUsesNoPersonalGatewayAddress() {
        guardServerUrlResolver(::defaultServer)
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PersonalValuesMutationTest {
    @Test
    fun seededServerUrlMutantsAreKilledByTheFreshInstallGuard() {
        val seed = testSeed("personalValuesServerUrl", env = "ZGW_MUTATION_SEED")
        val mutants = ServerUrlMutator.all()
        val chosen = if (System.getenv("ZGW_MUTANTS") == "all") mutants else mutants.shuffled(kotlin.random.Random(seed)).take(12)
        guardServerUrlResolver(::defaultServer)
        val log = StringBuilder("seed=$seed mutants=${mutants.size} chosen=${chosen.size}\n")
        val survivors = mutableListOf<String>()
        for (mutant in chosen) {
            val method = ServerUrlMutator.load(ServerUrlMutator.bytesOf(mutant)).declaredMethods.single { it.name == "defaultServer" }
            val result = runCatching {
                guardServerUrlResolver({ stored -> invokeDefaultServer(method, stored) })
            }
            if (result.isSuccess) {
                survivors += mutant.id
                log.append("${mutant.id} SURVIVED\n")
            } else {
                log.append("${mutant.id} killed: ${result.exceptionOrNull()?.javaClass?.simpleName}\n")
            }
        }
        print(log)
        java.io.File("build/mutation").apply { mkdirs() }.resolve("personal-values.txt").writeText(log.toString())
        org.junit.Assert.assertTrue("seed=$seed: surviving mutants $survivors", survivors.isEmpty())
    }
}
