import { join } from "node:path";
export { TERM_GUARDS as GUARDS } from "./private-strings.guards.ts";

/** Adapter for running the pure-term guards against a copied tree before todo 5 moves the full bundle. */
export const load = async (_src: string, root: string): Promise<{ readonly ps: typeof import("../../src/security/terms.ts") }> =>
	({ ps: await import(join(root, "src/security/terms.ts")) });
