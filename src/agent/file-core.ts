import { CString, dlopen, read as nativeRead, toArrayBuffer, type Pointer } from "bun:ffi";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, fchmodSync, fstatSync, fsyncSync, ftruncateSync, lstatSync, openSync, readSync, writeFileSync, type BigIntStats } from "node:fs";
import { constants as os } from "node:os";
import { MEDIA_MAX_BYTES } from "../media.ts";

export class AgentContentError extends Error {
	constructor(readonly code: string, readonly status = 400, readonly errno?: number) { super(errno === undefined ? code : `${code} (errno ${errno})`); }
}

// Keep descriptor-relative access on macOS and the existing Linux/glibc test entry.
function openNative() {
	const common = {
		openat: { args: ["i32", "buffer", "i32", "i32"], returns: "i32" },
		mkdirat: { args: ["i32", "buffer", "i32"], returns: "i32" },
		fdopendir: { args: ["i32"], returns: "ptr" },
		readdir: { args: ["ptr"], returns: "ptr" },
		closedir: { args: ["ptr"], returns: "i32" },
		flock: { args: ["i32", "i32"], returns: "i32" },
	} as const;
	const rename = { args: ["i32", "buffer", "i32", "buffer", "u32"], returns: "i32" } as const;
	const error = { args: [], returns: "ptr" } as const;
	switch (process.platform) {
		case "darwin": {
			const symbols = dlopen("/usr/lib/libSystem.B.dylib", { ...common, renameatx_np: rename, __error: error }).symbols;
			// Darwin sys/fcntl.h and sys/stdio.h: AT_FDCWD, O_CLOEXEC and RENAME_EXCL. sys/dirent.h (64-bit inodes): d_namlen at 18, d_name at 21.
			return { ...symbols, renameExclusive: symbols.renameatx_np, errorLocation: symbols.__error, cwd: -2, cloexec: 0x01000000, exclusive: 0x00000004,
				entryName: (entry: Pointer) => Buffer.from(toArrayBuffer(entry, 21, nativeRead.u16(entry, 18))).toString("utf8") };
		}
		case "linux": {
			const symbols = dlopen("libc.so.6", { ...common, renameat2: rename, __errno_location: error }).symbols;
			// Linux uapi/linux/{fcntl,fs}.h: AT_FDCWD, O_CLOEXEC and RENAME_NOREPLACE. glibc bits/dirent.h: d_name at 19, NUL-terminated.
			return { ...symbols, renameExclusive: symbols.renameat2, errorLocation: symbols.__errno_location, cwd: -100, cloexec: 0o2000000, exclusive: 1,
				entryName: (entry: Pointer) => new CString(entry, 19).toString() };
		}
		default: throw new AgentContentError("unsupported_filesystem_platform", 503);
	}
}
// Improvement 700: opened at first use, so the gateway, the CLI and the engine extensions that import this file still load on
// Windows (no such library there); the platform error comes with the first file operation instead.
let loaded: ReturnType<typeof openNative> | undefined;
function native(): ReturnType<typeof openNative> {
	return loaded ??= openNative();
}
const DIRECTORY = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
// sys/file.h on both platforms.
const LOCK_EX = 2, LOCK_NB = 4;

function errno(): number {
	const pointer = native().errorLocation();
	if (pointer === null) throw new AgentContentError("filesystem_errno_unavailable", 503);
	return nativeRead.i32(pointer);
}

/** readdir reports its end and its failure both as null; only errno set to 0 beforehand tells them apart. */
function clearErrno(): void {
	const pointer = native().errorLocation();
	if (pointer === null) throw new AgentContentError("filesystem_errno_unavailable", 503);
	new Int32Array(toArrayBuffer(pointer, 0, 4))[0] = 0;
}

/**
 * Todo 24: takes the kernel lock (flock) of an open descriptor without waiting. The lock ends only when its descriptor closes, by an
 * explicit close or by the end of the process, so a held lock proves a live holder and a free one proves that no holder is left.
 */
function lockDescriptor(fd: number): boolean {
	if (native().flock(fd, LOCK_EX | LOCK_NB) === 0) return true;
	const code = errno();
	if (code === os.errno.EWOULDBLOCK) return false;
	throw new AgentContentError("lock_failed", 503, code);
}

