/**
 * Improvement 371 (work 92b79da8): display QA of the heavy-slot marks on the work cards. Starts the existing isolated inbox
 * server (temp home, own ports, the test engine, the fake model) with four works on the board (work D uses no slot). Then it runs the real
 * host/heavy-slot.ts against the gateway's own slot folder under that temp home, as if from those work sessions and from
 * main (PI_SESSION_FILE set to their session files): work A holds test, work B holds android (both total slots are then
 * taken), work C waits for mutation (exclusive, so it holds exclusive-wait), and main waits for test. One more command
 * without a session holds nothing visible: it waits too, and no card may show it. No paid model is called, and the
 * production slot folder is never touched.
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
 *     SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test/fixtures/heavy-slot-web-qa.ts <stop-file>
 *
 * Prints `HSQ_READY {"webUrl":...,"works":{...}}` once every mark is in /api/work-status, stops when <stop-file> appears
 * (or SIGINT/SIGTERM, or after 30 minutes) and prints `HSQ_CLEANED` after the slot commands, the gateway, the engine and
 * the temp home are gone.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { heavySlotsDir, readHeavySlots } from "../../src/heavy-slots.ts";
import { Store } from "../../src/store.ts";
import type { WorkStatusData, WorkStatusItem } from "../../src/work-status.ts";
import { startInboxServer } from "./inbox-server.ts";

const ROOT = join(import.meta.dir, "..", "..");

if (import.meta.main) {
	const stopFile = process.argv[2];
	if (!stopFile) throw new Error("usage: bun test/fixtures/heavy-slot-web-qa.ts <stop-file>");
	const works: Record<string, string> = {};
	const sessions: Record<string, string> = {};
	const server = await startInboxServer({
		...(process.env.ZGW_OMO_BIN ? { omoBin: process.env.ZGW_OMO_BIN } : {}),
		prepare: (harness, dataDir) => {
			const store = new Store(dataDir);
			try {
				for (const [key, title] of [["a", "전체 시험을 돌리는 작업"], ["b", "앱을 빌드하는 작업"], ["c", "뮤테이션을 기다리는 작업"], ["d", "슬롯을 쓰지 않는 작업"]] as const) {
					sessions[key] = join(harness.sessionDir, `hsq-${key}.jsonl`);
					const { work, command } = store.createWork({ ownerConv: "main", title, goal: "heavy slot QA", cwd: harness.workDir,
						sessionPath: sessions[key], requestKey: `hsq-${key}`, sourceSessionPath: join(dataDir, "seed-main.jsonl"),
						thinkingLevel: "high", payload: { instructions: "QA fixture" } });
					store.setWorkCommandDelivery(command.id, "accepted");
					works[key] = work.id;
				}
				store.setSetting("workStatus.slots", JSON.stringify({ slots: [works.a, works.b, works.c, works.d, null, null], queue: [] }));
			} finally {
				store.close();
			}
		},
	});
	const home = server.harness.home;
	const dir = heavySlotsDir({ ZIGMINI_HOME: home, ZGW_HOME: home });
	const commands: Subprocess[] = [];
	// The fixture itself runs inside `bun run heavy test`, so the slot commands get a clean environment: no ZGW_HEAVY_SLOT
	// (it would skip the slot), no CI or ZGW_HEAVY_SLOTS (bypass), and the gateway's home so they use its slot folder.
	const heavy = (kind: string, session: string | null, argv: readonly string[]) => {
		const proc = Bun.spawn(["bun", join(ROOT, "host/heavy-slot.ts"), "run", kind, "--", ...argv], {
			cwd: ROOT, stdin: "ignore", stdout: "ignore", stderr: "ignore",
			env: { HOME: process.env.HOME, PATH: process.env.PATH, ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HEAVY_MEMORY: "off", ...(session ? { PI_SESSION_FILE: session } : {}) },
		});
		commands.push(proc);
		return proc.pid;
	};
	const settled = async (label: string, done: () => boolean) => {
		const until = Date.now() + 30_000;
		while (!done()) {
			if (Date.now() > until) throw new Error(`slot_not_settled ${label}`);
			await Bun.sleep(200);
		}
	};
	const holds = (pid: number) => readHeavySlots(dir).holders.some((holder) => holder.pid === pid);
	const waits = (pid: number) => readHeavySlots(dir).waiting.some((waiter) => waiter.pid === pid);
	let stopping = false;
	const stopped = Promise.withResolvers<void>();
	const shutdown = () => {
		if (stopping) return;
		stopping = true;
		clearInterval(watch);
		clearTimeout(deadline);
		void (async () => {
			// A holder's child goes first, so the holder releases its slots and exits by itself; a waiter just ends.
			for (const proc of commands) Bun.spawn(["pkill", "-TERM", "-P", String(proc.pid)]);
			for (const proc of commands) proc.kill("SIGTERM");
			await Promise.all(commands.map((proc) => proc.exited));
			await server.stop();
		})().then(() => { console.log("HSQ_CLEANED"); stopped.resolve(); }, stopped.reject);
	};
	const watch = setInterval(() => { if (existsSync(stopFile)) shutdown(); }, 500);
	const deadline = setTimeout(shutdown, 30 * 60_000);
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	try {
		const a = heavy("test", sessions.a as string, ["bun", "run", "test:all"]);
		await settled("work a holds test", () => holds(a));
		const b = heavy("android", sessions.b as string, ["./android/build.sh", "test"]);
		await settled("work b holds android", () => holds(b));
		const c = heavy("mutation", sessions.c as string, ["bun", "run", "test:mutation"]);
		await settled("work c waits for mutation", () => waits(c));
		const main = heavy("test", server.mainPath, ["bun", "test", "test/unit/heavy-slots.test.ts"]);
		await settled("main waits for test", () => waits(main));
		const loose = heavy("test", null, ["bun", "run", "typecheck"]);
		await settled("a command without a session waits", () => waits(loose));
		const until = Date.now() + 30_000;
		let marks: Record<string, unknown> = {};
		for (;;) {
			const body = await fetch(`${server.webUrl}/api/work-status`).then((res) => res.json()) as WorkStatusData;
			const card = (id: string | undefined) => body.slots.find((slot): slot is WorkStatusItem => slot?.id === id)?.heavy;
			marks = { a: card(works.a), b: card(works.b), c: card(works.c), d: card(works.d) ?? null,
				main: body.items.find((item) => item.kind === "session" && item.id === "main")?.heavy ?? null };
			if (card(works.a) && card(works.b) && card(works.c)) break;
			if (Date.now() > until) throw new Error(`marks_not_shown ${JSON.stringify(marks)}`);
			await Bun.sleep(500);
		}
		console.log(`HSQ_READY ${JSON.stringify({ webUrl: server.webUrl, works, marks })}`);
	} catch (error) {
		console.error(`HSQ_FAILED ${error instanceof Error ? error.message : String(error)}`);
		shutdown();
	}
	await stopped.promise;
}
