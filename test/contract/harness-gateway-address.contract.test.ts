import { expect, test } from "bun:test";
import { join } from "node:path";
import { startHarness } from "./harness.ts";

test("bug 756: main and work turns never reach an inherited gateway port", async () => {
	const requests: string[] = [];
	const recorder = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(request) {
			requests.push(`${request.method} ${new URL(request.url).pathname}`);
			return new Response(null, { status: 503 });
		},
	});
	try {
		const h = await startHarness({
			inheritedEnv: { ...process.env, ZGW_WORK_URL: undefined, ZGW_PORT: String(recorder.port) },
		});
		try {
			for (const role of ["main", "work"] as const) {
				const { sessionId } = await h.omo.command<{ sessionId: string }>("open_session", {
					sessionPath: join(h.sessionDir, `${role}.jsonl`), cwd: h.workDir,
					kind: role === "main" ? "interactive" : "worker",
					retain_on_disconnect: true,
					context: { zgw_role: role, zgw_conv: "main", ...(role === "work" ? { zgw_work: "address-probe" } : {}) },
				});
				const message = `gateway address probe ${role}`;
				const idle = h.waitForEvent(`${role} idle`, (e) => e.type === "agent_idle" && e.sessionId === sessionId);
				await h.omo.command("prompt", { sessionId, message });
				await idle;
				expect(h.fakeModelRequests().some((r) => r.userMessages.some((m) => m.includes(message)))).toBe(true);
			}
		} finally {
			await h.stop();
		}
		expect(requests).toEqual([]);
	} finally {
		await recorder.stop(true);
	}
}, 120_000);
