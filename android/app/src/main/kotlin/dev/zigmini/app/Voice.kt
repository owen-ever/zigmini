package dev.zigmini.app

import android.content.Context
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.os.Build
import java.io.File

/** Push-to-talk recorder: AAC in an .m4a file, which the gateway's Whisper server decodes. */
class PushToTalk(private val context: Context) {
    private var recorder: MediaRecorder? = null
    private val file = File(context.cacheDir, "ptt.m4a")

    val recording: Boolean get() = recorder != null

    fun start() {
        if (recorder != null) return
        file.delete()
        val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()
        r.setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
        r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
        r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
        r.setAudioChannels(1)
        r.setAudioSamplingRate(16_000)
        r.setAudioEncodingBitRate(64_000)
        r.setOutputFile(file.absolutePath)
        r.prepare()
        r.start()
        recorder = r
    }

    /** Stops and returns the recording, or null when it was too short to hold any audio. */
    fun stop(): ByteArray? {
        val r = recorder ?: return null
        recorder = null
        val ok = runCatching { r.stop() }.isSuccess
        r.release()
        return if (ok && file.length() > 0) file.readBytes() else null
    }
}

/** Plays one synthesized reply at a time; a new reply or [stop] cuts the current one. */
class ReplyPlayer(private val context: Context) {
    private var player: MediaPlayer? = null

    fun play(wav: ByteArray) {
        stop()
        val file = File(context.cacheDir, "reply.wav").apply { writeBytes(wav) }
        player = MediaPlayer().apply {
            setDataSource(file.absolutePath)
            setOnCompletionListener { stop() }
            prepare()
            start()
        }
    }

    fun stop() {
        player?.release()
        player = null
    }
}
