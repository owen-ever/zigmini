package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.net.Uri
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AttachmentsTest {
    private val app = RuntimeEnvironment.getApplication()

    private fun photo(width: Int, height: Int, format: Bitmap.CompressFormat, name: String): Uri {
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.rgb(200, 80, 40)) }
        val file = File(app.cacheDir, name)
        file.outputStream().use { bitmap.compress(format, 90, it) }
        return Uri.fromFile(file)
    }

    @Test
    fun aPickedPhotoBecomesAJpegUpload() {
        val a = prepareAttachment(app.contentResolver, photo(640, 480, Bitmap.CompressFormat.PNG, "small.png"), "p1")
        assertEquals("image/jpeg", a.mime)
        val decoded = BitmapFactory.decodeByteArray(a.bytes, 0, a.bytes.size)
        assertEquals(640, decoded.width)
        assertEquals(480, decoded.height)
    }

    @Test
    fun aLargePhotoIsShrunkToTheLongSideLimit() {
        val a = prepareAttachment(app.contentResolver, photo(4096, 3072, Bitmap.CompressFormat.JPEG, "big.jpg"), "p2")
        val decoded = BitmapFactory.decodeByteArray(a.bytes, 0, a.bytes.size)
        assertTrue("long side ${decoded.width}", decoded.width <= 2048)
        assertEquals(decoded.width * 3, decoded.height * 4)
    }
}
