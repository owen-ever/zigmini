import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type * as ProfileModule from "../../src/profile.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for improvement 59 (the agent name). They take the profile module as a parameter so the mutation
// run can execute them against a mutated copy of src/. node:assert is used so a killed mutant does not fail the test.

export type Modules = typeof ProfileModule;

export function memoryStore(initial: Record<string, string> = {}) {
	const settings = new Map(Object.entries(initial));
	return {
		settings,
		getSetting: (key: string) => settings.get(key) ?? null,
		setSetting: (key: string, value: string) => { settings.set(key, value); },
	};
}

function saved(m: Modules, body: unknown, initial: Record<string, string> = {}) {
	const store = memoryStore(initial);
	return { result: m.saveProfile(store, body), settings: Object.fromEntries(store.settings) };
}

function accepts(m: Modules, input: string, shown: string, stored = shown): void {
	const { result, settings } = saved(m, { agentName: input });
	deepStrictEqual(result, { profile: { nickname: m.defaultNickname(), agentName: shown } }, JSON.stringify(input));
	strictEqual(settings[m.AGENT_NAME_SETTING], stored);
}

function rejects(m: Modules, body: unknown, error: string): void {
	const before = { [m.AGENT_NAME_SETTING]: "지그", [m.NICKNAME_SETTING]: "redacted" };
	const { result, settings } = saved(m, body, before);
	deepStrictEqual(result, { error }, JSON.stringify(body));
	deepStrictEqual(settings, before, "nothing is written");
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "ten-hangul-fit-eleven-do-not", run: (m) => {
		accepts(m, "가".repeat(10), "가".repeat(10));
		rejects(m, { agentName: "가".repeat(11) }, "agent_name_too_long");
	} },
	{ name: "twenty-ascii-fit-twenty-one-do-not", run: (m) => {
		accepts(m, "z".repeat(20), "z".repeat(20));
		rejects(m, { agentName: "z".repeat(21) }, "agent_name_too_long");
	} },
	{ name: "mixed-names-count-hangul-two-and-ascii-one", run: (m) => {
		strictEqual(m.displayWidth("지그Zig"), 7);
		accepts(m, `${"가".repeat(9)}ab`, `${"가".repeat(9)}ab`);
		rejects(m, { agentName: `${"가".repeat(9)}abc` }, "agent_name_too_long");
		accepts(m, "ＺＩＧ漢字ㄱ가나다ab", "ＺＩＧ漢字ㄱ가나다ab");
		rejects(m, { agentName: "ＺＩＧ漢字ㄱ가나다abc" }, "agent_name_too_long");
	} },
	{ name: "surrounding-whitespace-is-trimmed-before-the-width-check", run: (m) => {
		accepts(m, "  지그   봇 ", "지그 봇");
		accepts(m, `\t${"가".repeat(10)}   \n`, "가".repeat(10));
	} },
	{ name: "blank-becomes-the-default", run: (m) => {
		accepts(m, "", m.defaultAgentName(), "");
		accepts(m, " \t ", m.defaultAgentName(), "");
		deepStrictEqual(m.readProfile(memoryStore()), { nickname: "Me", agentName: "Zig" });
	} },
	{ name: "invalid-bodies-write-nothing", run: (m) => {
		rejects(m, { agentName: 7 }, "agent_name_required");
		rejects(m, { nickname: "새이름", agentName: "가".repeat(11) }, "agent_name_too_long");
		rejects(m, { nickname: 7, agentName: "봇" }, "nickname_required");
		rejects(m, {}, "nickname_required");
		rejects(m, null, "nickname_required");
	} },
	{ name: "owner-only-saves-keep-the-agent-name", run: (m) => {
		const { result, settings } = saved(m, { nickname: "  새   이름 " }, { [m.AGENT_NAME_SETTING]: "자비스" });
		deepStrictEqual(result, { profile: { nickname: "새 이름", agentName: "자비스" } });
		strictEqual(settings[m.AGENT_NAME_SETTING], "자비스");
		deepStrictEqual(saved(m, { nickname: "a", agentName: "b" }).result, { profile: { nickname: "a", agentName: "b" } });
	} },
	{ name: "a-stored-name-that-does-not-fit-reads-as-the-default", run: (m) => {
		strictEqual(m.readProfile(memoryStore({ [m.AGENT_NAME_SETTING]: "가".repeat(11) })).agentName, "Zig");
		strictEqual(m.readProfile(memoryStore({ [m.AGENT_NAME_SETTING]: "가".repeat(10) })).agentName, "가".repeat(10));
		strictEqual(m.readProfile(memoryStore({ [m.AGENT_NAME_SETTING]: " 자비스  봇 " })).agentName, "자비스 봇");
	} },
	{ name: "wide-ranges-end-exactly-at-their-bounds", run: (m) => {
		const wide = [0x1100, 0x115f, 0x2e80, 0x3040, 0xa4cf, 0xa960, 0xa97f, 0xac00, 0xd7a3, 0xf900, 0xfaff, 0xfe30, 0xfe4f,
			0xff00, 0xff60, 0xffe0, 0xffe6, 0x1f300, 0x1f64f, 0x1f900, 0x1f9ff, 0x20000, 0x3fffd];
		const narrow = [0x41, 0x10ff, 0x1160, 0x2e7f, 0x303f, 0xa4d0, 0xa95f, 0xa980, 0xabff, 0xd7a4, 0xf8ff, 0xfb00, 0xfe2f,
			0xfe50, 0xfeff, 0xff61, 0xffdf, 0xffe7, 0x1f2ff, 0x1f650, 0x1f8ff, 0x1fa00, 0x1ffff, 0x3fffe];
		for (const code of wide) strictEqual(m.displayWidth(String.fromCodePoint(code)), 2, code.toString(16));
		for (const code of narrow) strictEqual(m.displayWidth(String.fromCodePoint(code)), 1, code.toString(16));
		strictEqual(m.AGENT_NAME_WIDTH, 20);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/profile.ts", anchor: "export const AGENT_NAME_SETTING", lines: 5 },
	{ file: "src/profile.ts", anchor: "export function isWide" },
	{ file: "src/profile.ts", anchor: "export function displayWidth" },
	{ file: "src/profile.ts", anchor: "export function normalizeAgentName" },
	{ file: "src/profile.ts", anchor: "function storedAgentName" },
	{ file: "src/profile.ts", anchor: "export function readProfile" },
	{ file: "src/profile.ts", anchor: "export function saveProfile" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "profile.ts")) as Modules;
