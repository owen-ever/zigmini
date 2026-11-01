package dev.zigmini.app

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VersionNoticeTest {
    private val event = buildJsonObject {
        put("current", "0.7.0-beta.14")
        put("latest", "0.7.0-beta.15")
        put("updatable", true)
        put("changelogUrl", "https://www.npmjs.com/package/zigmini/v/0.7.0-beta.15")
    }

    @Test
    fun aVersionAvailablePayloadAndAStatusBodyWithANewerVersionAreNotices() {
        assertEquals(VersionNotice("0.7.0-beta.14", "0.7.0-beta.15", true), versionNoticeOf(event))
        val status = buildJsonObject {
            put("current", "0.7.0-beta.14"); put("kind", "checkout"); put("updatable", false); put("latest", "0.7.0-beta.15"); put("available", true)
        }
        assertEquals(VersionNotice("0.7.0-beta.14", "0.7.0-beta.15", false), versionNoticeOf(status))
        val stringFlag = buildJsonObject { put("current", "1.0.0"); put("latest", "1.0.1"); put("updatable", "true") }
        assertEquals("only a boolean true makes it updatable", VersionNotice("1.0.0", "1.0.1", false), versionNoticeOf(stringFlag))
    }

    @Test
    fun theRunningGatewayVersionIsReadWithOrWithoutANewerOne() {
        val upToDate = buildJsonObject { put("current", "0.8.0-beta.1"); put("kind", "npm"); put("updatable", true); put("available", false) }
        assertEquals("0.8.0-beta.1", gatewayVersionOf(upToDate))
        assertEquals("0.7.0-beta.14", gatewayVersionOf(event))
        for (bad in listOf(null, JsonNull, JsonPrimitive("x"), buildJsonObject {}, buildJsonObject { put("current", 5) }, buildJsonObject { put("current", "") })) {
            assertNull("$bad has no version", gatewayVersionOf(bad))
        }
    }

    @Test
    fun noNewerVersionAndMalformedShapesAreNoNotice() {
        val notAvailable = buildJsonObject { put("current", "0.7.0-beta.14"); put("latest", "0.7.0-beta.14"); put("available", false) }
        assertNull(versionNoticeOf(notAvailable))
        val stringAvailable = buildJsonObject { put("current", "1.0.0"); put("latest", "1.0.1"); put("available", "false") }
        assertEquals("a string available is not the boolean false", VersionNotice("1.0.0", "1.0.1", false), versionNoticeOf(stringAvailable))
        for (bad in listOf(null, JsonNull, JsonPrimitive("x"), buildJsonArray {}, buildJsonObject {},
            buildJsonObject { put("current", 5); put("latest", "1.0.1") },
            buildJsonObject { put("current", "1.0.0") },
            buildJsonObject { put("current", ""); put("latest", "1.0.1") },
            buildJsonObject { put("current", "1.0.0"); put("latest", " ") })) {
            assertNull("$bad is no notice", versionNoticeOf(bad))
        }
    }

    @Test
    fun updateProgressAndResultFramesBecomeOneLine() {
        val progress = buildJsonObject { put("id", "u1"); put("from", "0.7.0-beta.14"); put("to", "0.7.0-beta.15"); put("phase", "install"); put("label", "새 버전을 설치하는 중") }
        assertEquals("업데이트 중 (0.7.0-beta.14 → 0.7.0-beta.15): 새 버전을 설치하는 중", updateLineOf("update.progress", progress, dev.zigmini.core.UiLanguage.KO))
        assertEquals("Updating (0.7.0-beta.14 → 0.7.0-beta.15): 새 버전을 설치하는 중", updateLineOf("update.progress", progress))
        val ok = buildJsonObject { put("from", "0.7.0-beta.14"); put("to", "0.7.0-beta.15"); put("ok", true); put("rolledBack", false); put("message", "m") }
        assertEquals("업데이트를 마쳤습니다: 0.7.0-beta.14 → 0.7.0-beta.15", updateLineOf("update.result", ok, dev.zigmini.core.UiLanguage.KO))
        assertEquals("Update finished: 0.7.0-beta.14 → 0.7.0-beta.15", updateLineOf("update.result", ok))
        val failed = buildJsonObject { put("from", "0.7.0-beta.14"); put("to", "0.7.0-beta.15"); put("ok", false); put("rolledBack", true); put("message", "되돌렸습니다") }
        assertEquals("되돌렸습니다", updateLineOf("update.result", failed))
        val noMessage = buildJsonObject { put("from", "1"); put("to", "2"); put("ok", false) }
        assertEquals("업데이트에 실패했습니다: 1 → 2", updateLineOf("update.result", noMessage, dev.zigmini.core.UiLanguage.KO))
        assertEquals("Update failed: 1 → 2", updateLineOf("update.result", noMessage))
        for (bad in listOf(null, JsonPrimitive("x"), buildJsonObject { put("to", "2"); put("label", "l") },
            buildJsonObject { put("from", "1"); put("to", "2") },
            buildJsonObject { put("from", "1"); put("to", "2"); put("ok", "true") })) {
            assertNull("$bad is no line", updateLineOf("update.result", bad) ?: updateLineOf("update.progress", bad))
        }
        assertNull(updateLineOf("version.available", progress))
    }

    @Test
    fun theBarTextNamesBothVersionsAndAStaleReadNeverOverwritesANewerFrame() {
        assertEquals("새 버전 0.7.0-beta.15이 나왔습니다 (지금 0.7.0-beta.14).", versionNoticeText(VersionNotice("0.7.0-beta.14", "0.7.0-beta.15", true), dev.zigmini.core.UiLanguage.KO))
        assertEquals("A new version 0.7.0-beta.15 is available (now 0.7.0-beta.14).", versionNoticeText(VersionNotice("0.7.0-beta.14", "0.7.0-beta.15", true)))
        assertTrue(appliesUpdateRead(2, 2))
        assertFalse(appliesUpdateRead(2, 3))
    }
}
