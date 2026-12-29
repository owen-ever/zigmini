package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import dev.zigmini.app.ui.AccountEntry
import dev.zigmini.app.ui.AccountProvider
import dev.zigmini.app.ui.AccountsListing
import dev.zigmini.app.ui.AccountsState
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.SecuritySettingsState
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.UsageView
import dev.zigmini.app.ui.WorkDetailView
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ActivityState
import dev.zigmini.core.ChatState
import dev.zigmini.core.ConversationActivity
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.DecisionWork
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.NotificationMode
import dev.zigmini.core.SlashCommand
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.VoiceInstallStatus
import dev.zigmini.core.WorkDetail
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkReport
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.usageOf
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Instant

/*
 * Evidence tool of work 52664c6d, not a test of the repository: it is copied into a build copy and draws the app's own
 * screens with invented data, to lay them beside the approved mockups. The pictures go to build/renewal.
 */
private fun tr(lang: UiLanguage, ko: String, en: String) = if (lang == UiLanguage.KO) ko else en
private fun ago(minutes: Long) = Instant.now().minusSeconds(minutes * 60).toString()

private fun chatOf(lang: UiLanguage): ChatState {
    var seq = 0L
    fun env(type: String, data: String) = parseEnvelope("""{"v":1,"id":"x${++seq}","seq":$seq,"ts":"${ago(20 - seq)}","conv":"main","type":"$type","data":$data}""")!!
    return ChatState(omo = "ready").withHistory(listOf(
        env("message.user", """{"text":"${tr(lang, "이번 주에 바뀐 점을 표로 정리해 줘", "Put this week's changes into a table")}","trust":"owner"}"""),
        env("message.final", """{"itemId":"m1","text":"${tr(lang, "정리했습니다.\\n\\n| 항목 | 상태 |\\n|---|---|\\n| 로그인 화면 | 끝남 |\\n| 검색 속도 | 확인 중 |\\n\\n검색 속도는 **측정이 끝나면** 다시 알려 드립니다.", "Here it is.\\n\\n| Item | State |\\n|---|---|\\n| Sign-in page | Done |\\n| Search speed | Being checked |\\n\\nI will report the search speed **once it is measured**.")}"}"""),
        env("message.stats", """{"itemId":"m1","messageSeq":2,"turnId":"t1","stats":{"tokensPerSecond":42.25,"modelDurationMs":3210,"cacheHitPercent":87.5}}"""),
        env("message.user", """{"text":"${tr(lang, "검색 속도 측정은 작업으로 맡겨 줘", "Hand the measuring to a separate work")}","trust":"owner"}"""),
        env("message.final", """{"itemId":"m2","text":"${tr(lang, "작업을 시작했습니다. 진행은 작업 화면에서 볼 수 있습니다.", "The work has started. You can follow it on the Work page.")}"}"""),
    ))
}

private fun workOf(lang: UiLanguage) = WorkStatus(1, listOf(
    WorkStatusItem(WorkItemKind.Work, "w-search", "main", tr(lang, "검색 속도 측정", "Measure the search speed"), WorkItemState.Running, ago(3)),
    WorkStatusItem(WorkItemKind.Work, "w-login", "main", tr(lang, "로그인 화면 고치기", "Fix the sign-in page"), WorkItemState.WaitingInput, ago(12)),
    WorkStatusItem(WorkItemKind.Work, "w-docs", "main", tr(lang, "설명서 다듬기", "Polish the manual"), WorkItemState.Completed, ago(40)),
))

