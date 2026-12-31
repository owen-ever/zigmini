// Bug 986: when the web port answers, when the app port opens and when the engine is ready, before and after the fix.
//   bun .omo/evidence/start-order-986-b4ac58b7/measure.ts <main.ts before> <main.ts after> [rounds]
// The Windows rows take the Windows branches on a Mac. Their PowerShell answers after 350 ms, as on the real PC of work 90cca97d.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { powershellCommand } from "../../../src/runtime/windows-process.ts";
import { freePort, spawnQuestionGateway, startQuestionRpc } from "../../../test/contract/question-notifications.harness.ts";

const [before, after, rounds = "12"] = process.argv.slice(2);
if (!before || !after) throw new Error("usage: measure.ts <main.ts before> <main.ts after> [rounds]");
const PRELOAD = join(import.meta.dir, "../../../test/fixtures/windows-gateway-preload.ts");
type Times = { readonly web: number; readonly app: number; readonly ready: number };

async function start(main: string, windows: boolean, look = "sleep 0.35; printf 0; exit 0"): Promise<Times> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-start-order-")));
	const port = freePort(), tlsPort = freePort(), rpc = startQuestionRpc(), programs = join(root, "programs");
	mkdirSync(programs);
	writeFileSync(join(programs, powershellCommand("")[0]!), `#!/bin/sh\ncase "$*" in *HNetCfg.FwPolicy2*) ${look} ;; esac\nexit 1\n`, { mode: 0o755 });
	const from = performance.now();
	const gateway = spawnQuestionGateway(root, port, freePort(), rpc.url, { main, tlsPort, ...(windows ? { preload: PRELOAD, path: `${programs}:${process.env.PATH}` } : {}) });
	const when = async (look: () => Promise<boolean>): Promise<number> => {
		while (!await look().catch(() => false)) {
			if (performance.now() - from > 30_000) throw new Error(`no answer in 30 s: ${gateway.output()}`);
			await Bun.sleep(1);
		}
		return performance.now() - from;
	};
	const health = async () => (await fetch(`http://127.0.0.1:${port}/api/health`)).json() as Promise<{ ok: boolean; omo: string }>;
	try {
		const [web, app, ready] = await Promise.all([
			when(async () => (await health()).ok),
			when(async () => { (await Bun.connect({ hostname: "127.0.0.1", port: tlsPort, socket: { data() {} } })).end(); return true; }),
			when(async () => (await health()).omo === "ready"),
		]);
		return { web, app, ready };
	} finally {
		gateway.process.kill("SIGKILL");
		await gateway.process.exited;
		rpc.stop();
		rmSync(root, { recursive: true, force: true });
	}
}

const median = (values: readonly number[]) => {
	const sorted = [...values].sort((a, b) => a - b), middle = sorted.length / 2;
	return (sorted[Math.floor(middle)]! + sorted[Math.ceil(middle) - 1]!) / 2;
};
for (const windows of [false, true]) {
	const taken: Record<"before" | "after", Times[]> = { before: [], after: [] };
	for (let round = 0; round < Number(rounds); round++) {
		const order = [["before", before], ["after", after]] as const;
		for (const [name, main] of round % 2 === 0 ? order : [...order].reverse()) taken[name].push(await start(main, windows));
	}
	for (const name of ["before", "after"] as const) {
		const row = (["web", "app", "ready"] as const).map((key) => {
			const values = taken[name].map((times) => times[key]);
			return `${key} ${median(values).toFixed(0)} (${Math.min(...values).toFixed(0)}-${Math.max(...values).toFixed(0)})`;
		});
		console.log(`START_ORDER ${windows ? "windows" : "mac"} ${name} n=${taken[name].length} ms: ${row.join(", ")}`);
	}
}
// A firewall that never answers: the gateway gives up after its limit of 10 s, and the app port opens then.
const [slowBefore, slowAfter] = await Promise.all([start(before, true, "exec sleep 60"), start(after, true, "exec sleep 60")]);
for (const [name, times] of [["before", slowBefore], ["after", slowAfter]] as const) {
	console.log(`START_ORDER_LIMIT windows ${name} ms: web ${times.web.toFixed(0)}, app ${times.app.toFixed(0)}, ready ${times.ready.toFixed(0)}`);
}
