import { deepStrictEqual, strictEqual, throws, doesNotThrow, ok, rejects } from "node:assert/strict";
import { spyOn } from "bun:test";
import * as fs from "node:fs";
import { mkdtempSync, realpathSync, readFileSync, writeFileSync, statSync, readdirSync, mkdirSync, renameSync, utimesSync, symlinkSync, linkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import type * as Core from "../../src/agent/file-core.ts";

export async function load(src: string): Promise<typeof Core> {
	return import(join(src, "agent/file-core.ts"));
}
function fixture(core: typeof Core) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "mutable-core-")));
	const files = new core.AgentContentFiles(root);
	// Bug 469: disposal also removes the folder.
	return { root, files, [Symbol.dispose]() { files[Symbol.dispose](); removeOwnedTemp(root); } };
}

// allow: SIZE_OK - one mutable-core guard table; the B1 repair permits only this neighboring guard file, not a fixture refactor.
export const GUARDS: readonly Guard<typeof Core>[] = [
	...[
		{ name: "root fstat failure", failAt: 1, expectedAcquired: 1 },
		{ name: "first ancestor fstat failure", failAt: 2, expectedAcquired: 2 },
		{ name: "second ancestor fstat failure", failAt: 3, expectedAcquired: 3 },
		{ name: "rejected admission", failAt: 0, expectedAcquired: 4 },
	].map(boundary => ({ name: `mutable B1 closes acquired descriptors after ${boundary.name}`, run(core: typeof Core) {
		// Given real root/ancestor/leaf descriptors, observed before the injected fstat throws.
		const root = realpathSync(mkdtempSync(join(tmpdir(), "mutable-b1-")));
		mkdirSync(join(root, "dir/child"), { recursive: true });
		const path = join(root, "dir/child/file");
		writeFileSync(path, "preserved");
		const before = statSync(path, { bigint: true });
		const failure = new core.AgentContentError("injected_fstat");
		const denied = new core.AgentContentError("agent_knowledge_locked", 409);
		const acquired: { readonly fd: number; closed: boolean }[] = [];
		const live = new Map<number, { readonly fd: number; closed: boolean }>();
		const fstat = fs.fstatSync, close = fs.closeSync;
		let calls = 0, admissionCalls = 0, caught: unknown;
		let files: InstanceType<typeof core.AgentContentFiles> | undefined;
		const observer = spyOn(fs, "closeSync").mockImplementation(fd => {
			close(fd);
			const entry = live.get(fd);
			if (entry) { entry.closed = true; live.delete(fd); }
		});
		// Preserve the real API overloads while observing the acquisition before failure.
		function observedStat(fd: number, options?: fs.StatOptions & { bigint?: false }): fs.Stats;
		function observedStat(fd: number, options: fs.StatOptions & { bigint: true }): fs.BigIntStats;
		function observedStat(fd: number, options?: fs.StatOptions): fs.Stats | fs.BigIntStats;
		function observedStat(fd: number, options?: fs.StatOptions): fs.Stats | fs.BigIntStats {
			const stat = fstat(fd, options);
			if (!live.has(fd)) { const entry = { fd, closed: false }; acquired.push(entry); live.set(fd, entry); }
			if (++calls === boundary.failAt) throw failure;
			return stat;
		}
		const fault = spyOn(fs, "fstatSync").mockImplementation(observedStat);
		try {
			// When construction/traversal fails, or admission rejects after validation.
			try {
				files = new core.AgentContentFiles(root);
				files.write({ segments: ["dir", "child", "file"], bytes: Buffer.from("bad"),
					beforeMutation() { admissionCalls++; throw denied; } });
			} catch (error) { caught = error; }
			finally { fault.mockRestore(); files?.[Symbol.dispose](); observer.mockRestore(); }
			// Then every acquired live descriptor, including the failing one, is accounted for.
			const after = statSync(path, { bigint: true });
			const unchanged = readFileSync(path, "utf8") === "preserved" &&
				["ino", "size", "mtimeNs", "ctimeNs"].every(field => Reflect.get(after, field) === Reflect.get(before, field));
			console.log("B1_ACCOUNTING", JSON.stringify({ boundary: boundary.name, acquired: acquired.length,
				closed: acquired.filter(entry => entry.closed).length, openAfterDispose: live.size,
				propagatedOriginalError: caught === (boundary.failAt ? failure : denied), admissionCalls, unchanged }));
			strictEqual(caught, boundary.failAt ? failure : denied);
			strictEqual(admissionCalls, boundary.failAt ? 0 : 1);
			ok(acquired.length >= boundary.expectedAcquired);
			strictEqual(unchanged, true);
			deepStrictEqual([readdirSync(root), readdirSync(join(root, "dir")), readdirSync(join(root, "dir/child"))],
				[["dir"], ["child"], ["file"]]);
			strictEqual(live.size, 0, "Expected all acquired descriptors closed after disposal");
			for (const { fd } of acquired) throws(() => fstat(fd), { code: "EBADF" });
			// Bug 469: a passing probe removes its folder; a failing one keeps it as evidence until the run temp folder goes.
			removeOwnedTemp(root);
		} finally {
			fault.mockRestore(); observer.mockRestore();
			// Preserve RED/mutant failure evidence, then close only the descriptors this probe acquired.
			for (const fd of live.keys()) close(fd);
		}
	} })),
	{ name: "mutable read returns exact bytes and descriptor version", run(core) {
		// Given a real file with byte-sensitive line endings.
		using w = fixture(core);
		const bytes = Buffer.from("\uFEFFone\r\ntwo\n");
		writeFileSync(join(w.root, "file"), bytes);
		// When the core reads its descriptor version.
		const result = w.files.readWithIdentity(["file"]);
		// Then bytes and all five public version fields match the real inode.
		deepStrictEqual(result.bytes, bytes);
		const stat = statSync(join(w.root, "file"), { bigint: true });
		for (const field of ["dev", "ino", "size", "mtimeNs", "ctimeNs"] as const) strictEqual(result.identity[field], stat[field]);
	} },
	{ name: "mutable overwrite preserves the same name and truncates old tail", run(core) {
		// Given a longer, unchanged file.
		using w = fixture(core);
		writeFileSync(join(w.root, "file"), "long original bytes");
		const inode = statSync(join(w.root, "file")).ino;
		let admitted = 0;
		// When native overwrite supplies fewer bytes.
		doesNotThrow(() => w.files.write({ segments: ["file"], bytes: Buffer.from("x\r\n"), beforeMutation: () => { admitted++; } }));
		// Then the exact name and inode remain, with no suffix or old tail.
		deepStrictEqual(readdirSync(w.root), ["file"]);
		deepStrictEqual(readFileSync(join(w.root, "file")), Buffer.from("x\r\n"));
		strictEqual(statSync(join(w.root, "file")).ino, inode);
		strictEqual(admitted, 1);
	} },
	{ name: "mutable nested create admits before making any directory", run(core) {
		// Given an empty trusted root.
		using w = fixture(core);
		let admitted = 0;
		// When core creates every missing directory and the exact Unicode leaf.
		w.files.write({ segments: ["outputs", "nested", "한글.txt"], bytes: Buffer.from("new\n"), beforeMutation: () => {
			deepStrictEqual(readdirSync(w.root), []); admitted++;
		} });
		// Then no caller-side mkdir is required.
		strictEqual(readFileSync(join(w.root, "outputs/nested/한글.txt"), "utf8"), "new\n");
		strictEqual(statSync(join(w.root, "outputs/nested/한글.txt")).mode & 0o777, 0o600);
		strictEqual(admitted, 1);
	} },
	{ name: "mutable edit accepts its unchanged read identity", run(core) {
		// Given the SDK's exact read version, without duplicating its edit algorithm.
		using w = fixture(core);
		writeFileSync(join(w.root, "file"), "before\r\n");
		const read = w.files.readWithIdentity(["file"]);
		// When the SDK supplies the resulting edit bytes.
		w.files.write({ segments: ["file"], bytes: Buffer.from("after\r\n"), expectedIdentity: read.identity, beforeMutation() {} });
		// Then only that same file changes.
		deepStrictEqual(readdirSync(w.root), ["file"]);
		strictEqual(readFileSync(join(w.root, "file"), "utf8"), "after\r\n");
	} },
	...[
		{ name: "size", change(path: string) { writeFileSync(path, "external larger"); } },
		{ name: "mtime", change(path: string) { utimesSync(path, 100, 100); } },
		{ name: "ctime", change(path: string) { fs.chmodSync(path, 0o400); } },
		{ name: "inode", change(path: string) { renameSync(path, `${path}.old`); writeFileSync(path, "external"); } },
		{ name: "missing", change(path: string) { renameSync(path, `${path}.old`); } },
		{ name: "hardlink", change(path: string) { linkSync(path, `${path}.link`); } },
	].map(change => ({ name: `mutable stale ${change.name} rejects the old edit`, run(core: typeof Core) {
		// Given a valid version followed by one deterministic external change.
		using w = fixture(core);
		const path = join(w.root, "file");
		writeFileSync(path, "original");
		const read = w.files.readWithIdentity(["file"]);
		change.change(path);
		const before = fs.existsSync(path) ? readFileSync(path) : null;
		let admitted = 0;
		// When that stale version reaches write.
		throws(() => w.files.write({ segments: ["file"], bytes: Buffer.from("edited"), expectedIdentity: read.identity,
			beforeMutation() { admitted++; } }), { code: "file_changed", status: 409 });
		// Then no replacement or already-changed bytes are overwritten.
		deepStrictEqual(fs.existsSync(path) ? readFileSync(path) : null, before);
		strictEqual(admitted, 0);
	} })),
	{ name: "mutable stale ancestor rejects even when the leaf version is unchanged", run(core) {
		// Given a replacement ancestor while the child directory and file keep their inodes.
		using w = fixture(core);
		mkdirSync(join(w.root, "dir/child"), { recursive: true });
		writeFileSync(join(w.root, "dir/child/file"), "original");
		const read = w.files.readWithIdentity(["dir", "child", "file"]);
		renameSync(join(w.root, "dir"), join(w.root, "old"));
		mkdirSync(join(w.root, "dir"));
		renameSync(join(w.root, "old/child"), join(w.root, "dir/child"));
		const stat = statSync(join(w.root, "dir/child/file"), { bigint: true });
		for (const field of ["dev", "ino", "size", "mtimeNs", "ctimeNs"] as const) strictEqual(stat[field], read.identity[field]);
		// When the former version reaches the new path.
		throws(() => w.files.write({ segments: ["dir", "child", "file"], bytes: Buffer.from("edited"),
			expectedIdentity: read.identity, beforeMutation() {} }), { code: "file_changed" });
		// Then the unchanged leaf is preserved.
		strictEqual(readFileSync(join(w.root, "dir/child/file"), "utf8"), "original");
	} },
	...[
		{ name: "leaf symlink", prepare(root: string) { symlinkSync("sentinel", join(root, "file")); }, parts: ["file"] },
		{ name: "ancestor symlink", prepare(root: string) { symlinkSync(".", join(root, "alias")); }, parts: ["alias", "sentinel"] },
		{ name: "hardlink", prepare(root: string) { linkSync(join(root, "sentinel"), join(root, "file")); }, parts: ["file"] },
		{ name: "directory leaf", prepare(root: string) { mkdirSync(join(root, "file")); }, parts: ["file"] },
	].map(item => ({ name: `mutable rejects ${item.name} without touching the target`, run(core: typeof Core) {
		// Given a real unsafe path, not a simulated stat.
		using w = fixture(core);
		writeFileSync(join(w.root, "sentinel"), "untouched");
		item.prepare(w.root);
		let admitted = 0;
		// When an overwrite encounters it.
		throws(() => w.files.write({ segments: item.parts, bytes: Buffer.from("bad"), beforeMutation() { admitted++; } }), core.AgentContentError);
		// Then its bytes and admission boundary are untouched.
		strictEqual(readFileSync(join(w.root, "sentinel"), "utf8"), "untouched");
		strictEqual(admitted, 0);
	} })),
	{ name: "mutable refuses a FIFO without blocking or writing", async run(core) {
		// Given an actual FIFO and no reader.
		using w = fixture(core);
		const child = Bun.spawn(["mkfifo", join(w.root, "pipe")], { stdout: "pipe", stderr: "pipe" });
		strictEqual(await child.exited, 0);
		let admitted = 0;
		// When NONBLOCK open reaches regular-file validation.
		throws(() => w.files.write({ segments: ["pipe"], bytes: Buffer.from("bad"), beforeMutation() { admitted++; } }), { code: "not_single_regular_file" });
		// Then no admission or conversion to a regular file occurred.
		strictEqual(admitted, 0); ok(statSync(join(w.root, "pipe")).isFIFO());
	} },
	...[["file"], ["new"], ["missing", "nested", "new"]].map(parts => ({
		name: `mutable denied callback leaves ${parts.join("/")} and directories untouched`, run(core: typeof Core) {
			// Given an existing file plus a callback rejection.
			using w = fixture(core);
			writeFileSync(join(w.root, "file"), "preserved");
			const denial = new core.AgentContentError("request_blocked", 409);
			// When admission rejects either overwrite, create or nested mkdir.
			throws(() => w.files.write({ segments: parts, bytes: Buffer.from("bad"), beforeMutation() { throw denial; } }),
				(error: unknown) => error === denial);
			// Then even intermediate directories and truncation are absent.
			deepStrictEqual(readdirSync(w.root), ["file"]);
			strictEqual(readFileSync(join(w.root, "file"), "utf8"), "preserved");
		},
	})),
	{ name: "mutable detects leaf replacement inside the admission callback", run(core) {
		// Given an opened descriptor whose name is replaced at the exact handoff.
		using w = fixture(core);
		writeFileSync(join(w.root, "file"), "original");
		// When admission substitutes another inode.
		throws(() => w.files.write({ segments: ["file"], bytes: Buffer.from("bad"), beforeMutation() {
			renameSync(join(w.root, "file"), join(w.root, "moved"));
			writeFileSync(join(w.root, "file"), "replacement");
		} }), { code: "file_changed" });
		// Then neither old nor replacement bytes were overwritten.
		deepStrictEqual(["moved", "file"].map(name => readFileSync(join(w.root, name), "utf8")), ["original", "replacement"]);
	} },
	{ name: "mutable detects ancestor replacement inside the admission callback", run(core) {
		// Given an existing directory and file.
		using w = fixture(core);
		mkdirSync(join(w.root, "dir")); writeFileSync(join(w.root, "dir/file"), "original");
		// When its ancestor is substituted at the handoff.
		throws(() => w.files.write({ segments: ["dir", "file"], bytes: Buffer.from("bad"), beforeMutation() {
			renameSync(join(w.root, "dir"), join(w.root, "moved")); mkdirSync(join(w.root, "dir"));
			writeFileSync(join(w.root, "dir/file"), "replacement");
		} }), { code: "file_changed" });
		// Then neither directory's file was changed by the core.
		deepStrictEqual(["moved", "dir"].map(name => readFileSync(join(w.root, name, "file"), "utf8")), ["original", "replacement"]);
	} },
	{ name: "mutable exclusive create preserves a callback-created occupant", run(core) {
		// Given a missing leaf that another writer occupies at admission.
		using w = fixture(core);
		// When exclusive creation races with that exact handoff.
		throws(() => w.files.write({ segments: ["file"], bytes: Buffer.from("bad"), beforeMutation() {
			writeFileSync(join(w.root, "file"), "occupant");
		} }), core.AgentContentError);
		// Then the new occupant is not treated as our newly created fd.
		strictEqual(readFileSync(join(w.root, "file"), "utf8"), "occupant");
	} },
	{ name: "mutable detects root replacement before overwriting", run(core) {
		// Given a caller-trusted root that is renamed during admission.
		using w = fixture(core);
		writeFileSync(join(w.root, "file"), "original");
		// When admission replaces the root path.
		throws(() => w.files.write({ segments: ["file"], bytes: Buffer.from("bad"), beforeMutation() {
			renameSync(w.root, `${w.root}-moved`); mkdirSync(w.root); writeFileSync(join(w.root, "file"), "replacement");
		} }), { code: "file_changed" });
		// Then neither detached-root nor replacement-root bytes changed.
		deepStrictEqual([`${w.root}-moved`, w.root].map(root => readFileSync(join(root, "file"), "utf8")), ["original", "replacement"]);
		// Bug 469: the detached root is outside the fixture folder; remove it too.
		removeOwnedTemp(`${w.root}-moved`);
	} },
	{ name: "mutable exact limit succeeds without byte normalization", run(core) {
		// Given exactly ten MiB of binary data.
		using w = fixture(core);
		const bytes = Buffer.alloc(10 * 1024 * 1024, 42);
		// When the exact boundary is written.
		w.files.write({ segments: ["file"], bytes, beforeMutation() {} });
		// Then every byte and the version size agree.
		const result = w.files.readWithIdentity(["file"]);
		deepStrictEqual(result.bytes, bytes); strictEqual(result.identity.size, BigInt(bytes.length));
	} },
	{ name: "mutable oversized input creates no directories", run(core) {
		// Given one byte above the limit and missing ancestors.
		using w = fixture(core);
		// When the boundary is exceeded.
		throws(() => w.files.write({ segments: ["missing", "file"], bytes: Buffer.alloc(10 * 1024 * 1024 + 1),
			beforeMutation() {} }), { code: "too_large" });
		// Then validation preceded all creation.
		deepStrictEqual(readdirSync(w.root), []);
	} },
	{ name: "mutable oversized existing file is never truncated", run(core) {
		// Given an already oversized host file and a small replacement.
		using w = fixture(core);
		const original = Buffer.alloc(10 * 1024 * 1024 + 1, 43);
		writeFileSync(join(w.root, "file"), original);
		let admitted = 0;
		// When overwrite validates the existing descriptor.
		throws(() => w.files.write({ segments: ["file"], bytes: Buffer.from("bad"), beforeMutation() { admitted++; } }), { code: "too_large" });
		// Then both the old bytes and admission boundary remain untouched.
		deepStrictEqual(readFileSync(join(w.root, "file")), original); strictEqual(admitted, 0);
	} },
	{ name: "mutable invalid later component creates no earlier directory", run(core) {
		// Given an unsafe leaf after a safe but missing component.
		using w = fixture(core);
		// When the complete path is validated.
		throws(() => w.files.write({ segments: ["missing", ".."], bytes: Buffer.from("bad"), beforeMutation() {} }), { code: "invalid_path" });
		// Then no partial traversal mutation occurred.
		deepStrictEqual(readdirSync(w.root), []);
	} },
	{ name: "mutable cancellation handoff rejects a queued old operation", async run(core) {
		// Given deterministic queued work before core admission, not a second production queue.
		using w = fixture(core);
		const release = Promise.withResolvers<void>();
		const controller = new AbortController();
		const result = release.promise.then(() => w.files.write({ segments: ["missing", "file"], bytes: Buffer.from("bad"),
			beforeMutation() { controller.signal.throwIfAborted(); } }));
		const rejection = rejects(result, (error: unknown) => error === controller.signal.reason);
		// When cancel wins the exact handoff.
		controller.abort(new core.AgentContentError("cancelled", 409)); release.resolve();
		await rejection;
		// Then the old work produced no file or directory.
		deepStrictEqual(readdirSync(w.root), []);
	} },
	...["success", "denial", "io failure"].map(outcome => ({
		name: `mutable releases descriptors after ${outcome}`, run(core: typeof Core) {
			// Given an observer that forwards every real close, including root disposal.
			const closed = new Set<number>();
			const close = fs.closeSync;
			const observer = spyOn(fs, "closeSync").mockImplementation(fd => { closed.add(fd); close(fd); });
			try {
				using w = fixture(core);
				mkdirSync(join(w.root, "dir")); writeFileSync(join(w.root, "dir/file"), "original");
				const fault = outcome === "io failure" ? spyOn(fs, "fsyncSync").mockImplementationOnce(() => { throw new core.AgentContentError("injected_io"); }) : null;
				const act = () => w.files.write({ segments: ["dir", "file"], bytes: Buffer.from("new"),
					beforeMutation() { if (outcome === "denial") throw new core.AgentContentError("cancelled"); } });
				// When the operation completes or rejects at its named boundary.
				try { if (outcome === "success") act(); else throws(act, core.AgentContentError); }
				finally { fault?.mockRestore(); }
			} finally { observer.mockRestore(); }
			// Then all observed file/root/ancestor descriptors are closed.
			ok(closed.size >= 3);
			for (const fd of closed) throws(() => fs.fstatSync(fd), { code: "EBADF" });
		},
	})),
];
