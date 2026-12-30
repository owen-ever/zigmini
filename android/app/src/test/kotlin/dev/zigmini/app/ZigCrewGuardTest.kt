package dev.zigmini.app

import dev.zigmini.app.ui.ZigState
import dev.zigmini.app.ui.catchesBolt
import dev.zigmini.app.ui.hubState
import dev.zigmini.app.ui.miniState
import dev.zigmini.app.ui.newCards
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.lang.reflect.Method

/** Who shows which state (ui/ZigCrew.kt): the shipped rules, or code mutants of them. */
internal class CrewRules(
    val mini: (WorkStatusItem, Boolean) -> ZigState?,
    val hub: (List<WorkStatusItem>, WorkStatusItem?, Boolean) -> ZigState?,
    val bolt: (ZigState, Boolean, Boolean, Boolean) -> Boolean,
)

internal val shippedCrewRules = CrewRules(::miniState, ::hubState, ::catchesBolt)

/** The table the web test reads too (test/fixtures/zig-states.json leads here). It lives under android/ because the Android build mounts only that folder. */
private val table: JsonObject by lazy { Json.parseToJsonElement(File("../core/src/test/resources/zig-states.json").readText()).jsonObject }

private fun JsonElement.text(key: String): String? = jsonObject[key]?.jsonPrimitive?.contentOrNull
private fun JsonElement.flag(key: String): Boolean = jsonObject[key]?.jsonPrimitive?.boolean ?: false
private fun JsonElement.pose(): ZigState = ZigState.entries.single { it.name.equals(text("pose"), ignoreCase = true) }

private fun itemOf(state: String, kind: WorkItemKind = WorkItemKind.Work, waitingFor: String? = null, stopped: Boolean = false) = WorkStatusItem(
    kind, "id", "main", "title", WorkItemState.entries.single { it.name.equals(state.replace("_", ""), ignoreCase = true) }, "2026-12-30T00:00:00Z",
    waitingFor = waitingFor, stopped = stopped,
)

private fun JsonElement.card() = itemOf(text("state")!!, waitingFor = text("waitingFor"), stopped = flag("stopped"))

/** Mutation guard 1: the pose of the mini for every state a card can say, with a connection and without one. */
internal fun guardMiniTable(rules: CrewRules) {
    for (row in table.getValue("mini").jsonArray) assertEquals("$row", row.pose(), rules.mini(row.card(), row.flag("lost")))
}

/** Mutation guard 2: the pose of Zig for every line of the order, and for the boards where two lines hold. */
internal fun guardHubTable(rules: CrewRules) {
    for (row in table.getValue("hub").jsonArray) {
        val main = row.text("publisher")?.let { itemOf(it, WorkItemKind.Session) }
        assertEquals(row.text("name"), row.pose(), rules.hub(row.jsonObject.getValue("slots").jsonArray.map { it.card() }, main, row.flag("lost")))
    }
}

/** Mutation guard 3: a bolt is for a new card that has something to do, with a connection and while things move. */
internal fun guardBoltRule(rules: CrewRules) {
    for (state in ZigState.entries) for (fresh in listOf(true, false)) for (lost in listOf(true, false)) for (still in listOf(true, false)) {
        val catches = (state == ZigState.Work || state == ZigState.Hand) && fresh && !lost && !still
        assertEquals("$state fresh=$fresh lost=$lost still=$still", catches, rules.bolt(state, fresh, lost, still))
    }
}

/** Which cards of a board are new: (the board before or null, the board) -> their keys. */
internal typealias NewCardsRule = (WorkStatus?, WorkStatus) -> Set<*>?

/** Mutation guard 4: a card is new when the board before did not know its work, with or without a slot; the first board has no new one. */
internal fun guardNewCards(rule: NewCardsRule) {
    fun board(cards: List<String>, queued: List<String> = emptyList()): WorkStatus {
        val works = (cards + queued).map { itemOf("running").copy(id = it) }
        return WorkStatus(1, works, List(6) { works.take(cards.size).getOrNull(it) })
    }
    assertEquals(emptySet<String>(), rule(null, board(listOf("a", "b"))))
    assertEquals(setOf("Work:b", "Work:c"), rule(board(listOf("a")), board(listOf("a", "b", "c"), queued = listOf("d"))))
    assertEquals("a work that waited for a slot", emptySet<String>(), rule(board(listOf("a"), queued = listOf("q")), board(listOf("a", "q"))))
    assertEquals("a card whose work the list left out", emptySet<String>(), rule(board(listOf("a")).copy(items = emptyList()), board(listOf("a"))))
}

internal object NewCardsMutator : CodeMutator("dev.zigmini.app.ui.WorkStatusKt", { it == "newCards" }, mapOf(
    Regex("newCards@BIPUSH#\\d+:10to(9|11)") to "the 10 is the first size of the list that map() fills; the list grows as it needs",
))

internal fun newCardsOf(bytes: ByteArray): NewCardsRule {
    val method = NewCardsMutator.load(bytes).declaredMethods.single { it.name == "newCards" }
    return { before, next -> method.invoke(null, before, next) as Set<*>? }
}

internal fun crewGuards(rules: CrewRules) {
    guardMiniTable(rules)
    guardHubTable(rules)
    guardBoltRule(rules)
}

internal object CrewRuleMutator : CodeMutator("dev.zigmini.app.ui.ZigCrewKt", { it in setOf("miniState", "hubState", "catchesBolt", "have", "waitForChildren") }, mapOf(
    Regex("(have|waitForChildren)@(IFEQ|IFNE)#0:negate") to
        "the first branch of any() only asks whether the list is a Collection, to answer an empty one early; the loop gives the same answer",
))

internal fun crewRulesOf(bytes: ByteArray): CrewRules {
    val type = CrewRuleMutator.load(bytes)
    fun method(name: String): Method = type.declaredMethods.single { it.name == name }
    val (mini, hub, bolt) = listOf("miniState", "hubState", "catchesBolt").map(::method)
    return CrewRules(
        { item, lost -> invoke(mini, item, lost) as ZigState? },
        { works, main, lost -> hub.invoke(null, works, main, lost) as ZigState? },
        { state, fresh, lost, still -> invoke(bolt, state, fresh, lost, still) as Boolean },
    )
}

class ZigCrewGuardTest {
    @Test fun aMiniShowsTheStateOfItsCard() = guardMiniTable(shippedCrewRules)

    @Test fun zigShowsTheFirstLineThatHolds() = guardHubTable(shippedCrewRules)

    @Test fun onlyANewCardWithSomethingToDoCatchesABolt() = guardBoltRule(shippedCrewRules)

    @Test fun aCardIsNewOnlyWhenItsWorkWasNotKnown() = guardNewCards(::newCards)

    @Test
    fun theMutantLoaderReproducesTheShippedRules() {
        crewGuards(crewRulesOf(CrewRuleMutator.original))
        guardNewCards(newCardsOf(NewCardsMutator.original))
        assertTrue(CrewRuleMutator.all().isNotEmpty())
    }
}
