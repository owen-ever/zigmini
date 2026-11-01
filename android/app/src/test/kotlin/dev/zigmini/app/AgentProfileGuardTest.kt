package dev.zigmini.app

import dev.zigmini.core.UiLanguage
import dev.zigmini.core.AgentProfile
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.agentDisplayName
import dev.zigmini.core.avatarLetter
import dev.zigmini.core.connectionTitle
import dev.zigmini.core.isIconVersion
import dev.zigmini.core.mergeProfile
import dev.zigmini.core.profileIconPath
import dev.zigmini.core.userDisplayName
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The agent profile rules of `dev.zigmini.core.AgentProfileKt` (improvement 87): the shipped functions or one code mutant. */
internal class ProfileRule(
    val merge: (AgentProfile, JsonObject) -> AgentProfile,
    val agentName: (String?) -> String,
    val userName: (String?) -> String,
    val letter: (String) -> String,
    val title: (String?) -> String,
    val isVersion: (String) -> Boolean,
    val iconPath: (String, String) -> String?,
)

internal val shippedProfile = ProfileRule(
    ::mergeProfile, { agentDisplayName(it, UiLanguage.KO) }, { userDisplayName(it, UiLanguage.KO) }, ::avatarLetter,
    { connectionTitle(it, UiLanguage.KO) }, ::isIconVersion, ::profileIconPath,
)

private const val GATEWAY = "0123456789abcdef0123456789abcdef"

private fun json(text: String) = GatewayJson.parseToJsonElement(text) as JsonObject

/** Mutation guard 1: a profile read or `profile.updated` frame sets what it carries and keeps what it leaves out. */
internal fun guardProfileMerge(rule: ProfileRule) {
    val full = AgentProfile("재노스", "바리", "v1")
    assertEquals(AgentProfile("재노스", "바리", "abc_-9"), rule.merge(AgentProfile(), json("""{"nickname":"재노스","agentName":"바리","agentIcon":"abc_-9"}""")))
    assertEquals("left-out fields keep their values", full, rule.merge(full, json("{}")))
    assertEquals("only the name changes", AgentProfile("재노스", "지그", "v1"), rule.merge(full, json("""{"agentName":"지그"}""")))
    assertEquals("only the nickname changes", AgentProfile("redacted", "바리", "v1"), rule.merge(full, json("""{"nickname":"redacted"}""")))
    assertEquals("only the icon changes", AgentProfile("재노스", "바리", "v2"), rule.merge(full, json("""{"agentIcon":"v2"}""")))
    assertEquals("null clears every field", AgentProfile(), rule.merge(full, json("""{"nickname":null,"agentName":null,"agentIcon":null}""")))
    assertEquals("names are trimmed; a blank name clears", AgentProfile(null, "바리", "v1"), rule.merge(full, json("""{"nickname":"  ","agentName":"  바리 "}""")))
    assertEquals("a name that is not a string is ignored", full, rule.merge(full, json("""{"nickname":3,"agentName":{"x":1}}""")))
    assertEquals("a nickname array is ignored too", full, rule.merge(full, json("""{"nickname":["a"]}""")))
    for (bad in listOf("3", "true", "\"\"", "\"../x\"", "\"a.b\"", "\"${"x".repeat(65)}\"", "{}")) {
        assertNull("icon $bad shows the built-in picture", rule.merge(full, json("""{"agentIcon":$bad}""")).agentIcon)
    }
    assertEquals("x".repeat(64), rule.merge(AgentProfile(), json("""{"agentIcon":"${"x".repeat(64)}"}""")).agentIcon)
}

/** Mutation guard 2: the names, avatar letter and notification title shown for a profile, with their defaults. */
internal fun guardDisplayNames(rule: ProfileRule) {
    assertEquals("지그", rule.agentName(null))
    assertEquals("지그", rule.agentName(""))
    assertEquals("지그", rule.agentName("   "))
    assertEquals("바리", rule.agentName(" 바리 "))
    assertEquals("나", rule.userName(null))
    assertEquals("나", rule.userName(" "))
    assertEquals("재노스", rule.userName(" 재노스"))
    assertEquals("재", rule.letter("재노스"))
    assertEquals("Z", rule.letter(" zig"))
    assertEquals("A", rule.letter("ab"))
    assertEquals("", rule.letter(""))
    assertEquals("", rule.letter("  "))
    assertEquals("a whole code point, never half a surrogate pair", "\uD83D\uDE00", rule.letter("\uD83D\uDE00a"))
    assertEquals("지그미니 연결 유지 중", rule.title(null))
    assertEquals("지그미니 연결 유지 중", rule.title(" "))
    assertEquals("바리 연결 유지 중", rule.title(" 바리 "))
}

