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
import java.io.File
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

    /**
     * Improvement 1071: the gateway may run on a Windows PC, so a text calls its computer "the computer". Only the voice is a feature that a Mac alone
     * has (WINDOWS_UNSUPPORTED in src/runtime/platform.ts). The dictionaries come from their package, so a new one is in here by itself.
     */
    @Test fun onlyTheTextsOfAMacFeatureNameTheMac() {
        val mac = Regex("""맥(?!락)|\bMac(?![a-z])|macOS""")
        val folder = File(javaClass.classLoader.getResource("dev/zigmini/core/strings")!!.toURI())
        val texts = folder.list()!!.filter { it.endsWith("Kt.class") }.flatMap { file ->
            Class.forName("dev.zigmini.core.strings.${file.removeSuffix(".class")}").methods.filter { it.returnType == Map::class.java && it.parameterCount == 0 }
                .flatMap { (it.invoke(null) as Map<*, *>).entries }
        }
        val naming = texts.filter { (_, value) -> mac.containsMatchIn(value.toString()) }.map { it.key }.toSet()
        assertEquals<Set<Any?>>(setOf("more.voice.mac", "screens.voiceStatus.hint", "screens.voiceStatus.hostOn", "screens.voiceStatus.hostOff"), naming)
    }

    @Test fun aKeyGivesTheChosenLanguageWithItsValues() {
        assertEquals("Inbox, 3 need a check", I18n.t(ScreensStrings, "screens.inbox.withCount", UiLanguage.EN, "count" to "3"))
        assertEquals("확인함, 확인 필요 3건", I18n.t(ScreensStrings, "screens.inbox.withCount", UiLanguage.KO, "count" to "3"))
        assertEquals("결과물 검사", I18n.t(SettingsStrings, "settings.outputCheck.title", UiLanguage.KO))
    }
}
