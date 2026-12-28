package dev.zigmini.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.LocalUiLanguage
import dev.zigmini.app.ui.SendModePills
import dev.zigmini.app.ui.Zig
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.rememberSendModeBackdrop
import dev.zigmini.app.ui.sendModeBackdrop
import dev.zigmini.core.SendMode
import dev.zigmini.core.UiLanguage

/** Work cabd5bf9, measuring screen, never part of the product: the shipped pills over words. A tap on the words closes or opens them. */
class WaveStageActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val shownAtFirst = intent.getBooleanExtra("shown", true)
        setContent {
            ZigTheme {
                CompositionLocalProvider(LocalUiLanguage provides UiLanguage.KO) {
                    var shown by remember { mutableStateOf(shownAtFirst) }
                    val backdrop = rememberSendModeBackdrop()
                    Box(Modifier.fillMaxSize().background(Zig.bg).padding(start = 8.dp, top = 104.dp)) {
                        Box(Modifier.size(390.dp, 220.dp)) {
                            Text("두 버튼의 물결은 버튼이 열릴 때마다 서로 다른 자리에서 시작합니다. ".repeat(8), color = Zig.text,
                                modifier = Modifier.fillMaxSize().sendModeBackdrop(backdrop, Zig.bg).clickable { shown = !shown })
                            SendModePills(if (shown) SendMode.entries else emptyList(), {}, Modifier.align(Alignment.BottomEnd), backdrop)
                        }
                    }
                }
            }
        }
    }
}
