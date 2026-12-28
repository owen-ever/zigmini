// Work 0f5a41be: while an ultra work waits for a long command, who is woken how often? The same cases run on several trees with the real gateway
// process, bridge and engine; only the model is scripted. The engine looks at a waiting goal every 270 seconds; here that time is `backstop`
// seconds, and the watcher's times are shortened by the same factor. With 270 nothing is shortened.
// Run: bun cases.ts <out folder> <backstop seconds> <cases at once> <case,case,...> <label>=<tree> [<label>=<tree> ...]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { InboxDevice, InboxServer, InboxSocket } from "../../../../test/fixtures/inbox-server.ts";
import type { Envelope } from "../../../../src/protocol.ts";
import { cell, mainSessions, modelControl, until } from "../../../../test/fixtures/main-watch-rig.ts";

const [outArg, backstopArg, atOnceArg, casesArg, ...treeArgs] = process.argv.slice(2);
if (!outArg || !casesArg || treeArgs.length === 0) throw new Error("usage: cases.ts <out> <backstop> <at once> <cases> <label>=<tree> ...");
const OUT = resolve(outArg);
const BACKSTOP = Number(backstopArg);
const REAL = 270;
const scaled = (ms: number) => Math.round(ms * BACKSTOP / REAL);
const MODEL = resolve(import.meta.dir, "../../../../test/fixtures/main-watch-model.ts");
mkdirSync(OUT, { recursive: true });

interface Call { readonly at: number; readonly actor: string; readonly read: number; readonly write: number; readonly done: number | null; readonly output: number; readonly tool: string | null; readonly summary: string | null }
interface Turn { readonly at: number; readonly by: string }
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const textOf = (content: unknown): string => typeof content === "string" ? content
	: Array.isArray(content) ? content.flatMap((part) => record(part) && typeof part.text === "string" ? [part.text] : []).join("\n") : "";

class Rig {
	readonly model: ReturnType<typeof modelControl>;
	private readonly links: InboxSocket[] = [];
	private device!: InboxDevice;
	private web!: InboxSocket;
	private readonly flags = new Set<string>();

	private constructor(readonly server: InboxServer, private readonly clean: (server: InboxServer, sockets: readonly InboxSocket[], release: () => Promise<void>) => Promise<void>,
		private readonly open: (url: string) => Promise<InboxSocket>) {
		this.model = modelControl(server);
	}

