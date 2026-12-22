import { afterAll, expect, test } from "bun:test";
import { OpenAiCompatibleTts, speakableText, splitForTts } from "../../src/adapters/voice/tts.ts";

function wav(data: number[]): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(44 + data.length);
	const view = new DataView(out.buffer);
	const put = (at: number, tag: string) => out.set([...tag].map((c) => c.charCodeAt(0)), at);
	put(0, "RIFF");
	view.setUint32(4, 36 + data.length, true);
	put(8, "WAVE");
	put(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, 24000, true);
	view.setUint32(28, 48000, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	put(36, "data");
	view.setUint32(40, data.length, true);
	out.set(data, 44);
	return out;
}

const received: Record<string, unknown>[] = [];
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch(req) {
		if (new URL(req.url).pathname !== "/v1/audio/speech") return new Response("nope", { status: 404 });
		received.push((await req.json()) as Record<string, unknown>);
		const n = received.length;
		return new Response(wav([n, n]), { headers: { "content-type": "audio/wav" } });
	},
});
afterAll(() => server.stop(true));

const options = { baseUrl: "", token: null, model: "m1", language: "korean", voice: null };

test("openai-compatible tts posts model, language and text, returns audio", async () => {
	received.length = 0;
	const tts = new OpenAiCompatibleTts({ ...options, baseUrl: `http://127.0.0.1:${server.port}/v1/` });
	const audio = await tts.synthesize("안녕");
	expect(received).toEqual([{ model: "m1", input: "안녕", language: "korean", response_format: "wav" }]);
	expect(audio.contentType).toBe("audio/wav");
	expect(new Uint8Array(audio.body)).toEqual(wav([1, 1]));
});

test("long text is synthesized sentence-chunk by chunk and joined into one wav", async () => {
	received.length = 0;
	const tts = new OpenAiCompatibleTts({ ...options, baseUrl: `http://127.0.0.1:${server.port}/v1` });
	const first = `${"가".repeat(150)}.`;
	const second = `${"나".repeat(150)}.`;
	const audio = await tts.synthesize(`${first} ${second}`);
	expect(received.map((r) => r.input)).toEqual([first, second]);
	expect(new Uint8Array(audio.body)).toEqual(wav([1, 1, 2, 2]));
});

test("openai-compatible tts surfaces upstream failure", async () => {
	const tts = new OpenAiCompatibleTts({ ...options, baseUrl: `http://127.0.0.1:${server.port}/nope` });
	await expect(tts.synthesize("x")).rejects.toThrow("tts_failed:404");
});

test("splitForTts packs sentences, keeps decimals, and cuts overlong sentences at spaces", () => {
	expect(splitForTts("하나. 둘! 셋? 1.5초 걸림.", 10)).toEqual(["하나. 둘! 셋?", "1.5초 걸림."]);
	expect(splitForTts("가나다 라마바 사아자 차카타", 8)).toEqual(["가나다 라마바", "사아자 차카타"]);
	expect(splitForTts("가".repeat(12), 5)).toEqual(["가가가가가", "가가가가가", "가가"]);
	expect(splitForTts("")).toEqual([]);
});

test("splitForTts keeps the first chunk short so the first sound starts early", () => {
	expect(splitForTts("하나 둘. 셋 넷 다섯. 여섯.", 100, 5)).toEqual(["하나 둘.", "셋 넷 다섯. 여섯."]);
	expect(splitForTts("가나 다라 마바 사아.", 100, 5)).toEqual(["가나 다라", "마바 사아."]);
});

test("speakableText skips the Ask/Now/Next status block but keeps other quotes", () => {
	expect(speakableText("> Ask: 요청. For you: 결과.\n> Now: 없음. Next: 없음.\n\n**본문** 입니다.\n\n> 다른 인용")).toBe("본문 입니다. 다른 인용");
});

test("speakableText strips markdown and caps length", () => {
	expect(speakableText("## 제목\n- **굵게** `code`\n```ts\nx()\n```\n[링크](http://a)")).toBe("제목 굵게 code 코드 생략. 링크");
	expect(speakableText("가".repeat(20), 5)).toBe("가가가가가…");
});
