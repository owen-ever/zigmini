
import { existsSync, mkdirSync, readdirSync, writeFileSync, cpSync } from "node:fs";
import { dirname, join } from "node:path";
const [wt, out, engine] = process.argv.slice(2) as [string, string, string];
const { startHarness } = await import(join(wt, "test/contract/harness.ts"));
const binary = join(engine, "node_modules/.bin/omo");
const h = await startHarness({ modelFixture: join(import.meta.dir, "model.ts"), omoBin: binary, modelInput: ["text", "image"], modelGeometry: { contextWindow: 1_000_000, maxTokens: 32_000 }, compactionSettings: { enabled: false } });
const results: [string, boolean, unknown][] = []; const check = (name: string, ok: boolean, detail: unknown = "") => { results.push([name, ok, detail]); console.log(ok ? "PASS" : "FAIL", name, JSON.stringify(detail)); };
let bad = false;
try {
	const info = await h.omo.command("get_protocol_info"); console.log("ENGINE", (info as { serverVersion?: string }).serverVersion);
	const cwd = join(h.workDir, "a"); mkdirSync(cwd, { recursive: true }); writeFileSync(join(cwd, "note.txt"), "hello\n");
	const open = await h.omo.command("open_session", { sessionPath: join(h.sessionDir, "zgw-a.jsonl"), cwd, permissionPreset: "read-only", retain_on_disconnect: true, kind: "interactive", auto_title: false, context: { zgw_conv: "a" } }) as { sessionId: string };
	const release = join(out, "release"); await h.omo.command("prompt", { sessionId: open.sessionId, message: "HOLD " + release + " note.txt" });
	const until = Date.now() + 30_000; while (!readdirSync(out).some((f) => f.startsWith("release.held"))) { if (Date.now() > until) throw new Error("no held turn"); await Bun.sleep(50); }
	const run = dirname(/listening on unix:\/\/(\S+)/.exec(h.processLog())![1]!);
	const look = async () => { const s = await h.omo.command("get_state", { sessionId: open.sessionId }) as { isStreaming?: boolean }; const l = await h.omo.command("list_sessions") as { sessions: { sessionId: string; attachments: number; status: string; retain_on_disconnect: boolean }[] }; const r = l.sessions.find((x) => x.sessionId === open.sessionId)!; return { streaming: s.isStreaming, attachments: r.attachments, status: r.status, retained: r.retain_on_disconnect, sessions: l.sessions.length }; };
	const before = await look(); console.log("BEFORE", JSON.stringify(before)); check("the conversation is answering", before.streaming === true, before);
	for (const [i, mode] of ["read", "read", "read", "drop", "read"].entries()) {
		const mark = h.events.length; const logAt = h.processLog().length;
		const p = Bun.spawn(["bun", join(import.meta.dir, "read-heap.ts"), wt, run, binary, h.agentDir, mode], { stdout: "pipe", stderr: "pipe" });
		const [code, text, err] = await Promise.all([p.exited, new Response(p.stdout).text(), new Response(p.stderr).text()]);
		await Bun.sleep(1_000);
		const now = await look(); const events = h.events.slice(mark).filter((e: { type: string }) => e.type !== "response").map((e: { type: string }) => e.type); const log = h.processLog().slice(logAt).split("\n").filter((l: string) => l.trim());
		console.log("READ", i + 1, mode, text.trim(), err.trim().slice(0, 300));
		check("read " + (i + 1) + " answered and ended", code === 0 && JSON.parse(text).ok === true);
		check("read " + (i + 1) + " changed nothing", JSON.stringify(now) === JSON.stringify(before), now);
		check("read " + (i + 1) + " caused no event and no log line", events.length === 0 && log.length === 0, { events: [...new Set(events)], log: log.slice(0, 4).map((l: string) => l.slice(0, 160)) });
	}
	const mark = h.events.length; writeFileSync(release, "");
	await h.waitForEvent("agent_idle", (e: { type: string; sessionId?: string }) => e.type === "agent_idle" && e.sessionId === open.sessionId && h.events.indexOf(e) >= mark, 30_000);
	const end = h.events.slice(mark).findLast((e: { type: string; message?: { role?: string } }) => e.type === "message_end" && e.message?.role === "assistant") as { message: { stopReason: string; content: { text?: string }[] } };
	check("the answer finished normally after the reads", end.message.stopReason === "stop" && /^ok /.test(end.message.content.map((c) => c.text ?? "").join("")), end.message.stopReason);
} catch (error) { bad = true; console.error("CONN_FAILED", error); writeFileSync(join(out, "process.log"), h.processLog()); }
finally { cpSync(h.sessionDir, join(out, "sessions"), { recursive: true }); await h.stop(); }
console.log("RESULT", results.filter((r) => r[1]).length + "/" + results.length); process.exit(bad || results.some((r) => !r[1]) ? 1 : 0);