	static async start(tree: string, env: Readonly<Record<string, string>> = {}): Promise<Rig> {
		const { startInboxServer, connectInboxSocket, cleanupInbox } = await import(join(tree, "test/fixtures/inbox-server.ts"));
		const times = { ZGW_TEST_WATCH_STALL_MS: 600_000, ZGW_TEST_WATCH_OUTSIDE_SLOT_MS: 9_000_000, ZGW_WATCH_UNRESPONSIVE_MS: 600_000, ZGW_WATCH_BROKEN_AFTER_MS: 1_200_000, ZGW_WATCH_REPORT_REQUEST_MS: 600_000, ZGW_WATCH_REPORT_RESPONSE_MS: 600_000,
			// A new session of main waits this long for what still runs in the background of the old one.
			ZGW_SESSION_TAKEOVER_WAIT_MS: 300_000 };
		const server: InboxServer = await startInboxServer({
			modelFixture: MODEL, gatewayEntry: () => join(tree, "test/fixtures/watch-short-gateway.ts"),
			env: { ZGW_OMO_PERMISSION_PRESET: "full-access", ...Object.fromEntries(Object.entries(times).map(([name, ms]) => [name, String(scaled(ms))])), ...env },
			prepare(harness: { agentDir: string }) {
				if (BACKSTOP === REAL) return;
				const file = join(harness.agentDir, "settings.json");
				writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), promptCache: { goalBackstopMaxSeconds: BACKSTOP } }));
			},
		});
		const rig = new Rig(server, cleanupInbox, connectInboxSocket);
		rig.device = await server.pair();
		await rig.connect();
		// The phone setting under which every answer rings. With the default setting only cards ring, so this is the most a person can hear.
		const set = await fetch(`${server.webUrl}/api/settings/notifications`, { method: "PUT", headers: { "content-type": "application/json", origin: server.webUrl }, body: JSON.stringify({ mode: "all-replies" }) });
		if (!set.ok) throw new Error(`notification setting: ${set.status} ${await set.text()}`);
		return rig;
	}

	async connect(): Promise<void> {
		this.web = await this.open(`${this.server.webUrl.replace("http:", "ws:")}/ws`);
		const phone = await this.device.connect(true);
		// Receipts, as the app sends them: an answer without one is delivered again after a restart and would count twice.
		phone.socket.addEventListener("message", (message) => {
			const event = JSON.parse(String(message.data)) as Envelope;
			if (event.type === "reply.notification") phone.socket.send(JSON.stringify({ type: "reply.notification.ack", data: { id: (event.data as { id: string }).id } }));
		});
		phone.socket.send(JSON.stringify({ type: "hello", data: { client: "android", version: "test" } }));
		this.links.push(this.web, phone);
	}

	private events(): Envelope[] {
		return [...new Map(this.links.flatMap((link) => link.events).map((event) => [`${event.type}:${event.type === "reply.notification" ? (event.data as { id: string }).id : event.id}`, event])).values()];
	}

	/** The owner writes `mark` and main does `steps`. Resolves with the time at which that turn ended. */
	async owner(mark: string, steps: readonly unknown[], works: Readonly<Record<string, readonly unknown[]>>, ultra: boolean): Promise<number> {
		await this.model.rules({ [`main|${mark}`]: [...steps, { text: `${mark} handed over` }], ...works });
		const from = this.server.rpcWire.length;
		this.web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: mark, ...(ultra ? { mode: "ultra" } : {}) } }));
		const frame = (label: string, match: (frame: Record<string, unknown>) => boolean, start: number) => until(this.server, label, () => {
			const sessions = mainSessions(this.server);
			const index = this.server.rpcWire.findIndex(({ direction, frame }, at) => at >= start && direction === "native-to-gateway" && sessions.has(String(frame.sessionId)) && match(frame));
			return index === -1 ? null : index + 1;
		}, 120_000);
		const said = await frame(`${mark} handed over`, (one) => one.type === "message_end" && JSON.stringify(one.message).includes(`${mark} handed over`), from);
		return this.server.rpcWire[await frame(`end of ${mark}`, (one) => one.type === "agent_end", said) - 1]!.at;
	}

	async rotate(): Promise<void> {
		const mark = this.web.events.length;
		this.web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main", force: true }));
		const answer = await this.web.wait((event) => (event.type === "session.rotated" || event.type === "error") && event.conv === "main", mark, 90_000).catch(() => {
			const told = this.web.events.slice(mark).filter((event) => event.type === "notice").map((event) => JSON.stringify(event.data).slice(0, 400));
			throw new Error(`no new session within 90 seconds; notices: ${told.join(" | ") || "none"}`);
		});
		if (answer.type !== "session.rotated") throw new Error(`rotation refused: ${JSON.stringify(answer.data)}`);
	}

	async restart(): Promise<void> {
		for (const link of this.links.slice(-2)) await link.close();
		await this.server.restart();
		await this.connect();
	}

	/** The owner writes to main and nothing waits for the answer. */
	async say(text: string): Promise<number> {
		await this.model.rules({ [`main|${text}`]: [{ text: `Answer to ${text}` }] });
		this.web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
		return Date.now();
	}

	/** Lets the background command number `step` of the work end. */
	go(work: string, step = 1): number {
		const flag = join(this.server.harness.workDir, `${work}-${step}.flag`);
		writeFileSync(flag, "");
		this.flags.delete(flag);
		return Date.now();
	}

	/** The work starts a background command that ends only when `go` says so, as a long test run in the heavy slot does. */
	long(work: string, step = 1) {
		const flag = join(this.server.harness.workDir, `${work}-${step}.flag`);
		this.flags.add(flag);
		return cell(`const r = await tool.bash({ command: ${JSON.stringify(`until [ -f "${flag}" ]; do sleep 0.2; done; echo GO-${work}-${step}`)}, run_in_background: true }); print("runs in the background");`);
	}

	/** What started each turn of these sessions. */
	private turns(wanted: (path: string) => boolean): Turn[] {
		const opens = new Map<string, string>();
		const paths = new Map<string, string>();
		const turns: { at: number; session: string; by: string | null }[] = [];
		for (const { direction, at, frame } of this.server.rpcWire) {
			if (direction === "gateway-to-native") {
				if (frame.type === "open_session" && typeof frame.sessionPath === "string") opens.set(String(frame.id), frame.sessionPath);
				continue;
			}
			if (frame.type === "response" && record(frame.data) && typeof frame.data.sessionId === "string") {
				const path = opens.get(String(frame.id));
				if (path !== undefined) paths.set(frame.data.sessionId, path);
			}
			const session = String(frame.sessionId);
			if (!wanted(paths.get(session) ?? "")) continue;
			if (frame.type === "agent_start") turns.push({ at, session, by: null });
			const turn = turns.filter((one) => one.session === session).at(-1);
			if (frame.type !== "message_start" || !turn || turn.by !== null || !record(frame.message)) continue;
			turn.by = typeof frame.message.customType === "string" ? frame.message.customType : String(frame.message.role);
		}
		return turns.map(({ at, by }) => ({ at, by: by ?? "nothing" }));
	}
	mainTurns(): Turn[] { return this.turns((path) => path !== "" && !path.includes("zgw-work-")); }
	workTurns(): Turn[] { return this.turns((path) => path.includes("zgw-work-")); }

	/** Every update handed to main, with the time main's session got it. */
	told(): { readonly at: number; readonly work: string; readonly kind: string; readonly summary: string }[] {
		const sessions = mainSessions(this.server);
		return this.server.rpcWire.flatMap(({ direction, at, frame }) => {
			if (direction !== "native-to-gateway" || frame.type !== "message_start" || !sessions.has(String(frame.sessionId)) || !record(frame.message) || frame.message.customType !== "zgw.work_update") return [];
			const { updates } = JSON.parse(textOf(frame.message.content)) as { updates: { work_id: string; kind: string; summary: string }[] };
			return updates.map((update) => ({ at, work: update.work_id, kind: update.kind, summary: update.summary }));
		});
	}

	/** What the engine sent about one work and what its card showed, from `from` on: seconds and a short name, repeats left out. */
	trace(work: string, path: string, from: number): string[] {
		const session = new Set(this.server.rpcWire.filter(({ direction, frame }) => direction === "native-to-gateway" && frame.type === "response" && record(frame.data) && JSON.stringify(frame.data).includes(path)).map(({ frame }) => String((frame.data as { sessionId?: unknown }).sessionId)));
		const lines = this.server.rpcWire.flatMap(({ direction, at, frame }) => {
			if (direction !== "native-to-gateway" || at < from || !session.has(String(frame.sessionId)) || frame.type === "response") return [];
			const message = record(frame.message) ? frame.message : {};
			const state = record(frame.lifecycle) ? String(frame.lifecycle.state) : "";
			return [{ at, name: [String(frame.type), message.customType ?? message.role, message.stopReason, message.errorMessage, state, frame.name, frame.method, frame.toolName].filter(Boolean).join(" ").slice(0, 160) }];
		});
		const cards = this.events().filter((event) => event.type === "work.status" && Date.parse(event.ts) >= from).flatMap((event) => {
			const item = Object.values(event.data as Record<string, unknown>).flatMap((value) => Array.isArray(value) ? value : []).find((one) => record(one) && one.id === work) as { state?: string; note?: string } | undefined;
			return item ? [{ at: Date.parse(event.ts), name: `CARD ${item.state} ${item.note ?? ""}` }] : [];
		});
		return [...lines, ...cards].sort((a, b) => a.at - b.at).filter((line, index, list) => line.name !== list[index - 1]?.name).map(({ at, name }) => `${seconds(at - from)} ${name}`);
	}

	async calls(): Promise<readonly Call[]> { return (await this.model.state() as unknown as { log: Call[] }).log; }
	async workId(name: string): Promise<string> { return (await this.model.state()).works[name]!.id; }

	/** What happened from `from` to `to`. */
	async count(from: number, to: number) {
		const inside = (at: number) => at >= from && at <= to;
		const main = this.mainTurns().filter((turn) => inside(turn.at));
		const work = this.workTurns().filter((turn) => inside(turn.at));
		const events = this.events().filter((event) => inside(Date.parse(event.ts)));
		const calls = (await this.calls()).filter((call) => inside(call.at));
		const rings = events.filter((event) => event.type === "reply.notification").map((event) => event.data as { workId?: string });
		const tokens = (list: readonly Call[]) => ({ calls: list.length, read: sum(list, (call) => call.read), write: sum(list, (call) => call.write), output: sum(list, (call) => call.output) });
		return {
			seconds: Math.round((to - from) / 1000),
			work_wakes_by_goal: work.filter((turn) => turn.by === "goal-continuation").length,
			main_wakes: main.length, main_wakes_by_goal: main.filter((turn) => turn.by === "goal-continuation").length,
			main_wakes_by: main.map((turn) => turn.by).reduce<Record<string, number>>((all, by) => ({ ...all, [by]: (all[by] ?? 0) + 1 }), {}),
			main_goal_at_s: main.filter((turn) => turn.by === "goal-continuation").map((turn) => Math.round((turn.at - from) / 100) / 10),
			work_goal_at_s: work.filter((turn) => turn.by === "goal-continuation").map((turn) => Math.round((turn.at - from) / 100) / 10),
			chat_texts: events.filter((event) => event.type === "message.final" && event.conv === "main" && String((event.data as { text?: unknown }).text ?? "").trim() !== "").length,
			phone_rings_main: rings.filter((ring) => ring.workId === undefined).length, phone_rings_work: rings.filter((ring) => ring.workId !== undefined).length,
			main_tokens: tokens(calls.filter((call) => call.actor === "main")), work_tokens: tokens(calls.filter((call) => call.actor !== "main")),
		};
	}

	async stop(): Promise<void> {
		for (const flag of this.flags) writeFileSync(flag, "");
		await this.clean(this.server, this.links.slice(-2), async () => { await this.model.releaseAll(); });
	}
}

