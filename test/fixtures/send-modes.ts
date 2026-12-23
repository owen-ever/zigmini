import { omoUnderTest } from "./contract-engine.ts";
import { RuntimeWorld } from "./attachments/runtime/world.ts";

// Ultra send and Swarm send (work 013ff0d3) against a real isolated gateway, the pinned engine and the scripted model. Each turn is
// sent as the web page sends it; what is reported is read back from the request that reached the model.

/** What the model got for one sent message: the skills the engine expanded, and the parts of the message that came with them. */
export interface ModeTurn {
	readonly skills: readonly string[];
	/** The skill bodies are the SKILL.md texts, so they are longer than any wording around them. */
	readonly skillChars: number;
	/** A skill command the engine left as text: it stands at the start of a line, unlike one inside a quoted message's JSON. */
	readonly command: boolean;
	readonly text: boolean;
	readonly reference: boolean;
	readonly document: boolean;
	readonly handoff: boolean;
	readonly images: number;
}

type Part = { readonly type?: string; readonly text?: string };
type Message = { readonly role: string; readonly content: string | readonly Part[] };
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=";

export async function startSendModes(options: { readonly gatewayEntry?: () => string } = {}) {
	const world = await RuntimeWorld.start("ocr", { omoBin: omoUnderTest(), modelInput: ["text", "image"], ...options });
	const socket = async () => { await world.open("main", world.draft()); return world.web.connect(); };
	const web = await socket().catch(async (error: unknown) => { await world.stop(); throw error; });

	/** Sends one message to main and reads the model's request for it; `mark` is the unique word of the text. */
	async function turn(mark: string, text: string, extra: { attachments?: string[]; references?: number[]; images?: string[] } = {}): Promise<ModeTurn & { readonly seq: number; readonly stored: string }> {
		const after = web.events.length, from = world.requests().length;
		const { attachments = [], ...rest } = extra;
		if (attachments.length) world.send("main", text, attachments, crypto.randomUUID(), world.web, rest);
		else web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text, ...rest } }));
		const user = await web.wait((e) => e.type === "message.user" && String((e.data as { text?: unknown }).text).includes(mark), after, 60_000);
		const started = await web.wait((e) => e.type === "turn.started" && (e.data as { input_ref?: { message_seq?: number } }).input_ref?.message_seq === user.seq, after, 90_000);
		await web.wait((e) => e.type === "turn.completed", web.events.indexOf(started) + 1, 90_000);
		// The turn's own request comes first and carries tools; side requests (a title, a summary, a memory review) quote the transcript later.
		const own = world.requests().slice(from).filter((request) => Array.isArray(request.body.tools) && request.body.tools.length > 0);
		const messages = own.flatMap((request) => (request.body.messages ?? []) as Message[]);
		const sent = messages.filter((message) => message.role === "user" && textOf(message).includes(mark))[0];
		if (!sent) throw new Error(`model_request_missing:${mark}`);
		const seen = textOf(sent);
		const bodies = [...seen.matchAll(/<skill-instruction name="([^"]+)"[^>]*>([\s\S]*?)<\/skill-instruction>/g)];
		return {
			seq: Number(user.seq), stored: String((user.data as { text: string }).text),
			skills: bodies.map((body) => body[1]!), skillChars: bodies.reduce((sum, body) => sum + body[2]!.length, 0),
			command: /^\/skill:/m.test(seen), text: seen.includes(mark),
			reference: seen.includes("[참조 메시지:"), document: seen.includes("[첨부 문서:"), handoff: seen.includes("ZGW_WORK_STATE"),
			images: JSON.stringify(sent.content).split('"inlineMime":"image/').length - 1,
		};
	}

	return {
		world, web, turn,
		async commands(): Promise<string[]> {
			const list = await (await world.web.get("/api/commands?conv=main")).json() as { name: string; source: string }[];
			return list.filter((command) => command.source === "skill").map((command) => command.name);
		},
		async document(name: string, text: string): Promise<string> {
			world.files.file(name, text);
			const { attachmentId } = await world.pick("main", world.draft(), name);
			const status = await world.settled(attachmentId);
			if (status.state !== "ready") throw new Error(`document_not_ready:${String(status.state)}`);
			return attachmentId;
		},
		async image(): Promise<string> {
			const form = new FormData();
			form.append("image", new File([Buffer.from(PIXEL, "base64")], "pixel.png", { type: "image/png" }));
			const response = await fetch(`${world.server.webUrl}/api/upload`, { method: "POST", body: form });
			const body = await response.json() as { name?: string };
			if (!response.ok || !body.name) throw new Error(`upload_refused:${response.status}`);
			return body.name;
		},
		/** A new session of main; its first message carries the handoff memo of the old one. */
		async rotate(): Promise<void> {
			const rotated = web.wait((e) => e.conv === "main" && e.type === "session.rotated", web.events.length, 60_000);
			web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
			await rotated;
		},
	};
}

function textOf(message: Message): string {
	return typeof message.content === "string" ? message.content : message.content.filter((part) => typeof part.text === "string").map((part) => part.text).join("\n");
}