/**
 * Todo 24 (PV-24): opens `path` and takes its kernel lock, or null while a live descriptor holds it. The file is made by node so its
 * mode is exact; the lock descriptor is opened close-on-exec so a launched child never keeps it. The descriptor returned still names
 * `path`: a lock taken on a file that a releasing holder unlinked meanwhile is dropped and taken again.
 */
export function lockFile(path: string): number | null {
	// Improvement 700: the platform error first; a Windows path would otherwise fail the "/" rule below as invalid_path.
	native();
	if (!path.startsWith("/") || path.includes("\0")) throw new AgentContentError("invalid_path");
	for (let attempt = 0; attempt < 3; attempt++) {
		try { closeSync(openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)); }
		catch (error) { if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error; }
		const fd = native().openat(native().cwd, Buffer.from(`${path}\0`), constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK | native().cloexec, 0);
		if (fd < 0) {
			const code = errno();
			if (code === os.errno.ENOENT) continue;
			throw new AgentContentError("lock_failed", 503, code);
		}
		try {
			if (!lockDescriptor(fd)) { closeSync(fd); return null; }
			const held = fstatSync(fd, { bigint: true });
			let named: BigIntStats | undefined;
			try { named = lstatSync(path, { bigint: true }); } catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
			if (!held.isFile()) throw new AgentContentError("not_single_regular_file");
			if (named && identity(held, named)) return fd;
		} catch (error) { closeSync(fd); throw error; }
		closeSync(fd);
	}
	return null;
}

function openRoot(root: string): number {
	native();
	if (!root.startsWith("/") || root.includes("\0")) throw new AgentContentError("invalid_path");
	let fd = native().openat(native().cwd, Buffer.from("/\0"), DIRECTORY, 0);
	if (fd < 0) throw new AgentContentError("unsafe_root", 400, errno());
	try {
		for (const part of root.split("/").filter(Boolean)) {
			const next = native().openat(fd, component(part), DIRECTORY, 0);
			if (next < 0) throw new AgentContentError("unsafe_root", 400, errno());
			closeSync(fd);
			fd = next;
		}
		return fd;
	} catch (error) { closeSync(fd); throw error; }
}

function component(value: string): Buffer {
	if (!value || value === "." || value === ".." || /[/\\\0]/.test(value)) throw new AgentContentError("invalid_path");
	return Buffer.from(`${value}\0`);
}

export function sourceName(value: string): string {
	if (!value || value.startsWith(".") || /[/\\\0]/.test(value)) throw new AgentContentError("invalid_filename");
	let name = "";
	for (const character of value.replace(/[^\p{L}\p{N}._-]/gu, "_")) {
		if (Buffer.byteLength(name + character) > 180) break;
		name += character;
	}
	return name;
}

export function numberedName(name: string, ordinal: number): string {
	if (ordinal === 1) return name;
	const dot = name.lastIndexOf(".");
	return dot > 0 ? `${name.slice(0, dot)} (${ordinal})${name.slice(dot)}` : `${name} (${ordinal})`;
}

function identity(a: BigIntStats, b: BigIntStats): boolean {
	return a.dev === b.dev && a.ino === b.ino;
}

/** Creation identity survives rename/restore but not replacement at the same display path. */
export function contentIdentity(stat: BigIntStats): string {
	return `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`;
}

export interface ContentVersion {
	readonly dev: bigint;
	readonly ino: bigint;
	readonly size: bigint;
	readonly mtimeNs: bigint;
	readonly ctimeNs: bigint;
	/** Opaque root/ancestor identity captured by readWithIdentity; keep it with the version. */
	readonly ancestry: string;
}

function fileStamp(a: Omit<ContentVersion, "ancestry">, b: BigIntStats): boolean {
	return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs && b.nlink === 1n;
}

/** One entry of a folder, described by its own descriptor; a link is never followed. */
export interface ContentEntry {
	readonly name: string;
	readonly kind: "file" | "directory" | "link" | "other";
	readonly nlink: bigint;
	readonly size: bigint;
	/** contentIdentity of the entry's own descriptor; empty for a link or an entry the core cannot open. */
	readonly identity: string;
}

