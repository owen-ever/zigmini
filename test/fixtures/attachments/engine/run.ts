import { basename } from "node:path";

async function output(command: readonly string[]): Promise<string> {
	const child = Bun.spawn([...command], { stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, code] = await Promise.all([
		new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
	]);
	if (code !== 0) throw new Error(`resource_command_failed:${command[0]}:${code}:${stderr}`);
	return stdout;
}

async function snapshot(phase: string): Promise<void> {
	const [processes, memory, swap, disk] = await Promise.all([
		output(["ps", "-axo", "pid=,ppid=,rss=,comm="]), output(["vm_stat"]),
		output(["sysctl", "vm.swapusage"]), output(["df", "-k", "."]),
	]);
	const rows = processes.trim().split("\n").flatMap(line => {
		const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/.exec(line);
		if (!match) return [];
		const name = basename(match[4] ?? "");
		const rssKiB = Number(match[3]);
		return name === "fseventsd" || (/node|bun/i.test(name) && rssKiB >= 100 * 1024)
			? [{ pid: Number(match[1]), ppid: Number(match[2]), rssKiB, name }] : [];
	});
	console.log("T5_RESOURCE", JSON.stringify({ phase, at: new Date().toISOString(), processes: rows,
		memory: memory.trim(), swap: swap.trim(), disk: disk.trim() }));
	if (rows.some(row => row.name === "fseventsd" && row.rssKiB > 1024 * 1024)) {
		throw new Error("resource_pressure:fseventsd_rss_above_1GiB");
	}
}

const command = process.argv.slice(2);
if (command.length === 0) throw new Error("command_required");
await snapshot("pre");
let exit = 1;
try {
	const child = Bun.spawn(command, { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const redact = async (stream: ReadableStream<Uint8Array>) => {
		const decoder = new TextDecoder();
		for await (const bytes of stream) {
			const text = decoder.decode(bytes, { stream: true });
			process.stdout.write(text.replaceAll(process.env.HOME ?? "\u0000", "~"));
		}
	};
	await Promise.all([redact(child.stdout), redact(child.stderr), child.exited.then(code => { exit = code; })]);
} finally {
	await snapshot("post");
}
console.log("T5_COMMAND_EXIT", exit);
process.exit(exit);
