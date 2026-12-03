package dev.zigmini.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import java.time.Instant

class WorkStatusTest {
    @Test
    fun aRecordedModelIsReadOnWorkItemsAndSlotsButNeverOnSessions() {
        val at = "2026-10-01T00:00:00Z"
        val model = """{"provider":"test-provider","id":"test-model","thinkingLevel":"high","at":"$at"}"""
        val work = modelItem("work", model)
        val status = workStatusOf(GatewayJson.parseToJsonElement(
            """{"rev":1,"items":[$work,${modelItem("session", model)}],"slots":[$work]}""",
        ))!!
        val expected = WorkModel("test-provider", "test-model", "high", at)
        assertEquals(listOf(expected, null), status.items.map { it.model })
        assertEquals(expected, status.slots.first()?.model)
    }

    @Test
    fun aMissingOrMalformedModelNeverDropsTheWork() {
        val valid = """{"provider":"test-provider","id":"test-model","thinkingLevel":null,"at":"2026-10-01T00:00:00Z"}"""
        val malformed = listOf(
            null, "false", "null",
            valid.replace("\"test-provider\"", "123"),
            valid.replace("\"test-model\"", "\"\""),
            valid.replace("\"thinkingLevel\":null,", ""),
            valid.replace("\"thinkingLevel\":null", "\"thinkingLevel\":{}"),
            valid.replace("2026-10-01T00:00:00Z", "not a time"),
        )
        for (model in malformed) {
            val status = workStatusOf(GatewayJson.parseToJsonElement("""{"rev":1,"items":[${modelItem("work", model)}]}"""))!!
            assertEquals("work", status.items.single().id, model)
            assertNull(status.items.single().model, model)
        }
        val status = workStatusOf(GatewayJson.parseToJsonElement("""{"rev":1,"items":[${modelItem("work", valid)}]}"""))!!
        assertEquals(WorkModel("test-provider", "test-model", null, "2026-10-01T00:00:00Z"), status.items.single().model)
    }

    private fun modelItem(kind: String, model: String?): String =
        """{"kind":"$kind","id":"$kind","conv":"main","title":"Test","state":"running","updatedAt":"2026-10-01T00:00:00Z"${model?.let { ""","model":$it""" }.orEmpty()}}"""

