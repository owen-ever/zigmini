import { readFileSync } from "node:fs";
import { parseWorkEnvelope } from "../../src/work-envelope.ts";
import { omoUnderTest } from "./contract-engine.ts";
import { RuntimeWorld } from "./attachments/runtime/world.ts";

// Ultra send and Swarm send (work 013ff0d3) against a real isolated gateway, the pinned engine and the scripted model. Each turn is
// sent as the web page sends it; what is reported is read back from the request that reached the model. The model plays main: a line
// `T11_SCRIPT {"calls": [...]}` in the message names the tools it calls (test/fixtures/attachments/runtime/model.ts).

/** What the model got for one message: the skills the engine expanded, and the parts of the message that came with them. */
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
	/** The mode the gateway's directive names, or null without a directive. */
	readonly directive: string | null;
	/** The plugin's ultrawork directive, from the skill or from its keyword rule. */
	readonly ultrawork: boolean;
}
export type Call = { readonly name: string; readonly args: Readonly<Record<string, unknown>> };
export interface Extra { readonly attachments?: string[]; readonly references?: number[]; readonly images?: string[]; readonly mode?: string; readonly calls?: readonly Call[] }

type Part = { readonly type?: string; readonly text?: string };
type Message = { readonly role: string; readonly content: string | readonly Part[] };
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=";

