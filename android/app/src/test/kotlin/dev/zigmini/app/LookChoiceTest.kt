package dev.zigmini.app

import android.app.Application
import android.content.Context
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.app.ui.Hand
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import kotlinx.coroutines.Dispatchers
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * The theme choice and the low-spec switch (work 52664c6d) and the hand (improvement 900) through the real [AppModel]: they belong to
 * the device, so they are kept beside the gateway list, are there after a restart and stay through a gateway switch.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class LookChoiceTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val prefs get() = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private val store get() = GatewayStore(app, testKey)
    private val models = ViewModelStore()
    private val home = GatewayEntry("a".repeat(32), "https://home.example", 1, name = "Home")
    private val office = GatewayEntry("b".repeat(32), "https://office.example", 2, name = "Office")

    /** Neither gateway has a credential, so the model asks them nothing; a request that is made anyway is answered here and never leaves the test. */
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(404).message("fixture").body("".toResponseBody()).build()
    }.build()

    /** A model as the app makes it at its start. The one before it is cleared, as when the app was closed. */
    private fun started() = AppModel(app, null, store, http, Dispatchers.Unconfined).also {
        models.put("model", it)
        shadowOf(Looper.getMainLooper()).idle()
    }

    @After fun close() {
        models.clear()
        http.dispatcher.executorService.shutdownNow()
        http.connectionPool.evictAll()
    }

    @Test
    fun aNewInstallFollowsTheDeviceAndHasTheLiquidButtons() {
        val state = started().ui.value
        assertEquals(ThemeChoice.System, state.themeChoice)
        assertFalse(state.lowSpec)
    }

    @Test
    fun aChoiceShowsAtOnceAndIsThereAfterARestart() {
        val model = started()
        model.setThemeChoice(ThemeChoice.Dark)
        model.setLowSpec(true)
        assertEquals(ThemeChoice.Dark to true, model.ui.value.let { it.themeChoice to it.lowSpec })
        assertEquals(ThemeChoice.Dark to true, started().ui.value.let { it.themeChoice to it.lowSpec })
        // The way back is kept too: neither value only ever turns on.
        val again = started()
        again.setThemeChoice(ThemeChoice.Light)
        again.setLowSpec(false)
        assertEquals(ThemeChoice.Light to false, started().ui.value.let { it.themeChoice to it.lowSpec })
        again.setThemeChoice(ThemeChoice.System)
        assertEquals(ThemeChoice.System, started().ui.value.themeChoice)
    }

    @Test
    fun theChoicesBelongToTheDeviceAndStayThroughAGatewaySwitch() {
        store.save(GatewayList(listOf(home, office), home.gatewayId))
        // Voice replies are a setting of one gateway: they show that the switch below really starts from that gateway's own state.
        store.settings(home.gatewayId).edit().putBoolean(GatewayStore.KEY_TTS, true).commit()
        val model = started()
        assertTrue(model.ui.value.ttsEnabled)
        model.setThemeChoice(ThemeChoice.Dark)
        model.setLowSpec(true)
        model.selectGateway(office.gatewayId)
        shadowOf(Looper.getMainLooper()).idle()
        val switched = model.ui.value
        assertEquals(office.gatewayId, switched.activeGateway)
        assertFalse("the other gateway has its own settings", switched.ttsEnabled)
        assertEquals("the device's own choices stay", ThemeChoice.Dark to true, switched.themeChoice to switched.lowSpec)
        assertEquals("dark", prefs.getString(GatewayStore.KEY_THEME, null))
        assertTrue(prefs.getBoolean(GatewayStore.KEY_LOW_SPEC, false))
        for (gateway in listOf(home, office)) {
            val own = store.settings(gateway.gatewayId)
            assertFalse("${gateway.name} keeps neither choice", own.contains(GatewayStore.KEY_THEME) || own.contains(GatewayStore.KEY_LOW_SPEC))
        }
    }

    @Test
    fun theHandIsTheRightOneUntilItIsPickedAndIsKeptWithTheDevice() {
        store.save(GatewayList(listOf(home, office), home.gatewayId))
        val model = started()
        assertEquals(Hand.Right, model.ui.value.hand)
        model.setHand(Hand.Left)
        assertEquals("it shows at once", Hand.Left, model.ui.value.hand)
        model.selectGateway(office.gatewayId)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(office.gatewayId to Hand.Left, model.ui.value.let { it.activeGateway to it.hand })
        for (gateway in listOf(home, office)) assertFalse("${gateway.name} does not keep it", store.settings(gateway.gatewayId).contains(GatewayStore.KEY_HAND))
        val again = started()
        assertEquals("it is there after a restart", Hand.Left, again.ui.value.hand)
        again.setHand(Hand.Right)
        assertEquals("the way back is kept too", Hand.Right, started().ui.value.hand)
    }

    @Test
    fun aStoredWordTheAppDoesNotKnowIsTheDevicesOwnTheme() {
        for ((stored, choice) in listOf("light" to ThemeChoice.Light, "dark" to ThemeChoice.Dark, "system" to ThemeChoice.System, "sepia" to ThemeChoice.System, "" to ThemeChoice.System)) {
            prefs.edit().putString(GatewayStore.KEY_THEME, stored).commit()
            assertEquals("stored: $stored", choice, started().ui.value.themeChoice)
        }
    }
}
