package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.pressKey
import androidx.lifecycle.ViewModelStore
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayLanguage
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.strings.ChatPageStrings
import kotlinx.coroutines.Dispatchers
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowToast

/** The composer on a Windows gateway, which takes no files yet: no line about it, and a dimmed row in the clip's menu that says so when it is pressed. */
@RunWith(RobolectricTestRunner::class)
@OptIn(ExperimentalTestApi::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class WindowsFilesScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun chat(language: UiLanguage = UiLanguage.EN) =
        UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), uiLanguage = language, onWindows = true)

    private fun sentence(language: UiLanguage) = I18n.t(ChatPageStrings, "chatPage.clip.file.windows", language)

    @Test
    fun aPressOnTheDimmedRowSaysWhyAndOpensNothing() {
        var state by mutableStateOf(chat())
        val calls = mutableListOf<String>()
        rule.setContent { ZigTheme { ZigApp(state, AppActions(pickImages = { calls += "photos" }, openHostFiles = { calls += "files" })) } }
        for (language in UiLanguage.entries) {
            state = chat(language)
            rule.onNodeWithTag("host-unsupported").assertDoesNotExist()
            rule.onNodeWithTag("attach-open").performClick()
            val shown = ShadowToast.shownToastCount()
            rule.onNodeWithTag("attach-file").assertIsDisplayed().assertIsNotEnabled()
                .assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, sentence(language)))
            assertEquals("nothing is said before the press", shown, ShadowToast.shownToastCount())
            rule.onNodeWithTag("attach-file").performClick()
            assertEquals(shown + 1, ShadowToast.shownToastCount())
            assertEquals(sentence(language), ShadowToast.getTextOfLatestToast())
            rule.onNodeWithTag("attach-menu").assertDoesNotExist()
        }
        assertEquals(emptyList<String>(), calls)
        rule.onNodeWithTag("attach-open").performClick()
        rule.onNodeWithTag("attach").assertIsEnabled().performClick()
        assertEquals("photos of the phone still go", listOf("photos"), calls)
    }

    @Test
    fun theKeyboardReachesTheDimmedRowAndPressesIt() {
        // A phone leaves the touch mode for every window at once. The menu is a window of its own that opens later, and takes the mode of then.
        InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        lateinit var inputs: InputModeManager
        rule.setContent {
            inputs = LocalInputModeManager.current
            ZigTheme { ZigApp(chat(), AppActions()) }
        }
        rule.runOnIdle { assertTrue(inputs.requestInputMode(InputMode.Keyboard)) }
        for (tag in listOf("attach-open", "attach-file")) {
            rule.onNodeWithTag(tag).performSemanticsAction(SemanticsActions.RequestFocus)
            rule.onNodeWithTag(tag).assertIsFocused().performKeyInput { pressKey(Key.Enter) }
        }
        assertEquals(sentence(UiLanguage.EN), ShadowToast.getTextOfLatestToast())
    }

    @Test
    fun aGatewayThatTakesFilesHasTheRowAsEver() {
        val calls = mutableListOf<String>()
        rule.setContent { ZigTheme { ZigApp(chat().copy(onWindows = false, hostSupported = true), AppActions(openHostFiles = { calls += it })) } }
        rule.onNodeWithTag("attach-open").performClick()
        rule.onNodeWithTag("attach-file").assertIsEnabled().assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.StateDescription)).performClick()
        assertEquals(listOf(""), calls)
        assertEquals(0, ShadowToast.shownToastCount())
    }

    @Test
    fun theLanguageAnswerTellsTheComputerAndATypedAtStaysText() {
        for (windows in listOf(true, false)) {
            val model = AppModel(ApplicationProvider.getApplicationContext<Application>(), AppModelTestHooks(
                initialState = UiState(chat = ChatState()), decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null }, sendFrame = { true },
                uiLanguage = { GatewayLanguage(UiLanguage.KO, windows) },
            ))
            model.onSocketState(GatewaySocket.State.OPEN)
            model.receive(parseEnvelope("""{"type":"state.snapshot","conv":"*","data":{"capabilities":{}}}""")!!)
            shadowOf(Looper.getMainLooper()).idle()
            assertEquals(listOf(UiLanguage.KO, windows, windows), model.ui.value.let { listOf(it.uiLanguage, it.onWindows, it.filesRefused) })
            model.openHostFiles("notes")
            if (windows) assertNull(model.ui.value.notice) else assertNotNull("an older Mac gateway says so as before", model.ui.value.notice)
        }
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class WindowsGatewayStartTest {
    private val app: Application = ApplicationProvider.getApplicationContext()
    private val models = ViewModelStore()
    private val id = "a".repeat(32)
    private var answer = """{"language":"en","windows":true}"""
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        val path = chain.request().url.encodedPath
        val body = if (path == "/api/settings/language") answer else "{}"
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(if (path == "/ws") 500 else 200).message("fake")
            .body(body.toResponseBody("application/json".toMediaType())).build()
    }.build()
    private val store = GatewayStore(app, testKey).also {
        it.save(GatewayList(listOf(GatewayEntry(id, "https://a.example.com", 1)), id))
        it.secrets(id).save("a.secret")
    }

    private fun start(name: String) = AppModel(app, null, store, http, Dispatchers.Unconfined).also { models.put(name, it) }
    private fun AppModel.connect() { onSocketState(GatewaySocket.State.CLOSED); onSocketState(GatewaySocket.State.OPEN); shadowOf(Looper.getMainLooper()).idle() }

    @After fun close() { models.clear(); http.dispatcher.executorService.shutdownNow(); http.connectionPool.evictAll() }

    @Test
    fun theFirstScreenOfTheNextStartKnowsTheComputerOfTheGateway() {
        val first = start("first")
        assertEquals(false, first.ui.value.filesRefused)
        first.connect()
        assertEquals(true, first.ui.value.filesRefused)
        assertEquals("before any answer", true, start("second").ui.value.filesRefused)
        answer = """{"language":"en"}"""
        val moved = start("third").apply { connect() }
        assertEquals("the same address on a Mac", false, moved.ui.value.filesRefused)
        assertEquals(false, start("fourth").ui.value.filesRefused)
    }
}

