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
    fun theBarTextNamesBothVersionsAndAStaleReadNeverOverwritesANewerFrame() {
        assertEquals("새 버전 0.7.0-beta.15이 나왔습니다 (지금 0.7.0-beta.14).", versionNoticeText(VersionNotice("0.7.0-beta.14", "0.7.0-beta.15", true)))
        assertTrue(appliesUpdateRead(2, 2))
        assertFalse(appliesUpdateRead(2, 3))
    }
}
