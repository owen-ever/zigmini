package dev.zigmini.core

import dev.zigmini.core.strings.ScreensStrings
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Ultra send and Swarm send (improvement 696): the rules the app shares with the web's sendmode.js, so both clients send, show and offer the same. */
class SendModeTest {
    private val ultra = SlashCommand("skill:ultrawork", "Works until the criteria pass", "skill")
    private val swarm = SlashCommand("skill:mass-ulw", "Runs the parts at the same time", "skill")
    private val todo = SlashCommand("todo", "Show or edit the todo list", "extension")
    private val both = listOf(SendMode.Ultra, SendMode.Swarm)

    private fun offered(
        draft: String = "고쳐 줘", commands: List<SlashCommand>? = listOf(todo, ultra, swarm), menuOpen: Boolean = false,
        sessionChanging: Boolean = false, supported: Boolean = true,
    ) = offeredModes(draft, commands, menuOpen, sessionChanging, supported)

    @Test
    fun aModeTravelsBesideTheUnchangedTextAndAPlainSendHasNoSuchKey() {
        assertEquals("""{"type":"input.text","conv":"main","data":{"text":"고쳐 줘","mode":"ultra"}}""", ClientMessages.text(MAIN_CONV, "고쳐 줘", mode = SendMode.Ultra))
        assertFalse(parseEnvelope(ClientMessages.text(MAIN_CONV, "고쳐 줘"))!!.obj.containsKey("mode"))
        // photos, references and documents go as for a plain send; the mode is one more key
        val plain = parseEnvelope(ClientMessages.text(MAIN_CONV, " a\n", listOf("p.jpg"), listOf(7L), listOf("d1"), "s1"))!!.obj
        val sent = parseEnvelope(ClientMessages.text(MAIN_CONV, " a\n", listOf("p.jpg"), listOf(7L), listOf("d1"), "s1", SendMode.Swarm))!!.obj
        assertEquals(plain + ("mode" to JsonPrimitive("swarm")), sent.toMap())
        assertEquals(JsonPrimitive(" a\n"), sent["text"])
    }

    @Test
    fun aSentMessageCarriesItsModeInItsOwnFieldAndItsTextStaysAsTyped() {
        fun user(seq: Int, data: String) = parseEnvelope("""{"seq":$seq,"type":"message.user","conv":"main","ts":"t","data":$data}""")!!
        val first = user(3, """{"text":"로그인 화면을 고쳐 줘","mode":"ultra"}""")
        val history = ChatState().withHistory(listOf(
            first, user(4, """{"text":"나눠서 해 줘","mode":"swarm"}"""), user(5, """{"text":"/skill:ultrawork 직접 친 명령"}"""),
            user(6, """{"text":"그냥 글"}"""), user(7, """{"text":"모르는 방식","mode":"hyper"}"""), user(8, """{"text":"글자가 아닌 값","mode":1}"""),
        ))
        // a live frame and the same frame from history give the same row
        assertEquals(ChatState().apply(first).items, history.items.take(1))
        val rows = history.items.map { it as ChatItem.User }
        assertEquals(listOf(SendMode.Ultra, SendMode.Swarm, null, null, null, null), rows.map { it.mode })
        // the text is never changed: a skill command the user typed stays as typed and has no mode
        assertEquals(listOf("로그인 화면을 고쳐 줘", "나눠서 해 줘", "/skill:ultrawork 직접 친 명령", "그냥 글", "모르는 방식", "글자가 아닌 값"), rows.map { it.text })
    }

    @Test
    fun aModeIsOfferedOnlyForWordsWhileNothingElseOwnsTheComposer() {
        assertEquals(both, offered())
        for (draft in listOf("", "   ", "\n", "/", "/todo", "  /skill:ultrawork go")) assertEquals(emptyList(), offered(draft = draft), draft)
        assertEquals(emptyList(), offered(menuOpen = true))
        assertEquals(emptyList(), offered(sessionChanging = true))
        assertEquals(emptyList(), offered(commands = null))
        // a gateway that did not answer sendModes would drop the mode and send a plain message
        assertEquals(emptyList(), offered(supported = false))
    }

    @Test
    fun eachModeNeedsItsOwnSkillAmongTheConversationsCommands() {
        assertEquals(listOf(SendMode.Ultra), offered(commands = listOf(ultra, todo)))
        assertEquals(listOf(SendMode.Swarm), offered(commands = listOf(swarm)))
        assertEquals(both, offered(commands = listOf(swarm, ultra, ultra)))
        assertEquals(emptyList(), offered(commands = emptyList()))
        assertEquals(emptyList(), offered(commands = listOf(todo, SlashCommand("skill:frontend", "", "skill"))))
        // a command that only carries the name is not the skill
        assertEquals(emptyList(), offered(commands = listOf(SlashCommand("skill:ultrawork", "", "extension"))))
    }

    @Test
    fun onlyAChatSocketDeclaresSendModesAndOnlyTheNumberOneAnswersIt() {
        val declared = GatewayJson.parseToJsonElement(ClientMessages.hello("test")).jsonObject["data"]!!.jsonObject["capabilities"]!!.jsonObject
        assertEquals("1", declared["sendModes"].toString())
        assertFalse(ClientMessages.hello("test", notifyOnly = true).contains("sendModes"))
        fun answer(value: String) = sendModesSupported(GatewayJson.parseToJsonElement("""{"capabilities":{"sendModes":$value}}"""))
        assertTrue(answer("1"))
        for (value in listOf("0", "2", "\"1\"", "true", "1.0", "null")) assertFalse(answer(value), value)
        // an older gateway reads no mode
        for (data in listOf("{}", "[]", """{"capabilities":{"hostFileAttachments":1}}""")) {
            assertFalse(sendModesSupported(GatewayJson.parseToJsonElement(data)), data)
        }
        assertFalse(sendModesSupported(null))
    }

    @Test
    fun aSessionChangeRunsFromItsStartFrameToItsEndFrameAndASnapshotListsThemAll() {
        fun frame(type: String, conv: String, data: String) = parseEnvelope("""{"type":"$type","conv":"$conv","data":$data}""")!!
        val started = sessionChangesAfter(emptySet(), frame("session.transition", "main", """{"active":true,"label":"Switching session"}"""))
        assertEquals(setOf("main"), started)
        assertEquals(setOf("main", "a1"), sessionChangesAfter(started, frame("session.transition", "a1", """{"active":true}""")))
        assertEquals(emptySet(), sessionChangesAfter(started, frame("session.transition", "main", """{"active":false,"label":null}""")))
        // a frame that says neither, and any other frame, changes nothing
        assertEquals(started, sessionChangesAfter(started, frame("session.transition", "main", """{"active":"false"}""")))
        assertEquals(started, sessionChangesAfter(started, frame("message.user", "main", """{"text":"x"}""")))
        assertEquals(setOf("a1", "a2"), sessionChangesAfter(started, frame("state.snapshot", "*", """{"sessionTransitions":["a1",7,"a2"]}""")))
        assertEquals(emptySet(), sessionChangesAfter(started, frame("state.snapshot", "*", """{"omo":"ready"}""")))
    }

    @Test
    fun everyModeHasTheStringKeysTheScreensBuildFromItsCode() {
        for (mode in SendMode.entries) for (suffix in listOf("", ".tag", ".help")) {
            val key = "screens.sendMode.${mode.code}$suffix"
            assertTrue(key in ScreensStrings, key)
        }
    }
}