export interface ContentPublication {
	readonly directory: readonly string[];
	readonly name: string;
	readonly bytes: Uint8Array;
	readonly immutable: boolean;
	/** Immutable artifact identifiers never take a numbered replacement. */
	readonly exact?: boolean;
}

/** All names are relative to a gateway-owned root; no caller-selected host path reader. */
// allow: SIZE_OK - one descriptor lifecycle; this task permits only this product file, not a separate filesystem layer.
export class AgentContentFiles implements Disposable {
	private readonly fd: number;
	private readonly rootIdentity: BigIntStats;

	constructor(private readonly root: string) {
		this.fd = openRoot(root);
		try { this.rootIdentity = fstatSync(this.fd, { bigint: true }); }
		catch (error) { closeSync(this.fd); throw error; }
	}

	[Symbol.dispose](): void { closeSync(this.fd); }

	private open(parent: number, name: string, flags: number): number {
		const fd = native().openat(parent, component(name), flags | constants.O_NOFOLLOW, 0o600);
		if (fd < 0) throw new AgentContentError("unsafe_path", 400, errno());
		return fd;
	}

	private directory<T>(parts: readonly string[], create: boolean | (() => void), action: (fd: number, check: () => void, ancestry: string) => T): T {
		const chain: { readonly parent: number; readonly name: string; readonly fd: number; readonly stat: BigIntStats }[] = [];
		let parent = this.fd;
		const check = () => {
			const root = openRoot(this.root);
			try {
				if (!identity(this.rootIdentity, fstatSync(root, { bigint: true }))) throw new AgentContentError("file_changed", 409);
			} finally { closeSync(root); }
			for (const entry of chain) {
				const current = this.open(entry.parent, entry.name, DIRECTORY);
				try {
					if (!identity(entry.stat, fstatSync(current, { bigint: true }))) throw new AgentContentError("file_changed", 409);
				} finally { closeSync(current); }
			}
		};
		try {
			for (const part of parts) {
				let fd: number;
				if (typeof create === "function") {
					try { fd = this.open(parent, part, DIRECTORY); }
					catch (error) {
						if (!(error instanceof AgentContentError) || error.errno !== 2) throw error;
						check();
						create();
						check();
						if (native().mkdirat(parent, component(part), 0o700) < 0) throw new AgentContentError("directory_create_failed", 503, errno());
						fd = this.open(parent, part, DIRECTORY);
					}
				} else {
					if (create && native().mkdirat(parent, component(part), 0o700) < 0 && errno() !== 17) throw new AgentContentError("directory_create_failed", 503);
					fd = this.open(parent, part, DIRECTORY);
				}
				try { chain.push({ parent, name: part, fd, stat: fstatSync(fd, { bigint: true }) }); }
				catch (error) { closeSync(fd); throw error; }
				parent = fd;
			}
			check();
			const ancestry = JSON.stringify([String(this.rootIdentity.dev), String(this.rootIdentity.ino),
				...chain.map(entry => [entry.name, String(entry.stat.dev), String(entry.stat.ino)])]);
			const result = action(parent, check, ancestry);
			check();
			return result;
		} finally {
			for (const entry of chain.reverse()) closeSync(entry.fd);
		}
	}

	read(parts: readonly string[]): Buffer {
		return this.readWithIdentity(parts).bytes;
	}

	readWithIdentity(parts: readonly string[]): { readonly bytes: Buffer; readonly identity: ContentVersion } {
		const name = parts.at(-1);
		if (name === undefined) throw new AgentContentError("invalid_path");
		return this.directory(parts.slice(0, -1), false, (parent, _check, ancestry) => {
			// NONBLOCK ensures a substituted FIFO cannot hang before fstat rejects it.
			const fd = this.open(parent, name, constants.O_RDONLY | constants.O_NONBLOCK);
			try {
				const before = fstatSync(fd, { bigint: true });
				if (!before.isFile() || before.nlink !== 1n) throw new AgentContentError("not_single_regular_file");
				if (before.size > BigInt(MEDIA_MAX_BYTES)) throw new AgentContentError("too_large", 413);
				const bytes = Buffer.alloc(Number(before.size) + 1);
				let length = 0;
				while (length < bytes.length) {
					const count = readSync(fd, bytes, length, bytes.length - length, length);
					if (count === 0) break;
					length += count;
				}
				if (length !== Number(before.size) || !fileStamp(before, fstatSync(fd, { bigint: true }))) throw new AgentContentError("file_changed", 409);
				const current = this.open(parent, name, constants.O_RDONLY | constants.O_NONBLOCK);
				try {
					if (!fileStamp(before, fstatSync(current, { bigint: true }))) throw new AgentContentError("file_changed", 409);
				} finally { closeSync(current); }
				return { bytes: bytes.subarray(0, length), identity: Object.freeze({
					dev: before.dev, ino: before.ino, size: before.size, mtimeNs: before.mtimeNs, ctimeNs: before.ctimeNs, ancestry,
				}) };
			} finally { closeSync(fd); }
		});
	}

