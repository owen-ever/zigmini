import { strictEqual, rejects, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type * as Extension from "../../host/omo-bridge/agent-collaboration.ts";
import type { NativeFileSdk } from "../../host/omo-bridge/agent-collaboration-files.ts";
import type { Guard } from "../fixtures/mutation.ts";
import { fixture } from "./agent-collaboration-extension.guards.ts";

/** Unit operations exercise the real core; these definitions are not native algorithm or queue acceptance. */
async function fileFixture(m: typeof Extension, run: (f: {
	call(name: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<unknown>;
	control: Extension.CollaborationControl; root: string; cwd: string; native: unknown;
	beforeWrite: { run: () => Promise<void> }; readGate: { run: () => Promise<void> };
	bind: ReturnType<typeof fixture>["bind"];
}) => Promise<void>) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "extension-file-")));
	try {
		const f = fixture(m); f.activate();
		if (!f.control) throw new Error("fixture_control_missing");
		const cwd = join(root, "aaaaaaaa/knowledge"); mkdirSync(join(cwd, "source"), { recursive: true });
		writeFileSync(join(cwd, "source/input.txt"), "SOURCE");
		const beforeWrite = { run: async () => {} }, readGate = { run: async () => {} };
		const tools = new Map<string, Extension.CollaborationTool>();
		const definition = (input:
			{ readonly kind: "read"; readonly options?: Parameters<NativeFileSdk["createReadToolDefinition"]>[1] } |
			{ readonly kind: "write" | "edit"; readonly options?: Parameters<NativeFileSdk["createWriteToolDefinition"]>[1] }): Extension.CollaborationTool => ({
			name: input.kind, label: input.kind, description: "unit operations", parameters: {},
			async execute(_id, params, signal, _update, ctx) {
				if (!input.options?.operations || !m.record(ctx) || typeof ctx.cwd !== "string" || typeof params.path !== "string") throw new Error("fixture_native_operations_missing");
				const path = resolve(ctx.cwd, params.path);
				switch (input.kind) {
					case "write": {
						const ops = input.options.operations;
						if (typeof params.content !== "string") throw new Error("fixture_content_missing");
						await beforeWrite.run(); await ops.writeFile(path, params.content); return params.content;
					}
					case "edit": {
						const ops = input.options.operations;
						await ops.access(path);
						const original = await ops.readFile(path);
						await beforeWrite.run(); await ops.writeFile(path, original.toString().replace("OLD", "NEW")); return "edited";
					}
					case "read": {
						const ops = input.options.operations;
						// Mirror the real native read's early abort rejection while its helper is still pending.
						return new Promise((resolveRead, rejectRead) => {
							const abort = () => rejectRead(new Error("native_abort"));
							signal?.addEventListener("abort", abort, { once: true });
							void (async () => {
								try { await ops.access(path); const bytes = await ops.readFile(path); await readGate.run(); resolveRead(bytes); }
								catch (error) { rejectRead(error); }
								finally { signal?.removeEventListener("abort", abort); }
							})();
						});
					}
				}
			},
		});
		const sdk: NativeFileSdk = {
			createReadToolDefinition: (_cwd, options) => definition({ kind: "read", options }),
			createWriteToolDefinition: (_cwd, options) => definition({ kind: "write", options }),
			createEditToolDefinition: (_cwd, options) => definition({ kind: "edit", options }),
			createReadOnlyTools: (_cwd, options) => [definition({ kind: "read", options: options?.read })],
			withFileMutationQueue: async (_path, operation) => operation(),
		};
		const snapshots = new m.CollaborationSnapshots({ root, control: f.control, queue: sdk.withFileMutationQueue, assertKnowledgeLock() {} });
		snapshots.install({ ...f.api, registerTool(tool) { tools.set(tool.name, tool); } }, { sdk, cwd });
		const call = (name: string, params: Record<string, unknown>, signal?: AbortSignal) => {
			const tool = tools.get(name);
			if (!tool) throw new Error("fixture_tool_missing");
			return tool.execute("file", params, signal, undefined, f.native);
		};
		await run({ call, control: f.control, root, cwd, native: f.native, beforeWrite, readGate, bind: f.bind });
	} finally {
		console.log("FILE_ROOT_TO_TRASH", root);
		const trash = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
		strictEqual(await trash.exited, 0);
	}
}
export const FILE_GUARDS: readonly Guard<typeof Extension>[] = [
	{ name: "read-only context blocks general tools and retired permissions", run(m) {
		// Given: an exact read continuation, not owner authority.
		const f = fixture(m);
		f.control?.bind({ ...f.bind, binding: { ...f.bind.binding, readContinuationId: "readonly" },
			read: { operation: "read", requestId: "request", artifactId: "artifact" } });
		f.control?.input({ inputId: "input" });
		// When/Then: both the active continuation and its retired turn reject general tools.
		throws(() => f.control?.assertGeneralTool(), /read_only_continuation/);
		f.control?.revoke();
		throws(() => f.control?.assertGeneralTool(), /binding_missing/);
	} },
	{ name: "file boundary writes only private outputs and never public fallback", async run(m) {
		await fileFixture(m, async f => {
			// Given: the public file has the same logical name.
			mkdirSync(join(f.cwd, "outputs")); writeFileSync(join(f.cwd, "outputs/value.txt"), "PUBLIC");
			// When: production execute writes that logical path.
			await f.call("write", { path: "outputs/value.txt", content: "PRIVATE" });
			// Then: only request-private bytes change and read returns them.
			strictEqual(readFileSync(join(f.cwd, "outputs/value.txt"), "utf8"), "PUBLIC");
			strictEqual(String(await f.call("read", { path: "outputs/value.txt" })), "PRIVATE");
		});
	} },
	{ name: "file boundary rejects knowledge and other request paths", async run(m) {
		await fileFixture(m, async f => {
			// Given/When: each disallowed write selector reaches actual production execute.
			for (const path of ["MEMORY.md", "notes/x", "source/input.txt", "../sibling/x", join(f.root, ".collaboration/work/aaaaaaaa/1/other/outputs/x")])
				await rejects(f.call("write", { path, content: "NO" }), /path_forbidden/);
			// Then: the original source remains intact.
			strictEqual(readFileSync(join(f.cwd, "source/input.txt"), "utf8"), "SOURCE");
		});
	} },
	{ name: "file boundary preserves complete edit identity through replacement", async run(m) {
		await fileFixture(m, async f => {
			// Given: a real private file is read for native edit.
			await f.call("write", { path: "outputs/edit.txt", content: "OLD" });
			const dir = join(f.root, ".collaboration/work/aaaaaaaa/1/request/outputs");
			f.beforeWrite.run = async () => {
				renameSync(dir, `${dir}-original`); mkdirSync(dir); writeFileSync(join(dir, "edit.txt"), "REPLACEMENT");
			};
			// When: the editor tries to commit against replaced ancestry.
			await rejects(f.call("edit", { path: "outputs/edit.txt", edits: [{ oldText: "OLD", newText: "NEW" }] }), /file_changed/);
			// Then: replacement bytes are not overwritten.
			strictEqual(readFileSync(join(dir, "edit.txt"), "utf8"), "REPLACEMENT");
		});
	} },
	{ name: "file boundary fences old callback after owner input", async run(m) {
		await fileFixture(m, async f => {
			const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
			f.beforeWrite.run = async () => { entered.resolve(); await release.promise; };
			// Given: execute captured the old peer before a queued native callback.
			const pending = f.call("write", { path: "outputs/late.txt", content: "NO" }), denied = rejects(pending, /binding_missing/);
			await entered.promise;
			// When: actual input changes before the callback can mutate.
			f.control.input({ inputId: "owner", text: "Owner" });
			f.control.bind({ ...f.bind, identity: { ...f.bind.identity, inputId: "owner", activationId: null },
				binding: { ...f.bind.binding, inputId: "owner", activationId: null }, requestId: null, rootId: null });
			f.control.input({ inputId: "owner", text: "Owner" }); release.resolve(); await denied;
			// Then: the old callback did not inherit the new user branch.
			strictEqual(existsSync(join(f.root, ".collaboration/work/aaaaaaaa/1/request/outputs/late.txt")), false);
		});
	} },
	{ name: "file boundary readonly continuation cannot execute native files", async run(m) {
		await fileFixture(m, async f => {
			// Given: exact artifact-read continuation authority only.
			f.control.bind({ ...f.bind, binding: { ...f.bind.binding, readContinuationId: "readonly" },
				read: { operation: "read", requestId: "request", artifactId: "artifact" } });
			f.control.input({ inputId: "input" });
			// When/Then: raw native file reads and writes cannot expand it.
			await rejects(f.call("read", { path: "source/input.txt" }), /read_only_continuation/);
			await rejects(f.call("write", { path: "outputs/readonly", content: "NO" }), /read_only_continuation/);
		});
	} },
	{ name: "file boundary keeps aborted native read counted until helper exits", async run(m) {
		await fileFixture(m, async f => {
			const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>(), abort = new AbortController();
			f.readGate.run = async () => { entered.resolve(); await release.promise; };
			// Given: the real safe core read has finished but native helper processing has not.
			const pending = f.call("read", { path: "source/input.txt" }, abort.signal);
			const denied = rejects(pending, /binding_conflict/); void denied.catch(() => {});
			await entered.promise;
			// When: original invocation aborts.
			abort.abort();
			// Then: native helper did not receive the early-reject signal, and remains counted.
			strictEqual(f.control.identity()?.ownedInFlight, 1);
			release.resolve(); await denied;
			strictEqual(f.control.identity()?.ownedInFlight, 0);
		});
	} },
	{ name: "file boundary exposes pending helper count after capability revocation", async run(m) {
		await fileFixture(m, async f => {
			const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
			f.readGate.run = async () => { entered.resolve(); await release.promise; };
			// Given: actual core bytes are held inside the native helper promise.
			const pending = f.call("read", { path: "source/input.txt" }), denied = rejects(pending, /binding_missing/);
			await entered.promise;
			// When: the activation is revoked while the helper still owns the bytes.
			f.control.revoke();
			// Then: identity is gone but quiescence still reports the real owned operation.
			strictEqual(f.control.identity(), null); strictEqual(f.control.runtimeInfo().ownedInFlight, 1);
			release.resolve(); await denied;
			strictEqual(f.control.runtimeInfo().ownedInFlight, 0);
		});
	} },
];
