package dev.zigmini.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

private const val PERSONA_CONV = "c-persona"

/** A `state.snapshot` listing `main` and one persona conversation; [personaId] is the raw JSON of its `personaId`. */
private fun snapshot(personaId: String) = parseEnvelope(
    """{"v":1,"id":"s","ts":"2026-10-30T06:00:00.000Z","conv":"*","type":"state.snapshot","data":{"conversations":[""" +
        """{"id":"main","title":"메인","threadId":null,"createdAt":"2026-10-01T00:00:00.000Z","personaId":null},""" +
        """{"id":"$PERSONA_CONV","title":"코치","threadId":null,"createdAt":"2026-10-02T00:00:00.000Z","personaId":$personaId}],""" +
        """"activity":{"main":{"main":true,"works":0,"state":"idle","rev":1}},"approvals":[],"omo":"ready"}}""",
)!!

private fun frame(conv: String, type: String, data: String, seq: Int? = null): Envelope {
    val seqPart = if (seq == null) "" else """"seq":$seq,"""
    return parseEnvelope("""{"v":1,"id":"x","ts":"2026-10-30T06:00:00.000Z","conv":"$conv",$seqPart"type":"$type","data":$data}""")!!
}

class PersonaConversationTest {
    // GAP-12: the app opens main only; a snapshot that lists a persona conversation must leave ChatState on main.
    @Test
    fun snapshotWithAPersonaConversationParsesAndTheChatStaysOnMain() {
        val snap = snapshot("\"coach\"")
        assertEquals("state.snapshot", snap.type)
        val state = ChatState().apply(snap)
        assertEquals(MAIN_CONV, state.conv)
        assertEquals("ready", state.omo)
        assertTrue(state.items.isEmpty())
        assertNotNull(snap.snapshotActivity(MAIN_CONV)?.activity)
    }

    @Test
    fun personaConversationEventsAreNotAddedToTheMainChat() {
        val persona = listOf(
            frame(PERSONA_CONV, "message.user", """{"text":"페르소나 질문"}""", seq = 1),
            frame(PERSONA_CONV, "message.delta", """{"itemId":"p1","delta":"페르소나 답"}"""),
            frame(PERSONA_CONV, "message.final", """{"itemId":"p1","text":"페르소나 답"}""", seq = 2),
            frame(PERSONA_CONV, "notice", """{"message":"n"}""", seq = 3),
        )
        val live = persona.fold(ChatState()) { s, e -> s.apply(e) }
        assertTrue(live.items.isEmpty())
        assertTrue(ChatState().withHistory(persona).items.isEmpty())
        val mixed = persona + frame(MAIN_CONV, "message.user", """{"text":"메인 질문"}""", seq = 4)
        assertEquals(listOf("u4"), mixed.fold(ChatState()) { s, e -> s.apply(e) }.items.map { it.key })
        assertEquals(listOf("u4"), ChatState().withHistory(mixed).items.map { it.key })
    }

    @Test
    fun unknownPersonaIdValuesDoNotThrow() {
        for (raw in listOf("null", "7", "1.5", "true", "\"\"", "{}", "[1]")) {
            val state = ChatState().apply(snapshot(raw))
            assertEquals(MAIN_CONV, state.conv, raw)
            assertEquals("ready", state.omo, raw)
        }
    }
}