	/** Synchronous admission precedes the first mutation, including mkdir. No awaits or second SDK queue. */
	write(input: {
		readonly segments: readonly string[];
		readonly bytes: Uint8Array;
		readonly expectedIdentity?: ContentVersion;
		readonly beforeMutation: () => void;
	}): void {
		const parts = [...input.segments];
		const name = parts.at(-1);
		if (name === undefined) throw new AgentContentError("invalid_path");
		for (const part of parts) component(part);
		if (input.bytes.byteLength > MEDIA_MAX_BYTES) throw new AgentContentError("too_large", 413);
		const bytes = Buffer.from(input.bytes);
		const expected = input.expectedIdentity;
		let admitted = false;
		let callbackFailure: unknown;
		const admit = () => {
			if (admitted) return;
			try { input.beforeMutation(); }
			catch (error) { callbackFailure = error; throw error; }
			admitted = true;
		};
		try {
			this.directory(parts.slice(0, -1), expected ? false : admit, (parent, check, ancestry) => {
				let fd: number;
				let created = false;
				try { fd = this.open(parent, name, constants.O_RDWR | constants.O_NONBLOCK); }
				catch (error) {
					if (!(error instanceof AgentContentError) || error.errno !== 2 || expected) throw error;
					check();
					admit();
					check();
					fd = this.open(parent, name, constants.O_RDWR | constants.O_NONBLOCK | constants.O_CREAT | constants.O_EXCL);
					created = true;
				}
				try {
					// Match publish: set the mode on the newly owned fd before reopening it.
					if (created) fchmodSync(fd, 0o600);
					const before = fstatSync(fd, { bigint: true });
					if (expected && (expected.ancestry !== ancestry || !fileStamp(expected, before))) throw new AgentContentError("file_changed", 409);
					if (!before.isFile() || before.nlink !== 1n) throw new AgentContentError("not_single_regular_file");
					if (before.size > BigInt(MEDIA_MAX_BYTES)) throw new AgentContentError("too_large", 413);
					const verify = (stamp: Omit<ContentVersion, "ancestry">) => {
						check();
						const current = this.open(parent, name, constants.O_RDONLY | constants.O_NONBLOCK);
						try {
							if (!fileStamp(stamp, fstatSync(fd, { bigint: true })) || !fileStamp(stamp, fstatSync(current, { bigint: true }))) throw new AgentContentError("file_changed", 409);
						} finally { closeSync(current); }
					};
					verify(before);
					admit();
					verify(before);
					// Never O_TRUNC on open: the same validated fd is mutated only after admission.
					if (!created) ftruncateSync(fd, 0);
					writeFileSync(fd, bytes);
					fsyncSync(fd);
					const written = fstatSync(fd, { bigint: true });
					if (written.size !== BigInt(bytes.length)) throw new AgentContentError("file_changed", 409);
					verify(written);
				} finally { closeSync(fd); }
			});
		} catch (error) {
			if (expected && error !== callbackFailure && error instanceof AgentContentError &&
				["unsafe_path", "unsafe_root", "not_single_regular_file", "too_large"].includes(error.code)) throw new AgentContentError("file_changed", 409);
			throw error;
		}
	}

