package dev.zigmini.app

import dev.zigmini.core.ServedApp
import dev.zigmini.core.isApkLinkPath
import dev.zigmini.core.isApkReleaseUrl
import dev.zigmini.core.isServedApp
import dev.zigmini.core.offersAppUpdate
import dev.zigmini.core.servedAppOf
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The new-app-version rules of `dev.zigmini.core.AppUpdateKt` (plan Todo 20): the shipped functions or one code mutant. */
internal class AppUpdateRule(
    val valid: (Int, String, String) -> Boolean,
    val parse: (JsonObject) -> ServedApp?,
    val offers: (Int, ServedApp?) -> Boolean,
    val isLink: (String) -> Boolean,
    val isRelease: (String) -> Boolean,
)

internal val shippedAppUpdate = AppUpdateRule(::isServedApp, ::servedAppOf, ::offersAppUpdate, ::isApkLinkPath, ::isApkReleaseUrl)

private val SHA = "0123456789abcdef".repeat(4)
private val NAME_64 = "9" + "a".repeat(63)
private fun obj(text: String): JsonObject = Json.parseToJsonElement(text).jsonObject

/** Mutation guard 1: a served app has a positive code, a file-name-safe name of 1 to 64 characters and a lowercase sha256. */
internal fun guardServedAppFields(rule: AppUpdateRule) {
    assertTrue(rule.valid(1, "0", SHA))
    assertTrue(rule.valid(Int.MAX_VALUE, NAME_64, SHA))
    assertTrue(rule.valid(2, "Z+b.1-x", SHA))
    assertFalse(rule.valid(0, "1", SHA))
    assertFalse(rule.valid(-1, "1", SHA))
    for (name in listOf("", NAME_64 + "a", ".1", "1/2", "1 2")) assertFalse(name, rule.valid(1, name, SHA))
    for (sha in listOf(SHA.uppercase(), SHA.drop(1), SHA + "0", "g" + SHA.drop(1))) assertFalse(sha, rule.valid(1, "1", sha))
}

/** Mutation guard 2: only an available answer with a numeric code and string name and sha256 is a served app. */
internal fun guardVersionAnswer(rule: AppUpdateRule) {
    assertEquals(ServedApp(7, "0.7.0-beta.15", SHA), rule.parse(obj("""{"available":true,"versionCode":7,"versionName":"0.7.0-beta.15","sha256":"$SHA","size":16}""")))
    val refused = listOf(
        """{"available":false,"reason":"missing"}""",
        """{"versionCode":7,"versionName":"1","sha256":"$SHA"}""",
        """{"available":"yes","versionCode":7,"versionName":"1","sha256":"$SHA"}""",
        """{"available":true,"versionCode":"7","versionName":"1","sha256":"$SHA"}""",
        """{"available":true,"versionCode":7.5,"versionName":"1","sha256":"$SHA"}""",
        """{"available":true,"versionName":"1","sha256":"$SHA"}""",
        """{"available":true,"versionCode":7,"versionName":1,"sha256":"$SHA"}""",
        """{"available":true,"versionCode":7,"sha256":"$SHA"}""",
        """{"available":true,"versionCode":7,"versionName":"1","sha256":1}""",
        """{"available":true,"versionCode":7,"versionName":"1"}""",
        """{"available":true,"versionCode":0,"versionName":"1","sha256":"$SHA"}""",
        """{"available":true,"versionCode":7,"versionName":"1","sha256":"${SHA.uppercase()}"}""",
    )
    for (text in refused) assertNull(text, rule.parse(obj(text)))
}

/** Mutation guard 3: the notice shows only for a strictly higher version code. */
internal fun guardOffer(rule: AppUpdateRule) {
    val served = ServedApp(8, "1", SHA)
    assertTrue(rule.offers(7, served))
    assertTrue(rule.offers(-1, served))
    assertFalse(rule.offers(8, served))
    assertFalse(rule.offers(9, served))
    assertFalse(rule.offers(7, null))
}

/** Mutation guard 4: a link path is the APK path with one base64url token of 16 to 128 characters, nothing else. */
internal fun guardLinkPath(rule: AppUpdateRule) {
    for (t in listOf("a".repeat(16), "Ab_-09".repeat(7) + "x", "a".repeat(128))) assertTrue(t, rule.isLink("/app/zigmini.apk?t=$t"))
    val refused = listOf(
        "/app/zigmini.apk?t=" + "a".repeat(15), "/app/zigmini.apk?t=" + "a".repeat(129), "/app/zigmini.apk?t=" + "a".repeat(20) + "=",
        "/app/zigmini.apk?x=" + "a".repeat(20), "/app/other.apk?t=" + "a".repeat(20), "http://evil.example/app/zigmini.apk?t=" + "a".repeat(20),
        "//evil.example/app/zigmini.apk?t=" + "a".repeat(20), "/app/zigminixapk?t=" + "a".repeat(20), "",
    )
    for (path in refused) assertFalse(path, rule.isLink(path))
}

