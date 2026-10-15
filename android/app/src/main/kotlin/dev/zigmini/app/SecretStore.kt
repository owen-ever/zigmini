package dev.zigmini.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Keeps one gateway's device credential (`<id>.<secret>`) encrypted with an AES-GCM key that lives in the Android Keystore
 * and never leaves it; only the ciphertext is stored in app preferences. Each gateway has its own preferences file
 * (`zigmini.secret.<gatewayId>`) and its own key (`zigmini-device-<gatewayId>`). A null [gatewayId] is the single-gateway
 * store of earlier versions (`zigmini.secret`, `zigmini-device`), read once to move its credential.
 * [key] returns the key for an alias; tests pass a key that does not need the Keystore.
 */
class SecretStore(
    context: Context,
    gatewayId: String? = null,
    private val key: (String) -> SecretKey = ::keystoreKey,
) {
    internal val file = gatewayId?.let { "$LEGACY_FILE.$it" } ?: LEGACY_FILE
    internal val alias = gatewayId?.let { "$LEGACY_ALIAS-$it" } ?: LEGACY_ALIAS
    private val prefs = context.getSharedPreferences(file, Context.MODE_PRIVATE)

    fun load(): String? {
        val stored = prefs.getString(KEY_VALUE, null) ?: return null
        return runCatching {
            val bytes = Base64.decode(stored, Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key(alias), GCMParameterSpec(128, bytes, 0, IV_BYTES))
            String(cipher.doFinal(bytes, IV_BYTES, bytes.size - IV_BYTES), Charsets.UTF_8)
        }.getOrNull()
    }

    fun save(value: String) {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key(alias))
        val sealed = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        prefs.edit().putString(KEY_VALUE, Base64.encodeToString(sealed, Base64.NO_WRAP)).commit()
    }

    fun clear() {
        prefs.edit().remove(KEY_VALUE).commit()
    }

    private companion object {
        const val LEGACY_FILE = "zigmini.secret"
        const val LEGACY_ALIAS = "zigmini-device"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_BYTES = 12
        const val KEY_VALUE = "device"
    }
}

private const val KEYSTORE = "AndroidKeyStore"

internal fun keystoreKey(alias: String): SecretKey {
    val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
    (store.getKey(alias, null) as? SecretKey)?.let { return it }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
    generator.init(
        KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build(),
    )
    return generator.generateKey()
}
