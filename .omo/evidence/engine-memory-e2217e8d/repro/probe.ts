
// Preloaded into the isolated engine only (BUN_OPTIONS=--preload): collects garbage on request and reports the heap.
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { heapStats } from "bun:jsc";
const dir = process.env.ZGW_MEMPROBE_DIR;
const argv = process.argv.join(" ");
if (dir && argv.includes("--mode rpc") && argv.includes("--listen")) {
	const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
	const answer = async () => {
		const taken = dir + "/taken-" + process.pid;
		try { renameSync(dir + "/request-" + process.pid + ".json", taken); } catch { return; }
		const request = JSON.parse(readFileSync(taken, "utf8")) as { id: string; label: string; snapshot?: string; gc?: boolean };
		rmSync(taken);
		const started = performance.now();
		const before = process.memoryUsage();
		const foot = () => { const out = spawnSync("footprint", ["-p", String(process.pid)], { encoding: "utf8" }).stdout ?? ""; return [/phys_footprint: (\S+ \S+)/.exec(out)?.[1], "tag1", out.split("\n").find((l) => l.includes("App-Specific Tag 1"))?.trim().replace(/\s+/g, " ").replace(/ \d+ App-Specific Tag 1/, ""), "peak", /phys_footprint_peak: (\S+ \S+)/.exec(out)?.[1]].join(" "); };
		const footprintBefore = foot();
		if (request.gc !== false) for (let i = 0; i < 3; i++) { Bun.gc(true); await sleep(120); }
		const stats = heapStats();
		const types = Object.entries(stats.objectTypeCounts).sort((a, b) => b[1] - a[1]).slice(0, 80);
		if (request.snapshot) writeFileSync(request.snapshot, Bun.generateHeapSnapshot("v8"));
		writeFileSync(dir + "/answer.tmp", JSON.stringify({ label: request.label, pid: process.pid, ms: Math.round(performance.now() - started),
			heapSize: stats.heapSize, heapCapacity: stats.heapCapacity, extraMemorySize: stats.extraMemorySize, objectCount: stats.objectCount,
			footprintBefore, footprint: foot(), before, memory: process.memoryUsage(), types }));
		renameSync(dir + "/answer.tmp", dir + "/answer-" + request.id + ".json");
	};
	let busy = false;
	setInterval(() => { if (busy || !existsSync(dir + "/request-" + process.pid + ".json")) return; busy = true; answer().catch((error) => { writeFileSync(dir + "/error.txt", String(error)); }).finally(() => { busy = false; }); }, 100).unref();
	writeFileSync(dir + "/ready-" + process.pid, argv);
}
