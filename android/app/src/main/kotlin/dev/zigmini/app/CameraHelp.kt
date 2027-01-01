package dev.zigmini.app

/** What keeps the app from scanning the QR code of an enrollment, and so what the enrollment says and offers in its place (ui/Pairing.kt). */
enum class CameraHelp {
    /** Somebody said no once: the phone asks again. */
    Ask,

    /** The phone does not ask any more, so only its settings let the app use the camera. */
    Settings,

    /** There is no camera, so there is nothing to allow. */
    NoCamera,
}

/**
 * Null when the scanner can open. The app finds this out before it opens the scanner: the library's own question ends, after a no, in its words for a
 * broken camera (improvement 1064), and with the camera allowed those words are left for a camera that is broken. [asksAgain] is what Android calls
 * shouldShowRequestPermissionRationale; it is also false before the first question, so it counts only after one.
 */
internal fun cameraHelpOf(camera: Boolean, allowed: Boolean, asksAgain: Boolean): CameraHelp? {
    if (!camera) return CameraHelp.NoCamera
    if (allowed) return null
    return if (asksAgain) CameraHelp.Ask else CameraHelp.Settings
}
