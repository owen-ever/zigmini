// Scratch (bug 445): asks one gateway URL every 250 ms on a fresh connection and writes one JSON line per request.
// When a request is still open after STALL_MS, it runs `sample <pid> 5` once per stall into the output folder.
// Usage: bun probe.ts <url> <out.jsonl> <seconds> [pid-for-sample]
import { appendFileSync } from "node:fs";
import { request } from "node:http";
import { dirname, join } from "node:path";

const [url, out, secondsArg, pidArg] = process.argv.slice(2);
const until = Date.now() + Number(secondsArg) * 1000;
const STALL_MS = 1000;
let sampling = false;
let samples = 0;

function once(): void {
	const started = performance.now();
	const at = new Date().toISOString();
	let connectMs: number | null = null;
	let headerMs: number | null = null;
	const stall = setTimeout(() => {
		if (!pidArg || sampling || samples >= 6) return;
		sampling = true;
		samples++;
		const file = join(dirname(out!), `sample-${at.replaceAll(":", "")}.txt`);
		const child = Bun.spawn(["/usr/bin/sample", pidArg, "5", "-file", file], { stdout: "ignore", stderr: "ignore" });
		void child.exited.then(() => { sampling = false; appendFileSync(out!, `${JSON.stringify({ sample: file.split("/").at(-1), at })}\n`); });
	}, STALL_MS);
	const req = request(url!, { agent: false, timeout: 60_000 }, (res) => {
		headerMs = performance.now() - started;
		res.resume();
		res.on("end", () => {
			clearTimeout(stall);
			appendFileSync(out!, `${JSON.stringify({ at, status: res.statusCode, connectMs, headerMs, endMs: performance.now() - started })}\n`);
		});
	});
	req.on("socket", (socket) => socket.on("connect", () => { connectMs = performance.now() - started; }));
	req.on("timeout", () => req.destroy(new Error("timeout")));
	req.on("error", (error) => {
		clearTimeout(stall);
		appendFileSync(out!, `${JSON.stringify({ at, error: (error as NodeJS.ErrnoException).code ?? error.message, connectMs, endMs: performance.now() - started })}\n`);
	});
	req.end();
}

const timer = setInterval(() => { if (Date.now() > until) { clearInterval(timer); return; } once(); }, 250);
