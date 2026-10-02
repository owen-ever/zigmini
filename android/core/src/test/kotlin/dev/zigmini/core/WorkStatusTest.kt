package dev.zigmini.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant

class WorkStatusTest {
    private fun env(type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"x","ts":"2026-10-03T00:00:00.000Z","conv":"*","type":"$type","data":$data}""")!!

    private val running = """{"kind":"work","id":"w1","conv":"main","title":"로그인 화면 리팩터링","state":"running","updatedAt":"2026-10-03T00:00:00.000Z"}"""
    private val idleMain = """{"kind":"session","id":"main","conv":"main","title":"main","state":"idle","updatedAt":"2026-10-03T00:00:00.000Z"}"""

    @Test
    fun snapshotAndFrameCarryTheOrderedList() {
        val snapshot = env("state.snapshot", """{"conversations":[],"workStatus":{"rev":4,"items":[$running,$idleMain]}}""").snapshotWorkStatus()
        assertEquals(4L, snapshot?.rev)
        assertEquals(listOf("w1", "main"), snapshot?.items?.map { it.id })
        assertEquals(WorkStatusItem(WorkItemKind.Work, "w1", "main", "로그인 화면 리팩터링", WorkItemState.Running, "2026-10-03T00:00:00.000Z"), snapshot?.items?.first())
        assertEquals(WorkItemKind.Session, snapshot?.items?.last()?.kind)
        val frame = env("work.status", """{"rev":5,"items":[${running.replace("\"running\"", "\"waiting_input\"")}]}""").workStatusUpdate()
        assertEquals(WorkItemState.WaitingInput, frame?.items?.single()?.state)
        assertNull(env("activity.updated", """{"rev":5,"items":[]}""").workStatusUpdate())
        assertNull(env("work.status", """{"rev":5,"items":[]}""").snapshotWorkStatus())
    }

    @Test
    fun anOlderGatewayOrMalformedListIsRejectedAndBadEntriesAreDropped() {
        assertNull(env("state.snapshot", """{"conversations":[]}""").snapshotWorkStatus())
        assertNull(workStatusOf(null))
        assertNull(env("work.status", """{"rev":"5","items":[]}""").workStatusUpdate())
        assertNull(env("work.status", """{"rev":-1,"items":[]}""").workStatusUpdate())
        assertNull(env("work.status", """{"rev":1,"items":{}}""").workStatusUpdate())
        val mixed = env(
            "work.status",
            """{"rev":2,"extra":true,"items":[
                $running,
                {"kind":"session","id":"main","conv":"main","title":"main","state":"waiting","updatedAt":"x"},
                {"kind":"work","id":"w2","conv":"main","title":"t","state":"idle","updatedAt":"x"},
                {"kind":"thread","id":"w3","conv":"main","title":"t","state":"running","updatedAt":"x"},
                {"kind":"work","id":"w4","conv":"main","title":7,"state":"running","updatedAt":"x"},
                null
            ]}""",
        ).workStatusUpdate()
        assertEquals(listOf("w1"), mixed?.items?.map { it.id })
    }

    @Test
    fun timesReadAsRelativeKorean() {
        val now = Instant.parse("2026-10-03T12:00:00Z").toEpochMilli()
        assertEquals("방금", relativeTime("2026-10-03T11:59:30Z", now))
        assertEquals("방금", relativeTime("2026-10-03T12:00:30Z", now))
        assertEquals("59분 전", relativeTime("2026-10-03T11:01:00Z", now))
        assertEquals("2시간 전", relativeTime("2026-10-03T09:59:00Z", now))
        assertEquals("3일 전", relativeTime("2026-09-30T12:00:00Z", now))
        assertEquals("", relativeTime("not a time", now))
    }
}
