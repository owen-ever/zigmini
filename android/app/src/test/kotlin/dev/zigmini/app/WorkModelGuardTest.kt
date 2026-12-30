package dev.zigmini.app

import dev.zigmini.core.GatewayJson
import dev.zigmini.core.ChildWorkModel
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkModel
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import dev.zigmini.core.workStatusOf
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

private const val AT = "2026-10-01T01:00:00Z"
private const val MODEL = """"provider":"fixture-provider","id":"fixture-model","thinkingLevel":"high","at":"$AT""""
private val expected = WorkModel("fixture-provider", "fixture-model", "high", AT)
private const val CURRENT = """"provider":"fallback-provider","id":"fallback-model","thinkingLevel":null,"at":"2026-10-01T02:00:00Z""""
private const val CHILD = """{"provider":"child-provider","id":"child-model","count":2}"""

internal fun guardAssignedModel(parse: (JsonElement) -> WorkStatus?) {
    val status = parse(GatewayJson.parseToJsonElement("""
        {"rev":1,"items":[
          {"kind":"work","id":"w","conv":"main","title":"Work","state":"running","updatedAt":"$AT","model":{$MODEL}},
          {"kind":"work","id":"w2","conv":"main","title":"Work","state":"running","updatedAt":"$AT","model":{${MODEL.replace("\"high\"", "null")}}},
          {"kind":"session","id":"main","conv":"main","title":"Main","state":"running","updatedAt":"$AT","model":{$MODEL},"currentModel":{$CURRENT},"childModels":[$CHILD]}
        ]}
    """.trimIndent()))!!
    assertEquals(expected, status.items.first().model)
    assertEquals(expected.copy(thinkingLevel = null), status.items[1].model)
    assertNull(status.items.last().model)
    assertNull(status.items.last().currentModel)
    assertEquals(emptyList<ChildWorkModel>(), status.items.last().childModels)
}

private fun workWith(parse: (JsonElement) -> WorkStatus?, extras: String): WorkStatusItem =
    parse(GatewayJson.parseToJsonElement("""
        {"rev":1,"items":[{"kind":"work","id":"w","conv":"main","title":"Work","state":"running","updatedAt":"$AT","model":{$MODEL},$extras}]}
    """.trimIndent()))!!.items.single()

internal fun guardWorkCurrentModel(parse: (JsonElement) -> WorkStatus?) {
    assertEquals(
        WorkModel("fallback-provider", "fallback-model", null, "2026-10-01T02:00:00Z"),
        workWith(parse, """"currentModel":{$CURRENT}""").currentModel,
    )
    for (bad in listOf("false", "{}", "{${CURRENT.replace("fallback-provider", " ")}}",
        "{${CURRENT.replace("2026-10-01T02:00:00Z", "invalid")}}", "{${MODEL.replace("01:00:00", "02:00:00")}}")) {
        assertNull(bad, workWith(parse, """"currentModel":$bad""").currentModel)
    }
}

internal fun guardChildModels(parse: (JsonElement) -> WorkStatus?) {
    val invalid = listOf(
        "null", "{}", """{"id":"child-model","count":1}""", """{"provider":"child-provider","count":1}""",
        CHILD.replace("child-provider", " "), CHILD.replace("child-model", " "),
        """{"provider":"child-provider","id":"child-model"}""",
    ) + listOf("-1", "0", "1.5", "\"2\"", "true", "null").map { CHILD.replace(":2", ":$it") }
    val entries = listOf(CHILD) + invalid + """{"provider":"other-provider","id":"other","count":1}"""
    assertEquals(
        listOf(ChildWorkModel("child-provider", "child-model", 2), ChildWorkModel("other-provider", "other", 1)),
        workWith(parse, """"childModels":[${entries.joinToString(",")}]""").childModels,
    )
    assertEquals(emptyList<ChildWorkModel>(), workWith(parse, """"childModels":{}""").childModels)
}

/** Bug 765: only the boolean true on an unresponsive work says that it stopped. */
internal fun guardStopped(parse: (JsonElement) -> WorkStatus?) {
    fun stopped(state: String, extra: String) = parse(GatewayJson.parseToJsonElement("""
        {"rev":1,"items":[{"kind":"work","id":"w","conv":"main","title":"Work","state":"$state","updatedAt":"$AT"$extra}]}
    """.trimIndent()))!!.items.single().stopped
    assertEquals(true, stopped("unresponsive", ""","stopped":true"""))
    assertEquals(false, stopped("unresponsive", ""))
    assertEquals(false, stopped("waiting", ""","stopped":true"""))
}

internal fun guardStoppedWords(label: (WorkStatusItem, UiLanguage) -> String) {
    val silent = WorkStatusItem(WorkItemKind.Work, "w", "main", "Work", WorkItemState.Unresponsive, AT)
    val words = listOf(silent.copy(stopped = true), silent).map { item -> listOf(UiLanguage.EN, UiLanguage.KO).map { label(item, it) } }
    assertEquals(listOf(listOf("Stopped", "멈춤"), listOf("Not responding", "응답 없음")), words)
    // Bug 931: a wait for the work that took over the rest has its own word.
    val handed = silent.copy(state = WorkItemState.Waiting, waitingFor = "work")
    assertEquals(listOf("Waiting on work", "다른 작업 대기"), listOf(UiLanguage.EN, UiLanguage.KO).map { label(handed, it) })
}

class WorkModelGuardTest {
    @Test fun stoppedNeedsTrueOnAnUnresponsiveWork() = guardStopped(::workStatusOf)
    @Test fun modelFieldsBelongOnlyToWorkItems() = guardAssignedModel(::workStatusOf)
    @Test fun currentModelRequiresAValidDifferentModel() = guardWorkCurrentModel(::workStatusOf)
    @Test fun childModelsDropMalformedEntriesAndKeepValidOrder() = guardChildModels(::workStatusOf)
}
