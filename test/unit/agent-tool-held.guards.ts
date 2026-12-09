import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Held from "../../host/omo-bridge/agent-aside-tool.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for 294 D1/D2 session pieces (host/omo-bridge/agent-aside-tool.ts): the held-call parser, the zgw_aside
// permission check against the granted operations, and the CLI account confirmation. The module is a parameter so the
// mutation run can use a mutated copy of host/omo-bridge.
type Modules = typeof Held;
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-bridge/agent-aside-tool.ts", anchor: "export function asidePermits(" },
	{ file: "host/omo-bridge/agent-aside-tool.ts", anchor: "export function asideGrantedOperations(" },
	{ file: "host/omo-bridge/agent-aside-tool.ts", anchor: "export function asideCallDecision(" },
	{ file: "host/omo-bridge/agent-aside-tool.ts", anchor: "export function parseAsideAccount(" },
	{ file: "host/omo-bridge/agent-aside-tool.ts", anchor: "export async function asideAccount(" },
	{ file: "host/omo-bridge/agent-aside-tool.ts", anchor: "export function heldOperation(" },
	{ file: "host/omo-bridge/agent-aside-tool.ts", anchor: "export function asideExecutor(" },
];
export async function load(_src: string, root: string): Promise<Modules> { return import(join(root, "host/omo-bridge/agent-aside-tool.ts")); }

