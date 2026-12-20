import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as rm from "../../src/cli/rotate-main.ts";
import { HELP } from "../../src/cli/main.ts";
import { ROTATION_HELD_MESSAGE } from "../../src/protocol.ts";
import { isTextOf, textIn } from "../../src/server-text.ts";
import { rotateRefusal } from "../../src/hub.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";
import type { LaunchdContext, LaunchdDeps } from "../../src/cli/launchd.ts";
import { FROM, GUARDS, TO } from "./rotate-main.guards.ts";

for (const guard of GUARDS) test(`rotate-main guard: ${guard.name}`, () => guard.run({ rm }));

const dirs: string[] = [];
const servers: { stop(force?: boolean): unknown }[] = [];
afterEach(() => {
	for (const server of servers.splice(0)) server.stop(true);
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-rotate-main-"));
	dirs.push(dir);
	return dir;
}

type Reply = (send: (frame: unknown) => void, message: { type: string; conv?: string }) => void;

/** A fake gateway WebSocket that answers hello with a snapshot and conversation.rotate with `reply`. */
function gateway(reply: Reply): string {
	const server = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response("no", { status: 400 })),
		websocket: {
			message(ws, raw) {
				const message = JSON.parse(String(raw)) as { type: string; conv?: string };
				const send = (frame: unknown) => ws.send(JSON.stringify(frame));
				if (message.type === "hello") {
					send({ type: "state.snapshot", conv: "*", data: { conversations: [{ id: "work-x", threadId: "/s/zgw-work-x.jsonl" }, { id: "main", threadId: FROM }] } });
				} else reply(send, message);
			},
		},
	});
	servers.push(server);
	return `ws://127.0.0.1:${server.port}/ws`;
}

test("socketRotate sends one rotate for main after the snapshot and returns the rotated event", async () => {
	const seen: unknown[] = [];
	const url = gateway((send, message) => {
		seen.push(message);
		send({ type: "session.rotated", conv: "work-x", data: { from: "/s/a.jsonl", to: "/s/b.jsonl" } });
		send({ type: "error", conv: "work-x", data: { message: "other conversation" } });
		send({ type: "session.rotated", conv: "main", data: { reason: "manual", from: FROM, to: TO } });
	});
	expect(await rm.socketRotate(url, 10_000)).toEqual({ kind: "rotated", before: FROM, from: FROM, to: TO });
	expect(seen).toEqual([{ type: "conversation.rotate", conv: "main" }]);
});

test("socketRotate tells a held rotation from a refused one, and ends on its time limit", async () => {
	for (const lang of ["en", "ko"] as const) {
		const message = textIn(lang, ROTATION_HELD_MESSAGE);
		const held = gateway((send) => send({ type: "error", conv: "main", data: { message } }));
		expect(await rm.socketRotate(held, 10_000)).toEqual({ kind: "held", message });
	}
	const refused = gateway((send) => send({ type: "error", conv: "main", data: { message: "Error: session_retirement_unconfirmed" } }));
	expect(await rm.socketRotate(refused, 10_000)).toEqual({ kind: "error", message: "Error: session_retirement_unconfirmed" });
	const silent = gateway(() => {});
	expect(await rm.socketRotate(silent, 300)).toEqual({ kind: "timeout" });
});

test("socketRotate reports a gateway that is not listening", async () => {
	const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("") });
	const port = probe.port;
	probe.stop(true);
	expect((await rm.socketRotate(`ws://127.0.0.1:${port}/ws`, 10_000)).kind).toBe("error");
});

test("socketForceRotate sends one forced rotate, reports session.force frames and ends on the rotated event", async () => {
	const seen: unknown[] = [];
	const states: rm.ForceState[] = [];
	const url = gateway((send, message) => {
		seen.push(message);
		send({ type: "session.force", conv: "work-x", data: { state: "failed", message: "other conversation" } });
		send({ type: "session.force", conv: "main", data: { state: "scheduled", requestedAt: "2026-12-17T00:00:00.000Z" } });
		// A conversation event (it carries seq), such as the running turn's own error, is not the answer to this request.
		send({ type: "error", conv: "main", seq: 7, data: { message: "model error in the running turn" } });
		send({ type: "session.rotated", conv: "main", data: { reason: "manual_force", from: FROM, to: TO } });
	});
	expect(await rm.socketForceRotate(url, 10_000, (state) => states.push(state))).toEqual({ kind: "rotated", before: FROM, from: FROM, to: TO });
	expect(seen).toEqual([{ type: "conversation.rotate", conv: "main", force: true }]);
	expect(states).toEqual([{ state: "scheduled", requestedAt: "2026-12-17T00:00:00.000Z" } as rm.ForceState]);
});

test("socketForceRotate ends on a failed state, a refusal, a closed socket and its time limit", async () => {
	const states: rm.ForceState[] = [];
	const ignore = () => {};
	const failed = gateway((send) => send({ type: "session.force", conv: "main", data: { state: "failed", message: "handoff_failed" } }));
	expect(await rm.socketForceRotate(failed, 10_000, (state) => states.push(state))).toEqual({ kind: "failed", message: "handoff_failed" });
	expect(states.map((state) => state.state)).toEqual(["failed"]);
	const refused = gateway((send) => send({ type: "error", conv: "main", data: { message: "maintenance_held" } }));
	expect(await rm.socketForceRotate(refused, 10_000, ignore)).toEqual({ kind: "error", message: "maintenance_held" });
	const closing = gateway(() => { for (const server of servers) server.stop(true); });
	expect((await rm.socketForceRotate(closing, 10_000, ignore)).kind).toBe("closed");
	const silent = gateway(() => {});
	expect(await rm.socketForceRotate(silent, 300, ignore)).toEqual({ kind: "timeout" });
});

