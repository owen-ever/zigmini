import { localRequest } from "../../local-request.ts";

export interface SttProvider {
	readonly name: string;
	transcribe(audio: Blob, options: SttOptions): Promise<string>;
}

export interface SttOptions {
	language: string;
	filename: string;
	prompt?: string;
}

export class OpenAiCompatibleStt implements SttProvider {
	readonly name = "openai-compatible";

	constructor(
		private readonly baseUrl: string,
		private readonly token: string | null,
	) {}

	async transcribe(audio: Blob, options: SttOptions): Promise<string> {
		const form = new FormData();
		form.append("file", audio, options.filename);
		form.append("language", options.language);
		if (options.prompt) form.append("prompt", options.prompt);
		form.append("response_format", "json");
		const headers: Record<string, string> = {};
		if (this.token) headers.Authorization = `Bearer ${this.token}`;
		const res = await localRequest(`${this.baseUrl.replace(/\/$/, "")}/audio/transcriptions`, { method: "POST", body: form, headers });
		if (!res.ok) throw new Error(`stt_failed:${res.status}`);
		const body = (await res.json()) as { text?: unknown };
		if (typeof body.text !== "string") throw new Error("stt_bad_response");
		return body.text;
	}
}

export function createSttProvider(provider: string, baseUrl: string, token: string | null): SttProvider {
	switch (provider) {
		case "openai-compatible":
			return new OpenAiCompatibleStt(baseUrl, token);
		default:
			throw new Error(`unknown_stt_provider:${provider}`);
	}
}