const pending = (toolCallId: string, data: unknown, isError = true) =>
	({ toolCallId, isError, result: { content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data) }] } });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T20: the zgw_aside executor runs a granted call with this call's abort signal and policy scope; it holds or refuses otherwise", run: async (m) => {
		const { AsyncLocalStorage } = await import("node:async_hooks");
		const scope = new AsyncLocalStorage<readonly string[]>();
		const seen: unknown[] = [];
		const held: unknown[] = [];
		let policy: unknown = { operations: { zgw_aside: ["read"] }, missing: "hold" };
		let made = 0;
		const execute = m.asideExecutor({ policy: async (toolCallId) => { seen.push(["policy", toolCallId]); return policy; }, context: () => ({ agentId: "a1", incarnation: 4 }),
			adapter: () => { made++; return { invoke: async (ctx, input, signal) => { seen.push(["invoke", ctx, input, signal, scope.getStore()]); return { ok: true, n: 1 }; } }; },
			scope, hold: async (toolCallId, params) => { held.push([toolCallId, params]); return { ok: false, state: "permission_pending" }; } });
		const stop = new AbortController();
		deepStrictEqual(await execute("c1", { operation: "read", targetHandle: "h" }, stop.signal),
			{ content: [{ type: "text", text: JSON.stringify({ ok: true, n: 1 }) }], details: { ok: true, n: 1 } });
		deepStrictEqual(seen, [["policy", "c1"], ["invoke", { agentId: "a1", incarnation: 4 }, { operation: "read", targetHandle: "h" }, stop.signal, ["read"]]]);
		strictEqual((seen[1] as unknown[])[3], stop.signal);
		policy = { operations: {}, missing: "hold" };
		deepStrictEqual((await execute("c2", { operation: "click" })).details, { ok: false, state: "permission_pending" });
		deepStrictEqual(held, [["c2", { operation: "click" }]]);
		policy = { operations: {}, missing: "deny" };
		deepStrictEqual((await execute("c3", { operation: "read" })).details, { ok: false, refused: "permission_denied" });
		policy = { operations: { zgw_aside: ["read"] } };
		deepStrictEqual((await execute("c4", { operation: "evaluate" })).details, { ok: false, refused: "permission_denied" });
		deepStrictEqual([made, seen.length, held.length], [1, 5, 1]);
	} },
	{ name: "D2: only this call's own permission_pending result is a held call", run: (m) => {
		const held = { state: "permission_pending", requestId: "agent-tool-request:agent-op:c1", operationId: "agent-op:c1" };
		deepStrictEqual(m.heldOperation(pending("c1", held)), { operationId: "agent-op:c1", requestId: "agent-tool-request:agent-op:c1" });
		strictEqual(m.heldOperation(pending("c2", held)), null);
		strictEqual(m.heldOperation(pending("c1", held, false)), null);
		strictEqual(m.heldOperation(pending("c1", { ...held, state: "denied" })), null);
		strictEqual(m.heldOperation(pending("c1", { ...held, requestId: 7 })), null);
		strictEqual(m.heldOperation(pending("c1", "agent_tool_not_allowed")), null);
		strictEqual(m.heldOperation(pending("c1", "{not json")), null);
		strictEqual(m.heldOperation({ toolCallId: "c1", isError: true, result: { content: [pending("c1", held).result.content[0], { type: "text", text: "x" }] } }), null);
	} },
	{ name: "tool unit: any held zgw_aside operation allows every permission class; none allows nothing", run: (m) => {
		for (const permission of ["browser.aside.read", "browser.aside.control"] as const) {
			for (const operation of ["read", "view", "list", "open_owned", "navigate", "click", "fill", "close"]) strictEqual(m.asidePermits([operation], permission), true);
			strictEqual(m.asidePermits([], permission), false);
		}
	} },
	{ name: "tool unit: holding zgw_aside runs every operation; without it the call is held for one card, or refused when blocked", run: (m) => {
		const held = { operations: { zgw_aside: ["read"] }, missing: "hold" };
		for (const operation of ["list_tabs", "read", "screenshot", "open_owned", "navigate_owned", "click", "fill", "close_owned"]) strictEqual(m.asideCallDecision(held, operation), "run");
		strictEqual(m.asideCallDecision({ operations: { edit: ["write"] }, missing: "hold" }, "click"), "hold");
		strictEqual(m.asideCallDecision({ operations: {}, missing: "deny" }, "click"), "refuse");
		strictEqual(m.asideCallDecision(held, "evaluate"), "refuse");
		strictEqual(m.asideCallDecision(held, 7), "refuse");
		strictEqual(m.asideCallDecision(null, "read"), "refuse");
	} },
	{ name: "D1: only well-formed zgw_aside operations of the policy read count", run: (m) => {
		deepStrictEqual(m.asideGrantedOperations({ operations: { zgw_aside: ["read", 3, "view"], edit: ["edit"] } }), ["read", "view"]);
		deepStrictEqual(m.asideGrantedOperations({ operations: { edit: ["edit"] } }), []);
		deepStrictEqual(m.asideGrantedOperations({ operations: { zgw_aside: "read" } }), []);
		deepStrictEqual(m.asideGrantedOperations(null), []);
	} },
	{ name: "D1: the account is confirmed only from exactly one marked, signed-in line", run: async (m) => {
		strictEqual(m.parseAsideAccount("* u0  a@b  signed in  profiles: Profile 0\n  provider: google\n"), "u0");
		strictEqual(m.parseAsideAccount("  u0  a@b  signed in\n* u1  c@d  signed in\n"), "u1");
		strictEqual(m.parseAsideAccount("* u0  a@b  signed out\n"), null);
		strictEqual(m.parseAsideAccount("* u0  a@b  signed in\n* u1  c@d  signed in\n"), null);
		strictEqual(m.parseAsideAccount("u0 signed in\n"), null);
		strictEqual(await m.asideAccount("/nonexistent/aside", () => false), null);
	} },
	{ name: "D1: the account comes from a successful `aside account status` run only", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-aside-account-"));
		try {
			const cli = (name: string, code: number) => {
				const path = join(dir, name);
				writeFileSync(path, `#!/bin/sh\n[ "$1 $2" = "account status" ] || exit 9\necho '* u3  someone  signed in  profiles: Profile 0'\nexit ${code}\n`);
				chmodSync(path, 0o755);
				return path;
			};
			strictEqual(await m.asideAccount(cli("ok", 0)), "u3");
			strictEqual(await m.asideAccount(cli("failed", 1)), null);
		} finally { rmSync(dir, { recursive: true, force: true }); }
	} },
];
