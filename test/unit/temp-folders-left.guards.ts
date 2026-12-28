import { deepStrictEqual, rejects } from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 537: the function that makes a temp folder removes it. Each guard runs one real engine loader with an empty TMPDIR.

const REPO = join(import.meta.dir, "../..");
const FIXTURES = "test/fixtures/engine";
/** Per guards file: the repository paths its loader reads, and the one it copies after its folder exists. */
const LOADERS = {
	"engine-image-replay": [["host/omo-check/patches/omo-5.1.35-image-replay.patch", `${FIXTURES}/cold-seed-images.pristine.js`], `${FIXTURES}/content-blocks.js`],
	"engine-phantom-attach": [["host/omo-check/patches/omo-5.1.35-phantom-attach.patch", `${FIXTURES}/phantom-attach`], `${FIXTURES}/phantom-attach/session-teardown.js`],
	"engine-question-capability": [["host/omo-check/patches/omo-5.1.35-question-capability.patch", `${FIXTURES}/question-capability`], `${FIXTURES}/question-capability/extension-ui-response.js`],
} as const;
type Name = keyof typeof LOADERS;
type Loader = (src: string, root: string) => Promise<unknown>;
export type Modules = Record<Name, Loader>;

async function leftBy(run: () => Promise<unknown>): Promise<string[]> {
	const box = mkdtempSync(join(tmpdir(), "zgw-loader-left-")), before = process.env.TMPDIR;
	process.env.TMPDIR = box;
	try {
		await run();
		return readdirSync(box);
	} finally {
		if (before === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = before;
		rmSync(box, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = (Object.keys(LOADERS) as Name[]).flatMap((name) => {
	const [read, copied] = LOADERS[name];
	return [
		{ name: `${name}: a load leaves no temp folder`, run: async (m: Modules) => {
			deepStrictEqual(await leftBy(() => m[name](join(REPO, "src"), REPO)), []);
		} },
		{ name: `${name}: a load that fails after the folder exists leaves no temp folder`, run: async (m: Modules) => {
			const root = mkdtempSync(join(tmpdir(), "zgw-loader-root-"));
			try {
				for (const path of read) {
					mkdirSync(dirname(join(root, path)), { recursive: true });
					cpSync(join(REPO, path), join(root, path), { recursive: true });
				}
				rmSync(join(root, copied), { force: true });
				deepStrictEqual(await leftBy(() => rejects(m[name](join(REPO, "src"), root), { code: "ENOENT", syscall: "copyfile" })), []);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		} },
	];
});

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "test/unit/engine-image-replay.guards.ts", anchor: "rmSync(dir, {", lines: 1 },
	{ file: "test/unit/engine-phantom-attach.guards.ts", anchor: "rmSync(dir, {", lines: 1 },
	{ file: "test/unit/engine-question-capability.guards.ts", anchor: "rmSync(dir, {", lines: 1 },
];

export const load = async (_src: string, root: string): Promise<Modules> => Object.fromEntries(await Promise.all((Object.keys(LOADERS) as Name[])
	.map(async (name) => [name, (await import(join(root, `test/unit/${name}.guards.ts`)) as { load: Loader }).load]))) as Modules;
