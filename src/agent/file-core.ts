import { dlopen, read as nativeRead } from "bun:ffi";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, fchmodSync, fstatSync, fsyncSync, ftruncateSync, readSync, writeFileSync, type BigIntStats } from "node:fs";
import { MEDIA_MAX_BYTES } from "../media.ts";

export class AgentContentError extends Error {
	constructor(readonly code: string, readonly status = 400, readonly errno?: number) { super(errno === undefined ? code : `${code} (errno ${errno})`); }
}

// Keep descriptor-relative access on macOS and the existing Linux/glibc test entry.
const native = (() => {
	const common = {
		openat: { args: ["i32", "buffer", "i32", "i32"], returns: "i32" },
		mkdirat: { args: ["i32", "buffer", "i32"], returns: "i32" },
	} as const;
	const rename = { args: ["i32", "buffer", "i32", "buffer", "u32"], returns: "i32" } as const;
	const error = { args: [], returns: "ptr" } as const;
	switch (process.platform) {
		case "darwin": {
			const symbols = dlopen("/usr/lib/libSystem.B.dylib", { ...common, renameatx_np: rename, __error: error }).symbols;
			// Darwin sys/fcntl.h and sys/stdio.h: AT_FDCWD and RENAME_EXCL.
			return { ...symbols, renameExclusive: symbols.renameatx_np, errorLocation: symbols.__error, cwd: -2, exclusive: 0x00000004 };
		}
		case "linux": {
			const symbols = dlopen("libc.so.6", { ...common, renameat2: rename, __errno_location: error }).symbols;
			// Linux uapi/linux/{fcntl,fs}.h: AT_FDCWD and RENAME_NOREPLACE.
			return { ...symbols, renameExclusive: symbols.renameat2, errorLocation: symbols.__errno_location, cwd: -100, exclusive: 1 };
		}
		default: throw new AgentContentError("unsupported_filesystem_platform", 503);
	}
})();
const DIRECTORY = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;

function errno(): number {
	const pointer = native.errorLocation();
	if (pointer === null) throw new AgentContentError("filesystem_errno_unavailable", 503);
	return nativeRead.i32(pointer);
}

function openRoot(root: string): number {
	if (!root.startsWith("/") || root.includes("\0")) throw new AgentContentError("invalid_path");
	let fd = native.openat(native.cwd, Buffer.from("/\0"), DIRECTORY, 0);
	if (fd < 0) throw new AgentContentError("unsafe_root", 400, errno());
	try {
		for (const part of root.split("/").filter(Boolean)) {
			const next = native.openat(fd, component(part), DIRECTORY, 0);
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
		const fd = native.openat(parent, component(name), flags | constants.O_NOFOLLOW, 0o600);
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
						if (native.mkdirat(parent, component(part), 0o700) < 0) throw new AgentContentError("directory_create_failed", 503, errno());
						fd = this.open(parent, part, DIRECTORY);
					}
				} else {
					if (create && native.mkdirat(parent, component(part), 0o700) < 0 && errno() !== 17) throw new AgentContentError("directory_create_failed", 503);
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
			const pending = `.pending-${randomUUID()}`;
			const fd = this.open(parent, pending, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL);
			let written: BigIntStats;
			try {
				fchmodSync(fd, 0o600);
				writeFileSync(fd, bytes);
				fchmodSync(fd, input.immutable ? 0o400 : 0o600);
				fsyncSync(fd);
				written = fstatSync(fd, { bigint: true });
				if (!written.isFile() || written.nlink !== 1n || written.size !== BigInt(bytes.length)) throw new AgentContentError("file_changed", 409);
			} finally { closeSync(fd); }
			// A failed write remains an unreferenced pending file, never an accepted manifest.
			for (let ordinal = 1; ordinal <= (input.exact ? 1 : 1000); ordinal++) {
				const candidate = numberedName(name, ordinal);
				if (native.renameExclusive(parent, component(pending), parent, component(candidate), native.exclusive) === 0) {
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
		});
	}

	/** Called only after the Store's protected explicit deletion has recorded its tombstone. */
	trash(name: string): void {
		this.directory([".collaboration", "artifacts"], false, source =>
			this.directory([".collaboration", "trash"], true, target => {
				if (native.renameExclusive(source, component(name), target, component(name), native.exclusive) < 0) {
					throw new AgentContentError("trash_failed", 503, errno());
				}
				fsyncSync(source);
				fsyncSync(target);
			}));
	}
}
