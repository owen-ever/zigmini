package dev.zigmini.core

import dev.zigmini.core.strings.AppStrings
import dev.zigmini.core.strings.ChatPageStrings
import dev.zigmini.core.strings.InboxPageStrings
import dev.zigmini.core.strings.MorePageStrings
import dev.zigmini.core.strings.ScreensStrings
import dev.zigmini.core.strings.SettingsStrings
import dev.zigmini.core.strings.UsageStrings
import dev.zigmini.core.strings.WorkDetailStrings
import dev.zigmini.core.strings.WorkStatusUiStrings
import kotlin.test.Test
import kotlin.test.assertEquals

class AppDictionariesTest {
    private val all = mapOf(
        "Screens" to ScreensStrings, "App" to AppStrings, "Settings" to SettingsStrings, "WorkStatusUi" to WorkStatusUiStrings,
        "Usage" to UsageStrings, "WorkDetail" to WorkDetailStrings,
        "ChatPage" to ChatPageStrings, "InboxPage" to InboxPageStrings, "MorePage" to MorePageStrings,
    )
    private val placeholder = Regex("""\{(\w+)\}""")

    @Test fun everyKeyHasEnglishAndKorean() {
        for ((name, dict) in all) assertEquals(emptyList<String>(), I18n.blankKeys(dict), name)
    }

    @Test fun englishAndKoreanUseTheSamePlaceholders() {
        for ((name, dict) in all) for ((key, value) in dict) {
            val en = placeholder.findAll(value.first).map { it.groupValues[1] }.toSet()
            val ko = placeholder.findAll(value.second).map { it.groupValues[1] }.toSet()
            assertEquals(en, ko, "$name $key")
        }
    }

    @Test fun aKeyGivesTheChosenLanguageWithItsValues() {
        assertEquals("Inbox, 3 need a check", I18n.t(ScreensStrings, "screens.inbox.withCount", UiLanguage.EN, "count" to "3"))
        assertEquals("확인함, 확인 필요 3건", I18n.t(ScreensStrings, "screens.inbox.withCount", UiLanguage.KO, "count" to "3"))
        assertEquals("결과물 검사", I18n.t(SettingsStrings, "settings.outputCheck.title", UiLanguage.KO))
    }
}
