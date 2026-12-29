package dev.zigmini.app

import android.app.Application
import android.graphics.Paint
import android.graphics.Typeface
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.font.createFontFamilyResolver
import dev.zigmini.app.ui.PretendardFamily
import dev.zigmini.app.ui.openFontFamily
import dev.zigmini.app.ui.singleFonts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** A font made for these tests: it has the letter A only, two em wide, so a width tells which font drew a letter. */
internal val wideFont: ByteArray by lazy { FontFamilyTest::class.java.getResourceAsStream("/wide-a.ttf")!!.readBytes() }

/** Work 2818469f: which font draws a letter, measured on the typefaces that Compose resolves from the app's families. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35])
class FontFamilyTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val resolver = createFontFamilyResolver(app)

    private fun file(bytes: ByteArray) = File.createTempFile("font", null, app.cacheDir).apply { writeBytes(bytes) }

    private fun width(text: String, typeface: Typeface): Float = Paint().apply { this.typeface = typeface; textSize = 100f }.measureText(text)

    private fun width(text: String, family: FontFamily, weight: Int = 400): Float =
        width(text, resolver.resolve(family, FontWeight(weight)).value as Typeface)

    @Test fun pretendardIsTheDefaultAndItsWeightsDiffer() {
        assertNotEquals("Pretendard, not the phone's font", width("가", Typeface.DEFAULT), width("가", PretendardFamily), 0.5f)
        assertTrue("the weight axis is applied", width("Weight", PretendardFamily, 900) > width("Weight", PretendardFamily, 400) + 1f)
        assertEquals("a letter it lacks", width("ก", Typeface.DEFAULT), width("ก", PretendardFamily), 0.01f)
    }

    @Test fun aLetterTheFontLacksComesFromPretendardAndThenFromThePhone() {
        val family = openFontFamily(app, file(wideFont), null)!!
        assertEquals(200f, width("A", family), 0.5f)
        for (weight in listOf(400, 600, 700)) {
            assertEquals("Pretendard at $weight", width("Weight 가나다", PretendardFamily, weight), width("Weight 가나다", family, weight), 0.01f)
        }
        assertEquals("the phone's font", width("ก", Typeface.DEFAULT), width("ก", family), 0.01f)
    }

    @Test fun aVariableFontUsesItsOwnWeightRange() {
        val pretendard = file(app.resources.openRawResource(R.font.pretendard_variable).use { it.readBytes() })
        val family = openFontFamily(app, pretendard, listOf(300, 800))!!
        assertEquals(width("Weight", PretendardFamily, 600), width("Weight", family, 600), 0.01f)
        assertEquals("clamped to the lightest", width("Weight", PretendardFamily, 300), width("Weight", family, 100), 0.01f)
        assertEquals("clamped to the boldest", width("Weight", PretendardFamily, 800), width("Weight", family, 900), 0.01f)
    }

    @Test fun beforeAndroid10TheFontStandsAloneAndThePhoneFillsIn() {
        val family = singleFonts(file(wideFont), null)
        assertEquals(200f, width("A", family), 0.5f)
        assertEquals(width("가", Typeface.DEFAULT), width("가", family), 0.01f)
    }

    @Test fun aFileAndroidCannotOpenGivesNoFont() {
        assertNull(openFontFamily(app, file("not a font".toByteArray()), null))
        assertNull(openFontFamily(app, file(ByteArray(0)), listOf(100, 900)))
        assertNull(openFontFamily(app, File(app.cacheDir, "gone"), null))
    }
}
