import { expect, test } from "bun:test";
import { once } from "node:events";
import { createConnection } from "node:net";
import { join } from "node:path";
import pin from "../../host/omo-check/patches/omo-5.1.188-gateway-port.manifest.json";
import { engineVersions } from "../../src/engine/artifact.ts";
import compatibility from "../../src/engine/compat.json";
import { startHarness, within } from "./harness.ts";

/** The engine we build says so in its own version. */
const ENGINE = engineVersions(compatibility, pin.revision).senpi;

test("an enforcing engine authenticates the bridge and preserves first and next turns", async () => {
	const h = await startHarness({ inheritedEnv: { ...process.env, SENPI_RPC_REQUIRE_TOKEN: "1" } });
	try {
		const protocol = await h.omo.command<{ engineVersion: string }>("get_protocol_info");
		expect(protocol.engineVersion).toBe(ENGINE);
		const opened = await h.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: join(h.sessionDir, "authenticated.jsonl"), cwd: h.workDir, kind: "interactive",
		});
		for (const message of ["authenticated first turn", "authenticated next turn"]) {
			const from = h.events.length;
			const idle = h.waitForEvent("authenticated turn completion", (event) =>
				event.type === "agent_idle" && event.sessionId === opened.sessionId && h.events.indexOf(event) >= from);
			await h.omo.command("prompt", { sessionId: opened.sessionId, message });
			await idle;
		}
		const requests = h.fakeModelRequests();
		expect(requests.at(-1)?.userMessages.some((message) => message.includes("authenticated first turn"))).toBe(true);
		expect(requests.at(-1)?.userMessages.some((message) => message.includes("authenticated next turn"))).toBe(true);
		const history = await h.omo.command<{ entries: unknown[] }>("get_entries", { sessionId: opened.sessionId });
		expect(history.entries.length).toBeGreaterThan(2);
		await h.omo.command("close_session", { sessionId: opened.sessionId });
	} finally { await h.stop(); }
}, 120_000);

test("an enforcing engine rejects a raw requester while the authenticated bridge stays usable", async () => {
	const h = await startHarness({ inheritedEnv: { ...process.env, SENPI_RPC_REQUIRE_TOKEN: "1" } });
	try {
		const raw = createConnection(join(h.home, "run/omo-rpc.sock"));
		try {
			const received = once(raw, "data");
			raw.write(`${JSON.stringify({ id: "unauthenticated-probe", type: "get_protocol_info" })}\n`);
			const [bytes] = await within(received, "unauthenticated refusal", 5000);
			const answer: unknown = JSON.parse(String(bytes).trim());
			expect(answer).toMatchObject({ type: "response", success: false, errorCode: "auth_required" });
			const info = await h.omo.command<{ engineVersion: string }>("get_protocol_info");
			expect(info.engineVersion).toBe(ENGINE);
		} finally { raw.destroy(); }
	} finally { await h.stop(); }
}, 120_000);
