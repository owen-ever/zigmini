import { afterAll, beforeAll, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { engineDescription } from "../fixtures/agent-tool-engine.ts";
import { startTerminalWorld, type Exec, type TerminalWorld } from "../fixtures/agent-terminal-engine.ts";
import { childModel } from "../fixtures/agent-child-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Plan agent-isolation-review-20261114 todo 26 (operator decision 2026-12-04, "(나) 두 도구만 추가"): the owner adds thread_close and
// thread_archive from the agent editor (the owner grant the web's 추가 sends). The engine still runs them only on a thread the agent
// created (todo 16, decision 3755c9bf): another session's thread and the agent's own session are refused. Real engine host as in
// agent-thread-ownership.contract.test.ts; local scripted model; synthetic names only.

const AGENT = "agent-t26";
const CONV = "conv-t26";
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:t26" } as const;
const evidence: Record<string, unknown>[] = [];
let w: TerminalWorld;
let agent = "";
let mainId = "";

type Json = Record<string, unknown>;
const result = (exec: Exec): Json => {
	if (exec.outcome !== "ran") return {};
	const content = JSON.parse(exec.text) as { text?: string }[];
	try { return JSON.parse(content[0]?.text ?? "{}") as Json; } catch { return {}; }
};
const code = (exec: Exec) => {
	const error = (result(exec).error ?? {}) as Json;
	return ((error.details ?? {}) as Json).reason ?? error.code ?? (exec.outcome === "ran" ? null : exec.outcome);
};

beforeAll(async () => {
	console.log("T26_CONTRACT_ENGINE", engineDescription());
	w = await startTerminalWorld(AGENT, CONV, { model: childModel().respond, threadHost: true });
	await w.startHost();
	w.grant([["thread_create", ["control_owned"]], ["thread_list", ["control_owned"]]]);
	for (const toolName of ["thread_close", "thread_archive"]) {
		w.store.toolPermissions.ownerGrant(AGENT, { operationId: randomUUID(), toolName, operations: ["control_owned"] }, OWNER);
	}
	const main = await w.open({ managed: false });
	mainId = (await w.identity(main)).durableSessionId;
	agent = await w.open({ managed: true });
	await w.bind(agent);
}, 300_000);

afterAll(async () => {
	if (w) {
		const receipt = await w.dispose();
		removeOwnedTemp(w.temp);
		console.log("T26_CONTRACT_CLEANUP", JSON.stringify({ ...receipt, action: "remove" }));
	}
	console.log("T26_CONTRACT_EVIDENCE", JSON.stringify(evidence));
}, 120_000);

test("T26 owner pre-grant: the owner's thread_close and thread_archive grants run only on a thread the agent created", async () => {
	const grants = w.store.toolPermissions["grants"](AGENT).filter((grant) => grant.state === "active").map((grant) => [grant.toolKey.originalName, grant.originDecisionId.split(":")[0]]);
	const own = String(result(await w.exec(agent, "thread_create", { name: "t26-own" })).thread ?? "");
	const foreignArchive = await w.exec(agent, "thread_archive", { thread: mainId, all_scope: true });
	const foreignClose = await w.exec(agent, "thread_close", { thread: mainId, all_scope: true });
	const selfArchive = await w.exec(agent, "thread_archive", { thread: "self" });
	const selfClose = await w.exec(agent, "thread_close", {});
	const ownArchive = await w.exec(agent, "thread_archive", { thread: own });
	const ownClose = await w.exec(agent, "thread_close", { thread: own });
	evidence.push({ case: "owner pre-grant", grants, ownThread: own.slice(0, 8), foreign: [code(foreignArchive), code(foreignClose)], self: [code(selfArchive), code(selfClose)],
		own: [code(ownArchive), code(ownClose), result(ownClose).closed ?? null] });
	// The two grants are made in the same millisecond and grants() orders by (created_at, random id): compare them as a set.
	expect(grants.filter(([name]) => name === "thread_close" || name === "thread_archive").map((pair) => pair.join(":")).sort()).toEqual(["thread_archive:owner-grant", "thread_close:owner-grant"]);
	expect(own).toMatch(/^[0-9a-f-]{36}$/);
	expect([code(foreignArchive), code(foreignClose)]).toEqual(["agent_thread_not_owned", "agent_thread_not_owned"]);
	expect([code(selfArchive), code(selfClose)]).toEqual(["agent_thread_self_refused", "agent_thread_self_refused"]);
	expect([code(ownArchive), code(ownClose), result(ownClose).closed]).toEqual([null, null, true]);
}, 240_000);
