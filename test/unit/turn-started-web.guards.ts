import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 334 (work ad9fe476): the chat's work-started line names the open conversation's agent instead of a fixed "zigmini".
// Unmutated in test:all (turn-started-web.test.ts); against seeded mutants in test/mutation/web-card-lines.test.ts.

export interface Modules {
	readonly agents: typeof import("../../web/agents.js");
	readonly i18n: typeof import("../../web/i18n.js");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/i18n.js", anchor: "export function subjectName(name, lang = getLanguage()) {", lines: 5 },
	{ file: "web/agents.js", anchor: "export function turnStartedLine(view) {", lines: 2 },
];

const MAIN = { name: "지그", iconUrl: null };
const agent = (id: string, name: string) => ({ id, name, description: "", icon: name.slice(0, 1), active: true });
const AGENTS = [agent("a1b2c3d4", "땅콩이"), agent("b2c3d4e5", "지민"), agent("c3d4e5f6", "Peanut")];
const conv = (agentId: string | null) => ({ id: agentId ? `agent:${agentId}` : "main", title: "t", agentId });

function inLanguage(m: Modules, lang: "en" | "ko", run: () => void) {
	const before = m.i18n.getLanguage();
	try {
		m.i18n.setLanguage(lang);
		run();
	} finally {
		m.i18n.setLanguage(before);
	}
}

const line = (m: Modules, agentId: string | null, main = MAIN) => m.agents.turnStartedLine(m.agents.speakerView(conv(agentId), AGENTS, main));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-korean-subject-particle-follows-the-last-hangul-syllable-and-other-scripts-take-ga", run: (m) => {
		deepStrictEqual(
			[m.i18n.subjectName("지그", "ko"), m.i18n.subjectName("지민", "ko"), m.i18n.subjectName("힣", "ko"), m.i18n.subjectName("가", "ko"),
				m.i18n.subjectName("Zig", "ko"), m.i18n.subjectName("Zig", "en"), m.i18n.subjectName("지민", "en"), m.i18n.subjectName("", "ko")],
			["지그가", "지민이", "힣이", "가가", "Zig가", "Zig", "지민", "가"],
		);
	} },
	{ name: "main-says-the-profile-agent-name-and-an-agent-chat-says-that-agent-in-both-languages", run: (m) => {
		inLanguage(m, "ko", () => {
			strictEqual(line(m, null), "지그가 작업을 시작했습니다.");
			strictEqual(line(m, "a1b2c3d4"), "땅콩이가 작업을 시작했습니다.");
			strictEqual(line(m, "b2c3d4e5"), "지민이 작업을 시작했습니다.");
			strictEqual(line(m, "c3d4e5f6"), "Peanut가 작업을 시작했습니다.");
			strictEqual(line(m, null, { name: "자비스", iconUrl: null }), "자비스가 작업을 시작했습니다.", "a renamed main speaks with its new name");
		});
		inLanguage(m, "en", () => {
			strictEqual(line(m, null, { name: "Zig", iconUrl: null }), "Zig started working.");
			strictEqual(line(m, "c3d4e5f6"), "Peanut started working.");
			strictEqual(line(m, "a1b2c3d4"), "땅콩이 started working.");
		});
	} },
];

export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n: Modules["i18n"] = await import(join(root, "web/i18n.js"));
	i18n.registerStrings((await import(join(root, "web/i18n/main.js"))).default);
	return { agents: await import(join(root, "web/agents.js")), i18n };
};
