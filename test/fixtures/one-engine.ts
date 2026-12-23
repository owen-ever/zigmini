import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const PACKAGE = "@earendil-works/pi-agent-core";
type Exports = Readonly<Record<string, unknown>>;

/** The file of the engine package in the tree of an omo (<tree>/node_modules/.bin/omo), or null when there is none. */
export function packageOf(omo: string | undefined): string | null {
	if (!omo) return null;
	const file = join(dirname(dirname(omo)), PACKAGE, "dist/index.js");
	return existsSync(file) ? realpathSync(file) : null;
}

/**
 * Bug 715: an engine that loads an extension registers its own packages (PACKAGE and others) by name with Bun.plugin, and Bun keeps
 * that for the whole process. Modules of the engine under test that load later then get the packages of the other engine and fail on a
 * name it does not export. Whether a test met this depended on the files that ran before it. This check runs after every test and fails
 * the one that registered another engine than `file` belongs to; that test needs a process of its own (isolated-contract.ts).
 * Bun.plugin itself cannot be wrapped: it is a read-only property.
 */
export function engineCheck(file: string, load: (specifier: string) => Promise<Exports>): () => Promise<void> {
	let reported = false;
	return async () => {
		if (reported) return;
		// The bare name resolves only when an engine registered it: this repository does not have the package.
		const registered = await load(PACKAGE).catch(() => null);
		if (registered === null) return;
		const own = await load(file);
		if (Object.keys(own).every((name) => own[name] === registered[name])) return;
		reported = true;
		const engine = basename(file.slice(0, file.indexOf("/node_modules/")));
		throw new Error(`another_engine_in_test_process: this test registered the modules of another engine than ${engine}; run its file with isolatedContract (bug 715)`);
	};
}
