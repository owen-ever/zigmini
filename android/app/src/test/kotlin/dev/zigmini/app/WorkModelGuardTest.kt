package dev.zigmini.app

import dev.zigmini.core.GatewayJson
import dev.zigmini.core.WorkModel
import dev.zigmini.core.WorkModelEntry
import dev.zigmini.core.WorkModelReason
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.workStatusOf
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

private const val AT = "2026-10-01T01:00:00Z"
private const val MODEL = """"provider":"fixture-provider","id":"fixture-model","thinkingLevel":"high","at":"$AT""""
private val expected = WorkModel("fixture-provider", "fixture-model", "high", AT)

internal fun guardCurrentModel(parse: (JsonElement) -> WorkStatus?) {
    val status = parse(GatewayJson.parseToJsonElement("""
        {"rev":1,"items":[
          {"kind":"work","id":"w","conv":"main","title":"Work","state":"running","updatedAt":"$AT","model":{$MODEL}},
          {"kind":"work","id":"w2","conv":"main","title":"Work","state":"running","updatedAt":"$AT","model":{${MODEL.replace("\"high\"", "null")}}},
          {"kind":"session","id":"main","conv":"main","title":"Main","state":"running","updatedAt":"$AT","model":{$MODEL}}
        ]}
    """.trimIndent()))!!
    assertEquals(expected, status.items.first().model)
    assertEquals(expected.copy(thinkingLevel = null), status.items[1].model)
    assertNull(status.items.last().model)
}

internal fun guardHistoryReasons(parse: (JsonElement, String) -> List<WorkModelEntry>?) {
    val reasons = listOf("start", "fallback", "fallback_revert", "changed", "future")
    val rows = reasons.joinToString(",") { """{$MODEL,"reason":"$it"}""" }
    val response = GatewayJson.parseToJsonElement("""{"id":"w","models":[$rows]}""")
    assertEquals(
        listOf(WorkModelReason.Start, WorkModelReason.Fallback, WorkModelReason.FallbackRevert, WorkModelReason.Changed, null)
            .map { WorkModelEntry(expected, it) },
        parse(response, "w"),
    )
}

internal fun guardHistoryResponse(parse: (JsonElement, String) -> List<WorkModelEntry>?) {
    val response = GatewayJson.parseToJsonElement("""{"id":"w","models":[false,{$MODEL}]}""")
    assertEquals(listOf(WorkModelEntry(expected, null)), parse(response, "w"))
    assertNull(parse(response, "other"))
}

class WorkModelGuardTest {
    @Test fun currentModelBelongsOnlyToTheWork() = guardCurrentModel(::workStatusOf)
}
