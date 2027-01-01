package dev.zigmini.app

import android.app.Application
import android.content.Context
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.MemoDraft
import dev.zigmini.core.Outbox
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.provisionalGatewayId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.security.MessageDigest
import javax.crypto.SecretKey
import javax.crypto.spec.SecretKeySpec

/** A distinct AES key per alias, standing in for the Android Keystore that Robolectric does not have. */
internal val testKey: (String) -> SecretKey = { alias -> SecretKeySpec(MessageDigest.getInstance("SHA-256").digest(alias.toByteArray()), "AES") }

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class GatewayStoreTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val prefs get() = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    @Test
    fun theSingleGatewaySetupMovesIntoTheFirstEntryOnceKeepingItsCredential() {
        prefs.edit().putString("server", "http://192.168.0.7:8701").putBoolean("tts", true).commit()
        SecretStore(app, null, testKey).save("dev.secret")
        val store = GatewayStore(app, testKey) { 9 }
        val list = store.list()
        val id = provisionalGatewayId("http://192.168.0.7:8701")
        assertEquals(listOf(GatewayEntry(id, "http://192.168.0.7:8701", 9, legacyCookie = true)), list.entries)
        assertEquals(id, list.active)
        assertEquals("dev.secret", store.secrets(id).load())
        assertTrue("the voice-reply choice moves with it", store.settings(id).getBoolean("tts", false))
        assertEquals("the old credential is not deleted", "dev.secret", SecretStore(app, null, testKey).load())
        assertEquals(list, store.list())
        store.save(list.without(id))
        assertTrue("a removed gateway is not moved in again", store.list().entries.isEmpty())
    }

    @Test
    fun anAddressWithoutACredentialIsNotMoved() {
        prefs.edit().putString("server", "http://192.168.0.7:8701").commit()
        assertTrue(GatewayStore(app, testKey).list().entries.isEmpty())
    }

    @Test
    fun eachGatewayHasItsOwnFileKeyAndCredential() {
        val store = GatewayStore(app, testKey)
        val a = store.secrets("a")
        val b = store.secrets("b")
        assertEquals("zigmini.secret.a" to "zigmini-device-a", a.file to a.alias)
        assertEquals("zigmini.secret.b" to "zigmini-device-b", b.file to b.alias)
        a.save("a1.secretA")
        b.save("b1.secretB")
        assertEquals("a1.secretA", store.secrets("a").load())
        assertEquals("b1.secretB", store.secrets("b").load())
        val sealedA = app.getSharedPreferences("zigmini.secret.a", Context.MODE_PRIVATE).getString("device", null)
        app.getSharedPreferences("zigmini.secret.b", Context.MODE_PRIVATE).edit().putString("device", sealedA).commit()
        assertNull("a's ciphertext does not open with b's key", store.secrets("b").load())
        store.forget("a")
        assertNull(store.secrets("a").load())
        assertNotEquals(null, sealedA)
    }

    @Test
    fun renamingMovesTheCredentialAndSettingsAndDropsTheOldCopies() {
        val store = GatewayStore(app, testKey)
        store.secrets("old").save("dev.secret")
        store.settings("old").edit().putBoolean("tts", true).putBoolean("voice", false).commit()
        store.rename("old", "new")
        assertEquals("dev.secret", store.secrets("new").load())
        assertTrue(store.settings("new").getBoolean("tts", false))
        assertFalse("the last voice answer moves with it", store.settings("new").getBoolean("voice", true))
        assertNull(store.secrets("old").load())
        assertFalse(store.settings("old").contains("tts"))
        store.rename("unanswered", "named")
        assertFalse("no answer stays no answer", store.settings("named").contains("voice"))
    }

    @Test
    fun theUnconfirmedTextsStayWithTheirGatewayThroughItsRealIdAndLeaveWithIt() {
        val store = GatewayStore(app, testKey)
        val entry = OutboxEntry("s1", "main", "글", emptyList(), emptyList(), null, 1)
        assertTrue(store.saveOutbox("old", Outbox(listOf(entry))))
        assertTrue(store.outbox("other").entries.isEmpty())
        store.rename("old", "new")
        assertTrue(store.outbox("old").entries.isEmpty())
        assertEquals(listOf("s1"), store.outbox("new").entries.map { it.id })
        store.forget("new")
        assertTrue(store.outbox("new").entries.isEmpty())
    }

    @Test
    fun theUnsavedWordsOfTheMemoStayWithTheirGatewayThroughItsRealIdAndLeaveWithIt() {
        val store = GatewayStore(app, testKey)
        val draft = MemoDraft("milk\nbread", "milk", "milk\nb")
        store.saveMemoDraft("old", draft)
        assertNull(store.memoDraft("other"))
        store.rename("old", "new")
        assertNull(store.memoDraft("old"))
        assertEquals(draft, store.memoDraft("new"))
        store.forget("new")
        assertNull(store.memoDraft("new"))
    }
}
