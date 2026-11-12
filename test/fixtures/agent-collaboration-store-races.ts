import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { strictEqual, deepStrictEqual, ok } from "node:assert/strict";
import { join } from "node:path";
import { world, request, consume, settle } from "./agent-collaboration-store.ts";
import type * as Storage from "../../src/store.ts";

type Job = { readonly dir: string; readonly holdWriter: boolean; readonly binding: unknown; readonly operation: unknown };
function writer(job: Job) {
	const child = spawn(process.execPath, [join(import.meta.dir, "agent-collaboration-store-writer.ts"), JSON.stringify(job)], { stdio: ["pipe", "pipe", "pipe"] });
	const lines: string[] = [];
	const signals = new Map<string, ReturnType<typeof Promise.withResolvers<string>>>();
	for (const name of ["READY", "ATTEMPT", "LOCKED", "RESULT", "CLOSED"]) signals.set(name, Promise.withResolvers<string>());
	const reader = createInterface({ input: child.stdout });
	reader.on("line", line => { lines.push(line); signals.get(line.split(" ")[0] ?? "")?.resolve(line); });
	let stderr = "";
	child.stderr.on("data", data => { stderr += String(data); });
	const exited = once(child, "exit").then(([code]) => { reader.close(); return { code, stderr }; });
	const timeout = setTimeout(() => {
		for (const signal of signals.values()) signal.reject(new Error("writer_barrier_timeout"));
		child.kill("SIGKILL");
	}, 8000);
	const signal = async (name: string) => {
		const pending = signals.get(name);
		if (!pending) throw new TypeError("writer_signal_missing");
		return pending.promise;
	};
	return {
		child, lines, signal, go: () => child.stdin.write("G"),
		async close() {
			if (child.exitCode === null) child.kill("SIGKILL");
			const result = await exited;
			clearTimeout(timeout);
			child.stdin.end();
			return result;
		},
		async result() {
			const line = await signal("RESULT");
			const result: { ok: boolean; value?: { requestId?: string }; error?: string } = JSON.parse(line.slice(7));
			await signal("CLOSED");
			const exit = await exited;
			clearTimeout(timeout);
			strictEqual(exit.code, 0, exit.stderr);
			return result;
		},
	};
}

export const RACES = [
	{ name: "Q-03 independent writer processes share one atomic admission", run: async (storage: typeof Storage) => {
		// Given two independent SQLite writers and barriers registered before either admission.
		const w = world(storage);
		const pending = w.store.beginAgentStage({ operationKey: "atomic-file", source: { kind: "agent_path", path: "brief.txt", sha256: "a".repeat(64) },
			target: { agentId: "A", convId: "A", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null }, w.main, w.gate);
		const staging = w.store.claimAgentStage(pending.transferId, pending.revision, w.gate);
		const artifact = w.store.sealAgentStage({ transferId: staging.transferId, expectedRevision: staging.revision, sha256: "a".repeat(64), bytes: 9, mediaType: "text/plain", name: "brief.txt", sealedName: "sealed-brief" }, w.gate);
		const job = { dir: w.dir, binding: w.main, operation: { kind: "admit", input: { ...request(), files: [artifact.id] } } };
		const a = writer({ ...job, holdWriter: true });
		const b = writer({ ...job, holdWriter: false });
		try {
			await Promise.all([a.signal("READY"), b.signal("READY")]);
			// When A owns the write transaction and B enters the same-key operation before A releases.
			a.go(); await a.signal("LOCKED");
			b.go(); await b.signal("ATTEMPT");
			a.go();
			const [first, second] = await Promise.all([a.result(), b.result()]);
			// Then both receipts identify one persisted request/input and exactly two cards.
			ok(first.ok); deepStrictEqual(second, first);
			const data = {
				requests: w.db.query("SELECT id,root_id,parent_id,submission_key FROM agent_requests").all(),
				activations: w.db.query("SELECT id,request_id,input_id,input_seq FROM agent_activations").all(),
				cards: w.db.query("SELECT seq,conv,json_extract(data,'$.requestId') request_id FROM events WHERE type='message.collaboration'").all(),
				grants: w.db.query("SELECT grant_id,artifact_id,request_id,grantee_conv FROM agent_artifact_grants").all(),
			};
			strictEqual(data.requests.length, 1); strictEqual(data.activations.length, 1); strictEqual(data.cards.length, 2); strictEqual(data.grants.length, 1);
			console.log("T2_Q03_DB", JSON.stringify({ ...data, writerPids: [a.child.pid, b.child.pid], barriers: [a.lines, b.lines] }));
		} finally { await a.close(); await b.close(); w.close(); }
	} },
	...(["result", "cancel"] as const).map(winner => ({
		name: `Q-11 independent writers serialize ${winner} before its competitor`,
		run: async (storage: typeof Storage) => {
			// Given a settled running activation and two operations with the same request revision.
			const w = world(storage);
			const accepted = w.store.acceptAgentRequest(request(), w.main, w.gate);
			const binding = consume(w, accepted.requestId);
			settle(w, binding);
			const req = w.store.getAgentRequest(accepted.requestId); ok(req);
			const jobs = {
				result: { binding, operation: { kind: "result", input: { requestId: req.id, expectedRevision: req.revision, toolCallId: "result-race", outcome: "completed", text: "DONE", artifacts: [] } } },
				cancel: { binding: w.main, operation: { kind: "cancel", input: { requestId: req.id, expectedRevision: req.revision, reason: "cancel-race" } } },
			};
			const a = writer({ dir: w.dir, ...jobs[winner], holdWriter: true });
			const b = writer({ dir: w.dir, ...jobs[winner === "result" ? "cancel" : "result"], holdWriter: false });
			try {
				await Promise.all([a.signal("READY"), b.signal("READY")]);
				// When the first writer's lock is held across the second writer's operation boundary.
				a.go(); await a.signal("LOCKED"); b.go(); await b.signal("ATTEMPT"); a.go();
				const [first, second] = await Promise.all([a.result(), b.result()]);
				// Then only the winner commits, with no late result or reply after cancellation.
				ok(first.ok); strictEqual(second.ok, false);
				strictEqual(w.store.getAgentRequest(req.id)?.state, winner === "result" ? "completed" : "cancelled");
				strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_results").get()?.n, winner === "result" ? 1 : 0);
				console.log("T2_CAS_RACE", JSON.stringify({ winner, first, second, writerPids: [a.child.pid, b.child.pid], barriers: [a.lines, b.lines] }));
			} finally { await a.close(); await b.close(); w.close(); }
		},
	})),
];
