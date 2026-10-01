package dev.zigmini.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** The composer's slash menu logic, matching the web's slash.js so both clients offer the same list for the same draft. */
class SlashCommandsTest {
    private val todo = SlashCommand("todo", "Show or edit the todo list", "extension")
    private val frontend = SlashCommand("skill:frontend", "Builds, styles, and polishes web UI and UX.", "skill")
    private val fast = SlashCommand("fast", "Turn fast mode on or off for the current model", "extension")
    private val review = SlashCommand("review", "Review the current diff", "prompt")
    private val browser = SlashCommand("skill:browser", "Drives a real browser through the js eval kernel", "skill")
    private val all = listOf(todo, frontend, fast, review, browser)

    @Test
    fun onlyADraftThatIsOneLeadingSlashWordOpensTheMenu() {
        assertEquals("", slashQuery("/"))
        assertEquals("fr", slashQuery("/fr"))
        assertEquals("skill:frontend", slashQuery("/skill:frontend"))
        assertNull(slashQuery(""))
        assertNull(slashQuery("fr"))
        assertNull(slashQuery("/skill:frontend "))
        assertNull(slashQuery("/todo\n"))
        assertNull(slashQuery("hello /todo"))
    }

    @Test
    fun matchesRankNamePrefixesThenNameThenDescriptionWithSkillsFirstAmongEquals() {
        // an empty query lists everything: skills, then extensions, then prompts, by name
        assertEquals(listOf(browser, frontend, fast, todo, review), filterCommands(all, ""))
        // a skill matches without its "skill:" prefix; among prefix matches a skill comes before an extension
        assertEquals(listOf(frontend), filterCommands(all, "fr"))
        assertEquals(listOf(frontend, fast, review), filterCommands(all, "f"))
        // a substring of the name (any letter case) outranks a description match, which still lists
        assertEquals(listOf(review), filterCommands(all, "VIEW"))
        assertEquals(listOf(browser), filterCommands(all, "kernel"))
        assertEquals(listOf(fast), filterCommands(all, "mode"))
        assertEquals(emptyList<SlashCommand>(), filterCommands(all, "zzz"))
    }

    @Test
    fun aPickedCommandBecomesTheDraftWithRoomForItsArguments() {
        assertEquals("/skill:frontend ", commandInsertText(frontend))
        assertEquals("/todo ", commandInsertText(todo))
    }
}