test("parkedMainSessions finds only main session records in every engine host folder", () => {
	const dir = temp();
	expect(rm.parkedMainSessions(dir)).toEqual([]);
	const parked = (host: string, name: string, body: string) => {
		mkdirSync(join(dir, "rpc-host-daemon", host, "handover-parked"), { recursive: true });
		writeFileSync(join(dir, "rpc-host-daemon", host, "handover-parked", name), body);
	};
	mkdirSync(join(dir, "rpc-host-daemon", "empty", "reservations"), { recursive: true });
	parked("h1", "a.json", JSON.stringify({ sessionPath: "/s/zgw-work-1.jsonl", retainOnDisconnect: true }));
	parked("h1", "b.json.123.tmp", "{");
	parked("h2", "c.json", JSON.stringify({ sessionPath: "/s/zgw-main-1.jsonl", retainOnDisconnect: true }));
	expect(rm.parkedMainSessions(dir)).toEqual(["/s/zgw-main-1.jsonl"]);
	parked("h2", "d.json", "{");
	expect(rm.parkedMainSessions(dir)).toEqual(["/s/zgw-main-1.jsonl", `${join(dir, "rpc-host-daemon", "h2", "handover-parked", "d.json")} (읽을 수 없음)`]);
});

function context(home: string): LaunchdContext {
	const env = { HOME: home, ZIGMINI_HOME: join(home, ".zigmini") };
	return { packageRoot: "/pkg/zigmini", bunPath: "/bin/bun", paths: runtimePaths(env, () => false), env, userHome: home, uid: 501 };
}

test("leftoverProcesses keeps this installation's processes and skips zigmini CLI runs and this runner", () => {
	const ctx = context("/Users/x");
	const ps = [
		"  10 /bin/bun /pkg/zigmini/src/main.ts",
		"  11 /bin/bun /Users/x/.zigmini/generations/g1/host/omo-bridge/bridge.ts",
		"  12 node /Users/x/.zigmini/omo/current/dist/cli.js --mode rpc",
		"  13 /bin/bun /pkg/zigmini/src/cli/main.ts _rotate-main-run --wait 900",
		"  14 /bin/bun /other/src/main.ts",
		"  15 /bin/bun /pkg/zigmini/src/main.ts",
		"  16 /bin/bun /pkg/zigmini/test/fixtures/fake-model.ts",
		"garbage",
	].join("\n");
	expect(rm.leftoverProcesses(ps, ctx, [15])).toEqual([
		"10 /bin/bun /pkg/zigmini/src/main.ts",
		"11 /bin/bun /Users/x/.zigmini/generations/g1/host/omo-bridge/bridge.ts",
		"12 node /Users/x/.zigmini/omo/current/dist/cli.js --mode rpc",
	]);
});

function launchdIo(): { deps: LaunchdDeps; out: string[]; err: string[] } {
	const out: string[] = [];
	const err: string[] = [];
	return { deps: { out: (text: string) => { out.push(text); }, err: (text: string) => { err.push(text); } } as unknown as LaunchdDeps, out, err };
}

test("rotateCommand detaches by default with the runner arguments and names the log file", async () => {
	const ctx = context(temp());
	const io = launchdIo();
	const launched: rm.RotateOptions[] = [];
	expect(await rm.rotateCommand(["--restart", "--wait", "30"], io.deps, ctx, (_ctx, options) => { launched.push(options); return 4242; })).toBe(rm.EXIT_OK);
	expect(launched).toEqual([{ restart: true, force: false, waitMs: 30_000, foreground: false }]);
	expect(io.out.join("")).toContain("pid 4242");
	expect(io.out.join("")).toContain(join(ctx.paths.logs, "rotate-main.log"));
	expect(await rm.rotateCommand(["--wait", "zero"], io.deps, ctx, () => { throw new Error("must not launch"); })).toBe(rm.EXIT_USAGE);
	expect(io.err.join("")).toContain("--wait");
	expect(await rm.rotateCommand(["--force"], io.deps, ctx, () => 4343)).toBe(rm.EXIT_OK);
	expect(io.out.join("")).toContain("pid 4343, 모드 강제 교체");
});

test("logLine writes one line with time, runner pid, step and result", () => {
	expect(rm.logLine(new Date("2026-10-20T14:13:00.258Z"), 77, "result", "ROTATED a\n→ b")).toBe("2026-10-20T14:13:00.258Z [77] result: ROTATED a → b\n");
});

test("the CLI help lists rotate-main with its options", () => {
	expect(HELP).toContain("rotate-main [--restart] [--wait <초>] [--foreground]");
	expect(HELP).toContain("rotate-main.log");
	expect(HELP).toContain("[--foreground] [--force]");
	expect(rm.ROTATE_HELP).toContain("[--force]");
});

test("the gateway answers a held rotation with the shared message the runner waits on", () => {
	// main.ts answers a refused plain rotation with rotateRefusal (src/hub.ts): the held text in the UI language, which the
	// runner recognizes in either language.
	const refusal = rotateRefusal(new Error("turn_running"));
	expect(refusal.code).toBe("turn_running");
	expect(isTextOf(refusal.message, ROTATION_HELD_MESSAGE)).toBe(true);
});