private object FilesRefusedMutator : CodeMutator("dev.zigmini.app.UiState", { it == "getFilesRefused" }, emptyMap()) {
    fun guard(bytes: ByteArray) {
        val type = load(bytes)
        fun refused(windows: Boolean, supported: Boolean): Any? {
            val state = type.getDeclaredConstructor().newInstance()
            for ((name, value) in listOf("onWindows" to windows, "hostSupported" to supported)) type.getDeclaredField(name).apply { isAccessible = true }.setBoolean(state, value)
            return type.getMethod("getFilesRefused").invoke(state)
        }
        assertEquals(true, refused(windows = true, supported = false))
        for ((windows, supported) in listOf(true to true, false to false, false to true)) assertEquals("$windows $supported", false, refused(windows, supported))
    }
}

class WindowsFilesMutationTest {
    @Test
    fun seededMutantsOfTheRefusalAreKilled() {
        val seed = testSeed("filesRefusedMutants", env = "ZGW_MUTATION_SEED")
        val candidates = FilesRefusedMutator.all().filter { it.reason == null }
        assertTrue("actual code candidates: ${candidates.size}", candidates.isNotEmpty())
        FilesRefusedMutator.guard(FilesRefusedMutator.original)
        val survivors = candidates.shuffled(kotlin.random.Random(seed)).take(8).filter { mutant ->
            val error = runCatching { FilesRefusedMutator.guard(FilesRefusedMutator.bytesOf(mutant)) }.exceptionOrNull()
            println("filesRefused $mutant ${if (error == null) "SURVIVED" else "killed:${error.javaClass.simpleName}"}")
            error == null
        }
        println("filesRefused seed=$seed candidates=${candidates.size} survivors=${survivors.size}")
        assertTrue("seed=$seed survivors=$survivors", survivors.isEmpty())
    }
}