	publish(input: ContentPublication): { readonly name: string; readonly sha256: string; readonly bytes: number; readonly fileIdentity: string } {
		if (input.bytes.byteLength > MEDIA_MAX_BYTES) throw new AgentContentError("too_large", 413);
		const bytes = Buffer.from(input.bytes);
		const name = sourceName(input.name);
		return this.directory(input.directory, true, parent => {
			// Todo 24 (bug B-t24-1): an exact name already taken fails before any pending file exists, so a replayed receipt leaves nothing.
			if (input.exact) {
				const taken = native().openat(parent, component(name), constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW, 0);
				if (taken !== -1) { closeSync(taken); throw new AgentContentError("file_exists", 409); }
				const code = errno();
				if (code !== os.errno.ENOENT) throw new AgentContentError("unsafe_path", 400, code);
			}
			const pending = `.pending-${randomUUID()}`;
			const fd = this.open(parent, pending, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | native().cloexec);
			try {
				// Todo 24: the kernel lock marks this pending file as a live publish until the rename below, so cleanup never moves it.
				if (!lockDescriptor(fd)) throw new AgentContentError("publish_failed", 503);
				fchmodSync(fd, 0o600);
				writeFileSync(fd, bytes);
				fchmodSync(fd, input.immutable ? 0o400 : 0o600);
				fsyncSync(fd);
				const written = fstatSync(fd, { bigint: true });
				if (!written.isFile() || written.nlink !== 1n || written.size !== BigInt(bytes.length)) throw new AgentContentError("file_changed", 409);
				// A failed write remains an unreferenced pending file (a cleanup candidate), never an accepted manifest.
				for (let ordinal = 1; ordinal <= (input.exact ? 1 : 1000); ordinal++) {
					const candidate = numberedName(name, ordinal);
					if (native().renameExclusive(parent, component(pending), parent, component(candidate), native().exclusive) === 0) {
						const published = this.open(parent, candidate, constants.O_RDONLY | constants.O_NONBLOCK);
						try {
							const current = fstatSync(published, { bigint: true });
							if (!identity(written, current) || current.nlink !== 1n || current.size !== written.size || current.mtimeNs !== written.mtimeNs) throw new AgentContentError("file_changed", 409);
						} finally { closeSync(published); }
						fsyncSync(parent);
						return { name: candidate, sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length, fileIdentity: contentIdentity(written) };
					}
					const code = errno();
					if (code !== 17) throw new AgentContentError("publish_failed", 503, code);
					// Preserve the upload contract: an occupied symlink is an error, not a suffix candidate.
					const occupied = this.open(parent, candidate, constants.O_RDONLY | constants.O_NONBLOCK);
					closeSync(occupied);
				}
				throw new AgentContentError("file_exists", 409);
			} finally { closeSync(fd); }
		});
	}

	/**
	 * The entries of one folder under the root, sorted by name. The names come from a fresh descriptor of the folder opened through
	 * its checked ancestry, never from a path. Each entry is then opened without following a link and described by that descriptor:
	 * a link is reported as a link, a name the core cannot open (such as one with a backslash, or a socket) as other, and an entry
	 * removed meanwhile is left out.
	 */
	list(parts: readonly string[]): ContentEntry[] {
		return this.directory(parts, false, parent => {
			const fresh = native().openat(parent, Buffer.from(".\0"), DIRECTORY, 0);
			if (fresh < 0) throw new AgentContentError("unsafe_path", 400, errno());
			const stream = native().fdopendir(fresh);
			if (stream === null) {
				const code = errno();
				closeSync(fresh);
				throw new AgentContentError("list_failed", 503, code);
			}
			const names: string[] = [];
			// closedir closes `fresh` with the stream.
			try {
				for (;;) {
					clearErrno();
					const entry = native().readdir(stream);
					if (entry === null) {
						const code = errno();
						if (code !== 0) throw new AgentContentError("list_failed", 503, code);
						break;
					}
					// bun:ffi types a returned pointer as Pointer | bigint; on these 64-bit platforms it is always a Pointer.
					const name = native().entryName(entry as Pointer);
					if (name !== "." && name !== "..") names.push(name);
				}
			} finally { native().closedir(stream); }
			const entries: ContentEntry[] = [];
			for (const name of names.sort()) {
				let fd: number;
				try { fd = this.open(parent, name, constants.O_RDONLY | constants.O_NONBLOCK); }
				catch (error) {
					if (!(error instanceof AgentContentError)) throw error;
					if (error.errno === os.errno.ENOENT) continue;
					entries.push({ name, kind: error.errno === os.errno.ELOOP ? "link" : "other", nlink: 0n, size: 0n, identity: "" });
					continue;
				}
				try {
					const stat = fstatSync(fd, { bigint: true });
					entries.push({ name, kind: stat.isDirectory() ? "directory" : stat.isFile() ? "file" : "other", nlink: stat.nlink, size: stat.size, identity: contentIdentity(stat) });
				} finally { closeSync(fd); }
			}
			return entries;
		});
	}