const sum = (calls: readonly Call[], of: (call: Call) => number) => calls.reduce((all, call) => all + of(call), 0);
const seconds = (ms: number) => Math.round(ms / 10) / 100;
const goal = (objective: string) => ({ tool: "create_goal", args: { objective } });
const start = (rig: Rig, name: string, ultra: boolean) =>
	({ tool: "zgw_work_start", args: { title: name, goal: name, cwd: rig.server.harness.workDir, instructions: `Do ${name}`, ...(ultra ? { mode: "ultra" } : {}) } });
const report = (kind: string, summary: string) => ({ tool: "zgw_work_report", args: { kind, ...(kind === "completed" ? { scope: "work" } : {}), command_seq: 1, summary, details: {} } });
const MAIN_GOAL = goal("Bring the result of the handed over work to the owner");
const WORK_GOAL = goal("Finish the long command and report its result");
const sleepUntil = (at: number) => Bun.sleep(Math.max(0, at - Date.now()));

/** The works of cases 1 to 4 and 9: they start a long command and say that they wait. */
async function waiting(rig: Rig, mark: string, options: { readonly goal: boolean; readonly ultra: boolean; readonly works: readonly string[]; readonly watch?: boolean }): Promise<number> {
	const works = Object.fromEntries(options.works.map((name) => [`work|Do ${name}`, [...(options.ultra ? [WORK_GOAL] : []), rig.long(name), { text: `${name} waits for its command` }]]));
	const watch = cell('await tool.monitor({ description: "a watch of main", command: "sleep 3600", persistent: true }); print("watching");');
	return rig.owner(mark, [...(options.goal ? [MAIN_GOAL] : []), ...options.works.map((name) => start(rig, name, options.ultra)), ...(options.watch ? [watch] : [])], works, options.ultra);
}
const quiet = (looks: number) => async (rig: Rig, options: Parameters<typeof waiting>[2]) => {
	const from = await waiting(rig, "OWNER-ASKS", options);
	const to = from + looks * BACKSTOP * 1000;
	await sleepUntil(to);
	return { window: await rig.count(from, to) };
};
/** Four looks and a half; with the real 270 seconds two and a third. */
const LOOKS = BACKSTOP === REAL ? 2.35 : 4.5;