/** Mutation guard 5: a release url is the APK of one GitHub release over https, nothing else. */
internal fun guardReleaseUrl(rule: AppUpdateRule) {
    val url = "https://github.com/owner/repo.name/releases/download/v3.3.0-beta/zigmini.apk"
    assertTrue(rule.isRelease(url))
    val refused = listOf(
        url.replace("https", "http"), url.replace("github.com", "github.com.example.com"), url.replace("github.com", "github.com@example.com"),
        url.replace("github.com", "example.com"), url.replace("zigmini.apk", "other.apk"), "$url?x=1", url.replace("/owner", ""), "",
    )
    for (text in refused) assertFalse(text, rule.isRelease(text))
}

internal fun appUpdateGuards(rule: AppUpdateRule) {
    guardServedAppFields(rule)
    guardVersionAnswer(rule)
    guardOffer(rule)
    guardLinkPath(rule)
    guardReleaseUrl(rule)
}

private const val APP_UPDATE_TARGET = "dev.zigmini.core.AppUpdateKt"
private val APP_UPDATE_TARGETS = setOf("isServedApp", "servedAppOf", "offersAppUpdate", "isApkLinkPath", "isApkReleaseUrl")

private fun isAppUpdateTarget(name: String) = APP_UPDATE_TARGETS.any { name == it || name.startsWith("$it$") }

/** Equivalent mutants of the new-app-version rules: the `return null` sites, where the mutant returns null as the code does. */
private val APP_UPDATE_EQUIVALENT: Map<Regex, String> by lazy {
    val bytes = CodeMutator::class.java.classLoader!!.getResourceAsStream(APP_UPDATE_TARGET.replace('.', '/') + ".class")!!.readBytes()
    val node = org.objectweb.asm.tree.ClassNode().also { org.objectweb.asm.ClassReader(bytes).accept(it, 0) }
    node.methods.filter { isAppUpdateTarget(it.name) }.flatMap { method ->
        val real = method.instructions.toArray().filter { it.opcode >= 0 }
        real.filter { it.opcode == org.objectweb.asm.Opcodes.ARETURN }.withIndex()
            .filter { (_, insn) -> real[real.indexOf(insn) - 1].opcode == org.objectweb.asm.Opcodes.ACONST_NULL }
            .map { (n, _) -> Regex(Regex.escape("${method.name}@ARETURN#$n:returnNull")) to "this return already returns null" }
    }.toMap()
}

internal object AppUpdateMutator : CodeMutator(APP_UPDATE_TARGET, ::isAppUpdateTarget, APP_UPDATE_EQUIVALENT)

class AppUpdateEquivalenceTest {
    /** Mutation guard: only the null-returning sites are excluded, and a non-null return stays a candidate. */
    @Test fun onlyReturnsOfNullAreExcluded() {
        val returns = AppUpdateMutator.all().filter { it.id.contains("@ARETURN#") }
        val excluded = returns.filter { AppUpdateMutator.excludedReason(it) != null }.map { it.id }
        assertTrue(excluded.toString(), excluded.isNotEmpty() && excluded.all { it.startsWith("servedAppOf@ARETURN#") })
        assertTrue("a ServedApp return is still mutated", returns.any { AppUpdateMutator.excludedReason(it) == null && it.method.startsWith("servedAppOf(") })
    }
}

private fun callStatic(method: java.lang.reflect.Method, vararg args: Any?): Any? = try {
    method.invoke(null, *args)
} catch (e: java.lang.reflect.InvocationTargetException) {
    throw e.targetException
}

/** [bytes] as `AppUpdateKt` in its own loader, called through reflection. */
internal fun appUpdateRuleOf(bytes: ByteArray): AppUpdateRule {
    val methods = AppUpdateMutator.load(bytes).declaredMethods.associateBy { it.name }
    fun m(name: String) = methods.getValue(name).also { it.isAccessible = true }
    return AppUpdateRule(
        { code, name, sha -> callStatic(m("isServedApp"), code, name, sha) as Boolean },
        { callStatic(m("servedAppOf"), it) as ServedApp? },
        { code, served -> callStatic(m("offersAppUpdate"), code, served) as Boolean },
        { callStatic(m("isApkLinkPath"), it) as Boolean },
        { callStatic(m("isApkReleaseUrl"), it) as Boolean },
    )
}

class AppUpdateGuardTest {
    @Test fun aServedAppHasAPositiveCodeASafeNameAndALowercaseSha() = guardServedAppFields(shippedAppUpdate)

    @Test fun onlyAWellFormedAvailableAnswerIsAServedApp() = guardVersionAnswer(shippedAppUpdate)

    @Test fun theNoticeShowsOnlyForAHigherVersionCode() = guardOffer(shippedAppUpdate)

    @Test fun aDownloadLinkIsTheApkPathWithOneToken() = guardLinkPath(shippedAppUpdate)

    @Test fun aReleaseUrlIsTheApkOfOneGitHubRelease() = guardReleaseUrl(shippedAppUpdate)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = appUpdateGuards(appUpdateRuleOf(AppUpdateMutator.original))
}
