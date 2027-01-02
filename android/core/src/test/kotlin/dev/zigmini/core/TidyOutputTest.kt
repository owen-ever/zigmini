package dev.zigmini.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** The table that the web test reads too (test/unit/tidy-web.guards.ts). It lives under android/ because the Android build mounts only that folder. */
class TidyOutputTest {
    private val table: JsonObject = Json.parseToJsonElement(File("src/test/resources/tidy-output.json").readText()).jsonObject

    @Test
    fun jsonIsLaidOutWithoutAChangeToItsSigns() {
        val cases = table.getValue("cases").jsonArray.map { it.jsonObject }
        assertTrue(cases.isNotEmpty())
        for (case in cases) {
            val (name, output, tidy) = listOf("name", "output", "tidy").map { case.getValue(it).jsonPrimitive.content }
            assertEquals(tidy, tidyOutput(output, "\t"), name)
        }
    }

    @Test
    fun whatIsNoJsonStaysToTheLetter() {
        val same = table.getValue("same").jsonArray.map { it.jsonPrimitive.content }
        assertTrue(same.isNotEmpty())
        for (output in same) assertEquals(output, tidyOutput(output, "\t"))
    }

    @Test
    fun theStepOfTheAppIsNoOtherLengthOfARow() {
        assertEquals("{\n  \"a\": {\n    \"b\": \"one\n      two\"\n  }\n}", tidyOutput("""{"a":{"b":"one\ntwo"}}""", "  "))
        val list = "[\"${"x".repeat(65)}\"]"
        assertEquals("{\n  \"list\": $list,\n  \"b\": 1\n}", tidyOutput("{\"list\":$list,\"b\":1}", "  "))
    }
}
