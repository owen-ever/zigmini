// Improvement 741: what one reading of a command's process tree costs, by the size of the tree. Run: bun reading-cost.ts <src/>.
import { join, resolve } from "node:path";

const { processReader, UseMeter, USE_SAMPLE_MS } = await import(join(resolve(process.argv[2] ?? "src"), "runtime/tree-use.ts"));
const reader = processReader();
const rows = [];
for (const size of [1, 10, 50, 150]) {
	const child = Bun.spawn(["sh", "-c", `for i in $(seq ${size}); do sleep 60 & done; wait`], { stdin: "ignore", stdout: "ignore", stderr: "ignore", detached: true });
	try {
		const deadline = Date.now() + 10_000;
		while (reader.children(child.pid).length < size && Date.now() < deadline) await Bun.sleep(20);
		const meter = new UseMeter(reader, child.pid, Date.now());
		meter.sample(Date.now());
		const wall = performance.now(), cpu = process.cpuUsage(), rounds = 500;
		for (let i = 0; i < rounds; i++) meter.sample(Date.now());
		const used = process.cpuUsage(cpu), cpuMs = (used.user + used.system) / 1_000 / rounds;
		rows.push({ processes: size + 1, wallMsPerReading: +((performance.now() - wall) / rounds).toFixed(3), cpuMsPerReading: +cpuMs.toFixed(3), percentOfOneCore: +(cpuMs / USE_SAMPLE_MS * 100).toFixed(2) });
	} finally {
		process.kill(-child.pid, "SIGKILL");
		await child.exited;
	}
}
console.log(JSON.stringify(rows, null, 1));
