package dev.zigmini.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.LocalUiLanguage
import dev.zigmini.app.ui.SendModePills
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.rememberSendModeBackdrop
import dev.zigmini.app.ui.sendModeBackdrop
import dev.zigmini.core.SendMode
import dev.zigmini.core.UiLanguage

/** Set before the pills are composed: the moment at which their clock stands, or null for the running clock. */
internal object GlassStage {
    var heldMs: Long? = null
}

/**
 * Work 270511de, measuring screen, never part of the product: the shipped send mode pills over a picture of the web's
 * background, so mockup, web and app can be compared on the same ground. build-stage.sh puts it into a copy of android/.
 */
class GlassStageActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        GlassStage.heldMs = if (intent.hasExtra("still")) intent.getLongExtra("still", 0L) else null
        val shown = intent.getBooleanExtra("shown", true)
        val ground = when (val name = intent.getStringExtra("ground")) {
            "light" -> R.drawable.ground_light
            "dark" -> R.drawable.ground_dark
            "app" -> R.drawable.ground_app
            else -> error("unknown ground $name")
        }
        setContent {
            ZigTheme { CompositionLocalProvider(LocalUiLanguage provides UiLanguage.KO) { Stage(ground, shown) } }
        }
    }
}

@Composable
private fun Stage(ground: Int, shown: Boolean) {
    val backdrop = rememberSendModeBackdrop()
    Box(Modifier.fillMaxSize().background(Color.Black).padding(start = 8.dp, top = 104.dp)) {
        Box(Modifier.size(390.dp, 220.dp)) {
            Image(painterResource(ground), null, Modifier.fillMaxSize().sendModeBackdrop(backdrop, Color.Black), contentScale = ContentScale.FillBounds)
            // 6 dp more than in the app, so the pills' right edge stands 24 dp from the edge like the web's.
            SendModePills(if (shown) SendMode.entries else emptyList(), {}, Modifier.align(Alignment.BottomEnd).padding(end = 6.dp), backdrop)
        }
    }
}