const CASES: Readonly<Record<string, (rig: Rig) => Promise<Record<string, unknown>>>> = {
	1: (rig) => quiet(LOOKS)(rig, { goal: false, ultra: true, works: ["ALPHA"] }),
	2: (rig) => quiet(LOOKS)(rig, { goal: true, ultra: true, works: ["ALPHA"] }),
	3: (rig) => quiet(LOOKS)(rig, { goal: true, ultra: true, works: ["ALPHA", "BRAVO"] }),
	4: (rig) => quiet(LOOKS)(rig, { goal: true, ultra: false, works: ["ALPHA"] }),
	// Case 2 with a watch that main set itself: something can still wake main, so the engine looks at main's goal every 270 seconds too.
	9: (rig) => quiet(LOOKS)(rig, { goal: true, ultra: true, works: ["ALPHA"], watch: true }),
	/** Every kind of report wakes main at once. */
	async 5(rig) {
		const asks = { tool: "ask_user_question", args: { questions: [{ question: "QUEBEC asks: which one?", header: "Which", multiSelect: false, options: [{ label: "One" }, { label: "Two" }] }], waitForAnswer: false } };
		const from = await rig.owner("OWNER-ASKS", [MAIN_GOAL, start(rig, "PAPA", true), start(rig, "QUEBEC", true), start(rig, "FOXTROT", true)], {
			"work|Do PAPA": [WORK_GOAL, rig.long("PAPA", 1), { text: "PAPA waits" }],
			"work|GO-PAPA-1": [report("progress", "PAPA is half done"), rig.long("PAPA", 2), { text: "PAPA goes on" }],
			"work|GO-PAPA-2": [report("waiting", "PAPA waits for a machine"), rig.long("PAPA", 3), { text: "PAPA waits again" }],
			"work|GO-PAPA-3": [report("completed", "PAPA is ready"), { text: "PAPA is over" }],
			"work|Do QUEBEC": [WORK_GOAL, rig.long("QUEBEC", 1), { text: "QUEBEC waits" }],
			"work|GO-QUEBEC-1": [asks, report("question", "QUEBEC has a question"), rig.long("QUEBEC", 2), { text: "QUEBEC asked" }],
			"work|Do FOXTROT": [WORK_GOAL, rig.long("FOXTROT", 1), { text: "FOXTROT waits" }],
			"work|GO-FOXTROT-1": [report("failed", "FOXTROT could not do it"), { text: "FOXTROT is over" }],
		}, true);
		await sleepUntil(from + 1.3 * BACKSTOP * 1000);
		const delays: Record<string, number | string> = {};
		for (const [kind, work, step, summary] of [["progress", "PAPA", 1, "PAPA is half done"], ["waiting", "PAPA", 2, "PAPA waits for a machine"], ["question", "QUEBEC", 1, "QUEBEC has a question"],
			["failed", "FOXTROT", 1, "FOXTROT could not do it"], ["completed", "PAPA", 3, "PAPA is ready"]] as const) {
			rig.go(work, step);
			const heard = await until(rig.server, `main hears ${kind}`, () => rig.told().find((one) => one.summary === summary), 45_000).catch(() => null);
			const sent = (await rig.calls()).find((call) => call.tool === "zgw_work_report" && call.summary === summary);
			delays[kind] = heard && sent?.done ? seconds(heard.at - sent.done) : heard ? "report not found" : "never";
			await Bun.sleep(4_000);
		}
		return { report_to_main_s: delays, window: await rig.count(from, Date.now()) };
	},
	/** Works that stop without a word, each in another way. */
	async 6(rig) {
		// The ultra works first: the gateway refuses a plain work as the first one after a message sent in ultra mode.
		const works = ["UNIFORM", "VICTOR", "SIERRA", "TANGO"] as const;
		const from = await rig.owner("OWNER-ASKS", [MAIN_GOAL, ...works.map((name) => start(rig, name, name === "UNIFORM" || name === "VICTOR"))], {
			...Object.fromEntries(works.map((name) => [`work|Do ${name}`, [...(name === "UNIFORM" || name === "VICTOR" ? [WORK_GOAL] : []), rig.long(name), { text: `${name} waits` }]])),
			// It said that it goes on, and then nothing runs any more.
			"work|GO-SIERRA-1": [report("progress", "SIERRA goes on"), { text: "SIERRA stops here" }],
			// Its command is over and it says nothing to anyone.
			"work|GO-TANGO-1": [{ text: "TANGO stops here" }],
			// The answer of its model never comes.
			"work|GO-UNIFORM-1": [{ park: "uniform" }],
			// Its model refuses.
			"work|GO-VICTOR-1": [{ refuse: "The plan of this work is used up." }],
		}, true);
		await sleepUntil(from + 1.3 * BACKSTOP * 1000);
		const stopped = Object.fromEntries(works.map((name) => [name, rig.go(name)]));
		const ids = Object.fromEntries(await Promise.all(works.map(async (name) => [name, await rig.workId(name)] as const)));
		const alarm = (name: string) => rig.told().find((one) => one.work === ids[name] && one.kind === "failed" && one.at > stopped[name]!);
		// The longest rule: 10 minutes without a sign, then 20 more.
		await until(rig.server, "every alarm", () => works.every(alarm), scaled(1_800_000) + 60_000).catch(() => null);
		const goalAfter = (name: string) => rig.mainTurns().find((turn) => turn.by === "goal-continuation" && turn.at > stopped[name]!);
		const real = (ms: number) => Math.round(ms / BACKSTOP * REAL / 6_000) / 10;
		return {
			stop_to_alarm_real_minutes: Object.fromEntries(works.map((name) => [name, alarm(name) ? real(alarm(name)!.at - stopped[name]!) : "never"])),
			alarm_text: Object.fromEntries(works.map((name) => [name, alarm(name)?.summary.slice(0, 160) ?? null])),
			trace_of_the_work_without_an_answer: rig.trace(ids.UNIFORM!, (await rig.model.state()).works.UNIFORM!.path, stopped.UNIFORM!),
			calls_of_that_work: (await rig.calls()).filter((call) => call.actor === ids.UNIFORM).map((call) => ({ at_s: seconds(call.at - stopped.UNIFORM!), done_s: call.done === null ? null : seconds(call.done - stopped.UNIFORM!), tool: call.tool })),
			first_goal_wake_of_main_after_stop_s: Object.fromEntries(works.map((name) => [name, goalAfter(name) ? seconds(goalAfter(name)!.at - stopped[name]!) : "none"])),
			window: await rig.count(from, Date.now()),
		};
	},
	/** All works are over, and main still has something to do. */
	async 7(rig) {
		const from = await rig.owner("OWNER-ASKS", [{ tool: "todo", args: { op: "init", items: ["Hand over the work", "Write the summary for the owner"] } }, MAIN_GOAL, start(rig, "ALPHA", true)], {
			"work|Do ALPHA": [WORK_GOAL, rig.long("ALPHA"), { text: "ALPHA waits" }],
			"work|GO-ALPHA-1": [report("completed", "ALPHA is ready"), { text: "ALPHA is over" }],
		}, true);
		await sleepUntil(from + 1.6 * BACKSTOP * 1000);
		const ended = rig.go("ALPHA");
		const heard = await until(rig.server, "main hears the end", () => rig.told().find((one) => one.summary === "ALPHA is ready"), 45_000);
		await until(rig.server, "the goal goes on", () => rig.mainTurns().find((turn) => turn.by === "goal-continuation" && turn.at > heard.at), 40_000).catch(() => null);
		const next = rig.mainTurns().find((turn) => turn.by === "goal-continuation" && turn.at > heard.at);
		return { while_it_ran: await rig.count(from, ended), goal_goes_on_after_the_report_s: next ? seconds(next.at - heard.at) : "never", window: await rig.count(from, Date.now()) };
	},
	/** 45 minutes of a real day: when five works reported and when the owner wrote (day.json), in the same order and short time. */
	async day(rig) {
		const { reports, owner } = JSON.parse(readFileSync(join(import.meta.dir, "day.json"), "utf8")) as { reports: [number, string, string][]; owner: number[] };
		const names = [...new Set(reports.map(([, work]) => work))].sort();
		const plan = reports.map(([at, work, kind], index) => ({ at, work, kind, step: reports.slice(0, index + 1).filter((one) => one[1] === work).length, summary: `${work} report ${index + 1}` }));
		const said = ({ kind, summary }: (typeof plan)[number]) => kind === "instruction_done"
			? { tool: "zgw_work_report", args: { kind: "completed", scope: "instruction", command_seq: 1, summary, details: {} } } : report(kind, summary);
		const from = await rig.owner("OWNER-ASKS", [MAIN_GOAL, ...names.map((name) => start(rig, name, true))], {
			...Object.fromEntries(names.map((name) => [`work|Do ${name}`, [WORK_GOAL, rig.long(name, 1), { text: `${name} waits` }]])),
			...Object.fromEntries(plan.map((one) => [`work|GO-${one.work}-${one.step}`, [said(one), ...(one.kind === "completed" || one.kind === "instruction_done" ? [] : [rig.long(one.work, one.step + 1)]), { text: `${one.work} said it` }]])),
		}, true);
		const messages: { text: string; at: number }[] = [];
		const events = [...plan.map((one) => ({ at: one.at, act: async () => { rig.go(one.work, one.step); } })),
			...owner.map((at, index) => ({ at, act: async () => { const text = `DAY-MESSAGE-${String(index + 1).padStart(2, "0")}.`; messages.push({ text, at: await rig.say(text) }); } }))].sort((a, b) => a.at - b.at);
		for (const { at, act } of events) {
			await sleepUntil(from + scaled(at * 1000));
			await act();
		}
		await sleepUntil(from + scaled(2_700_000));
		const calls = await rig.calls();
		const { inputs } = await rig.model.state();
		const reached = plan.map(({ kind, summary }) => {
			const sent = calls.find((call) => call.tool === "zgw_work_report" && call.summary === summary)?.done;
			const heard = rig.told().find((one) => one.summary === summary)?.at;
			return { kind, s: sent && heard ? seconds(heard - sent) : "never" };
		});
		const read = messages.map(({ text, at }) => { const input = inputs.find((one) => one.actor === "main" && one.input.includes(text)); return input ? seconds(input.at - at) : Infinity; }).sort((a, b) => a - b);
		return { report_to_main_s: reached, owner_message_to_model_s: { messages: read.length, median: read[read.length >> 1], longest: read.at(-1) }, window: await rig.count(from, Date.now()) };
	},
	/** Case 2 with a prompt cache that lives 60 seconds: one hidden keep-alive at 54, and the goal still rests after it. */
	async 11(rig) {
		const from = await waiting(rig, "OWNER-ASKS", { goal: true, ultra: true, works: ["ALPHA"] });
		await rig.model.rules({ "work|GO-ALPHA-1": [report("completed", "ALPHA is ready"), { text: "ALPHA is over" }] });
		await sleepUntil(from + 90_000);
		const while_it_ran = await rig.count(from, Date.now());
		const turns = rig.mainTurns().filter((turn) => turn.at >= from).map((turn) => `${turn.by} at ${seconds(turn.at - from)}`);
		rig.go("ALPHA");
		const heard = await until(rig.server, "main hears the end", () => rig.told().find((one) => one.summary === "ALPHA is ready"), 45_000);
		const goes = () => rig.mainTurns().find((turn) => turn.by === "goal-continuation" && turn.at > heard.at);
		await until(rig.server, "the goal goes on", goes, 40_000).catch(() => null);
		return { turns_of_main_while_it_ran: turns, while_it_ran, goal_goes_on_after_the_report_s: goes() ? seconds(goes()!.at - heard.at) : "never", window: await rig.count(from, Date.now()) };
	},
	/** Case 2 after a restart of the gateway. */
	8: (rig) => afterwards(rig, false),
	/** Case 2 after a new session of main, in which main sets its goal again as the handoff asks, and then a restart of the gateway. */
	10: (rig) => afterwards(rig, true),
};