	/** Todo 24: whether a live descriptor holds the kernel lock of this file (a publish keeps its pending file's lock until the rename). */
	locked(parts: readonly string[]): boolean {
		const name = parts.at(-1) ?? "";
		return this.directory(parts.slice(0, -1), false, parent => {
			const fd = this.open(parent, name, constants.O_RDONLY | constants.O_NONBLOCK | native().cloexec);
			try { return !lockDescriptor(fd); } finally { closeSync(fd); }
		});
	}

	/** Creates the missing folders of `parts` under the root, opening every existing component without following a link. */
	mkdir(parts: readonly string[]): void {
		this.directory(parts, true, () => undefined);
	}

	/**
	 * Moves one entry between two folders under the root without replacing the destination. Both parents are opened from the
	 * root without links and re-checked around the rename; a file must be a single-link regular file and a folder a real folder.
	 * The entry at the destination must be the one checked at the source, else file_changed (the rename never follows a link,
	 * so a substituted entry moves no bytes from outside).
	 * Todo 24: with `expected` the source must still be the entry a scan described (its contentIdentity), and with `unlocked` the move
	 * holds the source's kernel lock through the rename, so an entry a live writer holds (a publish's pending file) is file_busy.
	 */
	move(input: { readonly from: readonly string[]; readonly to: readonly string[]; readonly kind: "file" | "directory"; readonly expected?: string; readonly unlocked?: boolean }): void {
		// An empty name fails component() as invalid_path before anything is opened.
		const from = input.from.at(-1) ?? "", to = input.to.at(-1) ?? "";
		const flags = input.kind === "directory" ? DIRECTORY : constants.O_RDONLY | constants.O_NONBLOCK;
		this.directory(input.from.slice(0, -1), false, (source, checkSource) =>
			this.directory(input.to.slice(0, -1), true, (target, checkTarget) => {
				const fd = this.open(source, from, flags | native().cloexec);
				try {
					const before = fstatSync(fd, { bigint: true });
					// A folder was opened with O_DIRECTORY, so only a file needs its type checked.
					if (input.kind === "file" && (!before.isFile() || before.nlink !== 1n)) throw new AgentContentError("not_single_regular_file");
					if (input.expected !== undefined && contentIdentity(before) !== input.expected) throw new AgentContentError("file_changed", 409);
					if (input.unlocked && !lockDescriptor(fd)) throw new AgentContentError("file_busy", 409);
					checkSource();
					checkTarget();
					if (native().renameExclusive(source, component(from), target, component(to), native().exclusive) < 0) {
						const code = errno();
						throw code === 17 ? new AgentContentError("file_exists", 409, code) : new AgentContentError("move_failed", 503, code);
					}
					const moved = this.open(target, to, flags);
					try {
						if (!identity(before, fstatSync(moved, { bigint: true }))) throw new AgentContentError("file_changed", 409);
					} finally { closeSync(moved); }
					fsyncSync(source);
					fsyncSync(target);
				} finally { closeSync(fd); }
			}));
	}

	/**
	 * Called only after the Store's protected explicit deletion has recorded its tombstone. Todo 24: the sealed file moves only while it
	 * is still the file the operator's scan described (`expected`), never a replacement at the same name.
	 */
	trash(name: string, expected: string): void {
		try { this.move({ from: [".collaboration", "artifacts", name], to: [".collaboration", "trash", name], kind: "file", expected }); }
		catch (error) {
			if (error instanceof AgentContentError && error.code === "move_failed") throw new AgentContentError("trash_failed", 503, error.errno);
			throw error;
		}
	}
}
