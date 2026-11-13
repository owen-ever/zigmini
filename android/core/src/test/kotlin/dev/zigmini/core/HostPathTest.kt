package dev.zigmini.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class HostPathTest {
    @Test
    fun aQueryIsFoldersUnderHomeThenAPrefix() {
        assertEquals(HostPath(emptyList(), ""), hostPath(""))
        assertEquals(HostPath(emptyList(), "Doc"), hostPath("Doc"))
        assertEquals(HostPath(listOf("Documents"), ""), hostPath("Documents/"))
        assertEquals(HostPath(listOf("Documents", "a b"), "pro"), hostPath("Documents/a b/pro"))
        assertEquals(HostPath(listOf("Documents"), "x"), hostPath("~/Documents//x"))
        assertEquals(HostPath(emptyList(), ""), hostPath("~/"))
        assertEquals(HostPath(emptyList(), ""), hostPath("~"))
        assertEquals(HostPath(listOf("a", "~"), ""), hostPath("a/~/"))
    }

    @Test
    fun onlyADotPrefixShowsHiddenEntries() {
        assertTrue(hostPath(".con").showHidden)
        assertTrue(hostPath("Documents/.").showHidden)
        assertFalse(hostPath(".config/").showHidden)
        assertFalse(hostPath("Documents/a").showHidden)
    }

    @Test
    fun thePrefixFilterIsCaseInsensitiveAndAnchoredAtTheStart() {
        fun entry(name: String) = HostEntry(name, "file", name, name, true)
        val entries = listOf(entry("Notes.txt"), entry("my notes.txt"), entry("notebook"), entry(".notes"))
        assertEquals(listOf("Notes.txt", "notebook"), hostPrefixFilter(entries, "NOTE").map { it.name })
        assertEquals(entries, hostPrefixFilter(entries, ""))
        assertTrue(hostPrefixMatches("Documents", "doc"))
        assertFalse(hostPrefixMatches("doc", "Documents"))
    }

    @Test
    fun pickingAFolderRewritesOnlyTheAtSpan() {
        assertEquals("Documents/", hostFolderQuery("", "Documents"))
        assertEquals("Documents/", hostFolderQuery("Doc", "Documents"))
        assertEquals("~/Documents/projects/", hostFolderQuery("~/Documents/pr", "projects"))
        val text = "see @Doc now"
        val span = hostQuery(text, 8)!!
        assertEquals("see @Documents/ now", replaceHostQuery(text, span, hostFolderQuery(span.query, "Documents")))
    }
}
