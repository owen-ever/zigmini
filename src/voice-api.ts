import type { SttProvider } from "./adapters/voice/stt.ts";
import { speakableText, type TtsProvider } from "./adapters/voice/tts.ts";
import { type Envelope, PROTOCOL_VERSION } from "./protocol.ts";
import { unsupportedFeature } from "./runtime/platform.ts";
import { say } from "./server-text.ts";
import type { VoiceInstaller } from "./voice/install.ts";
import type { VoiceSetting } from "./voice-setting.ts";

// Improvement 71: the voice API gate, the voice setting endpoint and the four voice routes, with their dependencies
// passed in so tests can use fakes. Contract: .omo/evidence/improvement-71/design.md, "Gateway contract".

/** POST paths that need the voice servers; /api/tts/chunks only splits text and is not gated. */
export const GATED_VOICE_PATHS: ReadonlySet<string> = new Set(["/api/tts/summary", "/api/tts", "/api/transcribe", "/api/voice"]);
export const VOICE_SETTING_PATH = "/api/settings/voice";
export const VOICE_INSTALL_PATH = "/api/settings/voice/install";

export type VoiceUpdated = Envelope<"voice.updated", { enabled: boolean }>;

export interface VoiceRouteDeps {
	readonly stt: SttProvider;
	readonly tts: TtsProvider;
	readonly summarizer: { summarize(text: string): Promise<string> };
	/** Sends a recorded voice message to a conversation and returns its transcript. */
	readonly sendVoice: (conv: string, audio: Blob, filename: string) => Promise<string>;
	readonly sttLanguage: string;
	readonly setting: Pick<VoiceSetting, "enabled">;
}

/** 503 voice_disabled for a gated POST while the setting is off; null otherwise. Reads no body. */
export function voiceGate(req: Request, url: URL, setting: Pick<VoiceSetting, "enabled">): Response | null {
	if (req.method !== "POST" || !GATED_VOICE_PATHS.has(url.pathname) || setting.enabled()) return null;
	return Response.json({ error: "voice_disabled" }, { status: 503 });
}

export function voiceUpdated(enabled: boolean, now = new Date()): VoiceUpdated {
	return { v: PROTOCOL_VERSION, id: `s${now.getTime().toString(36)}`, ts: now.toISOString(), conv: "*", type: "voice.updated", data: { enabled } };
}

/**
 * GET (both ports) and PUT (trusted web port only) /api/settings/voice; null for other methods.
 * Improvement 700: where the platform cannot run voice, the GET answer also carries `unsupported`, the sentence in both languages,
 * and turning voice on is refused with that sentence. The web page blocks its voice button by that field alone, so the field is
 * never sent where voice runs.
 */
export async function handleVoiceSetting(
	req: Request,
	trusted: boolean,
	setting: Pick<VoiceSetting, "enabled" | "set"> & Partial<Pick<VoiceSetting, "installed">>,
	publish: (envelope: VoiceUpdated) => void,
	platform: string = process.platform,
): Promise<Response | null> {
	const unsupported = unsupportedFeature("voice", platform);
	if (req.method === "GET") return Response.json({ enabled: setting.enabled(), ...(unsupported === null ? {} : { unsupported }) });
	if (req.method !== "PUT") return null;
	if (!trusted) return Response.json({ error: "forbidden" }, { status: 403 });
	const body = (await req.json().catch(() => null)) as { enabled?: unknown } | null;
	if (typeof body?.enabled !== "boolean") return Response.json({ error: "enabled_required" }, { status: 400 });
	if (body.enabled && unsupported !== null) return Response.json({ error: "voice_unsupported", message: say(unsupported) }, { status: 409 });
	// Todo 26: an npm install turns voice on only after the voice servers are installed.
	if (body.enabled && setting.installed?.() === false) return Response.json({ error: "voice_not_installed" }, { status: 409 });
	const enabled = setting.set(body.enabled);
	publish(voiceUpdated(enabled));
	return Response.json({ enabled });
}

/**
 * GET (both ports) and POST (trusted web port only) /api/settings/voice/install (Todo 26). `installer` is null outside an
 * npm install, where voice is set up by the host scripts; GET then answers installable false and POST 409.
 */
export function handleVoiceInstall(req: Request, trusted: boolean, installer: Pick<VoiceInstaller, "status" | "start"> | null): Response | null {
	if (req.method === "GET") return Response.json(installer === null ? { installable: false } : installer.status());
	if (req.method !== "POST") return null;
	if (!trusted) return Response.json({ error: "forbidden" }, { status: 403 });
	if (installer === null) return Response.json({ error: "not_installable" }, { status: 409 });
	if (installer.status().installed) return Response.json({ error: "already_installed" }, { status: 409 });
	if (installer.start() === null) return Response.json({ error: "install_running" }, { status: 409 });
	return Response.json(installer.status(), { status: 202 });
}

/** The four voice routes; null when the request is not one of them. Gated again here so the routes never run while off. */
export async function routeVoiceApi(req: Request, url: URL, deps: VoiceRouteDeps): Promise<Response | null> {
	if (req.method !== "POST" || !GATED_VOICE_PATHS.has(url.pathname)) return null;
	const gated = voiceGate(req, url, deps.setting);
	if (gated) return gated;
	if (url.pathname === "/api/tts/summary") {
		const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
		const text = typeof body?.text === "string" ? body.text.trim() : "";
		if (!text) return Response.json({ error: "text_missing" }, { status: 400 });
		try {
			return Response.json({ summary: await deps.summarizer.summarize(text) });
		} catch (error) {
			return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 });
		}
	}
	if (url.pathname === "/api/tts") {
		const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
		const text = typeof body?.text === "string" ? speakableText(body.text) : "";
		if (!text) return Response.json({ error: "text_missing" }, { status: 400 });
		try {
			const audio = await deps.tts.synthesize(text);
			return new Response(audio.body, { headers: { "content-type": audio.contentType } });
		} catch (error) {
			return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 });
		}
	}
	if (url.pathname === "/api/transcribe") {
		const form = await req.formData();
		const audio = form.get("audio");
		if (!(audio instanceof Blob)) return Response.json({ error: "audio_missing" }, { status: 400 });
		const prompt = form.get("prompt");
		try {
			const filename = audio instanceof File && audio.name ? audio.name : "voice.wav";
			const text = await deps.stt.transcribe(audio, { language: deps.sttLanguage, filename, prompt: typeof prompt === "string" ? prompt : undefined });
			console.log(`transcribe: ${JSON.stringify(text)}`);
			return Response.json({ text });
		} catch (error) {
			return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 });
		}
	}
	const conv = url.searchParams.get("conv") ?? "main";
	const form = await req.formData();
	const audio = form.get("audio");
	if (!(audio instanceof Blob)) return Response.json({ error: "audio_missing" }, { status: 400 });
	try {
		const name = audio instanceof File && audio.name ? audio.name : "voice.webm";
		return Response.json({ text: await deps.sendVoice(conv, audio, name) });
	} catch (error) {
		return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 });
	}
}