export async function startSendModes(options: { readonly gatewayEntry?: () => string } = {}) {
	const world = await RuntimeWorld.start("ocr", { omoBin: omoUnderTest(), modelInput: ["text", "image"], ...options,
		// Main starts works itself, so no permission card may hold its tool calls.
		env: { ZGW_OMO_PERMISSION_PRESET: "full-access" } });
	const socket = async () => { await world.open("main", world.draft()); return world.web.connect(); };
	const web = await socket().catch(async (error: unknown) => { await world.stop(); throw error; });

	const requestsFrom = (from: number): Message[][] => world.requests().slice(from)
		// The turn's own request comes first and carries tools; side requests (a title, a summary, a memory review) quote the transcript later.
		.filter((request) => Array.isArray(request.body.tools) && request.body.tools.length > 0).map((request) => (request.body.messages ?? []) as Message[]);

	/** A timeout names the message and the events that did come. */
	const late = (mark: string, what: string, after: number) => (error: unknown): never => {
		throw new Error(`${what}_missing:${mark}: ${String(error)}; ${web.events.slice(after).map((e) => `${e.conv ?? "-"}/${e.type}`).join(" ").slice(-900)}`);
	};

	/** Sends one message to main and reads the model's request for it; `mark` is the unique word of the text. */
	async function turn(mark: string, words: string, extra: Extra = {}): Promise<ModeTurn & { readonly seq: number; readonly stored: Readonly<Record<string, unknown>>; readonly answers: readonly string[] }> {
		const after = web.events.length, from = world.requests().length;
		const { attachments = [], calls, ...rest } = extra;
		const text = calls ? `${words}\nT11_SCRIPT ${JSON.stringify({ calls })}` : words;
		if (attachments.length) world.send("main", text, attachments, crypto.randomUUID(), world.web, rest);
		else web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text, ...rest } }));
		const user = await web.wait((e) => e.type === "message.user" && String((e.data as { text?: unknown }).text).includes(mark), after, 60_000);
		const started = await web.wait((e) => e.type === "turn.started" && (e.data as { input_ref?: { message_seq?: number } }).input_ref?.message_seq === user.seq, after, 90_000).catch(late(mark, "turn.started", after));
		await web.wait((e) => e.type === "turn.completed", web.events.indexOf(started) + 1, 90_000).catch(late(mark, "turn.completed", after));
		// A work main started in this turn sends its own requests, and its first command quotes the same words.
		const own = requestsFrom(from).filter((messages) => !messages.some((message) => message.role === "user" && textOf(message).includes("ZGW_WORK_COMMAND ")));
		const sent = own.flat().find((message) => message.role === "user" && textOf(message).includes(mark));
		if (!sent) throw new Error(`model_request_missing:${mark}`);
		// The tool results main got after the message, oldest first: the last request that holds the message carries them all. A later
		// report of the work can quote the same words, so the message's first place counts.
		const last = own.filter((messages) => messages.some((message) => message.role === "user" && textOf(message).includes(mark))).at(-1) ?? [];
		const at = last.map((message) => message.role === "user" && textOf(message).includes(mark)).indexOf(true);
		return { ...seen(sent, mark), seq: Number(user.seq), stored: user.data as Record<string, unknown>,
			answers: last.slice(at + 1).filter((message) => message.role === "tool").map(textOf) };
	}

	/** Waits for the work whose first command holds `mark`, and reads what its session's model got; `count` works must exist for it. */
	async function work(mark: string): Promise<{ readonly input: ModeTurn; readonly payload: Readonly<Record<string, unknown>>; readonly ids: readonly string[]; readonly readable: boolean }> {
		const begins = (value: unknown) => JSON.stringify(value ?? "").includes("ZGW_WORK_COMMAND") && JSON.stringify(value).includes(mark);
		const got = await world.server.waitRpc(`work ${mark}`, (e) => e.type === "message_end" && e.sessionId !== world.server.mainSessionId && begins(e.message), 0, 90_000);
		await world.server.waitRpc(`work ${mark} answered`, (e) => e.type === "message_end" && e.sessionId === got.sessionId && (e.message as { role?: string } | undefined)?.role === "assistant",
			world.server.rpcEvents.indexOf(got) + 1, 90_000);
		const firsts = requestsFrom(0).flat().filter((message) => message.role === "user" && textOf(message).includes("ZGW_WORK_COMMAND ") && textOf(message).includes(mark));
		const envelopes = firsts.map((message) => JSON.parse(/ZGW_WORK_COMMAND (\{.*\})/.exec(textOf(message))![1]!) as { work_id: string; payload: Record<string, unknown> });
		if (!firsts[0] || !envelopes[0]) throw new Error(`work_request_missing:${mark}`);
		// The session's stored message is what the report tool and the git guard read the command from.
		const readable = parseWorkEnvelope(textOf(got.message as Message))?.work_id === envelopes[0].work_id;
		return { readable, input: seen(firsts[0], mark), payload: envelopes[0].payload, ids: [...new Set(envelopes.map((envelope) => envelope.work_id))] };
	}

	return {
		world, web, turn, work,
		/** Whether main's session holds a goal entry. */
		mainGoal: (): boolean => /"customType":"[^"]*goal[^"]*"/.test(readFileSync(world.server.mainPath, "utf8")),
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
		/** A new session of main; its first message carries the handoff memo of the old one. A refusal (main answers something) fails at once. */
		async rotate(): Promise<void> {
			const answered = web.wait((e) => e.conv === "main" && (e.type === "session.rotated" || e.type === "error"), web.events.length, 60_000);
			web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
			const answer = await answered;
			if (answer.type === "error") throw new Error(`rotate_refused:${JSON.stringify(answer.data)}`);
		},
	};
}

function seen(message: Message, mark: string): ModeTurn {
	const text = textOf(message);
	const bodies = [...text.matchAll(/<skill-instruction name="([^"]+)"[^>]*>([\s\S]*?)<\/skill-instruction>/g)];
	return {
		skills: bodies.map((body) => body[1]!), skillChars: bodies.reduce((sum, body) => sum + body[2]!.length, 0),
		command: /^\/skill:/m.test(text), text: text.includes(mark),
		reference: text.includes("[참조 메시지:"), document: text.includes("[첨부 문서:"), handoff: text.includes("ZGW_WORK_STATE"),
		images: JSON.stringify(message.content).split('"inlineMime":"image/').length - 1,
		directive: /\[전송 방식 (\w+):/.exec(text)?.[1] ?? null, ultrawork: text.includes("<ultrawork-mode>"),
	};
}

function textOf(message: Message): string {
	return typeof message.content === "string" ? message.content : message.content.filter((part) => typeof part.text === "string").map((part) => part.text).join("\n");
}