async function afterwards(rig: Rig, newSession: boolean): Promise<Record<string, unknown>> {
	const from = await waiting(rig, "OWNER-ASKS", { goal: true, ultra: true, works: ["ALPHA"] });
	await rig.model.rules({ "work|GO-ALPHA-1": [report("completed", "ALPHA is ready"), { text: "ALPHA is over" }] });
	await sleepUntil(from + 1.3 * BACKSTOP * 1000);
	const parts: Record<string, unknown> = { at_first: await rig.count(from, Date.now()) };
	const look = async (name: string, begin: number) => {
		await sleepUntil(begin + 2.3 * BACKSTOP * 1000);
		parts[name] = await rig.count(begin, Date.now());
	};
	if (newSession) {
		await rig.rotate();
		await look("after_new_session", await rig.owner("OWNER-GOES-ON", [MAIN_GOAL], {}, false));
	}
	const stopped = Date.now();
	await rig.restart();
	await look("after_restart", Date.now());
	const alpha = (await rig.model.state()).works.ALPHA!;
	parts.trace_of_the_work_after_restart = rig.trace(alpha.id, alpha.path, stopped);
	rig.go("ALPHA");
	const heard = await until(rig.server, "main hears the end", () => rig.told().find((one) => one.summary === "ALPHA is ready"), 45_000);
	// It shows that main still had a goal all the time: it goes on when nothing runs any more.
	const goes = () => rig.mainTurns().find((turn) => turn.by === "goal-continuation" && turn.at > heard.at);
	await until(rig.server, "the goal goes on", goes, 40_000).catch(() => null);
	return { ...parts, goal_goes_on_after_the_report_s: goes() ? seconds(goes()!.at - heard.at) : "never", window: await rig.count(from, Date.now()) };
}

