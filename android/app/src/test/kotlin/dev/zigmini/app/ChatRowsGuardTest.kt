package dev.zigmini.app

import dev.zigmini.app.ui.DayNear
import dev.zigmini.app.ui.RowPlace
import dev.zigmini.app.ui.dayLabel
import dev.zigmini.app.ui.dayNear
import dev.zigmini.app.ui.fadeCover
import dev.zigmini.app.ui.fadeSteps
import dev.zigmini.app.ui.followsAfterHand
import dev.zigmini.app.ui.listMoved
import dev.zigmini.app.ui.repliesOn
import dev.zigmini.app.ui.rowPlaces
import dev.zigmini.app.ui.standsAtEnd
import dev.zigmini.app.ui.waitingDays
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.time.LocalDate

/** The rules of the chat's rows in `ChatScreen.kt` (work 52664c6d): the shipped functions or a code mutant of them. */
internal class RowRules(
    val joins: (agent: List<Boolean>) -> List<Boolean>,
    val places: (days: List<Int?>, joins: List<Boolean>, whole: List<Boolean>, steps: List<Boolean>, times: List<String>) -> List<RowPlace>,
    val near: (day: Int, today: Int) -> DayNear,
    val atEnd: (last: Int, count: Int, below: Int, slack: Int) -> Boolean,
    val moved: (fromRow: Int, fromOffset: Int, row: Int, offset: Int) -> Int,
    val afterHand: (follows: Boolean, moved: Int, left: Float, atEnd: Boolean) -> Boolean,
    val waiting: (stored: List<Int?>, waiting: List<Int>) -> List<Int>,
    val cover: (at: Float) -> Float,
    val steps: (steps: Int) -> List<Float>,
)

internal val shippedRowRules = RowRules(::repliesOn, ::rowPlaces, ::dayNear, ::standsAtEnd, ::listMoved, ::followsAfterHand, ::waitingDays, ::fadeCover, ::fadeSteps)

/** A day, in days since 1970. */
private const val D = 20_000

