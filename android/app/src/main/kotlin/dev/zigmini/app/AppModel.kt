package dev.zigmini.app

import android.app.Application
import android.content.Context
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.ChatState
import dev.zigmini.app.ui.HttpImageLoader
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.core.ClientMessages
import dev.zigmini.core.DEVICE_COOKIE
import dev.zigmini.core.isServerUrl
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.PairingStatus
import dev.zigmini.core.HistoryPage
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.historyPage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

const val DEFAULT_SERVER = "http://172.30.1.75:8701"
internal const val PREFS = "zigmini"
private const val KEY_SERVER = "server"

/** The gateway only accepts app devices that send this User-Agent. */
internal fun userAgent() = "zigmini-android/${BuildConfig.VERSION_NAME} (Android ${Build.VERSION.RELEASE}; ${Build.MODEL})"

internal fun serverUrl(context: Context): String =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_SERVER, null) ?: DEFAULT_SERVER

enum class Screen { Loading, Pairing, Chat }

data class UiState(
    val serverUrl: String = DEFAULT_SERVER,
    val screen: Screen = Screen.Loading,
    val pairing: PairingStatus? = null,
    val pairingMessage: String? = null,
    val busy: Boolean = false,
    val connection: GatewaySocket.State = GatewaySocket.State.CLOSED,
    val chat: ChatState = ChatState(),
    val ttsEnabled: Boolean = false,
    val speaking: Boolean = false,
    val memoOpen: Boolean = false,
    val memoText: String = "",
    /** omo's current model and the ones it offers; null until omo is ready and the gateway answered. */
    val models: ModelInfo? = null,
    val switchingModel: Boolean = false,
    val recording: Boolean = false,
    val voiceBusy: Boolean = false,
    val notice: String? = null,
    val hasOlder: Boolean = false,
    val loadingOlder: Boolean = false,
    val attachments: List<Attachment> = emptyList(),
    val preparingImages: Boolean = false,
    val sendingImages: Boolean = false,
)

class AppModel(app: Application) : AndroidViewModel(app) {
    private val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private val secrets = SecretStore(app)
    private val recorder = PushToTalk(app)
    private val player = ReplyPlayer(app)
    private var loaded: List<Envelope> = emptyList()
    private var newest = 0L
    private val memoClientId = "android-${UUID.randomUUID()}"
    private val userAgent = userAgent()

    private val _ui = MutableStateFlow(
        UiState(serverUrl = serverUrl(app), ttsEnabled = prefs.getBoolean(KEY_TTS, false)),
    )
    val ui: StateFlow<UiState> = _ui

    @Volatile private var credential: String? = secrets.load()
    private var api = newApi(_ui.value.serverUrl)
    private var socket: GatewaySocket? = null
    val images: ImageLoader = HttpImageLoader(userAgent, saver = { bytes, mime, name -> saveToGallery(app.contentResolver, bytes, mime, name) }) { url ->
        credential?.takeIf { isServerUrl(url, _ui.value.serverUrl) }?.let { "$DEVICE_COOKIE=$it" }
    }
    private var poll: Job? = null
    private var memoSave: Job? = null

    init {
        refresh()
    }

    private fun newApi(url: String) = GatewayApi(url, { credential }, userAgent)

