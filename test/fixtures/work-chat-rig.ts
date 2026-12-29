import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { freePort, isolatedBridgeEnvironment, startHarness, waitForLine, within, type HarnessOptions } from "../contract/harness.ts";
import { connectSocket } from "../contract/question-notifications.harness.ts";
import type { WorkChatRow, WorkChatWork } from "../../src/work-chat.ts";
import { testTrashEnv } from "./owned-temp.ts";

// Work 5417268e: the real gateway, bridge and engine on an isolated home with the fake model. It is the
// shipped entry with the shipped page.
const ROOT = new URL("../..", import.meta.url).pathname;

/** Polls a state of another process, bounded; the state itself is what ends the wait. */
export async function until<T>(label: string, read: () => T | Promise<T>, ms = 30_000): Promise<NonNullable<T>> {
	for (const end = Date.now() + ms; ; await Bun.sleep(50)) {
		const value = await read();
		if (value) return value as NonNullable<T>;
		if (Date.now() > end) throw new Error(`timeout: ${label}`);
	}
}

interface Entry { readonly type: string; readonly message?: { readonly role: string; readonly content: string | { readonly type: string; readonly text?: string }[] } }
const textOf = ({ message }: Entry): string => typeof message?.content === "string" ? message.content : (message?.content ?? []).map((part) => part.text ?? "").join("\n");

