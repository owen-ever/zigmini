/**
 * Bug 558 (work b502cba5): display QA of heavy-slot marks for commands that a work's sub-task runs and for commands
 * started apart from the agent shell. Starts the isolated inbox server (temp home, own ports, the test engine, the fake
 * model) with three works, writes real session headers (a sub-task header carries `spawnedBy.rootSessionId`, as the
 * engine writes it) and runs `bun run heavy` against the gateway's own slot folder under that temp home:
 *
 * - C1: a sub-task of work P holds a test slot (`PI_SESSION_FILE` is the sub-task's own session file).
 * - C2: work Q starts a heavy command detached (`nohup … &`, the starting shell exits at once). Mode `after` uses
 *   `--clean-env`; mode `before` uses the old form `env -i … bun run heavy`, which agents used until bug 558.
 * - After mode only: work R starts the old form too; it waits for a slot and must show on no card.
 * - C3: main (top-level session) waits for a test slot and shows under Zig, as before.
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test/fixtures/heavy-slot-root-web-qa.ts <stop-file> <before|after>
 *
 * Prints `RQA_READY {...}` once main's waiting mark is in /api/work-status (main starts last, so that snapshot holds every
 * earlier command), stops when <stop-file> appears (or SIGINT/SIGTERM, or after 30 minutes) and prints `RQA_CLEANED` after
 * the slot commands, the gateway, the engine and the temp home are gone. No paid model is called, and the production slot
 * folder is never touched.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { heavySlotsDir, readHeavySlots } from "../../src/heavy-slots.ts";
import { Store } from "../../src/store.ts";
import type { WorkStatusData, WorkStatusItem } from "../../src/work-status.ts";
import { startInboxServer } from "./inbox-server.ts";

const ROOT = join(import.meta.dir, "..", "..");

function header(path: string, value: Record<string, unknown>): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, timestamp: new Date().toISOString(), cwd: ROOT, ...value })}\n`);
}

if (import.meta.main) {
	const stopFile = process.argv[2];
	const mode = process.argv[3];
	if (!stopFile || (mode !== "before" && mode !== "after")) throw new Error("usage: bun test/fixtures/heavy-slot-root-web-qa.ts <stop-file> <before|after>");
	const works: Record<string, string> = {};
	const sessions: Record<string, string> = {};
	let child = "";
	const server = await startInboxServer({
		...(process.env.ZGW_OMO_BIN ? { omoBin: process.env.ZGW_OMO_BIN } : {}),
		prepare: (harness, dataDir) => {
			const store = new Store(dataDir);
			try {
				for (const [key, title] of [["p", "하위 작업이 시험을 돌리는 작업"], ["q", "분리 실행으로 시험을 돌리는 작업"], ["r", "옛 형식으로 돌리는 작업"]] as const) {
					sessions[key] = join(harness.sessionDir, `rqa-${key}.jsonl`);
					header(sessions[key], { id: `rqa-${key}-id` });
					const { work, command } = store.createWork({ ownerConv: "main", title, goal: "heavy slot root QA", cwd: harness.workDir,
						sessionPath: sessions[key], requestKey: `rqa-${key}`, sourceSessionPath: join(dataDir, "seed-main.jsonl"),
						thinkingLevel: "high", payload: { instructions: "QA fixture" } });
					store.setWorkCommandDelivery(command.id, "accepted");
					works[key] = work.id;
				}
				child = join(harness.workDir, ".omo/senpi-task/children/st_rqa/sessions/st_rqa/2026-12-06T00-00-00.000Z_rqa-child.jsonl");
				header(child, { id: "rqa-child-id", spawnedBy: { parentSessionId: "rqa-p-id", rootSessionId: "rqa-p-id", taskId: "st_rqa" } });
				store.setSetting("workStatus.slots", JSON.stringify({ slots: [works.p, works.q, works.r, null, null, null], queue: [] }));
			} finally {
				store.close();
			}
		},
	});
	const home = server.harness.home;
	const dir = heavySlotsDir({ ZIGMINI_HOME: home, ZGW_HOME: home });
	const base = { HOME: process.env.HOME, PATH: process.env.PATH, ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HEAVY_MEMORY: "off" };
	const shells: Bun.Subprocess[] = [];
	// Each command runs in a shell of its own; the fixture itself runs inside a heavy slot, so ZGW_HEAVY_SLOT is left out.
	const run = (session: string | null, script: string) => {
		const shell = Bun.spawn(["sh", "-c", script], { cwd: ROOT, stdin: "ignore", stdout: "ignore", stderr: "ignore",
			env: { ...base, ...(session ? { PI_SESSION_FILE: session } : {}) } });
		shells.push(shell);
	};
	const oldForm = `env -i HOME="$HOME" PATH="$PATH" ZIGMINI_HOME="$ZIGMINI_HOME" LANG=en_US.UTF-8 bun run heavy test -- sleep 1800`;
	const detach = (session: string, command: string) => run(session, `nohup ${command} >/dev/null 2>&1 &`);
	const settled = async (label: string, done: () => boolean) => {
		const until = Date.now() + 30_000;
		while (!done()) {
			if (Date.now() > until) throw new Error(`slot_not_settled ${label}`);
			await Bun.sleep(200);
		}
	};
	const slots = () => readHeavySlots(dir);
	let stopping = false;
	const stopped = Promise.withResolvers<void>();
	const shutdown = () => {
		if (stopping) return;
		stopping = true;
		clearInterval(watch);
		clearTimeout(deadline);
		void (async () => {
			// Every slot command (attached or detached) is a holder or waiter in this temp slot folder: end its child first,
			// so a holder releases its slots and exits by itself, then the command.
			const pids = [...new Set([...slots().holders, ...slots().waiting].map(({ pid }) => pid))];
			for (const pid of pids) Bun.spawnSync(["pkill", "-TERM", "-P", String(pid)]);
			for (const pid of pids) Bun.spawnSync(["kill", "-TERM", String(pid)]);
			for (const shell of shells) shell.kill("SIGTERM");
			await Promise.all(shells.map((shell) => shell.exited));
			const until = Date.now() + 15_000;
			while ([...slots().holders, ...slots().waiting].length > 0 && Date.now() < until) await Bun.sleep(200);
			await server.stop();
		})().then(() => { console.log("RQA_CLEANED"); stopped.resolve(); }, stopped.reject);
	};
	const watch = setInterval(() => { if (existsSync(stopFile)) shutdown(); }, 500);
	const deadline = setTimeout(shutdown, 30 * 60_000);
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	try {
		run(child, "exec bun run heavy test -- sleep 1800");
		await settled("C1 sub-task holds test", () => slots().holders.length === 1);
		detach(sessions.q as string, mode === "after" ? "bun run heavy test --clean-env -- sleep 1800" : oldForm);
		await settled("C2 detached command holds test", () => slots().holders.length === 2);
		if (mode === "after") {
			detach(sessions.r as string, oldForm);
			await settled("old form waits", () => slots().waiting.length === 1);
		}
		run(server.mainPath, "exec bun run heavy test -- sleep 1800");
		await settled("C3 main waits for test", () => slots().waiting.length === (mode === "after" ? 2 : 1));
		const until = Date.now() + 30_000;
		let body: WorkStatusData;
		for (;;) {
			body = await fetch(`${server.webUrl}/api/work-status`).then((res) => res.json()) as WorkStatusData;
			if (body.items.find((item) => item.kind === "session" && item.id === "main")?.heavy) break;
			if (Date.now() > until) throw new Error("main_mark_not_shown");
			await Bun.sleep(500);
		}
		const card = (id: string | undefined) => body.items.find((item): item is WorkStatusItem => item.id === id)?.heavy ?? null;
		const marks = { p: card(works.p), q: card(works.q), r: card(works.r), main: card("main") };
		const count = (key: keyof typeof marks) => ({ holding: marks[key]?.holding.length ?? 0, waiting: marks[key]?.waiting.length ?? 0 });
		const records = [...slots().holders, ...slots().waiting].map(({ kind, session, root }) => ({ kind, session, root }));
		console.log(`RQA_READY ${JSON.stringify({ mode, webUrl: server.webUrl, works, counts: { p: count("p"), q: count("q"), r: count("r"), main: count("main") }, marks, records })}`);
	} catch (error) {
		console.error(`RQA_FAILED ${error instanceof Error ? error.message : String(error)}`);
		shutdown();
	}
	await stopped.promise;
}