/** Mutation guard 1: a row starts a day when its day is not the day of the timed row before it; a row without a time starts none and hides none. */
internal fun guardDayStarts(rules: RowRules) {
    fun days(vararg days: Int?) = rules.places(days.toList(), List(days.size) { false }, List(days.size) { false }, List(days.size) { false }, List(days.size) { "" }).map { it.day }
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
    fun follows(days: List<Int?>, agent: List<Boolean>) = rules.places(days, rules.joins(agent), agent.map { false }, agent.map { false }, agent.map { "14:20" }).map { it.follows }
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

/** Mutation guard 4 (bug 894): a list is at its end when its last row is in view and ends within the slack under the screen. */
internal fun guardListEnd(rules: RowRules) {
    fun at(last: Int, below: Int, count: Int = 5) = rules.atEnd(last, count, below, 40)
    assertEquals("the last row ends on the screen, at its edge, or a little under it", listOf(true, true, true, true), listOf(at(4, -16), at(4, 0), at(4, 39), at(4, 40)))
    assertEquals("the last row goes on under the screen", listOf(false, false), listOf(at(4, 41), at(4, 900)))
    assertEquals("a row before the last one is no end, whatever is under it", listOf(false, false), listOf(at(3, 0), at(0, -400)))
    assertEquals("the only row, and no row", listOf(true, true), listOf(at(0, 0, count = 1), at(0, 0, count = 0)))
}

/** Mutation guard 5 (bug 895): the row decides which way a list went, and inside one row its offset. */
internal fun guardListMoved(rules: RowRules) {
    assertEquals("a list that stands still", listOf(0, 0), listOf(rules.moved(0, 0, 0, 0), rules.moved(3, 25, 3, 25)))
    assertEquals("inside one row", listOf(-1, 1, -40), listOf(rules.moved(3, 25, 3, 24), rules.moved(3, 25, 3, 26), rules.moved(3, 40, 3, 0)))
    assertEquals("into another row, whatever the offsets say", listOf(-1, 1, 2), listOf(rules.moved(3, 0, 2, 900), rules.moved(3, 900, 4, 0), rules.moved(3, 900, 5, 0)))
}

/** Mutation guard 6 (bug 895): the way up lets go also at the end, the way down follows again at the end only, and standing still decides nothing. */
internal fun guardAfterHand(rules: RowRules) {
    for (follows in listOf(true, false)) {
        fun after(moved: Int, left: Float, atEnd: Boolean) = rules.afterHand(follows, moved, left, atEnd)
        assertEquals("up, follows=$follows", listOf(false, false, false, false), listOf(after(-1, 0f, true), after(-300, 0f, false), after(-1, -5f, true), after(-1, 5f, true)))
        assertEquals("down to the end, follows=$follows", listOf(true, true), listOf(after(1, 0f, true), after(300, -5f, true)))
        assertEquals("down, but not to the end, follows=$follows", listOf(follows, follows), listOf(after(1, 0f, false), after(0, -5f, false)))
        assertEquals("a pull against the end, follows=$follows", true, after(0, -0.5f, true))
        assertEquals("nothing moved: a pull against the start, sideways, or inside a message, follows=$follows", listOf(follows, follows, follows), listOf(after(0, 5f, true), after(0, 0f, true), after(0, 0f, false)))
        assertEquals("a pull that is no number, follows=$follows", follows, after(0, Float.NaN, true))
    }
}

/** Mutation guard 7 (improvement 901): a text that waits begins a later day, and an older one stays under the newest day above it. */
internal fun guardWaitingDays(rules: RowRules) {
    assertEquals("the same day and a later one", listOf(D, D + 1), rules.waiting(listOf(D - 1, D), listOf(D, D + 1)))
    assertEquals("an older text brings no day back", listOf(D, D, D + 2, D + 2), rules.waiting(listOf(D - 1, D), listOf(D - 3, D - 1, D + 2, D + 1)))
    assertEquals("the newest day counts, and a row without a time has none", listOf(D), rules.waiting(listOf(null, D, D - 1, null), listOf(D - 1)))
    assertEquals("the only stored row counts", listOf(D), rules.waiting(listOf(D), listOf(D - 1)))
    assertEquals("no stored rows", listOf(D, D + 1), rules.waiting(emptyList(), listOf(D, D + 1)))
    assertEquals("no day is too early to be the first", listOf(Int.MIN_VALUE), rules.waiting(emptyList(), listOf(Int.MIN_VALUE)))
    assertEquals("nothing waits", emptyList<Int>(), rules.waiting(listOf(D), emptyList()))
}

/** Mutation guard 8 (improvement 914): the page covers everything at the head and nothing at the end of the fade, and it leaves slowly at both. */
internal fun guardFadeCover(rules: RowRules) {
    for ((at, cover) in listOf(0f to 1f, 0.25f to 0.84375f, 0.5f to 0.5f, 0.75f to 0.15625f, 1f to 0f)) assertEquals("at $at", cover, rules.cover(at), 1e-6f)
}

/** Mutation guard 9 (improvement 914): the steps of the fade are equal, and both of its ends are among them. */
internal fun guardFadeSteps(rules: RowRules) {
    assertEquals("one step", listOf(1f, 0f), rules.steps(1))
    assertEquals("two steps", listOf(1f, 0.5f, 0f), rules.steps(2))
    assertEquals("four steps", listOf(1f, 0.84375f, 0.5f, 0.15625f, 0f), rules.steps(4))
}

/** Mutation guard 10 (improvement 918): the line breaks behind every message that is one of its own, and a notice goes with the message behind it. */
internal fun guardApart(rules: RowRules) {
    fun apart(agent: List<Boolean>, whole: List<Boolean>, days: List<Int?> = agent.map { D }) = rules.places(days, rules.joins(agent), whole, agent.map { false }, agent.map { "14:20" }).map { it.apart }
    // A notice, an answer, an answer, a notice, an answer, a card, an answer.
    val row = listOf(false, true, true, false, true, true, true)
    assertEquals("behind each answer and the card", listOf(false, false, true, true, false, true, true), apart(row.map { true }, row))
    assertEquals("not behind an answer that is still being written", listOf(false, false, false), apart(List(3) { true }, List(3) { false }))
    assertEquals("the head of the next reply has the gap of a head", listOf(false, false, false, true), apart(listOf(true, false, true, true), List(4) { true }))
    assertEquals("a new day begins with a head", listOf(false, false, true), apart(List(3) { true }, List(3) { true }, listOf(D, D + 1, D + 1)))
}

/** The rows of a case as "a20 n21": what it is and its minute. a: an answer, c: a card, n: a notice, s: a step of a work, m: my message; "+" is the next day, "-" no time. */
private fun RowRules.of(text: String): List<RowPlace> {
    val rows = text.split(" ")
    val kinds = rows.map { it.trimStart('+').first() }
    return places(rows.map { if (it.startsWith("+")) D + 1 else D }, joins(kinds.map { it != 'm' }), kinds.map { it == 'a' || it == 'c' }, kinds.map { it == 's' }, rows.map { it.trimStart('+').drop(1).replace("-", "") })
}

/** Mutation guard 11 (improvement 936): where the heads stand, as "row@minute that shows". The guards of web/rows.js have the same cases; only there no step has a head at the start of a reply. */
internal fun guardHeads(rules: RowRules) {
    fun heads(text: String) = rules.of(text).withIndex().filter { (at, place) -> place.head != null && text.split(" ")[at].first() != 'm' }.joinToString(" ") { (at, place) -> "$at@${place.head}" }
    val cases = listOf(
        Triple("the same minute", "a20 a20 n20 c20", "0@20"),
        Triple("a new minute at an answer", "a20 a21 a21", "0@20 1@21"),
        Triple("at a card", "a20 c21 c22", "0@20 1@21 2@22"),
        Triple("at a notice", "a20 n21 a21", "0@20 1@21"),
        Triple("at the answer behind a notice and its steps", "n40 s45 s50 a59", "0@40 3@59"),
        Triple("three notices in three minutes", "n20 n21 n22", "0@20 1@21 2@22"),
        Triple("steps alone", "a20 s21 s22", "0@20"),
        Triple("a step between two rows of one minute", "a20 s21 a20", "0@20"),
        Triple("an earlier minute is another one too", "a21 a20", "0@21 1@20"),
        Triple("steps before the first words", "s20 s21 a21 a21", "0@20 2@21"),
        Triple("a new day", "a20 +a20 +a20", "0@20 1@20"),
        Triple("my message between", "a20 m20 a20 a21", "0@20 2@20 3@21"),
        Triple("a row without a time", "a20 a- a20 a21", "0@20 3@21"),
        Triple("older rows above", "a19 a20 n20 a21", "0@19 1@20 3@21"),
        Triple("the same without them", "a20 n20 a21", "0@20 2@21"),
    )
    for ((name, rows, expected) in cases) assertEquals("$name: $rows", expected, heads(rows))
}

/** Mutation guard 12 (improvement 936): the line goes on past a head inside a reply, and breaks behind a finished message, with a head or without. */
internal fun guardHeadsInAReply(rules: RowRules) {
    fun row(day: Int?, follows: Boolean, apart: Boolean, head: String?) = RowPlace(day, follows, apart, head)
    assertEquals(
        listOf(row(D, false, false, "20"), row(null, true, true, "21"), row(null, true, false, "22"), row(null, true, false, null), row(null, true, true, null)),
        rules.of("a20 n21 n22 a22 a22"),
    )
}

internal fun chatRowsGuards(rules: RowRules) {
    guardDayStarts(rules)
    guardReplies(rules)
    guardDayNear(rules)
    guardListEnd(rules)
    guardListMoved(rules)
    guardAfterHand(rules)
    guardWaitingDays(rules)
    guardFadeCover(rules)
    guardFadeSteps(rules)
    guardApart(rules)
    guardHeads(rules)
    guardHeadsInAReply(rules)
}

private val ROW_RULES = setOf("repliesOn", "rowPlaces", "dayNear", "standsAtEnd", "listMoved", "followsAfterHand", "waitingDays", "fadeCover", "fadeSteps")

internal object ChatRowsMutator : CodeMutator(
    "dev.zigmini.app.ui.ChatScreenKt", { it in ROW_RULES },
    mapOf(Regex("repliesOn@ICONST_1#0:1to2") to "the true of an && goes at once into Boolean.valueOf, which only asks whether it is zero, so 1 and 2 give the same Boolean"),
) {
    /** [bytes] as `ChatScreenKt` in its own loader, called through reflection; [RowPlace] and [DayNear] come from the test class path. */
    @Suppress("UNCHECKED_CAST")
    fun rules(bytes: ByteArray): RowRules {
        val methods = load(bytes).declaredMethods.filter { it.name in ROW_RULES }.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? = try {
            methods.getValue(name).invoke(null, *args)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        return RowRules(
            { agent -> call("repliesOn", agent) as List<Boolean> }, { days, joins, whole, steps, times -> call("rowPlaces", days, joins, whole, steps, times) as List<RowPlace> }, { day, today -> call("dayNear", day, today) as DayNear },
            { last, count, below, slack -> call("standsAtEnd", last, count, below, slack) as Boolean },
            { fromRow, fromOffset, row, offset -> call("listMoved", fromRow, fromOffset, row, offset) as Int },
            { follows, moved, left, atEnd -> call("followsAfterHand", follows, moved, left, atEnd) as Boolean },
            { stored, waiting -> call("waitingDays", stored, waiting) as List<Int> },
            { at -> call("fadeCover", at) as Float }, { steps -> call("fadeSteps", steps) as List<Float> },
        )
    }
}

class ChatRowsGuardTest {
    @Test fun aRowStartsADayWhenItsDayIsNotTheDayBeforeIt() = guardDayStarts(shippedRowRules)

    @Test fun theAgentsRowsThatFollowEachOtherAreOneReply() = guardReplies(shippedRowRules)

    @Test fun onlyTodayAndYesterdayHaveTheirWords() = guardDayNear(shippedRowRules)

    @Test fun aListIsAtItsEndWhenItsLastRowEndsWithinTheSlack() = guardListEnd(shippedRowRules)

    @Test fun theRowAndThenItsOffsetSayWhichWayAListWent() = guardListMoved(shippedRowRules)

    @Test fun theWayUpLetsGoAtOnceAndTheWayDownFollowsAgainAtTheEnd() = guardAfterHand(shippedRowRules)

    @Test fun aTextThatWaitsBringsNoEarlierDayBack() = guardWaitingDays(shippedRowRules)

    @Test fun thePageCoversTheMessagesAtTheHeadAndLeavesThemSlowly() = guardFadeCover(shippedRowRules)

    @Test fun theStepsOfTheFadeAreEqualAndKeepBothEnds() = guardFadeSteps(shippedRowRules)

    @Test fun theLineBreaksBehindEveryMessageThatIsOneOfItsOwn() = guardApart(shippedRowRules)

    @Test fun aHeadStandsAgainWhereTheTimeThatShowsHasChanged() = guardHeads(shippedRowRules)

    @Test fun aHeadInsideAReplyDoesNotSplitTheLine() = guardHeadsInAReply(shippedRowRules)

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
