package dev.zigmini.core

import dev.zigmini.core.strings.AgentProfileStrings
import dev.zigmini.core.strings.ChatStrings
import dev.zigmini.core.strings.ForceSessionStrings
import dev.zigmini.core.strings.GatewayUpdateStrings
import dev.zigmini.core.strings.ManualStrings
import dev.zigmini.core.strings.NotifyRoutingStrings
import dev.zigmini.core.strings.TurnStatsStrings
import dev.zigmini.core.strings.UsageStrings
import dev.zigmini.core.strings.WorkDetailStrings
import dev.zigmini.core.strings.WorkStatusStrings
import kotlin.test.Test
import kotlin.test.assertEquals

class StringsCoverageTest {
    @Test fun everyCoreDictionaryHasEnglishAndKoreanForEveryKey() {
        val all = mapOf(
            "Chat" to ChatStrings, "TurnStats" to TurnStatsStrings, "WorkStatus" to WorkStatusStrings, "NotifyRouting" to NotifyRoutingStrings,
            "AgentProfile" to AgentProfileStrings, "GatewayUpdate" to GatewayUpdateStrings, "Manual" to ManualStrings,
            "ForceSession" to ForceSessionStrings, "Usage" to UsageStrings, "WorkDetail" to WorkDetailStrings,
        )
        for ((name, dict) in all) assertEquals(emptyList<String>(), I18n.blankKeys(dict), name)
    }

    @Test fun theCoreTextsFollowTheLanguageAndEnglishIsTheDefault() {
        assertEquals("Zig", agentDisplayName(null, UiLanguage.EN))
        assertEquals("지그", agentDisplayName(" ", UiLanguage.KO))
        assertEquals("Me", userDisplayName(null, UiLanguage.EN))
        assertEquals("나", userDisplayName(null, UiLanguage.KO))
        assertEquals("Zigmini stays connected", connectionTitle(null, UiLanguage.EN))
        assertEquals("지그미니 연결 유지 중", connectionTitle(" ", UiLanguage.KO))
        assertEquals("3 of 4 gateways connected", connectionSummary(listOf(GatewaySocket.State.OPEN, GatewaySocket.State.OPEN, GatewaySocket.State.OPEN, GatewaySocket.State.CLOSED), UiLanguage.EN))
        assertEquals("게이트웨이 1곳 중 0곳 연결됨", connectionSummary(listOf(GatewaySocket.State.CLOSED), UiLanguage.KO))
        assertEquals("a · connected", connectionLine("a", GatewaySocket.State.OPEN, UiLanguage.EN))
        assertEquals("a · 연결됨", connectionLine("a", GatewaySocket.State.OPEN, UiLanguage.KO))
        assertEquals(ManualLang.Ko, manualLangOf(UiLanguage.KO))
        assertEquals(ManualLang.En, manualLangOf(UiLanguage.EN))
        assertEquals("Could not load the manual (HTTP 500)", (manualResultOf(500, "") as ManualResult.Failed).message)
        assertEquals("매뉴얼을 불러오지 못했습니다 (HTTP 500)", (manualResultOf(500, "", UiLanguage.KO) as ManualResult.Failed).message)
        assertEquals("Allow always", optionLabel("Allow always"))
        assertEquals("항상 승인", optionLabel("Allow always", UiLanguage.KO))
        assertEquals("Other", optionLabel("Other", UiLanguage.KO))
        assertEquals("1 question(s) are waiting for your answer. Answer them in the inbox first, then update.", pendingQuestionsText(1))
    }
}
