// The unmodified upstream checkouts the engine source guards (test/engine-source) run on: the commits of
// host/omo-check/source/series.json with their packages installed, in a cache outside the repository.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fetchSource, type Repo, Steps } from "../../host/omo-check/source/build.ts";
import type { SourceRef } from "../../src/engine/artifact.ts";
import { defaultCacheRoot, UNUSED_MS } from "./contract-engine.ts";

const SOURCE = new URL("../../host/omo-check/source/", import.meta.url).pathname;
const MINUTE = 60_000;
const LAST_USED = "last-used";
type Env = Readonly<Record<string, string | undefined>>;

const pinned = <T>(file: string): T => JSON.parse(readFileSync(join(SOURCE, file), "utf8")) as T;

/** ZGW_ENGINE_SOURCE, else the folder of the pinned commits in the user's cache folder. It holds `senpi/` and `omo/`. */
export function engineSourceFolder(env: Env = process.env): string {
	if (env.ZGW_ENGINE_SOURCE) return env.ZGW_ENGINE_SOURCE;
	const { senpi, omo } = pinned<{ sources: Record<Repo, SourceRef> }>("series.json").sources;
	return join(defaultCacheRoot(), "zgw-engine-source", `${senpi.commit.slice(0, 12)}-${omo.commit.slice(0, 12)}`);
}

/** Checkouts of another engine version that no run used for a while. */
function removeUnused(folder: string): void {
	const cache = dirname(folder);
	for (const name of readdirSync(cache)) {
		const used = join(cache, name, LAST_USED);
		if (name !== basename(folder) && existsSync(used) && Date.now() - statSync(used).mtimeMs > UNUSED_MS) rmSync(join(cache, name), { recursive: true, force: true });
	}
}

/** Makes the checkouts when the cache has none. They are made aside and moved in whole, so a stopped run leaves no half of them. */
export async function prepareEngineSource(env: Env = process.env): Promise<string> {
	const folder = engineSourceFolder(env);
	if (env.ZGW_ENGINE_SOURCE) return folder;
	mkdirSync(dirname(folder), { recursive: true });
	if (!existsSync(folder)) {
		const work = mkdtempSync(`${folder}-making-`);
		try {
			const logs = join(work, "logs"), senpi = join(work, "senpi"), omo = join(work, "omo");
			mkdirSync(logs);
			const own = Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined));
			const steps = new Steps(own, logs, new AbortController().signal);
			const { sources } = pinned<{ sources: Record<Repo, SourceRef> }>("series.json");
			await fetchSource(steps, "senpi", sources.senpi, senpi);
			await fetchSource(steps, "omo", sources.omo, omo);
			await steps.run("senpi-install", ["npm", "install", "--ignore-scripts", "--no-audit", "--no-fund"], senpi, 15 * MINUTE);
			// senpi-codemode imports these two by their built files; their type errors come from siblings that are not built.
			for (const name of ["ai", "agent"]) await steps.run(`senpi-${name}`, ["sh", "-c", `node_modules/.bin/tsgo -p packages/${name}/tsconfig.build.json; test -f packages/${name}/dist/index.js`], senpi, 5 * MINUTE);
			cpSync(join(senpi, "packages/ai/src/providers/data"), join(senpi, "packages/ai/dist/providers/data"), { recursive: true });
			await steps.run("omo-install", ["npx", "--yes", `bun@${pinned<{ bun: string }>("inputs.json").bun}`, "install", "--frozen-lockfile", "--ignore-scripts"], omo, 15 * MINUTE);
			writeFileSync(join(work, LAST_USED), "");
			// A run at the same time may have been first; its checkouts are the same.
			if (existsSync(folder)) rmSync(work, { recursive: true, force: true });
			else renameSync(work, folder);
		} catch (error) {
			rmSync(work, { recursive: true, force: true });
			throw error;
		}
	}
	const now = new Date();
	utimesSync(join(folder, LAST_USED), now, now);
	removeUnused(folder);
	return folder;
}

if (import.meta.main) console.log(`ENGINE_SOURCE ${await prepareEngineSource()}`);
