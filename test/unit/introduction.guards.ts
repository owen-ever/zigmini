import { notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { LANGUAGE_FILE, saveLanguage } from "../../src/cli/messages.ts";
import type * as Introduction from "../../src/introduction.ts";
import type taskControl from "../../host/omo-bridge/task-control.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { taskStart, withGateway } from "./profile-prompt.guards.ts";

export type Modules = typeof Introduction & { readonly taskControl: typeof taskControl };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/introduction.ts", anchor: "const INTRODUCTION_FILES" },
	{ file: "src/introduction.ts", anchor: "export function introductionPrompt" },
	{ file: "host/omo-bridge/task-control.ts", anchor: "introductionPrompt(runtimeHome())", lines: 1 },
];
export const OPERATORS: readonly MutationOperator[] = [
	{ name: "language-swap", pattern: /introduction(?:\.ko)?\.md/g, replace: (m) => m === "introduction.md" ? "introduction.ko.md" : "introduction.md" },
	{ name: "role-flip", pattern: /\$\{isMain \? (?=`[^`]*introductionPrompt)/g, replace: () => "${!isMain ? " },
];

const PROFILE = { nickname: "USER_FIXTURE", agentName: "MAIN_FIXTURE" };

/** The introduction file a prompt names, or null when it names none. */
function named(prompt: string): string | null {
	return /\S*introduction(?:\.ko)?\.md/.exec(prompt)?.[0] ?? null;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "an-open-main-conversation-follows-the-language-in-settings", run: m => withGateway(async gateway => {
		// Given: an open main conversation of an install with no saved language.
		gateway.body = PROFILE;
		const start = taskStart(m, "main");
		rmSync(join(gateway.home, LANGUAGE_FILE), { force: true });
		for (const [language, file] of [[null, "introduction.md"], ["ko", "introduction.ko.md"], ["en", "introduction.md"]] as const) {
			// When: the language in Settings changes and the next turn starts.
			if (language !== null) saveLanguage(gateway.home, language);
			const path = named(await start());
			// Then: the turn names the file of that language, where the agent can open it.
			strictEqual(path === null ? null : basename(path), file);
			ok(isAbsolute(path!) && existsSync(path!));
		}
	}) },
	{ name: "the-instructions-stay-the-same-from-turn-to-turn", run: m => withGateway(async gateway => {
		// Given: a main conversation whose settings do not change.
		gateway.body = PROFILE;
		saveLanguage(gateway.home, "ko");
		const start = taskStart(m, "main");
		const first = await start();
		// When/Then: later turns carry the same bytes, so the provider's prompt cache keeps matching.
		strictEqual(await start(), first);
		notStrictEqual(named(first), null);
	}) },
	{ name: "a-work-session-carries-no-introduction", run: m => withGateway(async gateway => {
		gateway.body = PROFILE;
		strictEqual(named(await taskStart(m, "work")()), null);
	}) },
];

export const load = async (src: string, root: string): Promise<Modules> => ({
	...await import(join(src, "introduction.ts")),
	taskControl: (await import(join(root, "host/omo-bridge/task-control.ts"))).default,
});
