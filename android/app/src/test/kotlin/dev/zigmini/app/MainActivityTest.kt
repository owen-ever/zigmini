package dev.zigmini.app

import android.app.UiModeManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Bundle
import android.os.Looper
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.test.assertAll
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.DecisionWork
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.asActionRequest
import kotlinx.coroutines.CompletableDeferred
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.io.IOException

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class MainActivityTest {
    @get:Rule val rule = createEmptyComposeRule()

    @Test
    fun detailRetryLoadsCanonicalCard_whenMainActivityCardRequestFailed() {
        // Given: the production activity owns a real AppModel whose first detail request failed.
        val id = "d-main-retry"
        val canonical = DecisionInfo(
            id = id,
            revision = 2,
            scope = "work:w-main",
            workId = "w-main",
            sourceRequestId = "retry-card",
            legacyActionId = "card-$id",
            method = "question",
            payload = buildJsonObject {
                put("title", "배포 방식을 선택해 주세요")
                put("detail", "실패한 상세 요청을 다시 불러옵니다.")
                put("options", JsonArray(emptyList()))
                put(
                    "questions",
                    GatewayJson.parseToJsonElement(
                        """[{"id":"mode","question":"어느 방식으로 배포할까요?","multiSelect":false,"options":[{"label":"A","description":"안전한 순차 배포"},{"label":"B","description":"빠른 동시 배포"}]}]""",
                    ),
                )
            },
            bindingState = "live",
            status = "pending",
            createdAt = "2026-10-02T06:00:00.000Z",
            work = DecisionWork("w-main", "배포 준비", "waiting_input"),
            allowedActions = listOf("answer"),
        )
        val card = Envelope(
            type = "action.request",
            conv = "main",
            ts = canonical.createdAt,
            data = GatewayJson.encodeToJsonElement(ActionRequest.serializer(), canonical.asActionRequest()),
        )
        val loaded = CompletableDeferred<DecisionInfo>()
        val detailCalls = mutableListOf<String>()
        val controller = Robolectric.buildActivity(MainActivity::class.java)
        val activity = controller.get()
        val model = AppModel(
            activity.application,
            AppModelTestHooks(
                initialState = UiState(
                    screen = Screen.Chat,
                    connection = GatewaySocket.State.OPEN,
                    chat = ChatState(omo = "ready").withHistory(listOf(card)),
                ),
                initialHistory = listOf(card),
                sendFrame = { error("a decision-backed card must not send input.action") },
                decisions = { _, _ -> DecisionsPage() },
                decision = { requested ->
                    detailCalls += requested
                    if (detailCalls.size == 1) throw IOException("first detail request failed")
                    loaded.await()
                },
                answerDecision = { _, _ -> error("retrying detail must not submit an answer") },
            ),
        )
        ViewModelProvider(activity, viewModelFactory { initializer { model } })[AppModel::class.java]

        try {
            controller.create(Bundle()).start().resume().visible()
            settle()
            rule.onNodeWithTag("messages").performScrollToNode(hasTestTag("card-retry"))
            rule.onNodeWithTag("card-retry").assertIsDisplayed()
            assertEquals(listOf(id), detailCalls)

            // When: the user presses the retry rendered by MainActivity's production AppActions.
            rule.onNodeWithTag("card-retry").performClick()
            settle()

            // Then: exactly one new request for the same id is loading, remains inert, and resolves to the canonical form.
            assertEquals(listOf(id, id), detailCalls)
            rule.onNodeWithTag("card-state").assertTextEquals("Checking…")
            rule.onAllNodesWithTag("card-retry").assertCountEquals(0)
            rule.onAllNodesWithTag("decision-submit").assertCountEquals(0)
            loaded.complete(canonical)
            settle()
            rule.onNode(hasTestTag("decision-submit")).assertIsDisplayed()
            rule.onAllNodesWithTag("answer-choice").assertCountEquals(2)
            rule.onAllNodesWithTag("answer-choice").assertAll(isEnabled())
            capture(activity)
            File("build/qa").apply { mkdirs() }.resolve("task33-main-activity-retry.json").writeText(
                """{"entryPoint":"MainActivity","decisionId":"$id","detailCalls":["$id","$id"],"newCallsAfterRetry":1,"loadedRevision":2,"answerRequests":0}""",
            )
        } finally {
            if (!loaded.isCompleted) loaded.complete(canonical)
            shadowOf(Looper.getMainLooper()).idle()
            controller.pause().stop().destroy()
        }
    }

    @Test
    fun aThemeChoiceOfTheModelShowsInTheProductionActivityWithoutANewOne() {
        // Given: the production activity owns a real AppModel that holds the light theme.
        val controller = Robolectric.buildActivity(MainActivity::class.java)
        val activity = controller.get()
        val model = AppModel(
            activity.application,
            AppModelTestHooks(
                initialState = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), themeChoice = ThemeChoice.Light),
                decisions = { _, _ -> DecisionsPage() },
                answerDecision = { _, _ -> null },
            ),
        )
        ViewModelProvider(activity, viewModelFactory { initializer { model } })[AppModel::class.java]

        try {
            controller.create(Bundle()).start().resume().visible()
            settle()
            assertEquals(ZigColors.Light.bg.toArgb(), pageBehind(activity.window))
            val system = shadowOf(activity.getSystemService(UiModeManager::class.java))
            assertEquals("the splash screen of the next start is light", UiModeManager.MODE_NIGHT_NO, system.applicationNightMode)

            // When: the choice changes in the model, as a settings screen changes it.
            model.setThemeChoice(ThemeChoice.Dark)
            settle()

            // Then: the same activity shows the dark page, and the choice is in the state the screens read.
            assertEquals(ZigColors.Dark.bg.toArgb(), pageBehind(activity.window))
            assertEquals(ThemeChoice.Dark, model.ui.value.themeChoice)
            assertEquals("the splash screen of the next start is dark", UiModeManager.MODE_NIGHT_YES, system.applicationNightMode)
            assertFalse("the activity was not started anew", activity.isFinishing || activity.isDestroyed)
        } finally {
            shadowOf(Looper.getMainLooper()).idle()
            controller.pause().stop().destroy()
        }
    }

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idle()
        rule.waitForIdle()
    }

    private fun capture(activity: MainActivity) {
        val view = activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        File("build/screenshots").apply { mkdirs() }.resolve("main-activity-detail-retry.png").outputStream().use {
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }
}