/** Mutation guard 3: icon versions and cache paths are safe file names, kept apart per gateway. */
internal fun guardIconPaths(rule: ProfileRule) {
    for (ok in listOf("a", "abc", "A-Z_0-9", "x".repeat(64))) assertTrue(ok, rule.isVersion(ok))
    for (bad in listOf("", " a", "a/b", "a.b", "..", "x".repeat(65), "가")) assertFalse(bad, rule.isVersion(bad))
    assertEquals("$GATEWAY/v1", rule.iconPath(GATEWAY, "v1"))
    assertEquals("b/v1", rule.iconPath("b", "v1"))
    assertNull(rule.iconPath("../x", "v1"))
    assertNull(rule.iconPath(GATEWAY, "../v"))
    assertNull(rule.iconPath("", "v1"))
    assertNull(rule.iconPath(GATEWAY, ""))
}

internal fun profileGuards(rule: ProfileRule) {
    guardProfileMerge(rule)
    guardDisplayNames(rule)
    guardIconPaths(rule)
}

internal const val PROFILE_TARGET = "dev.zigmini.core.AgentProfileKt"
private val PROFILE_METHODS = setOf("cleanName", "agentDisplayName", "userDisplayName", "avatarLetter", "connectionTitle", "isIconVersion", "profileIconPath")

internal fun isProfileTarget(name: String) = name in PROFILE_METHODS || name.startsWith("mergeProfile")

/** Equivalent mutants read off the bytecode: a `return null` (ARETURN right after ACONST_NULL) turned into `return null`. */
private val PROFILE_EQUIVALENT: Map<Regex, String> = run {
    val bytes = CodeMutator::class.java.classLoader!!.getResourceAsStream(PROFILE_TARGET.replace('.', '/') + ".class")!!.readBytes()
    val node = org.objectweb.asm.tree.ClassNode().also { org.objectweb.asm.ClassReader(bytes).accept(it, 0) }
    node.methods.filter { isProfileTarget(it.name) }.flatMap { method ->
        val real = method.instructions.toArray().filter { it.opcode >= 0 }
        real.filter { it.opcode == org.objectweb.asm.Opcodes.ARETURN }.withIndex()
            .filter { (_, insn) -> real[real.indexOf(insn) - 1].opcode == org.objectweb.asm.Opcodes.ACONST_NULL }
            .map { (n, _) -> Regex(Regex.escape("${method.name}@ARETURN#$n:returnNull")) to "this return already returns null" }
    }.toMap()
}

internal object ProfileMutator : CodeMutator(PROFILE_TARGET, ::isProfileTarget, PROFILE_EQUIVALENT)

private fun callStatic(method: java.lang.reflect.Method, vararg args: Any?): Any? = try {
    method.invoke(null, *args)
} catch (e: java.lang.reflect.InvocationTargetException) {
    throw e.targetException
}

/** [bytes] as `AgentProfileKt` in its own loader, called through reflection. */
internal fun profileRuleOf(bytes: ByteArray): ProfileRule {
    val methods = ProfileMutator.load(bytes).declaredMethods.associateBy { it.name }
    fun m(name: String) = methods.getValue(name).also { it.isAccessible = true }
    return ProfileRule(
        { current, data -> callStatic(m("mergeProfile"), current, data) as AgentProfile },
        { callStatic(m("agentDisplayName"), it, UiLanguage.KO) as String },
        { callStatic(m("userDisplayName"), it, UiLanguage.KO) as String },
        { callStatic(m("avatarLetter"), it) as String },
        { callStatic(m("connectionTitle"), it, UiLanguage.KO) as String },
        { callStatic(m("isIconVersion"), it) as Boolean },
        { id, version -> callStatic(m("profileIconPath"), id, version) as String? },
    )
}

class AgentProfileGuardTest {
    @Test fun aProfileSetsWhatItCarriesAndKeepsTheRest() = guardProfileMerge(shippedProfile)

    @Test fun namesLetterAndTitleFallBackToTheDefaults() = guardDisplayNames(shippedProfile)

    @Test fun iconVersionsAndCachePathsAreSafeAndPerGateway() = guardIconPaths(shippedProfile)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = profileGuards(profileRuleOf(ProfileMutator.original))
}
