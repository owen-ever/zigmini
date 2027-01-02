package dev.zigmini.app

import android.content.Context
import android.content.SharedPreferences
import dev.zigmini.core.GatewayList
import dev.zigmini.core.MemoDraft
import dev.zigmini.core.Outbox
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.encoded
import dev.zigmini.core.fontPath
import dev.zigmini.core.legacyGatewayEntry
import dev.zigmini.core.restoredMemoDraft
import dev.zigmini.core.restoredOutbox
import dev.zigmini.core.screenLanguage
import javax.crypto.SecretKey

/**
 * The gateways this app is enrolled with (improvement 88): the list and the active id as JSON in the app preferences,
 * each gateway's credential in its own [SecretStore] and its own settings in `zigmini.gw.<gatewayId>`. On first use it
 * moves the single-gateway setup of earlier versions (`server` and `zigmini.secret`) into the first entry, keeping the
 * credential as it is; the old store is left in place.
 */
class GatewayStore(
    private val context: Context,
    private val key: (String) -> SecretKey = ::keystoreKey,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    @Synchronized
    fun list(): GatewayList {
        if (!prefs.getBoolean(KEY_MIGRATED, false)) migrate()
        return GatewayList.decode(prefs.getString(KEY_GATEWAYS, null))
    }

    @Synchronized
    fun save(list: GatewayList) {
        prefs.edit().putString(KEY_GATEWAYS, list.encode()).commit()
    }

    fun secrets(gatewayId: String) = SecretStore(context, gatewayId, key)

    val icons = ProfileIconCache(java.io.File(context.cacheDir, "profile-icons"))

    /** The gateways' font files. Android may empty the cache folder, and the next start would then show another font first. */
    val fonts = GatewayFiles(java.io.File(context.noBackupFilesDir, "fonts"), ::fontPath)

    fun settings(gatewayId: String): SharedPreferences = context.getSharedPreferences("$PREFS.gw.$gatewayId", Context.MODE_PRIVATE)

    /**
     * The language of the screens with gateway [id] in use, or with none. The app's own resources have the phone's language, and the one
     * that somebody picked for this app alone in the phone's settings where there is one.
     */
    fun languageWith(id: String?): UiLanguage = screenLanguage(
        id?.let { settings(it).getString(KEY_UI_LANGUAGE, null) },
        context.applicationContext.resources.configuration.locales[0].language,
    )

    /** The language of the screens now. The app's notifications have it too, whichever gateway they come from (bug 1063). */
    fun language(): UiLanguage = languageWith(list().activeEntry?.gatewayId)

    /** Bug 717: the texts gateway [gatewayId] had not confirmed when the app last ran or last used it. */
    fun outbox(gatewayId: String): Outbox = restoredOutbox(settings(gatewayId).getString(KEY_OUTBOX, null))

    /** Has [outbox]'s texts on disk when it returns; false when the phone could not write them. */
    fun saveOutbox(gatewayId: String, outbox: Outbox): Boolean = settings(gatewayId).edit().putString(KEY_OUTBOX, outbox.encoded()).commit()

    /** Bug 979: the words of the memo that gateway [gatewayId] had not confirmed when the app last ran or last used it. */
    fun memoDraft(gatewayId: String): MemoDraft? = restoredMemoDraft(settings(gatewayId).getString(KEY_MEMO, null))

    /** Keeps [draft], or drops the kept one with null. It is written at every key, so nothing waits for the disk. */
    fun saveMemoDraft(gatewayId: String, draft: MemoDraft?) = settings(gatewayId).edit().putString(KEY_MEMO, draft?.encoded()).apply()

    /** Gateway [from] got its real id [to]: its credential and settings follow it, then the old copies are dropped. */
    @Synchronized
    fun rename(from: String, to: String) {
        if (from == to) return
        secrets(from).load()?.let { secrets(to).save(it) }
        secrets(from).clear()
        icons.forget(from)
        fonts.forget(from)
        val old = settings(from)
        val moved = settings(to).edit()
        if (old.contains(KEY_TTS)) moved.putBoolean(KEY_TTS, old.getBoolean(KEY_TTS, false))
        if (old.contains(KEY_VOICE)) moved.putBoolean(KEY_VOICE, old.getBoolean(KEY_VOICE, true))
        old.getString(KEY_UI_LANGUAGE, null)?.let { moved.putString(KEY_UI_LANGUAGE, it) }
        old.getString(KEY_OUTBOX, null)?.let { moved.putString(KEY_OUTBOX, it) }
        old.getString(KEY_MEMO, null)?.let { moved.putString(KEY_MEMO, it) }
        moved.commit()
        old.edit().clear().commit()
    }

    /** Forgets gateway [id]'s credential and settings (the user removed it from the list). */
    fun forget(id: String) {
        secrets(id).clear()
        icons.forget(id)
        fonts.forget(id)
        settings(id).edit().clear().commit()
    }

    private fun migrate() {
        val legacy = SecretStore(context, null, key)
        val credential = legacy.load()
        val entry = legacyGatewayEntry(prefs.getString(KEY_SERVER, null), credential != null, now())
        if (entry != null && credential != null) {
            secrets(entry.gatewayId).save(credential)
            if (prefs.contains(KEY_TTS)) settings(entry.gatewayId).edit().putBoolean(KEY_TTS, prefs.getBoolean(KEY_TTS, false)).commit()
            prefs.edit().putString(KEY_GATEWAYS, GatewayList().with(entry).encode()).commit()
        }
        prefs.edit().putBoolean(KEY_MIGRATED, true).commit()
    }

    companion object {
        internal const val KEY_GATEWAYS = "gateways"
        internal const val KEY_MIGRATED = "gateways_migrated"
        internal const val KEY_SERVER = "server"
        internal const val KEY_TTS = "tts"
        internal const val KEY_UI_LANGUAGE = "ui_language"
        internal const val KEY_WINDOWS = "windows"
        internal const val KEY_VOICE = "voice"
        internal const val KEY_OUTBOX = "outbox"
        internal const val KEY_MEMO = "memo"
        internal const val KEY_FONTS = "fonts"

        /** The look this device chose (work 52664c6d) and the hand that holds it (improvement 900): one value for every gateway, so they stay in the app's own preferences. */
        internal const val KEY_THEME = "theme"
        internal const val KEY_LOW_SPEC = "low_spec"
        internal const val KEY_HAND = "hand"
    }
}

/** Every gateway with a saved credential, in list order: the gateways the connection service keeps a notify socket to. */
internal fun GatewayStore.notifyTargets(): List<GatewayTarget> =
    list().entries.mapNotNull { entry -> secrets(entry.gatewayId).load()?.let { GatewayTarget(entry, it) } }
