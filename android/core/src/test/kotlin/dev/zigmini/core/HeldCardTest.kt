package dev.zigmini.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

private fun live(type: String, data: String) =
    parseEnvelope("""{"v":1,"id":"x","ts":"2026-10-21T06:00:00.000Z","conv":"$MAIN_CONV","type":"$type","data":$data}""")!!

class HeldCardTest {
    private val held = live(
        "security-check.held",
        """{"id":"h1","conv":"main","source":"message","findings":[{"kind":"internal-address","label":"내부 IP·호스트","count":1}],"occurrences":[{"kind":"internal-address","label":"내부 IP·호스트","value":"10.20.30.40","text":0,"line":2,"column":5}]}""",
    )

    @Test
    fun aHeldMessageShowsOneCardWithItsValuesUntilResolved() {
        val s = ChatState(lang = UiLanguage.KO).apply(held).apply(held)
        val card = s.items.single() as ChatItem.Held
        assertEquals("h1", card.key)
        assertEquals(listOf(HeldValue("내부 IP·호스트", "10.20.30.40", 2, 5)), card.values)
        assertNull(card.resolved)
        val sent = s.apply(live("security-check.resolved", """{"id":"h1","outcome":"sent"}"""))
        assertEquals("보냈습니다.", (sent.items.single() as ChatItem.Held).resolved)
    }

    @Test
    fun droppedAndLostCardsSayTheMessageWasNotSent() {
        val s = ChatState(lang = UiLanguage.KO).apply(held)
        assertEquals("Not sent. The message was discarded.", (ChatState().apply(held).apply(live("security-check.resolved", """{"id":"h1","outcome":"dropped"}""")).items.single() as ChatItem.Held).resolved)
        assertEquals("보내지 않았습니다. 메시지를 버렸습니다.", (s.apply(live("security-check.resolved", """{"id":"h1","outcome":"dropped"}""")).items.single() as ChatItem.Held).resolved)
        assertEquals(heldOutcomeLabel("lost", UiLanguage.KO), (s.markHeld("h1", "lost").items.single() as ChatItem.Held).resolved)
        assertEquals(s, s.markHeld("other", "sent"))
    }
}
