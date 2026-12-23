import { localRequest } from "../../local-request.ts";

export interface TtsAudio {
	contentType: string;
	body: ArrayBuffer;
}

export interface TtsProvider {
	readonly name: string;
	synthesize(text: string): Promise<TtsAudio>;
}

export interface OpenAiCompatibleTtsOptions {
	baseUrl: string;
	token: string | null;
	model: string;
	language: string;
	voice: string | null;
}

export class OpenAiCompatibleTts implements TtsProvider {
	readonly name = "openai-compatible";

	constructor(private readonly options: OpenAiCompatibleTtsOptions) {}

	// mlx-serve 는 긴 글을 한 번에 합성하면 Metal 메모리 부족으로 죽으므로(1277자에서 재현),
	// 문장 묶음으로 나눠 차례로 요청하고 WAV 를 이어 붙입니다.
	async synthesize(text: string): Promise<TtsAudio> {
		const chunks = splitForTts(text);
		if (chunks.length <= 1) return this.request(text);
		const parts: ArrayBuffer[] = [];
		for (const chunk of chunks) parts.push((await this.request(chunk)).body);
		return { contentType: "audio/wav", body: concatWav(parts) };
	}

	private async request(text: string): Promise<TtsAudio> {
		const payload: Record<string, unknown> = {
			model: this.options.model,
			input: text,
			language: this.options.language,
			response_format: "wav",
		};
		if (this.options.voice) payload.voice = this.options.voice;
		const headers: Record<string, string> = { "content-type": "application/json" };
		if (this.options.token) headers.Authorization = `Bearer ${this.options.token}`;
		const res = await localRequest(`${this.options.baseUrl.replace(/\/$/, "")}/audio/speech`, { method: "POST", headers, body: JSON.stringify(payload) });
		if (!res.ok) throw new Error(`tts_failed:${res.status}`);
		return { contentType: res.headers.get("content-type") ?? "audio/wav", body: await res.arrayBuffer() };
	}
}

export function createTtsProvider(provider: string, options: OpenAiCompatibleTtsOptions): TtsProvider {
	switch (provider) {
		case "openai-compatible":
			return new OpenAiCompatibleTts(options);
		default:
			throw new Error(`unknown_tts_provider:${provider}`);
	}
}

/** 문장 끝(. ! ? 。 … ~ 뒤 공백)에서 자르고, maxChars 이하로 묶습니다. 문장이 너무 길면 공백에서 자릅니다. */
export function splitForTts(text: string, maxChars = 200, firstMaxChars = maxChars): string[] {
	const chunks: string[] = [];
	const limit = () => (chunks.length === 0 ? firstMaxChars : maxChars);
	let current = "";
	for (const sentence of text.split(/(?<=[.!?。…~])\s+/)) {
		let rest = sentence.trim();
		while (rest) {
			let piece = rest;
			if (rest.length > limit()) {
				const space = rest.lastIndexOf(" ", limit());
				piece = rest.slice(0, space > 0 ? space : limit());
			}
			rest = rest.slice(piece.length).trim();
			piece = piece.trim();
			if (current && current.length + 1 + piece.length > limit()) {
				chunks.push(current);
				current = piece;
			} else {
				current = current ? `${current} ${piece}` : piece;
			}
		}
	}
	if (current) chunks.push(current);
	return chunks;
}

function wavParts(buffer: ArrayBuffer): { fmt: Uint8Array; data: Uint8Array } {
	const bytes = new Uint8Array(buffer);
	const view = new DataView(buffer);
	const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
	if (bytes.length < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("tts_bad_wav");
	let fmt: Uint8Array | null = null;
	for (let at = 12; at + 8 <= bytes.length; ) {
		const size = view.getUint32(at + 4, true);
		const body = bytes.subarray(at + 8, Math.min(at + 8 + size, bytes.length));
		if (tag(at) === "fmt ") fmt = body;
		else if (tag(at) === "data" && fmt) return { fmt, data: body };
		at += 8 + size + (size & 1);
	}
	throw new Error("tts_bad_wav");
}

/** 같은 형식(fmt)의 WAV 여러 개를 data 만 이어 붙여 WAV 하나로 만듭니다. */
export function concatWav(buffers: ArrayBuffer[]): ArrayBuffer {
	const parts = buffers.map(wavParts);
	const fmt = parts[0]?.fmt;
	if (!fmt) throw new Error("tts_no_audio");
	if (parts.some((p) => p.fmt.length !== fmt.length || p.fmt.some((b, i) => b !== fmt[i]))) throw new Error("tts_wav_format_mismatch");
	const dataLength = parts.reduce((sum, p) => sum + p.data.length, 0);
	const out = new Uint8Array(20 + fmt.length + 8 + dataLength + (dataLength & 1));
	const view = new DataView(out.buffer);
	const put = (at: number, tag: string) => out.set([...tag].map((c) => c.charCodeAt(0)), at);
	put(0, "RIFF");
	view.setUint32(4, out.length - 8, true);
	put(8, "WAVE");
	put(12, "fmt ");
	view.setUint32(16, fmt.length, true);
	out.set(fmt, 20);
	put(20 + fmt.length, "data");
	view.setUint32(24 + fmt.length, dataLength, true);
	let at = 28 + fmt.length;
	for (const p of parts) {
		out.set(p.data, at);
		at += p.data.length;
	}
	return out.buffer;
}

export function speakableText(markdown: string, maxChars = 1000): string {
	const text = markdown
		.replace(/^[ \t]{0,3}>[ \t]*Ask:.*(?:\n[ \t]{0,3}>.*)*/gm, "")
		.replace(/```[\s\S]*?```/g, " 코드 생략. ")
		.replace(/`([^`]*)`/g, "$1")
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
		.replace(/[*_~|]/g, "")
		.replace(/\s+/g, " ")
		.trim();
	return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
}