    private fun env(type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"x","ts":"2026-10-03T00:00:00.000Z","conv":"*","type":"$type","data":$data}""")!!

    private val running = """{"kind":"work","id":"w1","conv":"main","title":"로그인 화면 리팩터링","state":"running","updatedAt":"2026-10-03T00:00:00.000Z"}"""
    private val idleMain = """{"kind":"session","id":"main","conv":"main","title":"main","state":"idle","updatedAt":"2026-10-03T00:00:00.000Z"}"""

    private fun withHeavy(item: String, heavy: String) = item.dropLast(1) + ""","heavy":$heavy}"""

    @Test
    fun heavyUsesAreReadOnMainAndExplicitWorkSlots() {
        val at = "2026-10-01T00:00:00Z"
        val work = withHeavy(running, """{"holding":[{"kind":"test","slots":["test-1","total-2"],"command":"bun test","startedAt":"$at"}],"waiting":[]}""")
        val main = withHeavy(idleMain, """{"holding":[],"waiting":[{"kind":"android","command":null,"startedAt":"$at","slots":["not-held"]}]}""")
        val status = env("work.status", """{"rev":1,"items":[$main,$work],"slots":[null,$work]}""").workStatusUpdate()!!
        val expected = HeavyWorkStatus(listOf(HeavyUse("test", "bun test", at, listOf("test-1", "total-2"))), emptyList())
        assertEquals(HeavyWorkStatus(emptyList(), listOf(HeavyUse("android", null, at))), status.items.first().heavy)
        assertEquals(expected, status.items.last().heavy)
        assertEquals(expected, status.slots[1]?.heavy)
    }

    @Test
    fun malformedHeavyFieldsDoNotDropValidUsesOrCards() {
        val work = withHeavy(running, """{"holding":[false,{"kind":2},{"kind":" "},{"kind":"mutation","command":[],"startedAt":"invalid","slots":["total-1",null,5,""]}],"waiting":{}}""")
        val status = env("state.snapshot", """{"workStatus":{"rev":1,"items":[$work]}}""").snapshotWorkStatus()!!
        assertEquals(
            HeavyWorkStatus(listOf(HeavyUse("mutation", null, null, listOf("total-1"))), emptyList()),
            status.slots.first()?.heavy,
        )
    }

    @Test
    fun noHeavyDataLeavesCardsUnmarked() {
        val works = listOf(running) + listOf("null", "[]", """{"holding":[],"waiting":[{}]}""").map { withHeavy(running, it) }
        val status = env("work.status", """{"rev":1,"items":[${works.joinToString(",")}]}""").workStatusUpdate()!!
        assertEquals(List(works.size) { null }, status.items.map { it.heavy })
    }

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
    fun slotsKeepPositionsPadTrimAndRejectNonWorks() {
        val status = env("work.status", """{"rev":7,"items":[$running],"slots":[null,$running,$idleMain,{},${running.replace("\"running\"", "\"idle\"")},$running,$running],"queued":3}""").workStatusUpdate()!!
        assertEquals(WORK_SLOTS, status.slots.size)
        assertEquals(listOf(null, "w1", null, null, null, "w1"), status.slots.map { it?.id })
        assertEquals(3, status.queued)
        val padded = env("work.status", """{"rev":8,"items":[],"slots":[$running]}""").workStatusUpdate()!!
        assertEquals(listOf("w1", null, null, null, null, null), padded.slots.map { it?.id })
        for (queued in listOf("-1", "\"3\"", "1.5", "2147483648", "null", "true")) {
            assertEquals(0, env("work.status", """{"rev":8,"items":[],"slots":[],"queued":$queued}""").workStatusUpdate()!!.queued)
        }
        assertEquals(List<WorkStatusItem?>(6) { null }, env("work.status", """{"rev":8,"items":[$running],"slots":{}}""").workStatusUpdate()!!.slots)
    }

    @Test
    fun missingSlotsUseFirstSixWorksInLegacyItemOrder() {
        val works = (1..8).map { running.replace("w1", "w$it") }
        val status = env("work.status", """{"rev":1,"items":[$idleMain,${works.joinToString(",")}]}""").workStatusUpdate()!!
        assertEquals((1..6).map { "w$it" }, status.slots.map { it?.id })
        assertEquals(0, status.queued)
        assertEquals(listOf("w1", null, null, null, null, null), env("work.status", """{"rev":1,"items":[$idleMain,$running]}""").workStatusUpdate()!!.slots.map { it?.id })
    }

    @Test
    fun publishedReportSequenceIsOptionalAndNeverDropsAnItem() {
        for ((raw, expected) in listOf("12" to 12L, "9223372036854775807" to Long.MAX_VALUE, "-1" to 0L, "\"12\"" to 0L, "1.5" to 0L, "null" to 0L, "true" to 0L, "{}" to 0L)) {
            val work = running.dropLast(1) + ""","reported":$raw}"""
            val session = idleMain.dropLast(1) + ""","reported":12}"""
            val status = env("work.status", """{"rev":1,"items":[$work,$session],"slots":[$work]}""").workStatusUpdate()!!
            assertEquals(2, status.items.size)
            assertEquals(expected, status.items[0].reported)
            assertEquals(expected, status.slots[0]?.reported)
            assertEquals(0L, status.items[1].reported)
        }
        assertEquals(0L, env("work.status", """{"rev":1,"items":[$running]}""").workStatusUpdate()!!.items.single().reported)
    }

    @Test
    fun childrenWaitingReasonIsKeptOnlyForAWaitingWork() {
        for ((state, reason, expected) in listOf(
            Triple("waiting", "\"children\"", "children"),
            Triple("running", "\"children\"", null),
            Triple("waiting", "\"other\"", null),
            Triple("waiting", "7", null),
            Triple("waiting", "null", null),
            Triple("waiting", "{}", null),
        )) {
            val work = running.replace("\"running\"", "\"$state\"").dropLast(1) + ""","waitingFor":$reason}"""
            val status = env("work.status", """{"rev":1,"items":[$work],"slots":[$work]}""").workStatusUpdate()!!
            assertEquals(1, status.items.size)
            assertEquals(expected, status.items.single().waitingFor)
            assertEquals(expected, status.slots.first()?.waitingFor)
        }
        assertNull(env("work.status", """{"rev":1,"items":[${running.replace("\"running\"", "\"waiting\"")}]}""").workStatusUpdate()!!.items.single().waitingFor)
    }

    @Test
    fun watcherStatesAndNotesReachItemsAndSlotsInSnapshotsAndUpdates() {
        for ((raw, expected) in listOf("unresponsive" to WorkItemState.Unresponsive, "broken" to WorkItemState.Broken)) {
            val note = "상태 보고 요청에 응답이 없습니다"
            val work = running.replace("\"running\"", "\"$raw\"").dropLast(1) + ""","note":"$note"}"""
            val data = """{"rev":1,"items":[$work],"slots":[null,$work]}"""
            val statuses = listOf(
                env("state.snapshot", """{"workStatus":$data}""").snapshotWorkStatus()!!,
                env("work.status", data).workStatusUpdate()!!,
            )
            for (status in statuses) {
                assertEquals(expected, status.items.single().state)
                assertEquals(note, status.items.single().note)
                assertEquals(status.items.single(), status.slots[1])
                assertNull(status.slots[0])
            }
            val session = idleMain.replace("\"idle\"", "\"$raw\"")
            assertEquals(emptyList(), env("work.status", """{"rev":1,"items":[$session]}""").workStatusUpdate()!!.items)
        }
    }

    @Test
    fun notesAcceptOnlyStringsOnWorksAndUnknownStateHandlingIsUnchanged() {
        for ((raw, expected) in listOf("\"10분 넘게 활동이 없습니다\"" to "10분 넘게 활동이 없습니다", "\"\"" to "", "7" to null, "true" to null, "null" to null, "{}" to null, "[]" to null)) {
            val work = running.dropLast(1) + ""","note":$raw}"""
            val session = idleMain.dropLast(1) + ""","note":$raw}"""
            val status = env("work.status", """{"rev":1,"items":[$work,$session],"slots":[$work]}""").workStatusUpdate()!!
            assertEquals(expected, status.items.first().note)
            assertEquals(expected, status.slots.first()?.note)
            assertNull(status.items.last().note)
        }
        assertNull(env("work.status", """{"rev":1,"items":[$running]}""").workStatusUpdate()!!.items.single().note)
        val unknown = running.replace("\"running\"", "\"unknown\"")
        val future = running.replace("\"running\"", "\"future_state\"")
        val status = env("work.status", """{"rev":1,"items":[$unknown,$future],"slots":[$unknown,$future]}""").workStatusUpdate()!!
        assertEquals(listOf(WorkItemState.Unknown), status.items.map { it.state })
        assertEquals(WorkItemState.Unknown, status.slots[0]?.state)
        assertNull(status.slots[1])
    }

    @Test
    fun timesReadAsRelativeKorean() {
        val now = Instant.parse("2026-10-03T12:00:00Z").toEpochMilli()
        assertEquals("방금", relativeTime("2026-10-03T11:59:30Z", now, UiLanguage.KO))
        assertEquals("just now", relativeTime("2026-10-03T11:59:30Z", now))
        assertEquals("방금", relativeTime("2026-10-03T12:00:30Z", now, UiLanguage.KO))
        assertEquals("59분 전", relativeTime("2026-10-03T11:01:00Z", now, UiLanguage.KO))
        assertEquals("59 min ago", relativeTime("2026-10-03T11:01:00Z", now))
        assertEquals("2시간 전", relativeTime("2026-10-03T09:59:00Z", now, UiLanguage.KO))
        assertEquals("2 h ago", relativeTime("2026-10-03T09:59:00Z", now))
        assertEquals("3일 전", relativeTime("2026-09-30T12:00:00Z", now, UiLanguage.KO))
        assertEquals("3 d ago", relativeTime("2026-09-30T12:00:00Z", now))
        assertEquals("", relativeTime("not a time", now))
    }
}
