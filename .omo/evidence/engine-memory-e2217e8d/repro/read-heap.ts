
// One read of the engine's own heap figure: connect as the gateway does, send list_sessions once, keep numbers only, disconnect.
import { join } from "node:path";
const [root, run, binary, agentDir, mode] = process.argv.slice(2) as [string, string, string, string, string | undefined];
const { connectEngineSocket } = await import(join(root, "src/engine/rpc-socket.ts")) as { connectEngineSocket(o: { socketPath: string; binary: string; agentDir: string }): Promise<import("node:net").Socket> };
const started = performance.now(); let socket: import("node:net").Socket | undefined;
const say = (value: unknown) => console.log(JSON.stringify(value));
const limit = setTimeout(() => { say({ ok: false, reason: "no answer in 5 s", connected: socket !== undefined }); socket?.destroy(); process.exit(2); }, 5_000);
socket = await connectEngineSocket({ socketPath: join(run, "omo-rpc.sock"), binary, agentDir });
const connectedMs = Math.round(performance.now() - started);
if (mode === "drop") { socket.destroy(); clearTimeout(limit); say({ ok: true, dropped: true, connectedMs }); process.exit(0); }
let text = ""; const find = (value: unknown, key: string): number[] => typeof value !== "object" || value === null ? [] : Object.entries(value).flatMap(([k, v]) => k === key && typeof v === "number" ? [v] : find(v, key));
socket.setEncoding("utf8");
socket.on("error", (error) => { say({ ok: false, reason: "socket error " + (error as NodeJS.ErrnoException).code }); process.exit(3); });
socket.on("data", (chunk: string) => {
	text += chunk;
	for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n")) {
		const line = text.slice(0, at); text = text.slice(at + 1); if (!line.trim()) continue;
		const answer = JSON.parse(line) as { id?: string; success?: boolean; data?: { sessions?: { status?: string; attachments?: number }[] } };
		if (answer.id !== "heap-read-1") continue;
		clearTimeout(limit); const rows = answer.data?.sessions ?? []; const mb = (n: number) => Math.round(n / 1048576);
		say({ ok: answer.success === true, connectedMs, answeredMs: Math.round(performance.now() - started), answerKB: Math.round(line.length / 1024), rows: rows.length, open: rows.filter((r) => r.status === "open").length,
			mainHeapMB: mb(Math.max(0, ...find(rows, "main_heap_bytes"))), kernelHeapMB: mb(find(rows, "kernel_heap_bytes").reduce((a, b) => a + b, 0)), kernels: find(rows, "kernel_count").reduce((a, b) => a + b, 0) });
		socket!.end(); socket!.on("close", () => process.exit(0));
	}
});
socket.write(JSON.stringify({ id: "heap-read-1", type: "list_sessions" }) + "\n");
