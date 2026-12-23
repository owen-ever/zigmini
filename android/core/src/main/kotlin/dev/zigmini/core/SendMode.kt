package dev.zigmini.core

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

/**
 * Ultra send and Swarm send (improvement 696, work 013ff0d3): two more ways to send a chat message. The mode travels
 * beside the unchanged text (`input.text` `mode`, [ClientMessages.text]). The gateway stores it on the message and tells
 * main to start a new work with the text, and that work runs with the mode's [skill] of the engine. A skill command typed
 * into the chat is something else: main runs it itself, and it has no mode here. A message's tag is read from the stored
 * field only ([sendModeOf]), never from its text. The web's web/sendmode.js follows the same rules.
 *
 * [code] is the mode's value on the wire and in a stored message; the screens build their string keys and test tags from it.
 */
enum class SendMode(val code: String, val skill: String) {
    Ultra("ultra", "skill:ultrawork"),
    Swarm("swarm", "skill:mass-ulw"),
}

/** The mode of a stored user message (`message.user` `mode`), or null: a plain message, or a mode this app does not know. */
fun sendModeOf(value: String?): SendMode? {
    var known: SendMode? = null
    for (mode in SendMode.entries) if (mode.code == value) known = mode
    return known
}

/** Whether a draft can take a mode: it holds words and is not a command itself. */
fun takesMode(draft: String): Boolean {
    val words = draft.trim()
    return words.isNotEmpty() && words[0] != '/'
}

/**
 * The modes a draft is offered now. All of these hold: the gateway answered `sendModes` ([supported],
 * [sendModesSupported]); the draft takes a mode ([takesMode]); neither the slash menu nor the @ file menu is open
 * ([menuOpen]); no session change runs ([sessionChanging]); the conversation's commands (`GET /api/commands`, null while
 * unknown) list the mode's skill, each mode on its own. The contract's last rule, that the conversation is no registered
 * agent's, always holds here: the app shows the main conversation only.
 */
fun offeredModes(draft: String, commands: List<SlashCommand>?, menuOpen: Boolean, sessionChanging: Boolean, supported: Boolean): List<SendMode> {
    if (!supported || !takesMode(draft) || menuOpen || sessionChanging || commands == null) return emptyList()
    val offered = ArrayList<SendMode>()
    for (mode in SendMode.entries) {
        for (command in commands) {
            if (command.source == "skill" && command.name == mode.skill) {
                offered.add(mode)
                break
            }
        }
    }
    return offered
}

/**
 * The gateway's answer to the `sendModes: 1` this app declares in `hello` ([ClientMessages.hello]), read from a
 * `state.snapshot`: the gateway reads `mode` on `input.text`. An older gateway would drop the field silently and send the
 * text as a plain message, so without the answer no mode is offered. Only the number 1 is the answer, as for
 * [hostDocumentsSupported].
 */
fun sendModesSupported(data: JsonElement?): Boolean {
    val capabilities = (data as? JsonObject)?.get("capabilities") as? JsonObject ?: return false
    val version = capabilities["sendModes"] as? JsonPrimitive ?: return false
    return !version.isString && version.toString() == "1"
}

/**
 * The conversations whose session change runs, after [e]: a `state.snapshot` lists them all (`sessionTransitions`; an
 * older gateway lists none) and a live `session.transition` starts or ends the change of its own conversation
 * (`active`). Any other frame, and a transition that says neither, changes nothing.
 */
fun sessionChangesAfter(changes: Set<String>, e: Envelope): Set<String> {
    if (e.type == "state.snapshot") {
        val listed = e.obj["sessionTransitions"] as? JsonArray ?: return emptySet()
        val changing = LinkedHashSet<String>()
        for (conv in listed) if (conv is JsonPrimitive && conv.isString) changing.add(conv.content)
        return changing
    }
    if (e.type != "session.transition") return changes
    val flag = e.obj["active"] as? JsonPrimitive ?: return changes
    if (flag.isString) return changes
    val active = flag.booleanOrNull ?: return changes
    return if (active) changes + e.conv else changes - e.conv
}
