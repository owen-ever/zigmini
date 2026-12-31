/**
 * node:fs for the replayed source tree: paths under the simulated slot folder live in memory, everything else goes to the
 * real node:fs. Most of the time of a replay was the kernel opening tiny slot files. Errors carry the codes the tree reads.
 */
import * as fs from "node:fs";
export * from "node:fs";

let root: string | null = null;
/** The text of a file, or the names in a folder. */
const nodes = new Map<string, string | Set<string>>();

export function keepInMemory(dir: string): void {
	root = dir;
	nodes.set(dir, new Set());
}

const inside = (path: unknown): path is string => root !== null && typeof path === "string" && (path === root || path.startsWith(`${root}/`));
const fail = (code: string, path: string): never => { throw Object.assign(new Error(`${code}: ${path}`), { code }); };
const cut = (path: string) => { const at = path.lastIndexOf("/"); return [path.slice(0, at), path.slice(at + 1)] as const; };

function folder(path: string): Set<string> {
	const node = nodes.get(path);
	if (node === undefined) return fail("ENOENT", path);
	return typeof node === "string" ? fail("ENOTDIR", path) : node;
}
function put(path: string, node: string | Set<string>): void {
	const [parent, name] = cut(path);
	folder(parent).add(name);
	nodes.set(path, node);
}
function drop(path: string): void {
	const node = nodes.get(path);
	if (node instanceof Set) for (const name of node) drop(`${path}/${name}`);
	nodes.delete(path);
	const [parent, name] = cut(path);
	const names = nodes.get(parent);
	if (names instanceof Set) names.delete(name);
}

export const existsSync: typeof fs.existsSync = (path) => inside(path) ? nodes.has(path) : fs.existsSync(path);

export const readFileSync = ((path: string, options?: any) => {
	if (!inside(path)) return fs.readFileSync(path, options);
	const node = nodes.get(path);
	if (node === undefined) return fail("ENOENT", path);
	return typeof node === "string" ? node : fail("EISDIR", path);
}) as typeof fs.readFileSync;

export const writeFileSync = ((path: string, data: string, options?: any) => {
	if (!inside(path)) return fs.writeFileSync(path, data, options);
	if (nodes.get(path) instanceof Set) fail("EISDIR", path);
	put(path, String(data));
}) as typeof fs.writeFileSync;

export const appendFileSync = ((path: string, data: string, options?: any) => {
	if (!inside(path)) return fs.appendFileSync(path, data, options);
	put(path, `${nodes.get(path) ?? ""}${data}`);
}) as typeof fs.appendFileSync;

export const mkdirSync = ((path: string, options?: any) => {
	if (!inside(path)) return fs.mkdirSync(path, options);
	if (nodes.has(path)) return options?.recursive ? undefined : fail("EEXIST", path);
	put(path, new Set());
}) as typeof fs.mkdirSync;

export const readdirSync = ((path: string, options?: any) => inside(path) ? [...folder(path)] : fs.readdirSync(path, options)) as typeof fs.readdirSync;

export const rmSync = ((path: string, options?: any) => {
	if (!inside(path)) return fs.rmSync(path, options);
	const node = nodes.get(path);
	if (node === undefined) return options?.force ? undefined : fail("ENOENT", path);
	if (node instanceof Set && !options?.recursive) fail("ERR_FS_EISDIR", path);
	drop(path);
}) as typeof fs.rmSync;

export const statSync = ((path: string, options?: any) => {
	if (!inside(path)) return fs.statSync(path, options);
	const node = nodes.get(path);
	if (node === undefined) return options?.throwIfNoEntry === false ? undefined : fail("ENOENT", path);
	return { size: typeof node === "string" ? Buffer.byteLength(node) : 0, mtimeMs: Date.now() };
}) as typeof fs.statSync;

/** As rename(2): a folder replaces only an empty folder, a file only a file. */
export const renameSync: typeof fs.renameSync = (from, to) => {
	if (!inside(from) || !inside(to)) return fs.renameSync(from, to);
	const node = nodes.get(from), target = nodes.get(to);
	if (node === undefined) return fail("ENOENT", from);
	if (node instanceof Set && target !== undefined) {
		if (typeof target === "string") fail("ENOTDIR", to);
		else if (target.size > 0) fail("ENOTEMPTY", to);
	}
	if (typeof node === "string" && target instanceof Set) fail("EISDIR", to);
	const names = node instanceof Set ? [...node].map((name) => [name, nodes.get(`${from}/${name}`)!] as const) : [];
	drop(from);
	put(to, node instanceof Set ? new Set() : node);
	for (const [name, content] of names) put(`${to}/${name}`, content);
};
