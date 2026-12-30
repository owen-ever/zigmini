package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.drawable.AdaptiveIconDrawable
import android.graphics.drawable.Drawable
import android.graphics.drawable.VectorDrawable
import androidx.core.graphics.drawable.toBitmap
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import android.graphics.Color

/** A one-colour icon of Zig: its viewport, where its group puts the drawing, and the ring of white around each pupil. */
private class Face(val icon: Int, val viewport: Float, val x: Float, val y: Float, val scale: Float, val eye: Float, val level: Float, val ring: Float)

/** Improvement 933: the drawings of Zig in the resources load, show something and keep their eyes. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35])
class ZigPictureResourcesTest {
    private val app = RuntimeEnvironment.getApplication()

    private fun drawn(drawable: Drawable, size: Int = 480): Bitmap = drawable.toBitmap(size, size, Bitmap.Config.ARGB_8888)

    private fun showsSomething(bitmap: Bitmap): Boolean {
        val pixels = IntArray(bitmap.width * bitmap.height)
        bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
        return pixels.any { Color.alpha(it) != 0 }
    }

    @Test
    fun theLauncherIconIsAdaptiveWithABackgroundAForegroundAndOneColourLayer() {
        val icon = app.getDrawable(app.applicationInfo.icon) as AdaptiveIconDrawable
        val layers = mapOf("background" to icon.background, "foreground" to icon.foreground, "monochrome" to icon.monochrome)
        for ((name, layer) in layers) {
            assertNotNull(name, layer)
            assertTrue("$name draws something", showsSomething(drawn(layer!!)))
        }
    }

    @Test
    fun everyDrawingOfZigIsAVectorThatDrawsSomething() {
        val drawings = listOf(
            R.drawable.zigmini_profile, R.drawable.ic_notify_zig, R.drawable.ic_notify_zig_call,
            R.drawable.ic_launcher_background, R.drawable.ic_launcher_foreground, R.drawable.ic_launcher_monochrome,
        )
        for (id in drawings) {
            val name = app.resources.getResourceEntryName(id)
            val drawable = app.getDrawable(id)!!
            assertTrue("$name is a vector", drawable is VectorDrawable)
            assertTrue("$name draws something", showsSomething(drawn(drawable)))
        }
    }

    /** Improvement 937: the one drawing of the profile has a mouth, dark on the body, as the web's picture has. Its group stands at 120, 157 of 240 and draws 100 to one. */
    @Test
    fun theProfilePictureHasAMouth() {
        val bitmap = drawn(app.getDrawable(R.drawable.zigmini_profile)!!)
        fun lightAt(x: Float, y: Float): Float = Color.luminance(bitmap.getPixel(((120 + 100 * x) * 2).toInt(), ((157 + 100 * y) * 2).toInt()))
        for (side in listOf(-0.076f, 0.076f)) assertTrue("the mouth at $side", lightAt(side, 0.402f) < 0.05f)
        assertTrue("the body under the mouth", lightAt(0f, 0.55f) > 0.3f)
    }

    /** The system paints these in one colour, so only what is transparent can show the eyes. */
    @Test
    fun theOneColourIconsHaveHolesAtTheEyes() {
        val faces = listOf(
            Face(R.drawable.ic_notify_zig, 24f, 12f, 15.732f, 9.821f, eye = 0.485f, level = 0.1f, ring = 0.18f),
            Face(R.drawable.ic_notify_zig_call, 24f, 12f, 12.866f, 9.128f, eye = 0.367f, level = -0.68f, ring = 0.14f),
            Face(R.drawable.ic_launcher_monochrome, 150f, 73.5f, 94f, 43f, eye = 0.338f, level = 0.12f, ring = 0.125f),
        )
        for (face in faces) {
            val name = app.resources.getResourceEntryName(face.icon)
            val bitmap = drawn(app.getDrawable(face.icon)!!)
            fun alphaAt(x: Float, y: Float): Int {
                val k = bitmap.width / face.viewport
                return Color.alpha(bitmap.getPixel(((face.x + face.scale * x) * k).toInt(), ((face.y + face.scale * y) * k).toInt()))
            }
            assertEquals("$name is solid between the eyes", 255, alphaAt(0f, face.level))
            for (side in listOf(-1, 1)) {
                val centre = side * face.eye
                assertEquals("$name has a pupil at $centre", 255, alphaAt(centre, face.level))
                for (beside in listOf(-face.ring, face.ring)) {
                    assertEquals("$name is open beside the pupil at $centre", 0, alphaAt(centre + beside, face.level))
                }
            }
        }
    }
}
