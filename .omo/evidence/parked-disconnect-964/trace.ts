// Bug 964 (work 52664c6d): says when and why the engine connection of a test closes. run.ts loads it into `bun test` before the test files; it changes no file.
// Lines of its own: TRACE_MEMORY every 30 s, TRACE_STALL when the test process stood still for 1.5 s, TRACE_ASKED when the test itself closes,
// and TRACE_UNASKED when nobody here asked: then the processes and the logs of that moment go to a folder, before the test removes its own.
import { join } from "node:path";
import { FrameSocket } from "../../../src/omo/frame-socket.ts";

const out = (globalThis as { engineTraceDir?: string }).engineTraceDir;
if (!out) throw new Error("no folder for the records: start this with run.ts");
const begun = performance.now(), seconds = () => Math.round((performance.now() - begun) / 100) / 10;
const say = (what: string, more: object = {}) => console.log(`TRACE_${what} ${JSON.stringify({ at: seconds(), rssMb: Math.round(process.memoryUsage().rss / 1048576), longestStallMs: longest, ...more })}`);
let longest = 0, seen = performance.now();
setInterval(() => {
	const now = performance.now(), late = Math.round(now - seen - 250);
	seen = now;
	longest = Math.max(longest, late);
	if (late > 1500) say("STALL", { late });
}, 250).unref();
setInterval(() => say("MEMORY"), 30_000).unref();

type Inside = { closed: boolean; readyState: number; inputBytes: number; fragmentBytes: number };
const socket = FrameSocket.prototype as unknown as Record<"finish" | "close" | "protocolError", (this: Inside, ...all: unknown[]) => unknown>;
const { finish, close, protocolError } = socket;
socket.protocolError = function (...all) { say("PROTOCOL", { code: all[0], reason: all[1] }); return protocolError.apply(this, all); };
socket.close = function (...all) { if (this.readyState < 2) say("ASKED"); return close.apply(this, all); };
socket.finish = function (...all) {
	if (!this.closed && this.readyState !== 2) {
		const kept = join(out, `closed-at-${seconds()}`);
		say("UNASKED", { code: all[0], reason: all[1], clean: all[2], input: this.inputBytes, fragments: this.fragmentBytes, kept });
		Bun.spawnSync(["sh", "-c", `mkdir -p "$1"; ps -axo pid,ppid,etime,time,rss,state,command | grep -E 'zgw-test|contract-engine' | grep -v grep > "$1/processes.txt"
			find "$TMPDIR" \\( -name '*.log' -o -name '*.jsonl' \\) -size -8000k -mmin -4 -exec cp {} "$1/" \\;`, "sh", kept], { env: process.env, stdout: "ignore", stderr: "ignore" });
	}
	return finish.apply(this, all);
};
