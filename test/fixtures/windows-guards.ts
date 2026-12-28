import { join } from "node:path";
import type { Guard } from "./mutation.ts";

const ROOT = join(import.meta.dir, "../..");

/** The guards file that lends its checks. */
interface Suite<M> {
	readonly GUARDS: readonly Guard<M>[];
	readonly load: (src: string, root: string) => Promise<M>;
}

/**
 * Improvement 700: the Windows branches live inside functions that older Mac suites watch. Such a suite borrows the checks of the
 * Windows suite by name, so a mutant of those lines dies in both and no check is written twice. `own` hands over the modules under
 * test; the others come from the repository. The suite is read when a guard runs, because some guards files import each other.
 * The suite of a change that spans both computers (port-follow.guards.ts) lends its checks the same way.
 */
export function borrowed<M extends object, Own>(suite: Suite<M>, own: (modules: Own) => Partial<M>, ...names: readonly string[]): Guard<Own>[] {
	return names.map((name) => ({ name: `borrowed: ${name}`, run: async (modules) => {
		const guard = suite.GUARDS.find((candidate) => candidate.name === name);
		if (guard === undefined) throw new Error(`borrowed_guard_missing:${name}`);
		await guard.run({ ...await suite.load(join(ROOT, "src"), ROOT), ...own(modules) });
	} }));
}
