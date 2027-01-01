package dev.zigmini.app

import android.Manifest
import android.app.Activity
import android.app.Application
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Looper
import android.provider.Settings
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import dev.zigmini.core.DecisionsPage
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowActivity

/** The phone has a camera, and the app may use it when [allowed]. */
internal fun Application.haveCamera(allowed: Boolean) {
    shadowOf(packageManager).setSystemFeature(PackageManager.FEATURE_CAMERA_ANY, true)
    if (allowed) shadowOf(this).grantPermissions(Manifest.permission.CAMERA)
}

// The names that Android's Activity and its permission screen use between them (PackageManager, hidden from apps).
private const val ASK = "android.content.pm.action.REQUEST_PERMISSIONS"
private const val ASKED = "android.content.pm.extra.REQUEST_PERMISSIONS_NAMES"
private const val ANSWERS = "android.content.pm.extra.REQUEST_PERMISSIONS_RESULTS"

private const val TITLE = "카메라를 쓸 수 없습니다"
private const val BY_HAND = "QR을 찍을 수 없으면 컴퓨터의 설정 > 폰과 외부 접속 > 기기 등록에서 생성을 누른 뒤 등록 글 복사를 누르세요. 복사한 글을 이 폰으로 보내 아래에 붙여 넣으세요. 주소는 비워 두어도 됩니다."

