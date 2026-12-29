package dev.zigmini.app.ui

import android.content.Context
import android.content.res.Resources
import android.graphics.Typeface
import android.os.Build
import android.util.Log
import androidx.annotation.RequiresApi
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.font.AndroidFont
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontLoadingStrategy
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import dev.zigmini.app.R
import dev.zigmini.core.fontWeights
import java.io.File
import java.nio.ByteBuffer
import java.nio.channels.FileChannel

/*
 * Work 2818469f: the one place that builds the app's font families; ZigTheme gives one to every text style. A letter that
 * the user's font lacks comes from Pretendard and then from the phone's own fonts; before Android 10 an app cannot name
 * a second font, so there the phone's fonts fill in at once.
 */

private val PRETENDARD_WEIGHTS = fontWeights(listOf(100, 900))

/** The default font. Android itself takes the letters it lacks from the phone's fonts. */
@OptIn(ExperimentalTextApi::class)
val PretendardFamily: FontFamily = FontFamily(
    PRETENDARD_WEIGHTS.map { Font(R.font.pretendard_variable, FontWeight(it), variationSettings = FontVariation.Settings(FontVariation.weight(it))) },
)

data class AppFont(val id: String, val family: FontFamily)

/** The font whose sample the settings show: null [id] is the default font. Without a [family] it still loads, unless it [failed]. */
data class FontSample(val id: String?, val family: FontFamily? = null, val failed: Boolean = false)

/** The font in [file] with the [weights] range its gateway names, or null when this phone cannot open it. */
fun openFontFamily(context: Context, file: File, weights: List<Int>?): FontFamily? = runCatching {
    val steps = weights?.let(::fontWeights)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ChainedFonts.family(context.resources, file, steps) else singleFonts(file, steps)
}.onFailure { Log.w("Fonts", "could not open a font", it) }.getOrNull()

private fun axis(weight: Int) = "'wght' $weight"

/** The font without Pretendard behind it, for Android 8 and 9. */
internal fun singleFonts(file: File, steps: List<Int>?): FontFamily {
    fun open(weight: Int?): Typeface = Typeface.Builder(file)
        .apply { if (weight != null) setWeight(weight).setFontVariationSettings(axis(weight)) }.build() ?: error("not a font")
    if (steps != null) return FontFamily(steps.map { LoadedFont(open(it), FontWeight(it)) })
    val typeface = open(null)
    // The font's own weight, so Compose does not embolden a font that is bold already.
    return FontFamily(LoadedFont(typeface, if (typeface.isBold) FontWeight.Bold else FontWeight.Normal))
}

@RequiresApi(Build.VERSION_CODES.Q)
private object ChainedFonts {
    private var pretendard: android.graphics.fonts.FontFamily? = null

    /** One typeface per weight: Compose takes a typeface as it is, and Android picks the nearest weight of each font in the chain. */
    fun family(resources: Resources, file: File, steps: List<Int>?): FontFamily {
        val user = fontsOf(file.inputStream().use { it.channel.map(FileChannel.MapMode.READ_ONLY, 0, file.length()) }, steps)
        val fallback = fallback(resources)
        return FontFamily(
            PRETENDARD_WEIGHTS.map { weight ->
                val typeface = Typeface.CustomFallbackBuilder(user).addCustomFallback(fallback).setSystemFallback("sans-serif")
                    .setStyle(android.graphics.fonts.FontStyle(weight, android.graphics.fonts.FontStyle.FONT_SLANT_UPRIGHT)).build()
                LoadedFont(typeface, FontWeight(weight))
            },
        )
    }

    /** The APK holds Pretendard compressed, so it is read into memory: once, for every weight and every font of the user. */
    @Synchronized
    private fun fallback(resources: Resources): android.graphics.fonts.FontFamily = pretendard ?: run {
        val bytes = resources.openRawResource(R.font.pretendard_variable).use { it.readBytes() }
        val buffer = ByteBuffer.allocateDirect(bytes.size).apply { put(bytes); rewind() }
        fontsOf(buffer, PRETENDARD_WEIGHTS).also { pretendard = it }
    }

    private fun fontsOf(buffer: ByteBuffer, steps: List<Int>?): android.graphics.fonts.FontFamily {
        // Without steps the font keeps the weight its own file names.
        val fonts = steps?.map { android.graphics.fonts.Font.Builder(buffer).setWeight(it).setFontVariationSettings(axis(it)).build() }
            ?: listOf(android.graphics.fonts.Font.Builder(buffer).build())
        return android.graphics.fonts.FontFamily.Builder(fonts.first()).apply { fonts.drop(1).forEach(::addFont) }.build()
    }
}

private class LoadedFont(val typeface: Typeface, override val weight: FontWeight) :
    AndroidFont(FontLoadingStrategy.Blocking, LoadedTypefaces, FontVariation.Settings()) {
    override val style: FontStyle = FontStyle.Normal
}

private object LoadedTypefaces : AndroidFont.TypefaceLoader {
    override fun loadBlocking(context: Context, font: AndroidFont): Typeface = (font as LoadedFont).typeface
    override suspend fun awaitLoad(context: Context, font: AndroidFont): Typeface = loadBlocking(context, font)
}