const ENV: Readonly<Record<string, Readonly<Record<string, string>>>> = { 11: { ZGW_TEST_CACHE_LIFETIME_MS: "60000" } };
const jobs = casesArg.split(",").flatMap((name) => treeArgs.map((arg) => ({ name, label: arg.slice(0, arg.indexOf("=")), tree: resolve(arg.slice(arg.indexOf("=") + 1)) })));
const results: Record<string, unknown>[] = [];
async function run(job: (typeof jobs)[number]): Promise<void> {
	const begun = Date.now();
	let rig: Rig | undefined;
	let result: Record<string, unknown>;
	try {
		rig = await Rig.start(job.tree, ENV[job.name]);
		result = await CASES[job.name]!(rig);
	} catch (error) {
		result = { error: error instanceof Error ? `${error.message}`.slice(0, 600) : String(error), gateway: rig?.server.log().split("\n").filter((line) => /error|fail/i.test(line)).slice(-5) };
	}
	await rig?.stop().catch((error: unknown) => { result.cleanup = String(error).slice(0, 300); });
	const line = { case: job.name, tree: job.label, backstop_s: BACKSTOP, run_s: Math.round((Date.now() - begun) / 1000), ...result };
	results.push(line);
	console.log(JSON.stringify(line));
}
const queue = [...jobs];
await Promise.all(Array.from({ length: Number(atOnceArg) }, async () => {
	for (let job = queue.shift(); job; job = queue.shift()) await run(job);
}));
writeFileSync(join(OUT, `cases-${BACKSTOP}s-${casesArg.replaceAll(",", "")}.json`), `${JSON.stringify(results.sort((a, b) => `${a.case}${a.tree}`.localeCompare(`${b.case}${b.tree}`)), null, 1)}\n`);
process.exit(results.some((result) => "error" in result) ? 1 : 0);