/** The first screen of the production activity when somebody wants to scan the QR code and the camera is in the way (improvement 1064). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "ko-rKR-w411dp-h891dp-port-xxhdpi")
class CameraHelpTest {
    @get:Rule val rule = createEmptyComposeRule()

    private val app: Application = RuntimeEnvironment.getApplication()
    private val controller = Robolectric.buildActivity(MainActivity::class.java)
    private val activity: MainActivity get() = controller.get()

    @Before fun open() {
        app.haveCamera(allowed = false)
        val hooks = AppModelTestHooks(initialState = UiState(screen = Screen.Pairing), decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null })
        ViewModelProvider(activity, viewModelFactory { initializer { AppModel(app, hooks) } })[AppModel::class.java]
        controller.create(Bundle()).start().resume().visible()
        settle()
    }

    @After fun close() {
        shadowOf(Looper.getMainLooper()).idle()
        controller.pause().stop().destroy()
    }

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idle()
        rule.waitForIdle()
    }

    private fun press(tag: String) {
        rule.onNodeWithTag(tag).performScrollTo().performClick()
        settle()
    }

    /** The phone's question for the camera while it waits for an answer. To Android it is one more screen that the app opens for a result. */
    private var question: Intent? = null

    /** The screen that the app has opened since the last call; a question is kept apart. */
    private fun opened(): ShadowActivity.IntentForResult? {
        val (questions, screens) = generateSequence { shadowOf(activity).nextStartedActivityForResult }.toList().partition { it.intent.action == ASK }
        questions.firstOrNull()?.let { question = it.intent }
        return screens.firstOrNull()
    }

    /** Answers the question as the phone does, or else Android would hold it open and refuse the next one. [asksAgain]: whether the phone would ask once more after this no. */
    private fun answer(allow: Boolean, asksAgain: Boolean = false) {
        if (question == null) assertNull("nothing opens before the answer", opened())
        val asked = checkNotNull(question) { "the phone was not asked for the camera" }
        question = null
        assertEquals(listOf(Manifest.permission.CAMERA), asked.getStringArrayExtra(ASKED)?.toList())
        if (allow) app.haveCamera(allowed = true)
        shadowOf(app.packageManager).setShouldShowRequestPermissionRationale(Manifest.permission.CAMERA, asksAgain)
        val result = if (allow) PackageManager.PERMISSION_GRANTED else PackageManager.PERMISSION_DENIED
        shadowOf(activity).receiveResult(asked, Activity.RESULT_OK, Intent().putExtra(ASKED, arrayOf(Manifest.permission.CAMERA)).putExtra(ANSWERS, intArrayOf(result)))
        settle()
    }

    private fun assertScannerOpens() = assertEquals("dev.zigmini.app.PhoneScanActivity", opened()?.intent?.component?.className)

    private fun assertNoHelp() = rule.onNodeWithTag("camera-help").assertDoesNotExist()

    private fun assertHelp(why: String, button: String?) {
        rule.onNodeWithTag("camera-help").assertExists()
        for (text in listOf(TITLE, why, BY_HAND, "카메라 없이 등록하기")) rule.onNodeWithText(text).performScrollTo().assertIsDisplayed()
        for (tag in listOf("camera-ask", "camera-settings")) rule.onNodeWithTag(tag).run { if (tag == button) assertExists() else assertDoesNotExist() }
    }

    @Test
    fun theScannerOpensOnlyAfterTheCameraIsAllowed() {
        assertNoHelp()
        press("scan")
        answer(allow = true)
        val scanner = opened()
        assertEquals("dev.zigmini.app.PhoneScanActivity", scanner?.intent?.component?.className)
        // So the scanner's own words for a broken camera are left for one. It ends without a code then, and nothing here blames the permission.
        shadowOf(activity).receiveResult(scanner!!.intent, Activity.RESULT_CANCELED, null)
        settle()
        assertNoHelp()
        press("scan")
        assertScannerOpens()
    }

    @Test
    fun afterAFirstNoTheAppSaysWhyAndTheButtonHasThePhoneAskAgain() {
        press("scan")
        answer(allow = false, asksAgain = true)
        assertNull(opened())
        assertHelp("폰의 카메라로 QR을 찍는데, 이 앱은 아직 카메라를 쓰도록 허용되지 않았습니다. 아래 버튼을 누르고, 폰이 물으면 허용하세요.", "camera-ask")
        press("camera-ask")
        answer(allow = true)
        assertScannerOpens()
        assertNoHelp()
    }

    @Test
    fun whenThePhoneAsksNoMoreTheButtonOpensItsSettingsAndTheScannerComesAfterThem() {
        press("scan")
        answer(allow = false)
        assertHelp("폰의 카메라로 QR을 찍는데, 이 앱은 카메라를 쓰도록 허용되지 않았습니다. 폰의 설정에서 허용할 수 있습니다. 아래 버튼을 누르고 권한, 카메라를 차례로 누른 뒤 허용하세요.", "camera-settings")
        for (allow in listOf(false, true)) {
            press("camera-settings")
            val settings = opened()!!
            assertEquals(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, settings.intent.action)
            assertEquals("package:${app.packageName}", settings.intent.dataString)
            if (allow) app.haveCamera(allowed = true)
            shadowOf(activity).receiveResult(settings.intent, Activity.RESULT_CANCELED, null)
            settle()
            if (allow) assertScannerOpens() else assertNull("still not allowed", opened())
            rule.onNodeWithTag("camera-help").run { if (allow) assertDoesNotExist() else assertExists() }
        }
    }

    @Test
    fun theHelpGoesWhenTheCameraWasAllowedOnAnotherWay() {
        press("scan")
        answer(allow = false)
        controller.pause().resume()
        settle()
        rule.onNodeWithTag("camera-help").assertExists()
        controller.pause()
        app.haveCamera(allowed = true)
        controller.resume()
        settle()
        assertNoHelp()
        rule.onNodeWithText(BY_HAND).assertExists()
        assertNull("nobody pressed Scan", opened())
    }

    @Test
    fun aPhoneWithoutACameraIsAskedNothingAndHasTheWayByHand() {
        shadowOf(app.packageManager).setSystemFeature(PackageManager.FEATURE_CAMERA_ANY, false)
        press("scan")
        assertNull(opened())
        assertNull("there is nothing to allow", question)
        assertHelp("이 폰에서 카메라를 찾지 못해 QR을 찍을 수 없습니다. 카메라 없이도 등록할 수 있습니다.", null)
    }

    @Test
    fun theWayByHandLeadsToTheFieldForTheEnrollmentText() {
        press("scan")
        answer(allow = false)
        press("camera-manual")
        rule.onNodeWithTag("token").assertIsFocused()
    }

    @Test
    @Config(qualifiers = "en-rUS-w411dp-h891dp-port-xxhdpi")
    fun onAnEnglishPhoneTheHelpIsInEnglish() {
        press("scan")
        answer(allow = false)
        for (text in listOf("The camera can't be used", "Open the phone's settings", "Enroll without the camera")) rule.onNodeWithText(text).assertExists()
    }
}