private fun decision(lang: UiLanguage) = DecisionInfo(
    id = "d-1", revision = 1, scope = "work:w-login", workId = "w-login", sourceRequestId = "r-1", method = "question", bindingState = "live", status = "pending", createdAt = ago(12),
    payload = GatewayJson.parseToJsonElement("""{"title":"${tr(lang, "오류 문구", "Error text")}","detail":"","options":[],"questions":[{"id":"q","question":"${tr(lang, "로그인이 실패했을 때 어떤 문구를 보여 줄까요?", "Which text should a failed sign-in show?")}","multiSelect":false,"options":[{"label":"${tr(lang, "짧은 문구", "A short text")}","description":"${tr(lang, "까닭만 한 줄로 알립니다", "One line with the reason")}"},{"label":"${tr(lang, "자세한 문구", "A detailed text")}","description":"${tr(lang, "까닭과 할 일을 함께 알립니다", "The reason and what to do")}"}]}]}"""),
    work = DecisionWork("w-login", tr(lang, "로그인 화면 고치기", "Fix the sign-in page"), "waiting_input"), allowedActions = listOf("answer"),
)

private fun ahead(hours: Long) = Instant.now().plusSeconds(hours * 3600).toString()

private fun usage() = usageOf(GatewayJson.parseToJsonElement("""{"readAt":"${ago(2)}","accounts":[${listOf(
    Triple("claude", 1, listOf(58 to 42L, 72 to 42L)), Triple("claude", 2, listOf(24 to 96L, 31 to 96L)), Triple("claude", 3, listOf(8 to 130L, 0 to 130L)), Triple("chatgpt", 1, listOf(43 to 62L)), Triple("chatgpt", 2, emptyList()),
).joinToString(",") { (provider, number, used) -> """{"provider":"$provider","number":$number,"name":"a$number","pinned":${number == 1},"state":"${if (used.isEmpty()) "sign_in" else "ok"}","readAt":"${ago(2)}","windows":[${used.withIndex().joinToString(",") { (i, w) -> """{"label":"${if (i == 0) "7d" else "7d fable"}","model":${if (i == 0) "null" else "\"fable\""},"seconds":604800,"usedPercent":${w.first},"resetsAt":"${ahead(w.second)}"}""" }}]}""" }}]}"""))

internal fun renewalState(lang: UiLanguage): UiState {
    val home = GatewayEntry("a".repeat(32), "https://home.example", 1, name = tr(lang, "집", "Home"))
    val office = GatewayEntry("b".repeat(32), "https://office.example", 2, name = tr(lang, "사무실", "Office"))
    val opus = ModelChoice("anthropic-subscription", "claude-opus", "Claude Opus")
    val entry = AccountEntry("one", needsSignIn = false, serves = true, pinned = true, canPin = true)
    fun provider(id: String, name: String, accounts: List<AccountEntry>) = AccountProvider(id, name, "oauth", accounts.isNotEmpty(), null, false, true, accounts)
    return UiState(
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = lang, chat = chatOf(lang), sendModes = true, hostSupported = true, commands = listOf(SlashCommand("skill:ultrawork", "", "skill"), SlashCommand("skill:mass-ulw", "", "skill")),
        gateways = listOf(home, office), activeGateway = home.gatewayId, gatewayVersion = "3.3.2-beta", voiceAvailable = true, notificationMode = NotificationMode.entries.first(),
        models = ModelInfo(current = opus, options = listOf(opus)), workStatus = workOf(lang), securitySettings = SecuritySettingsState(engineCheck = true, outputCheck = true),
        inbox = InboxState(items = mapOf("d-1" to decision(lang)), counters = DecisionCounters(pending = 1, unresolved = 1), loaded = true),
        usage = UsageView(supported = true, usage = usage()), activity = ConversationActivity(main = true, works = 1, state = ActivityState.Idle, rev = 1),
        voiceInstall = VoiceInstallStatus(installable = true, installed = true, estimateBytes = 0, progress = null),
        accounts = AccountsState(supported = true, ready = true, listing = AccountsListing(listOf(
            provider("anthropic-subscription", "Claude", listOf(entry, entry.copy(name = "two", pinned = false))), provider("chatgpt-subscription", "ChatGPT", listOf(entry.copy(name = "three", needsSignIn = true, serves = false, pinned = false))),
        ), true, null)),
    )
}

