import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ParksModule from "../../src/engine/left-parks.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 704 guard tests: a generation that an update starts drops the parks an earlier generation of its own slot left, and only those.

export interface Modules { readonly parks: typeof ParksModule }

function agent(run: (box: { dir: string; endpoint: (name: string, socket: string | null, files: readonly string[]) => string }) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-left-parks-"));
	mkdirSync(join(dir, "run"));
	try {
		run({ dir, endpoint: (name, socket, files) => {
			const folder = join(dir, "rpc-host-daemon", name, "handover-parked");
			mkdirSync(folder, { recursive: true });
			if (socket !== null) writeFileSync(join(folder, "..", "endpoint.json"), socket);
			for (const file of files) writeFileSync(join(folder, file), "{}");
			return folder;
		} });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "704 the parks of this socket are dropped, also through another name of its folder; the other slot keeps its own", run: ({ parks }) => agent(({ dir, endpoint }) => {
		symlinkSync(join(dir, "run"), join(dir, "alias"));
		const mine = endpoint("a", JSON.stringify({ socket: join(dir, "alias", "omo-rpc.sock") }), ["one.json", "two.json", "half.json.12.tmp"]);
		const other = endpoint("b", JSON.stringify({ socket: join(dir, "run", "omo-rpc-b.sock") }), ["three.json"]);
		strictEqual(parks.dropLeftParks(dir, join(dir, "run", "omo-rpc.sock")), 2);
		deepStrictEqual([readdirSync(mine), readdirSync(other)], [["half.json.12.tmp"], ["three.json"]]);
		strictEqual(parks.dropLeftParks(dir, join(dir, "run", "omo-rpc.sock")), 0);
	}) },
	{ name: "704 an unreadable or foreign endpoint record keeps its parks, and an agent folder without hosts has none", run: ({ parks }) => agent(({ dir, endpoint }) => {
		strictEqual(parks.dropLeftParks(dir, join(dir, "run", "omo-rpc.sock")), 0);
		const kept = [endpoint("none", null, ["a.json"]), endpoint("broken", "{", ["b.json"]), endpoint("shape", JSON.stringify({ socket: 7 }), ["c.json"]),
			endpoint("gone", JSON.stringify({ socket: join(dir, "missing", "omo-rpc.sock") }), ["d.json"])];
		mkdirSync(join(dir, "rpc-host-daemon", "empty"));
		strictEqual(parks.dropLeftParks(dir, join(dir, "run", "omo-rpc.sock")), 0);
		deepStrictEqual(kept.map((folder) => readdirSync(folder).length), [1, 1, 1, 1]);
		strictEqual(existsSync(join(dir, "rpc-host-daemon", "empty")), true);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/left-parks.ts", anchor: "export function dropLeftParks(" },
	{ file: "src/engine/left-parks.ts", anchor: "function serves(" },
	{ file: "src/engine/left-parks.ts", anchor: "function canonical(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({ parks: await import(join(src, "engine", "left-parks.ts")) as Modules["parks"] });
