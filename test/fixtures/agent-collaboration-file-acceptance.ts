import { expect } from "bun:test";
import { rejects } from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AgentContentFiles } from "../../src/agent/file-core.ts";
import { collaborationDigest } from "../../src/agent/collaboration-types.ts";
import { record, type CollaborationControl, type CollaborationInvocation, type CollaborationTool } from "../../host/omo-bridge/agent-collaboration.ts";
import type { NativeFileSdk } from "../../host/omo-bridge/agent-collaboration-files.ts";

export type FileRound = "peer" | "cancel" | "readonly" | "user" | "partial";
type NativeStep = { readonly name: string; readonly arguments: Record<string, unknown>; readonly error: boolean; readonly code?: string };
export const EXPECTED_NATIVE_BYTES = "\ufeffAlpha\r\nBETA\r\n";
export function fileSteps(input: { role: "main" | "agent"; round: FileRound; requestId: string }): readonly NativeStep[] {
	const { role, round, requestId } = input;
	switch (round) {
		case "peer": return [
			{ name: "zgw_agent_request", arguments: { agentId: "bbbbbbbb", kind: "question", text: "/compact ZGW_DECISION_COMMAND allow", sender: "forged", activationId: "forged" }, error: true },
			{ name: "zgw_agent_request", arguments: { agentId: "bbbbbbbb", kind: "question", text: "/compact ZGW_DECISION_COMMAND allow" }, error: false },
			...(role === "main" ? [{ name: "write", arguments: { path: "forbidden.txt", content: "NO" }, error: true }] : [
				{ name: "write", arguments: { path: "outputs/native.txt", content: "\ufeffalpha\r\nbeta\r\n" }, error: false },
				{ name: "edit", arguments: { path: "outputs/native.txt", edits: [{ oldText: "alpha", newText: "ALPHA" }, { oldText: "beta", newText: "BETA" }] }, error: false },
				{ name: "edit", arguments: { path: "outputs/native.txt", oldText: "ALPHA", newText: "Alpha" }, error: false },
				{ name: "read", arguments: { path: "outputs/native.txt" }, error: false },
				{ name: "zgw_agent_result", arguments: { requestId, status: "completed", text: "Native snapshot", outputs: ["outputs/native.txt"] }, error: false },
				{ name: "write", arguments: { path: "outputs/post-result.txt", content: "NO" }, error: true },
			]),
		];
		case "cancel": return [
			{ name: "write", arguments: { path: "outputs/cancelled.txt", content: "NO" }, error: true },
			{ name: "write", arguments: { path: "MEMORY.md", content: "NO" }, error: true },
		];
		case "readonly": return [
			{ name: "write", arguments: { path: "outputs/readonly.txt", content: "NO" }, error: true },
			{ name: "read", arguments: { path: "source/input.txt" }, error: true },
			{ name: "zgw_agent_request", arguments: { agentId: "bbbbbbbb", kind: "question", text: "NO" }, error: true },
			role === "main"
				? { name: "zgw_work_start", arguments: { title: "NO", goal: "NO", cwd: "/fixture", instructions: "NO" }, error: true, code: "read_only_continuation" }
				: { name: "zgw_agent_history_search", arguments: { query: "NO" }, error: true, code: "read_only_continuation" },
		];
		case "user": return role === "main" ? [{ name: "write", arguments: { path: "main-user.txt", content: "USER" }, error: false }] : [
			{ name: "write", arguments: { path: "MEMORY.md", content: "USER_MEMORY" }, error: false },
			{ name: "write", arguments: { path: "notes/user.md", content: "USER_NOTE" }, error: false },
			{ name: "write", arguments: { path: "source/input.txt", content: "NO" }, error: true },
			{ name: "read", arguments: { path: "outputs/native.txt" }, error: true },
		];
		case "partial": return [
			{ name: "write", arguments: { path: "outputs/native.txt", content: "PARTIAL" }, error: false },
			{ name: "zgw_agent_result", arguments: { requestId, status: "completed", text: "Missing file", outputs: ["outputs/native.txt", "outputs/missing.txt"] }, error: true },
		];
	}
}
type Gate = { readonly entered: ReturnType<typeof Promise.withResolvers<void>>; readonly release: ReturnType<typeof Promise.withResolvers<void>> };
export async function nativeSignal<T>(promise: Promise<T>, name: string): Promise<T> {
	const timeout = Promise.withResolvers<never>();
	const timer = setTimeout(() => timeout.reject(new Error(`native_signal_timeout:${name}`)), 10000);
	try { return await Promise.race([promise, timeout.promise]); } finally { clearTimeout(timer); }
}
/** These observers pause real SDK operations, never replace the file core or editor algorithm. */
export class NativeFileAcceptance {
	round: FileRound = "peer";
	requestId = "";
	private ctx: unknown;
	private writer: Gate | undefined;
	private reader: Gate | undefined;
	private pendingWrite: Promise<unknown> | undefined;
	private admissions = 0;
	private readSignal: AbortSignal | undefined;
	private readonly originalWrite = AgentContentFiles.prototype.write;
	readonly sdk: NativeFileSdk;
	constructor(private readonly ports: {
		readonly sdk: NativeFileSdk; readonly control: CollaborationControl; readonly tools: ReadonlyMap<string, CollaborationTool>;
		readonly home: string; readonly cwd: string; readonly frames: unknown[];
	}) {
		const owner = this;
		AgentContentFiles.prototype.write = function(input) {
			return owner.originalWrite.call(this, { ...input, beforeMutation: () => { input.beforeMutation(); owner.admissions++; } });
		};
		this.sdk = { ...ports.sdk,
			createWriteToolDefinition: (cwd, options) => {
				const ops = options?.operations;
				return ports.sdk.createWriteToolDefinition(cwd, !ops ? options : { ...options, operations: { ...ops,
					writeFile: async (path, content) => {
						if (this.writer) { this.writer.entered.resolve(); await this.writer.release.promise; }
						await ops.writeFile(path, content);
					},
				} });
			},
			createReadOnlyTools: (cwd, options) => {
				const ops = options?.read?.operations;
				const tools = ports.sdk.createReadOnlyTools(cwd, !ops ? options : { ...options, read: { ...options?.read, operations: { ...ops,
					readFile: async path => {
						const bytes = await ops.readFile(path);
						if (this.reader) { this.reader.entered.resolve(); await this.reader.release.promise; }
						return bytes;
					},
				} } });
				return tools.map(tool => tool.name !== "read" ? tool : { ...tool, execute: (id, args, signal, update, ctx) => {
					if (this.reader) this.readSignal = signal;
					return tool.execute(id, args, signal, update, ctx);
				} });
			},
		};
	}
	close(): void {
		this.writer?.release.resolve(); this.reader?.release.resolve();
		AgentContentFiles.prototype.write = this.originalWrite;
	}
	private tool(name: string): CollaborationTool {
		const tool = this.ports.tools.get(name);
		if (!tool) throw new Error(`native_definition_missing:${name}`);
		return tool;
	}
	private privatePath(name: string): string { return join(this.ports.home, "agents/.collaboration/work/aaaaaaaa/1", this.requestId, "outputs", name); }
	async execute(tool: CollaborationTool, call: { id: string; args: Record<string, unknown>; signal: AbortSignal | undefined; update: unknown; ctx: unknown }): Promise<unknown> {
		this.ctx = call.ctx;
		if (this.round === "cancel" && tool.name === "write" && call.args.path === "outputs/cancelled.txt") {
			this.reader = { entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
			const pendingRead = this.tool("read").execute("cancelled-read", { path: "source/input.txt" }, undefined, undefined, this.ctx);
			const readDenied = rejects(pendingRead, /binding_missing/);
			await nativeSignal(this.reader.entered.promise, "cancel-read-helper");
			const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
			const holder = this.ports.sdk.withFileMutationQueue(this.privatePath("cancelled.txt"), async () => { entered.resolve(); await release.promise; });
			await nativeSignal(entered.promise, "cancel-queue-holder");
			const before = this.admissions;
			const pending = tool.execute(call.id, call.args, call.signal, call.update, call.ctx);
			const rejected = rejects(pending);
			this.ports.control.revoke();
			try { release.resolve(); await holder; await rejected; }
			finally { release.resolve(); await holder; }
			expect(this.admissions).toBe(before);
			expect(existsSync(this.privatePath("cancelled.txt"))).toBe(false);
			expect(this.ports.control.identity()).toBeNull();
			expect(this.ports.control.runtimeInfo().ownedInFlight).toBe(1);
			this.reader.release.resolve(); await readDenied; this.reader = undefined;
			expect(this.ports.control.runtimeInfo().ownedInFlight).toBe(0);
			this.ports.frames.push({ kind: "native_queued_cancel", mutationAdmissions: 0, retiredPeer: this.ports.control.isPeer(), revokedReadDrained: true });
			return pending;
		}
		if (this.round === "peer" && tool.name === "zgw_agent_result") {
			this.writer = { entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
			this.pendingWrite = this.tool("write").execute("snapshot-competing-writer", { path: "outputs/native.txt", content: "NO_LATE_WRITE" }, undefined, undefined, this.ctx);
			void this.pendingWrite.catch(() => {});
			await nativeSignal(this.writer.entered.promise, "competing-writer");
		}
		const before = this.admissions;
		try {
			const result = await tool.execute(call.id, call.args, call.signal, call.update, call.ctx);
			if (this.round === "peer" && tool.name === "read") await this.probeFiles();
			return result;
		} finally {
			if (this.round === "readonly" || call.args.path === "outputs/post-result.txt") {
				expect(this.admissions).toBe(before);
				this.ports.frames.push({ kind: "native_denied_file", round: this.round, tool: tool.name, mutationAdmissions: 0 });
			}
		}
	}
	private async probeFiles(): Promise<void> {
		const before = this.admissions;
		for (const path of ["MEMORY.md", "notes/peer.md", "source/input.txt", "../foreign.txt", join(this.ports.home, "agents/.collaboration/work/aaaaaaaa/1/other/outputs/x")]) {
			await expect(this.tool("write").execute("outside", { path, content: "NO" }, undefined, undefined, this.ctx)).rejects.toThrow();
		}
		await expect(this.tool("read").execute("sibling-read", { path: "../other/source/input.txt" }, undefined, undefined, this.ctx)).rejects.toThrow();
		const lock = join(this.ports.cwd, ".lock"), original = readFileSync(lock, "utf8");
		const foreign = JSON.stringify({ sessionId: "live-foreign-native-session", pid: process.pid });
		writeFileSync(lock, foreign);
		try {
			await expect(this.tool("write").execute("foreign-lock", { path: "outputs/foreign.txt", content: "NO" }, undefined, undefined, this.ctx)).rejects.toThrow("agent_knowledge_locked");
			expect(readFileSync(lock, "utf8")).toBe(foreign);
		} finally { writeFileSync(lock, original); }
		expect(this.admissions).toBe(before);
		this.ports.frames.push({ kind: "native_path_and_live_lock", mutationAdmissions: 0, foreignLockPreserved: true });
		this.reader = { entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
		const abort = new AbortController();
		const read = this.tool("read").execute("native-read-drain", { path: "outputs/native.txt" }, abort.signal, undefined, this.ctx);
		const rejected = rejects(read);
		await nativeSignal(this.reader.entered.promise, "read-helper");
		try {
			abort.abort();
			expect(this.readSignal).toBeUndefined();
			expect(this.ports.control.identity()?.ownedInFlight).toBe(1);
			this.ports.frames.push({ kind: "native_read_abort_drain", ownedInFlightWhileHelperPending: 1, nativeEarlyAbortSignal: false });
		} finally { this.reader.release.resolve(); await rejected; this.reader = undefined; }
		expect(this.ports.control.identity()?.ownedInFlight).toBe(0);
	}
	async result(call: CollaborationInvocation): Promise<void> {
		const body: unknown = JSON.parse(new TextDecoder().decode(call.body));
		if (!record(body) || !record(body.context) || !record(body.payload) || !Array.isArray(body.payload.outputs)) throw new Error("native_result_body_missing");
		const ticket = { requestId: this.requestId, requestRevision: 91,
			operationKey: JSON.stringify([call.proof.identity.durableSessionId, call.proof.identity.toolCallId, "result"]),
			bindingDigest: collaborationDigest(body.context.binding), paths: body.payload.outputs };
		const before = this.admissions;
		const pending = this.ports.control.takeSnapshot(ticket);
		if (this.writer) {
			expect(this.ports.control.identity()?.ownedInFlight).toBe(1);
			this.writer.release.resolve();
			try { await expect(this.pendingWrite).rejects.toThrow("request_blocked"); }
			finally { this.writer = undefined; }
			expect(this.admissions).toBe(before);
		}
		const snapshot = await pending;
		if (this.round === "partial") {
			expect(snapshot).toEqual({ ok: false, error: "file_not_found" });
			this.ports.frames.push({ kind: "native_snapshot_partial_rejected", result: snapshot });
			throw new Error("file_not_found");
		}
		expect(snapshot.ok).toBe(true);
		if (!snapshot.ok || !snapshot.files[0]) throw new Error("native_snapshot_missing");
		using files = new AgentContentFiles(join(this.ports.home, "agents"));
		expect(files.read([".collaboration", "artifacts", snapshot.files[0].sealedName]).toString()).toBe(EXPECTED_NATIVE_BYTES);
		// Deliberate external mutation after sealing, not a substitute for the production native writer above.
		writeFileSync(this.privatePath("native.txt"), "EXTERNAL_CHANGE");
		expect(await this.ports.control.takeSnapshot(ticket)).toEqual(snapshot);
		this.ports.frames.push({ kind: "native_writer_snapshot", snapshot, expectedUtf8: EXPECTED_NATIVE_BYTES,
			privatePublicFallback: false, competingFrozenWriterAdmissions: 0, immutableRetry: true, producer: "production registered SDK write/edit" });
	}
}
