package dev.zigmini.app

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme

class MainActivity : ComponentActivity() {
    private val model: AppModel by viewModels()
    private val askMic = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val actions = AppActions(
            setServer = model::setServer,
            requestPairing = { model.requestPairing() },
            refresh = { model.refresh() },
            send = model::sendText,
            interrupt = model::interrupt,
            answer = model::answer,
            setMemoOpen = model::setMemoOpen,
            editMemo = model::editMemo,
            setTts = model::setTts,
            pttStart = {
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) model.startRecording()
                else askMic.launch(Manifest.permission.RECORD_AUDIO)
            },
            pttStop = model::stopRecording,
            pttCancel = model::cancelRecording,
            dismissNotice = model::dismissNotice,
            loadOlder = model::loadOlder,
        )
        setContent {
            ZigTheme {
                val state by model.ui.collectAsStateWithLifecycle()
                CompositionLocalProvider(LocalImageLoader provides model.images) { ZigApp(state, actions) }
            }
        }
    }
}