    private fun io(block: suspend () -> Unit) = viewModelScope.launch {
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(busy = false, notice = describe(e)) }
        }
    }

    private fun describe(e: Exception): String = when (e) {
        is GatewayException -> "게이트웨이 오류 ${e.status}: ${e.error}"
        is IllegalArgumentException -> "서버 주소가 올바르지 않습니다."
        else -> "게이트웨이에 연결할 수 없습니다 (${e.message ?: e::class.simpleName})"
    }

    fun dismissNotice() = _ui.update { it.copy(notice = null) }

    fun setServer(url: String) {
        val trimmed = url.trim().trimEnd('/')
        if (trimmed == _ui.value.serverUrl) {
            refresh()
            return
        }
        val next = runCatching { newApi(trimmed) }.getOrElse {
            _ui.update { it.copy(notice = "서버 주소가 올바르지 않습니다.") }
            return
        }
        stopChat()
        ConnectionService.stop(getApplication())
        prefs.edit().putString(KEY_SERVER, trimmed).apply()
        credential = null
        secrets.clear()
        api = next
        _ui.update { it.copy(serverUrl = trimmed) }
        refresh()
    }

    fun refresh() = io {
        _ui.update { it.copy(busy = true) }
        val status = withContext(Dispatchers.IO) { api.status() }
        _ui.update { it.copy(busy = false) }
        onPairingStatus(status)
    }

    fun requestPairing() = io {
        _ui.update { it.copy(busy = true, pairingMessage = null) }
        val result = withContext(Dispatchers.IO) { api.requestPairing() }
        result.credential?.let {
            credential = it
            secrets.save(it)
        }
        _ui.update { it.copy(busy = false) }
        val message = when (result.status.error) {
            "pairing_locked" -> "등록 요청이 3번 실패해 잠겼습니다. 맥에서 잠금을 풀어야 다시 요청할 수 있습니다."
            "pairing_busy" -> "다른 기기의 등록 요청이 처리 중입니다. 잠시 뒤 다시 시도하세요."
            null -> null
            else -> "등록 요청 실패: ${result.status.error}"
        }
        if (message != null) _ui.update { it.copy(pairingMessage = message, pairing = result.status) }
        else onPairingStatus(result.status)
    }

    private fun onPairingStatus(status: PairingStatus) {
        poll?.cancel()
        when (status.state) {
            "approved" -> startChat()
            "pending" -> {
                _ui.update { it.copy(screen = Screen.Pairing, pairing = status, pairingMessage = null) }
                poll = io {
                    delay(POLL_MS)
                    onPairingStatus(withContext(Dispatchers.IO) { api.status() })
                }
            }
            else -> {
                if (status.state == "none" && credential != null) {
                    credential = null
                    secrets.clear()
                    ConnectionService.stop(getApplication())
                }
                val message = when {
                    status.locked -> "등록 요청이 3번 실패해 잠겼습니다. 맥에서 잠금을 풀어야 다시 요청할 수 있습니다."
                    status.state == "denied" -> "등록이 거절됐거나 30초 안에 승인되지 않았습니다."
                    else -> null
                }
                _ui.update { it.copy(screen = Screen.Pairing, pairing = status, pairingMessage = message) }
            }
        }
    }

    private fun startChat() {
        if (socket != null) return
        ConnectionService.start(getApplication())
        _ui.update { it.copy(screen = Screen.Chat, pairing = null, pairingMessage = null) }
        socket = GatewaySocket(api, BuildConfig.VERSION_NAME, object : GatewaySocket.Listener {
            override fun onState(state: GatewaySocket.State) {
                viewModelScope.launch { onSocketState(state) }
            }

            override fun onEnvelope(envelope: Envelope) {
                viewModelScope.launch { handleEnvelope(envelope) }
            }
        }).also { it.start() }
        loadMemo()
    }

    private fun stopChat() {
        socket?.stop()
        socket = null
        loaded = emptyList()
        newest = 0
        player.stop()
    }

    private fun onSocketState(state: GatewaySocket.State) {
        _ui.update { it.copy(connection = state) }
        when (state) {
            GatewaySocket.State.OPEN -> {
                _ui.update { it.copy(loadingOlder = false) }
                val conv = _ui.value.chat.conv
                socket?.send(if (newest > 0) ClientMessages.historyGet(conv, after = newest) else ClientMessages.historyGet(conv, limit = HISTORY_PAGE))
            }
            GatewaySocket.State.UNAUTHORIZED -> {
                stopChat()
                credential = null
                secrets.clear()
                ConnectionService.stop(getApplication())
                _ui.update { it.copy(screen = Screen.Pairing, pairing = null, pairingMessage = "이 기기의 등록이 해제됐습니다. 다시 등록을 요청하세요.") }
            }
            else -> Unit
        }
    }

    private fun handleEnvelope(e: Envelope) {
        when (e.type) {
            "history" -> if (e.str("conv") == _ui.value.chat.conv) applyHistory(e.historyPage())
            "memo.updated" -> if (e.str("clientId") != memoClientId && memoSave?.isActive != true) {
                _ui.update { it.copy(memoText = e.str("text").orEmpty()) }
            }
            "model.changed" -> runCatching { GatewayJson.decodeFromJsonElement(ModelInfo.serializer(), e.data) }
                .onSuccess { info -> _ui.update { it.copy(models = info) } }
            else -> {
                val seq = e.seq
                if (seq != null && e.conv == _ui.value.chat.conv) {
                    if (seq <= newest) return
                    newest = seq
                    loaded = loaded + e
                }
                val before = _ui.value.chat
                val after = before.apply(e)
                _ui.update { it.copy(chat = after) }
                if (after.omo == "ready" && (before.omo != "ready" || _ui.value.models == null)) loadModels()
                if (e.type == "turn.completed" && e.conv == before.conv && _ui.value.ttsEnabled) after.lastAnswer?.let(::speakSummary)
            }
        }
    }

    private fun applyHistory(page: HistoryPage) {
        when (page.mode) {
            "before" -> {
                loaded = page.events + loaded
                _ui.update { it.copy(chat = it.chat.rebuiltFrom(loaded), hasOlder = page.hasMore == true, loadingOlder = false) }
            }
            "after" -> {
                val missed = page.events.filter { (it.seq ?: 0) > newest }
                loaded = loaded + missed
                newest = maxOf(newest, missed.maxOfOrNull { it.seq ?: 0 } ?: 0)
                _ui.update { it.copy(chat = missed.fold(it.chat) { chat, ev -> chat.apply(ev, fromHistory = true) }) }
            }
            else -> {
                loaded = page.events
                newest = page.events.maxOfOrNull { it.seq ?: 0 } ?: 0
                _ui.update { it.copy(chat = it.chat.withHistory(page.events), hasOlder = page.hasMore == true, loadingOlder = false) }
            }
        }
    }

    fun loadOlder() {
        val state = _ui.value
        val oldest = loaded.firstOrNull()?.seq ?: return
        if (!state.hasOlder || state.loadingOlder) return
        if (socket?.send(ClientMessages.historyGet(state.chat.conv, before = oldest, limit = HISTORY_PAGE)) == true) _ui.update { it.copy(loadingOlder = true) }
    }

    fun sendText(text: String): Boolean {
        val body = text.trim()
        if (body.isEmpty()) return false
        return sendFrame(ClientMessages.text(_ui.value.chat.conv, body))
    }

    fun addImages(uris: List<Uri>) {
        if (uris.isEmpty()) return
        val room = MAX_ATTACHMENTS - _ui.value.attachments.size
        if (uris.size > room) _ui.update { it.copy(notice = "사진은 한 번에 ${MAX_ATTACHMENTS}장까지 보낼 수 있습니다.") }
        if (room <= 0) return
        val resolver = getApplication<Application>().contentResolver
        io {
            _ui.update { it.copy(preparingImages = true) }
            try {
                val results = withContext(Dispatchers.Default) {
                    uris.take(room).map { uri -> runCatching { prepareAttachment(resolver, uri, "photo-${UUID.randomUUID().toString().take(8)}") } }
                }
                results.forEach { r -> r.exceptionOrNull()?.let { Log.w("AppModel", "could not read a picked photo", it) } }
                val ready = results.mapNotNull { it.getOrNull() }
                _ui.update { it.copy(attachments = (it.attachments + ready).take(MAX_ATTACHMENTS)) }
                if (ready.size < results.size) _ui.update { it.copy(notice = "사진 ${results.size - ready.size}장을 읽지 못했습니다.") }
            } finally {
                _ui.update { it.copy(preparingImages = false) }
            }
        }
    }

    fun removeAttachment(id: String) = _ui.update { s -> s.copy(attachments = s.attachments.filterNot { it.id == id }) }

    /** Uploads the pending photos, then sends them with [text]; on any failure the draft and photos stay. */
    fun sendWithImages(text: String, onSent: () -> Unit) {
        val state = _ui.value
        val photos = state.attachments
        if (photos.isEmpty()) {
            if (sendText(text)) onSent()
            return
        }
        if (state.sendingImages || state.preparingImages) return
        if (socket == null || state.connection != GatewaySocket.State.OPEN) {
            _ui.update { it.copy(notice = "게이트웨이 연결이 끊겨 보내지 못했습니다.") }
            return
        }
        io {
            _ui.update { it.copy(sendingImages = true) }
            try {
                val names = withContext(Dispatchers.IO) { photos.map { api.uploadImage(it.bytes, it.mime, it.filename) } }
                if (sendFrame(ClientMessages.text(state.chat.conv, text.trim(), names))) {
                    _ui.update { s -> s.copy(attachments = s.attachments.filterNot { it in photos }) }
                    onSent()
                }
            } finally {
                _ui.update { it.copy(sendingImages = false) }
            }
        }
    }

    fun interrupt() {
        sendFrame(ClientMessages.interrupt(_ui.value.chat.conv))
    }

    fun answer(answer: ActionAnswer) {
        sendFrame(ClientMessages.action(_ui.value.chat.conv, answer))
    }

    private fun sendFrame(frame: String): Boolean {
        val sent = socket?.send(frame) == true
        if (!sent) _ui.update { it.copy(notice = "게이트웨이 연결이 끊겨 보내지 못했습니다.") }
        return sent
    }

    fun setMemoOpen(open: Boolean) {
        _ui.update { it.copy(memoOpen = open) }
        if (open) loadMemo()
    }

    private fun loadMemo() = io {
        val memo = withContext(Dispatchers.IO) { api.memo() }
        if (memoSave?.isActive != true) _ui.update { it.copy(memoText = memo.text) }
    }

    fun editMemo(text: String) {
        _ui.update { it.copy(memoText = text) }
        memoSave?.cancel()
        memoSave = io {
            delay(MEMO_DEBOUNCE_MS)
            withContext(Dispatchers.IO) { api.saveMemo(text, memoClientId) }
        }
    }

    private var modelLoad: Job? = null

    private fun loadModels() {
        if (modelLoad?.isActive == true) return
        modelLoad = viewModelScope.launch {
            runCatching { withContext(Dispatchers.IO) { api.models() } }
                .onSuccess { info -> _ui.update { it.copy(models = info) } }
        }
    }

    fun setModel(choice: ModelChoice) = io {
        _ui.update { it.copy(switchingModel = true) }
        try {
            val info = withContext(Dispatchers.IO) { api.setModel(choice.provider, choice.id) }
            _ui.update { it.copy(models = info) }
        } finally {
            _ui.update { it.copy(switchingModel = false) }
        }
    }

    fun setTts(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_TTS, enabled).apply()
        if (!enabled) player.stop()
        _ui.update { it.copy(ttsEnabled = enabled, speaking = false) }
    }

    private fun speakSummary(answer: String) = io {
        _ui.update { it.copy(speaking = true) }
        try {
            val wav = withContext(Dispatchers.IO) {
                val summary = api.ttsSummary(answer)
                api.tts(summary.ifBlank { answer.take(200) })
            }
            if (_ui.value.ttsEnabled) player.play(wav)
        } finally {
            _ui.update { it.copy(speaking = false) }
        }
    }

    fun startRecording() {
        runCatching { recorder.start() }
            .onSuccess { _ui.update { it.copy(recording = true) } }
            .onFailure { e -> _ui.update { it.copy(notice = "녹음을 시작하지 못했습니다: ${e.message}") } }
    }

    fun stopRecording() {
        val audio = recorder.stop()
        _ui.update { it.copy(recording = false) }
        if (audio == null) return
        io {
            _ui.update { it.copy(voiceBusy = true) }
            try {
                withContext(Dispatchers.IO) { api.voice(_ui.value.chat.conv, audio, "voice.m4a", "audio/mp4") }
            } finally {
                _ui.update { it.copy(voiceBusy = false) }
            }
        }
    }

    fun cancelRecording() {
        recorder.stop()
        _ui.update { it.copy(recording = false) }
    }

    override fun onCleared() {
        stopChat()
        recorder.stop()
    }

    private companion object {
        const val KEY_TTS = "tts"
        const val POLL_MS = 2_000L
        const val HISTORY_PAGE = 100
        const val MEMO_DEBOUNCE_MS = 600L
    }
}
