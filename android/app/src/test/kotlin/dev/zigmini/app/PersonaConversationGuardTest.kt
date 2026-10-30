package dev.zigmini.app

import dev.zigmini.core.ChatState
import dev.zigmini.core.Envelope
import dev.zigmini.core.parseEnvelope
import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** GAP-12 chat filter: the shipped `ChatState.apply` or a code mutant of it, run over frames on a fresh main chat; answers (row keys, omo). */
internal typealias PersonaApply = (List<Envelope>) -> Pair<List<String>, String>

private fun personaFrame(conv: String, type: String, data: String, seq: Int? = null): Envelope {
    val seqPart = if (seq == null) "" else """"seq":$seq,"""
    return parseEnvelope("""{"v":1,"id":"x","ts":"t","conv":"$conv",$seqPart"type":"$type","data":$data}""")!!
}

internal val shippedPersonaApply: PersonaApply = { frames ->
    frames.fold(ChatState()) { s, e -> s.apply(e) }.let { state -> state.items.map { it.key } to state.omo }
}

/** Mutation guard 1: a persona conversation's stored and live events add no row to the main chat. */
internal fun guardPersonaEventsAreDropped(apply: PersonaApply) {
    assertEquals(emptyList<String>(), apply(listOf(personaFrame("c-persona", "message.user", """{"text":"q"}""", seq = 1))).first)
    assertEquals(emptyList<String>(), apply(listOf(personaFrame("c-persona", "message.delta", """{"itemId":"p1","delta":"a"}"""))).first)
    assertEquals(emptyList<String>(), apply(listOf(personaFrame("c-persona", "message.final", """{"itemId":"p1","text":"a"}""", seq = 2))).first)
    assertEquals(emptyList<String>(), apply(listOf(personaFrame("c-persona", "notice", """{"message":"n"}"""))).first)
}

/** Mutation guard 2: a main event still adds its row. */
internal fun guardMainEventsAreShown(apply: PersonaApply) {
    assertEquals(listOf("u1"), apply(listOf(personaFrame("main", "message.user", """{"text":"q"}""", seq = 1))).first)
    assertEquals(listOf("m1"), apply(listOf(personaFrame("main", "message.final", """{"itemId":"m1","text":"a"}""", seq = 2))).first)
    assertEquals(1, apply(listOf(personaFrame("main", "notice", """{"message":"n"}"""))).first.size)
}

/** Mutation guard 3: omo status and the snapshot's omo are connection-wide, whichever conversation the frame names. */
internal fun guardOmoStatusIsGlobal(apply: PersonaApply) {
    assertEquals(emptyList<String>() to "ready", apply(listOf(personaFrame("c-persona", "omo.status", """{"status":"ready"}"""))))
    assertEquals(emptyList<String>() to "busy", apply(listOf(personaFrame("*", "state.snapshot", """{"omo":"busy","conversations":[]}"""))))
    assertEquals(emptyList<String>() to "disconnected", apply(listOf(personaFrame("*", "state.snapshot", """{"conversations":[]}"""))))
}

/** Mutation guard 4: a main frame stored twice shows once, an unstored one each time, and a late older frame keeps its place. */
internal fun guardMainFramesKeepTheirPlace(apply: PersonaApply) {
    val user5 = personaFrame("main", "message.user", """{"text":"q"}""", seq = 5)
    assertEquals(listOf("u5"), apply(listOf(user5, user5)).first)
    val notice = personaFrame("main", "notice", """{"message":"n"}""")
    assertEquals(2, apply(listOf(notice, notice)).first.size)
    val ordered = apply(listOf(user5, notice, personaFrame("main", "message.user", """{"text":"older"}""", seq = 3))).first
    assertEquals(listOf("u3", "u5"), ordered.take(2))
    assertEquals(3, ordered.size)
}

internal object PersonaApplyMutator : CodeMutator("dev.zigmini.core.ChatState", { it == "apply" }, mapOf(
    // These six constants supply running/seq placeholders to copy$default; masks 2039 and 1663 replace both arguments.
    Regex("""apply@ICONST_0#[0-5]:0to(?:1|-1)""") to
        "running and seq placeholders are ignored by copy\$default: masks 2039 and 1663 both set bits 2 and 5",
)) {
    fun applyOf(bytes: ByteArray): PersonaApply {
        val type = load(bytes)
        val method = type.getMethod("apply", Envelope::class.java, Boolean::class.javaPrimitiveType)
        return { frames ->
            try {
                var state: Any = type.getDeclaredConstructor().newInstance()
                for (e in frames) state = method.invoke(state, e, false)!!
                val items = type.getMethod("getItems").invoke(state) as List<*>
                items.map { it!!.javaClass.getMethod("getKey").invoke(it) as String } to type.getMethod("getOmo").invoke(state) as String
            } catch (x: InvocationTargetException) {
                throw x.targetException
            }
        }
    }
}

class PersonaConversationGuardTest {
    @Test fun personaEventsAreDroppedFromTheMainChat() = guardPersonaEventsAreDropped(shippedPersonaApply)

    @Test fun mainEventsAreStillShown() = guardMainEventsAreShown(shippedPersonaApply)

    @Test fun omoStatusIsConnectionWide() = guardOmoStatusIsGlobal(shippedPersonaApply)

    @Test fun mainFramesKeepTheirPlace() = guardMainFramesKeepTheirPlace(shippedPersonaApply)
}
