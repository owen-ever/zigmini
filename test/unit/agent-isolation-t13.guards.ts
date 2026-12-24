import { contractEngineRoot } from "../fixtures/contract-engine.ts";

// The guards of todo 13 (terminal handles and monitors bound to the managed binding that started them) are in
// test/engine-source/agent-isolation-t13.guards.ts. What is left here is what agent-isolation-t15 imports.

/** The engine under test, read only. */
export const engineSource = () => contractEngineRoot();

/** One patch's section for `path`, or undefined: its other files apply on top of other candidate patches, which the guards do not load. */
export function fileSection(text: string, path: string): string | undefined {
	const start = text.indexOf(`--- a/${path}\n`);
	if (start < 0) return undefined;
	const end = text.indexOf("\n--- a/", start + 1);
	return text.slice(start, end < 0 ? undefined : end + 1);
}

/** Temp roots the guards create; the unit file removes them afterwards. */
export const GUARD_TEMPS: string[] = [];
