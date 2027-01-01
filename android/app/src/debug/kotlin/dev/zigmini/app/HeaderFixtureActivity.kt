package dev.zigmini.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo

/** Debug-only real-app header stress fixture. No AppModel, network, credentials or persistent settings. The pages follow a tap as AppModel applies it. */
class HeaderFixtureActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val model = ModelChoice("fixture", "long", "Very long model name for header overflow regression")
            val other = ModelChoice("fixture", "other", "Other model")
            var state by remember {
                mutableStateOf(UiState(
                    screen = Screen.Chat,
                    connection = GatewaySocket.State.OPEN,
                    chat = ChatState(omo = "ready"),
                    voiceAvailable = true,
                    inbox = InboxState(counters = DecisionCounters(pending = 123)),
                    models = ModelInfo(current = model, thinkingLevel = "xhigh", thinkingLevels = listOf("low", "medium", "high", "xhigh"), options = listOf(model, other)),
                ))
            }
            ZigTheme {
                ZigApp(state, AppActions(
                    setTts = { state = state.copy(ttsEnabled = it) },
                    openPage = { state = state.copy(page = it) },
                    openMore = { state = state.copy(page = AppPage.More, morePage = it) },
                    setModel = { state = state.copy(models = state.models?.copy(current = it)) },
                    setThinkingLevel = { state = state.copy(models = state.models?.copy(thinkingLevel = it)) },
                ))
            }
        }
    }
}
