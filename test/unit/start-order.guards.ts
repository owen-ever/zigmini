import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PID_FILE, SLOT_INFO_FILE } from "../../src/heavy-slots.ts";
import { Store } from "../../src/store.ts";
import type { WorkStatusData } from "../../src/work-status.ts";
import { type HeldGateway, startHeldGateway } from "../contract/held-firewall.harness.ts";
import { connectSocket, within } from "../contract/question-notifications.harness.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 986: the order in which src/main.ts starts, on a real gateway process that takes the Windows branches. Its web port answers while the
// firewall is being read, so by then everything but the app ports and the engine is ready. The mutation run starts the same gateway from a
// mutated src.

export interface Start { readonly main: string }
export const load = async (src: string): Promise<Start> => ({ main: join(src, "main.ts") });

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/main.ts", anchor: "function openPhonePorts(" },
	{ file: "src/main.ts", anchor: "if (ending.ok)", lines: 1 },
	{ file: "src/main.ts", anchor: "publish = (e) => {", lines: 1 },
	{ file: "src/main.ts", anchor: "heavySlots.start();", lines: 1 },
	{ file: "src/main.ts", anchor: "let shuttingDown = false;", lines: 1 },
	{ file: "src/main.ts", anchor: "const phonePortProblem = await openAllowedPorts();", lines: 4 },
];
export const START_OPERATORS: readonly MutationOperator[] = [
	// The bug itself: a step of the start that waits for the firewall.
	{ name: "after-the-firewall", pattern: /^(?:publish = |heavySlots\.start|let shuttingDown)/g, replace: (step) => `await openAllowedPorts(); ${step}` },
	{ name: "before-the-app-ports", pattern: /await openAllowedPorts\(\)/g, replace: () => "openAllowedPorts()" },
	{ name: "engine-never", pattern: /omo\.start\(\);/g, replace: () => "" },
];

const TOKEN = "question-contract-token";
const COMMAND = "bun test test/unit";

/** Runs `check` while a gateway is reading the firewall. */
async function held(m: Start, check: (g: HeldGateway) => Promise<void>, seed?: (root: string) => void): Promise<void> {
	const g = await startHeldGateway({ main: m.main, seed });
	try {
		await check(g);
	} finally {
		await g.stop();
	}
}

/** Asks as the Windows supervisor does (src/runtime/shutdown-request.ts). */
const askToEnd = async (g: HeldGateway, pid: number) => (await fetch(`${g.web}/internal/runtime`, {
	method: "POST", headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ action: "shutdown", pid }), signal: AbortSignal.timeout(20_000),
})).status;
const appPort = (g: HeldGateway) => fetch(g.app, { tls: { rejectUnauthorized: false }, signal: AbortSignal.timeout(20_000) });

/** A work whose session runs one heavy command, and that command is this process. */
function seedHeavyWork(root: string): void {
	mkdirSync(join(root, "data"), { recursive: true });
	const store = new Store(join(root, "data"));
	const { command } = store.createWork({ ownerConv: "main", title: "Run the tests", goal: "a green run", cwd: root, sessionPath: join(root, "sessions", "work.jsonl"), requestKey: "start-order",
		sourceSessionPath: join(root, "sessions", "main.jsonl"), payload: { instructions: "Run the tests." } });
	store.setWorkCommandDelivery(command.id, "accepted");
	store.close();
	const slot = join(root, "heavy-slots", "test-1");
	mkdirSync(slot, { recursive: true });
	writeFileSync(join(slot, PID_FILE), String(process.pid));
	writeFileSync(join(slot, SLOT_INFO_FILE), JSON.stringify({ v: 1, kind: "test", command: COMMAND, startedAt: new Date().toISOString(), session: "work.jsonl" }));
}

export const GUARDS: readonly Guard<Start>[] = [
	{ name: "the work status shows a running heavy command while the firewall is being read", run: (m) => held(m, async (g) => {
		const { items } = await (await fetch(`${g.web}/api/work-status`, { signal: AbortSignal.timeout(20_000) })).json() as WorkStatusData;
		deepStrictEqual(items.find(({ kind }) => kind === "work")?.heavy?.holding.map(({ command }) => command), [COMMAND]);
	}, seedHeavyWork) },
	{ name: "another window hears of a changed memo while the firewall is being read", run: (m) => held(m, async (g) => {
		const other = await connectSocket(`${g.web.replace("http", "ws")}/ws`);
		try {
			const answered = async () => {
				const from = other.events.length;
				other.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev" } }));
				await other.wait("the state", ({ type }) => type === "state.snapshot", from);
			};
			await answered();
			const saved = await fetch(`${g.web}/api/memo`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Milk", clientId: "one-window" }), signal: AbortSignal.timeout(20_000) });
			strictEqual(saved.status, 200);
			// What the gateway sent for the memo is on this socket before its next answer.
			await answered();
			deepStrictEqual(other.events.filter(({ type }) => type === "memo.updated").map(({ data }) => (data as { text: string }).text), ["Milk"]);
		} finally {
			await other.close();
		}
	}) },
	{ name: "a gateway that is asked to end while it reads the firewall ends normally", run: (m) => held(m, async (g) => {
		strictEqual(await askToEnd(g, g.gateway.process.pid), 202);
		strictEqual(await within(g.gateway.process.exited, "the end of the gateway", 20_000), 0, g.gateway.output());
	}) },
	{ name: "a gateway that was asked to end opens no app port when the firewall has been read after that", run: (m) => held(m, async (g) => {
		// The page of the phone settings looks at the firewall too, and may open a port. The gateway ends after that answer.
		const page = fetch(`${g.web}/api/access`, { signal: AbortSignal.timeout(20_000) });
		await g.looks(2);
		strictEqual(await askToEnd(g, g.gateway.process.pid), 202);
		g.release("0");
		const answer = await page;
		deepStrictEqual([answer.status, (await answer.json() as { problem: unknown }).problem], [200, null]);
		strictEqual(await within(g.gateway.process.exited, "the end of the gateway", 20_000), 0, g.gateway.output());
		await rejects(g.gateway.ready, /gateway exited before ready/);
		ok(!g.gateway.output().includes("is open"), g.gateway.output());
	}) },
	{ name: "the engine is ready only after the app port has opened, or stays closed for the firewall", run: async (m) => {
		// "": PowerShell failed or ran into its limit, and no port waits for that. "2": the firewall is on and has no rule for the port.
		for (const [answer, opens] of [["", true], ["2", false]] as const) await held(m, async (g) => {
			const window = await connectSocket(`${g.web.replace("http", "ws")}/ws`);
			try {
				strictEqual(await askToEnd(g, g.gateway.process.pid + 1), 409, "a request that names another process");
				const { omo } = await (await fetch(`${g.web}/api/health`, { signal: AbortSignal.timeout(20_000) })).json() as { omo: string };
				strictEqual(omo, "disconnected");
				await rejects(appPort(g), "the app port is open before the firewall was read");
				g.release(answer);
				await window.wait("the engine", ({ type, data }) => type === "omo.status" && (data as { status: string }).status === "ready");
				if (opens) await appPort(g);
				else await rejects(appPort(g), "the app port is open although the firewall keeps it closed");
				await within(g.gateway.ready, "the end of the start", 20_000);
				const problems = g.gateway.output().split("\n").filter((line) => /^phone ports: (?!encrypted port \d+ is open|\d+ stays closed)/.test(line));
				deepStrictEqual(problems, [], "the log names a problem that is none");
			} finally {
				await window.close();
			}
		});
	} },
];