export async function bootWorkChat(options: HarnessOptions = {}) {
	const port = freePort(), lanPort = freePort();
	const base = `http://127.0.0.1:${port}`;
	const h = await startHarness({ workUrl: base, ...options });
	const root = dirname(h.home), gatewayHome = join(root, "gateway-home"), mediaDir = join(gatewayHome, "media");
	for (const dir of ["data", "transcripts", "media", "run"]) mkdirSync(join(gatewayHome, dir), { recursive: true });
	const env = {
		...Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key))),
		HOME: join(root, "home"), ZIGMINI_HOME: gatewayHome, ZGW_HOME: gatewayHome, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(lanPort),
		ZGW_WEB_DIR: join(ROOT, "web"), ZGW_MEDIA_DIR: mediaDir, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"), ZGW_OMO_URL: h.url,
		ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_AGENT_DIR: h.agentDir, ZGW_OMO_PERMISSION_PRESET: "full-access",
		// What the gateway would otherwise share with an installed one: the name of its launchd agents and Bun's global folder.
		ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.test-work-chat", BUN_INSTALL: join(root, "bun"),
		ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000", ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9", ...testTrashEnv(join(root, "test-trash")),
	};
	const logs: string[] = [];
	const connect = async () => {
		const screen = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		screen.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
		return screen;
	};
	const launch = async () => {
		const proc = Bun.spawn(["bun", "src/main.ts"], { cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		try {
			await waitForLine(proc, /zigmini-gateway listening on/, "gateway", 60_000, (text) => logs.push(text)).ready;
			const web = await connect();
			await until("the engine is ready", () => web.events.some((e) => (e.type === "state.snapshot" && (e.data as { omo?: string }).omo === "ready") ||
				(e.type === "omo.status" && (e.data as { status?: string }).status === "ready")), 60_000);
			return { proc, web };
		} catch (error) {
			proc.kill("SIGKILL");
			await proc.exited;
			throw error;
		}
	};
	// Whoever boots gets nothing to close when the gateway does not start, so what runs beside it ends here.
	let gateway = await launch().catch(async (error: unknown) => {
		await h.stop();
		throw error;
	});
	const request = async (path: string, body?: unknown) => {
		const response = await fetch(base + path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
		const text = await response.text();
		return { status: response.status, text, body: (response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : null) as Record<string, any> | null };
	};
	const toMain = (text: string) => gateway.web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
	/** The model requests of main's session: each one is a turn, or a step of one, that main woke for. */
	const mainAsked = () => h.fakeModelRequests().filter((r) => r.tools.includes("zgw_work_start"));
	const board = async () => (await request("/api/work-status")).body!.items as { kind: string; id: string; title: string; state: string; updatedAt: string; waitingFor?: string }[];
	const state = async (id: string) => (await board()).find((item) => item.id === id)?.state;
	// Beside a session file lies the folder with its tool results, under the same start of the name.
	const file = (id: string) => readdirSync(h.sessionDir).filter((name) => name.startsWith("zgw-work-") && name.endsWith(".jsonl")).map((name) => join(h.sessionDir, name))
		.find((path) => readFileSync(path, "utf8").includes(`\\"work_id\\":\\"${id}\\"`));
	/** Nothing yet for a work whose session has not taken its first command. */
	const entries = (id: string): Entry[] => {
		const path = file(id);
		return path ? readFileSync(path, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [];
	};
	/** Main's turn is over. With an unknown work the gateway knows no state of main either, so that is not only "idle". */
	const mainRests = async () => ![undefined, "running"].includes(await state("main"));
	// A work can only start from main's open session.
	toMain("ZGW_TEST_MAIN_PING READY");
	await until("main's session is open", async () => mainAsked().length > 0 && await mainRests());
	const mainPath = join(h.sessionDir, "zgw-main.jsonl");
	let serial = 0;
	return {
		h, root, base, port, logs, mediaDir, request, toMain, mainAsked, board, state, entries, connect, web: () => gateway.web,
		/**
		 * main starts a work; returns the work's id. This is the call main's tool makes, without a turn of main: the fake model would answer
		 * every later report with the long result of that tool again, and the engine asks once more after a long repeated answer.
		 */
		async start(instructions: string, cwd = h.workDir): Promise<string> {
			const response = await fetch(`${base}/internal/work`, { method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
				body: JSON.stringify({ operation: "start", sourceSessionPath: mainPath, requestKey: JSON.stringify([mainPath, `start_${++serial}`]),
					payload: { title: `chat-${serial}`, goal: "talk", cwd, instructions } }) });
			if (!response.ok) throw new Error(`start: ${response.status} ${await response.text()}`);
			return ((await response.json()) as { work: { id: string } }).work.id;
		},
		/** A text put into the work's session past the gateway, for what the fake model does only on a plain text (its tool calls). */
		async raw(id: string, text: string): Promise<void> {
			const { sessionId } = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: file(id)!, cwd: h.workDir });
			await h.omo.command("prompt", { sessionId, message: text, streamingBehavior: "steer" });
		},
		write: (id: string, text: string, extra: Record<string, unknown> = {}) => request(`/api/works/${id}/chat/messages`, { id: crypto.randomUUID(), text, ...extra }),
		stop: (id: string, what: "answer" | "work") => request(`/api/works/${id}/chat/stop`, { id: crypto.randomUUID(), what }),
		/** A screen that shows this work. */
		async look(id: string) {
			const screen = await connect();
			screen.socket.send(JSON.stringify({ type: "work.chat.open", data: { workId: id } }));
			const mine = () => screen.events.filter((e) => e.conv === `work:${id}`);
			await until("the page of the work", () => mine().some((e) => e.type === "work.chat.page"));
			const rows = (): WorkChatRow[] => {
				const known = new Map<string, WorkChatRow>();
				for (const { type, data } of mine() as { type: string; data: { rows?: WorkChatRow[]; row?: WorkChatRow } }[]) {
					for (const row of type === "work.chat.page" ? data.rows! : type === "work.chat.row" ? [data.row!] : []) known.set(row.id, row);
				}
				return [...known.values()];
			};
			const work = () => (mine().filter((e) => e.type === "work.chat.page" || e.type === "work.chat.work").at(-1)!.data as { work: WorkChatWork }).work;
			return { ...screen, mine, rows, work, message: (seq: number) => rows().find((row) => row.type === "user" && row.seq === seq) as Extract<WorkChatRow, { type: "user" }> | undefined,
				bytes: () => mine().reduce((sum, e) => sum + JSON.stringify(e).length, 0) };
		},
		/** How often the command with this number is in the work's conversation. */
		envelopes: (id: string, seq: number) => entries(id).filter((entry) => entry.message?.role === "user" && textOf(entry).includes(`"command_seq":${seq},`)).length,
		answers: (id: string, text: string) => entries(id).filter((entry) => entry.message?.role === "assistant" && textOf(entry).includes(text)).length,
		/**
		 * Everything main was asked since `before`, after one plain message of the user to main: when nothing else woke main, that is exactly
		 * the one request with this message.
		 */
		async mainAfter(before: number): Promise<{ readonly turns: number; readonly text: string }> {
			const mark = `PING_${++serial}`;
			toMain(`ZGW_TEST_MAIN_PING ${mark}`);
			await until(`main reads ${mark}`, () => mainAsked().some((r) => r.userMessages.at(-1)?.includes(mark)));
			await until("main rests", mainRests);
			return { turns: mainAsked().length - before, text: mainAsked().at(-1)!.userMessages.at(-1)! };
		},
		/** A work whose tool call number `hold` waits until release(). */
		steps(name: string, hold: number) {
			const dir = join(root, name), gate = join(dir, `hold-tool-${hold}`), log = join(dir, "steps");
			mkdirSync(dir, { recursive: true });
			writeFileSync(gate, "");
			return { instructions: `fixture:steps:${dir}`, count: () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").length : 0, release: () => rmSync(gate, { force: true }) };
		},
		/** `between` runs after the old gateway has ended and before the new one starts. */
		async restart(between?: () => Promise<void>): Promise<void> {
			await gateway.web.close();
			gateway.proc.kill("SIGTERM");
			await within(gateway.proc.exited, "gateway exit", 30_000);
			await between?.();
			gateway = await launch();
		},
		/** The engine lets go of the work's session. A session it holds open takes messages also without its folder. */
		async closeSession(id: string, cwd: string): Promise<void> {
			const { sessionId } = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: file(id), cwd });
			await h.omo.command("close_session", { sessionId });
		},
		async close(): Promise<void> {
			await gateway.web.close();
			if (gateway.proc.exitCode === null) gateway.proc.kill("SIGTERM");
			await within(gateway.proc.exited, "gateway exit", 30_000);
			await h.stop();
		},
	};
}
export type WorkChatRig = Awaited<ReturnType<typeof bootWorkChat>>;
