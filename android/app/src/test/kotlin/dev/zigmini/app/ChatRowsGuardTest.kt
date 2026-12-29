package dev.zigmini.app

import dev.zigmini.app.ui.DayNear
import dev.zigmini.app.ui.RowPlace
import dev.zigmini.app.ui.dayLabel
import dev.zigmini.app.ui.dayNear
import dev.zigmini.app.ui.rowPlaces
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.time.LocalDate

/** The rules of the chat's rows in `ChatScreen.kt` (work 52664c6d): the shipped functions or a code mutant of them. */
internal class RowRules(
    val places: (days: List<Int?>, agent: List<Boolean>) -> List<RowPlace>,
    val near: (day: Int, today: Int) -> DayNear,
)

internal val shippedRowRules = RowRules(::rowPlaces, ::dayNear)

/** A day, in days since 1970. */
private const val D = 20_000

/** Mutation guard 1: a row starts a day when its day is not the day of the timed row before it; a row without a time starts none and hides none. */
internal fun guardDayStarts(rules: RowRules) {
    fun days(vararg days: Int?) = rules.places(days.toList(), List(days.size) { false }).map { it.day }
    assertEquals("the first timed row starts its day", listOf<Int?>(D), days(D))
    assertEquals("a day starts once", listOf(D, null, null), days(D, D, D))
    assertEquals("every new day starts", listOf(D, null, D + 1, null, D + 3), days(D, D, D + 1, D + 1, D + 3))
    assertEquals("an earlier day after a later one starts too", listOf<Int?>(D, D - 1), days(D, D - 1))
    assertEquals("a row without a time starts no day", listOf(null, D, null, null), days(null, D, null, D))
    assertEquals("a row without a time does not hide the day before it", listOf(D, null, D + 1), days(D, null, D + 1))
    assertEquals("no rows, no places", emptyList<Int?>(), days())
}

/** Mutation guard 2: the agent's rows that follow each other are one reply; my message, a row of the gateway and a new day begin the next one. */
internal fun guardReplies(rules: RowRules) {
    fun follows(days: List<Int?>, agent: List<Boolean>) = rules.places(days, agent).map { it.follows }
    val oneDay = List<Int?>(4) { D }
    assertEquals("the first row of a reply has the head and the later ones follow", listOf(false, false, true, true), follows(oneDay, listOf(false, true, true, true)))
    assertEquals("a row between two replies gives the next one its head", listOf(false, true, false, false), follows(oneDay, listOf(true, true, false, true)))
    assertEquals("my messages never follow", listOf(false, false, false, false), follows(oneDay, listOf(false, false, false, false)))
    assertEquals("a new day gives a reply a new head", listOf(false, true, false, true), follows(listOf(D, D, D + 1, D + 1), listOf(true, true, true, true)))
    assertEquals("a row without a time follows like any other", listOf(false, false, true), follows(listOf(D, null, null), listOf(false, true, true)))
    assertEquals("the very first row follows nothing", listOf(false), follows(listOf(null), listOf(true)))
}

/** Mutation guard 3: today and the day before it have their words; every other day, also tomorrow and the day before yesterday, has its date. */
internal fun guardDayNear(rules: RowRules) {
    for (today in listOf(0, 1, D, D + 364)) {
        assertEquals("today=$today", DayNear.Today, rules.near(today, today))
        assertEquals("today=$today", DayNear.Yesterday, rules.near(today - 1, today))
        assertEquals("today=$today: tomorrow", DayNear.Other, rules.near(today + 1, today))
        assertEquals("today=$today: two days ago", DayNear.Other, rules.near(today - 2, today))
        assertEquals("today=$today: a year ago", DayNear.Other, rules.near(today - 365, today))
    }
}

internal fun chatRowsGuards(rules: RowRules) {
    guardDayStarts(rules)
    guardReplies(rules)
    guardDayNear(rules)
}

internal object ChatRowsMutator : CodeMutator("dev.zigmini.app.ui.ChatScreenKt", { it == "rowPlaces" || it == "dayNear" }, emptyMap()) {
    /** [bytes] as `ChatScreenKt` in its own loader, called through reflection; [RowPlace] and [DayNear] come from the test class path. */
    @Suppress("UNCHECKED_CAST")
    fun rules(bytes: ByteArray): RowRules {
        val methods = load(bytes).declaredMethods.filter { it.name == "rowPlaces" || it.name == "dayNear" }.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? = try {
            methods.getValue(name).invoke(null, *args)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        return RowRules({ days, agent -> call("rowPlaces", days, agent) as List<RowPlace> }, { day, today -> call("dayNear", day, today) as DayNear })
    }
}

class ChatRowsGuardTest {
    @Test fun aRowStartsADayWhenItsDayIsNotTheDayBeforeIt() = guardDayStarts(shippedRowRules)

    @Test fun theAgentsRowsThatFollowEachOtherAreOneReply() = guardReplies(shippedRowRules)

    @Test fun onlyTodayAndYesterdayHaveTheirWords() = guardDayNear(shippedRowRules)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = chatRowsGuards(ChatRowsMutator.rules(ChatRowsMutator.original))

    @Test fun theDayLineNamesTodayAndYesterdayAndGivesAnyOtherDayItsWeekday() {
        val today = LocalDate.of(2026, 12, 29).toEpochDay().toInt()
        val lastYear = LocalDate.of(2025, 12, 31).toEpochDay().toInt()
        assertEquals("Today · December 29", dayLabel(today, today, UiLanguage.EN))
        assertEquals("오늘 · 12월 29일", dayLabel(today, today, UiLanguage.KO))
        assertEquals("Yesterday · December 28", dayLabel(today - 1, today, UiLanguage.EN))
        assertEquals("어제 · 12월 28일", dayLabel(today - 1, today, UiLanguage.KO))
        assertEquals("Saturday, December 26", dayLabel(today - 3, today, UiLanguage.EN))
        assertEquals("12월 26일 토요일", dayLabel(today - 3, today, UiLanguage.KO))
        assertEquals("Wednesday, December 31, 2025", dayLabel(lastYear, today, UiLanguage.EN))
        assertEquals("2025년 12월 31일 수요일", dayLabel(lastYear, today, UiLanguage.KO))
    }
}