abstract class RenewalCapture(private val device: String) {
    /** With the device's animations off every drawing stands at its end: the test clock never runs an endless one, so the hub would keep its scattered points. */
    private val still = object : MotionDurationScale { override val scaleFactor = 0f }
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = still)

    private fun shoot(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        File("build/renewal").apply { mkdirs() }.resolve("$device-$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private val places: List<Pair<String, (UiState) -> UiState>> = listOf(
        "chat" to { s -> s },
        "notice" to { s -> s.copy(versionNotice = VersionNotice("3.3.2-beta", "3.4.0-beta", updatable = true)) },
        "inbox" to { s -> s.copy(page = AppPage.Inbox) },
        "folded" to { s -> s.copy(sideFolded = true) },
        "folded-inbox" to { s -> s.copy(sideFolded = true, page = AppPage.Inbox) },
        "work" to { s -> s.copy(page = AppPage.Work) },
        "detail" to { s -> s.copy(page = AppPage.Work, workDetail = WorkDetailView("w-login", detail = WorkDetail(ago(95), ago(12), tr(s.uiLanguage, "문구를 고르기를 기다립니다", "It waits for a choice of the text"), listOf(
            WorkReport(ago(12), "question", tr(s.uiLanguage, "오류 문구를 여쭸습니다", "Asked which error text to use")), WorkReport(ago(50), "progress", tr(s.uiLanguage, "화면을 고쳤습니다", "Changed the page")),
        )))) },
        "more" to { s -> s.copy(page = AppPage.More) },
        "gateway" to { s -> s.copy(page = AppPage.More, morePage = MorePage.Gateway) },
        "accounts" to { s -> s.copy(page = AppPage.More, morePage = MorePage.Accounts, accounts = s.accounts.copy(open = true)) },
        "language" to { s -> s.copy(page = AppPage.More, morePage = MorePage.Language) },
        "security" to { s -> s.copy(page = AppPage.More, morePage = MorePage.Security) },
    )

    private fun all(lang: UiLanguage, theme: ThemeChoice, lowSpec: Boolean) {
        val look = "${theme.wire}-${if (lowSpec) "lite" else "liquid"}-${lang.name.lowercase()}"
        val base = renewalState(lang).copy(themeChoice = theme, lowSpec = lowSpec)
        val state = mutableStateOf(base)
        rule.setContent { ZigTheme(state.value.themeChoice, state.value.lowSpec) { ZigApp(state.value, AppActions(), keyboardOpen = false) } }
        for ((name, place) in places) {
            state.value = place(base)
            shoot("$name-$look")
        }
        state.value = base
        rule.waitForIdle()
        rule.onNodeWithTag("input").performTextInput(tr(lang, "검색 화면도 같이 확인해 줘", "Check the search page as well"))
        shoot("typing-$look")
        state.value = base.copy(sideFolded = true)
        shoot("folded-typing-$look")
        state.value = base
        rule.onNodeWithTag("input").performTextClearance()
    }

    @Test fun lightLiquidKorean() = all(UiLanguage.KO, ThemeChoice.Light, false)
    @Test fun darkLiquidKorean() = all(UiLanguage.KO, ThemeChoice.Dark, false)
    @Test fun lightLiteKorean() = all(UiLanguage.KO, ThemeChoice.Light, true)
    @Test fun darkLiteKorean() = all(UiLanguage.KO, ThemeChoice.Dark, true)
    @Test fun lightLiquidEnglish() = all(UiLanguage.EN, ThemeChoice.Light, false)
    @Test fun darkLiquidEnglish() = all(UiLanguage.EN, ThemeChoice.Dark, false)
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class RenewalPhoneCaptureTest : RenewalCapture("phone")

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w800dp-h600dp-xhdpi")
class RenewalFoldCaptureTest : RenewalCapture("fold")
