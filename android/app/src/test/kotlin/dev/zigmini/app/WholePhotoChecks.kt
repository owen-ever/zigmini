package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.junit4.AndroidComposeTestRule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import kotlin.math.abs

/** Bug 957: photos of every shape, the operator's small screenshot first. Each has to be told apart at the size it is drawn. */
internal val PHOTO_SHAPES = listOf(369 to 95, 16 to 16, 1600 to 120, 240 to 2400, 1080 to 2340, 1600 to 1200)

/** A photo that is red at one end, blue at the other and green between them, so a cut at its long sides shows. */
internal fun bandedPhoto(shape: Pair<Int, Int>): ImageBitmap {
    val (width, height) = shape
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.GREEN) }
    val long = maxOf(width, height)
    val band = (long * 0.13f).coerceAtLeast(2f)
    fun paint(from: Float, to: Float, color: Int) =
        Canvas(bitmap).run { if (width > height) drawRect(from, 0f, to, height.toFloat(), Paint().apply { this.color = color }) else drawRect(0f, from, width.toFloat(), to, Paint().apply { this.color = color }) }
    paint(0f, band, android.graphics.Color.RED)
    paint(long - band, long.toFloat(), android.graphics.Color.BLUE)
    return bitmap.asImageBitmap()
}

/** A see-through photo with a black line in its upper half and a white one in its lower half. */
internal fun seeThroughPhoto(): ImageBitmap {
    val bitmap = Bitmap.createBitmap(200, 160, Bitmap.Config.ARGB_8888)
    Canvas(bitmap).run {
        drawRect(40f, 30f, 160f, 60f, Paint().apply { color = android.graphics.Color.BLACK })
        drawRect(40f, 100f, 160f, 130f, Paint().apply { color = android.graphics.Color.WHITE })
    }
    return bitmap.asImageBitmap()
}

internal typealias ScreenRule = AndroidComposeTestRule<*, out ComponentActivity>

/** The screen as it is drawn now. */
internal fun ScreenRule.drawnScreen(): Bitmap {
    waitForIdle()
    val root = activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0)
    return Bitmap.createBitmap(root.width, root.height, Bitmap.Config.ARGB_8888).also { root.draw(Canvas(it)) }
}

internal fun contrast(a: Color, b: Color): Float = (maxOf(a.luminance(), b.luminance()) + 0.05f) / (minOf(a.luminance(), b.luminance()) + 0.05f)

/** The [photo] on screen, made by [bandedPhoto], shows both of its ends, keeps its shape and is neither tiny nor in the way. */
internal fun ScreenRule.assertSeenWhole(photo: SemanticsNodeInteraction, shape: Pair<Int, Int>, widest: Float = 200f) {
    val what = "a photo of ${shape.first}x${shape.second}"
    val screen = drawnScreen()
    val box = photo.fetchSemanticsNode().boundsInRoot
    val across = shape.first > shape.second
    val seen = listOf(0.08f, 0.5f, 0.92f).map { part ->
        val x = if (across) box.left + box.width * part else box.center.x
        val y = if (across) box.center.y else box.top + box.height * part
        Color(screen.getPixel(x.toInt(), y.toInt())).let { mapOf("red" to it.red, "green" to it.green, "blue" to it.blue).maxBy { (_, value) -> value }.key }
    }
    assertEquals("$what: its two ends and its middle", listOf("red", "green", "blue"), seen)
    val natural = shape.first.toFloat() / shape.second
    assertTrue("$what is drawn at ${box.width}x${box.height}px", abs(box.width / box.height / natural - 1) < 0.1f)
    val dp = density.density
    assertTrue("$what is ${box.width / dp}x${box.height / dp}dp", box.width / dp <= widest + 0.5f && box.height / dp <= 60.5f)
    assertTrue("$what is ${box.width / dp}x${box.height / dp}dp", maxOf(box.width / dp / widest, box.height / dp / 60f) > 0.98f)
}

/** A photo of nothing but the colour of the page. */
internal fun plainPhoto(page: Color): ImageBitmap = Bitmap.createBitmap(200, 160, Bitmap.Config.ARGB_8888).apply { eraseColor(page.toArgb()) }.asImageBitmap()

/** The edge of the [photo], a [plainPhoto], stands out from the page. */
internal fun ScreenRule.assertEdgeOn(page: Color, photo: SemanticsNodeInteraction) {
    val screen = drawnScreen()
    val box = photo.fetchSemanticsNode().boundsInRoot
    for ((side, x) in listOf("left" to box.left + 1, "right" to box.right - 2)) {
        val edge = Color(screen.getPixel(x.toInt(), box.center.y.toInt()))
        assertTrue("the $side edge $edge on $page", contrast(edge, page) >= 3f)
    }
}

/** Behind the see-through parts of the [photo], a [seeThroughPhoto], a black and a white line both read. */
internal fun ScreenRule.assertLinesRead(photo: SemanticsNodeInteraction) {
    val screen = drawnScreen()
    val box = photo.fetchSemanticsNode().boundsInRoot
    fun at(x: Float, y: Float) = Color(screen.getPixel((box.left + box.width * x).toInt(), (box.top + box.height * y).toInt()))
    assertTrue("the two lines ${at(0.5f, 0.28f)} ${at(0.5f, 0.72f)}", at(0.5f, 0.28f).luminance() < 0.01f && at(0.5f, 0.72f).luminance() > 0.98f)
    val behind = (0..20).map { at(0.3f + it * 0.02f, 0.5f) }.distinct()
    for (ground in behind) for (line in listOf(Color.Black, Color.White)) assertTrue("$line on $ground", contrast(line, ground) >= 3f)
}
