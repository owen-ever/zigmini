import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as WebProfile from "../../web/profile.js";
import type * as ProfileModule from "../../src/profile.ts";
import type * as ServerTextModule from "../../src/server-text.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the profile default names (improvement 253): the server (src/profile.ts) and the web cache
// (web/profile.js) follow the saved UI language for the nickname "Me"/"나". The agent name is not translated (bug 271):
// a saved name, "Zig" and "지그" included, stays as written in every language; only a missing name falls back to the default.
// node:assert is used so a killed mutant does not fail the test.

export interface Modules {
	readonly profile: typeof ProfileModule;
	readonly text: typeof ServerTextModule;
	readonly web: typeof WebProfile;
	readonly setWebLanguage: (lang: string) => void;
	readonly webLanguage: () => string;
}

type Lang = "en" | "ko";
const LANGS: readonly Lang[] = ["en", "ko"];
const DEFAULTS = { en: { nickname: "Me", agent: "Zig" }, ko: { nickname: "나", agent: "지그" } } as const;

function memoryStore(initial: Record<string, string> = {}) {
	const settings = new Map(Object.entries(initial));
	return {
		settings,
		getSetting: (key: string) => settings.get(key) ?? null,
		setSetting: (key: string, value: string) => { settings.set(key, value); },
	};
}

function memoryStorage(initial: Record<string, string> = {}) {
	const items = new Map(Object.entries(initial));
	return { items, getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); } };
}

/** Runs [body] with the server language (and the web UI language) set to [lang], then restores them. */
function inLanguage(m: Modules, lang: Lang, body: () => void): void {
	const web = m.webLanguage();
	m.text.setServerLanguage(() => lang);
	m.setWebLanguage(lang);
	try {
		body();
	} finally {
		m.text.setServerLanguage(() => "en");
		m.setWebLanguage(web);
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "server-defaults-follow-the-saved-language", run: (m) => {
		for (const lang of LANGS) inLanguage(m, lang, () => {
			deepStrictEqual(m.profile.readProfile(memoryStore()), { nickname: DEFAULTS[lang].nickname, agentName: DEFAULTS[lang].agent });
			strictEqual(m.profile.defaultNickname(), DEFAULTS[lang].nickname);
			strictEqual(m.profile.defaultAgentName(), DEFAULTS[lang].agent);
			strictEqual(m.profile.normalizeNickname("  "), DEFAULTS[lang].nickname);
			strictEqual(m.profile.normalizeAgentName(""), DEFAULTS[lang].agent);
		});
	} },
	{ name: "server-blank-stored-names-read-as-the-current-default-and-a-stored-agent-default-stays", run: (m) => {
		for (const lang of LANGS) inLanguage(m, lang, () => {
			for (const stored of ["", "   ", "Me", "나"]) {
				strictEqual(m.profile.readProfile(memoryStore({ [m.profile.NICKNAME_SETTING]: stored })).nickname, DEFAULTS[lang].nickname, stored);
			}
			for (const stored of ["", "   "]) {
				strictEqual(m.profile.readProfile(memoryStore({ [m.profile.AGENT_NAME_SETTING]: stored })).agentName, DEFAULTS[lang].agent, stored);
			}
			for (const [stored, shown] of [["Zig", "Zig"], ["지그", "지그"], [" 지그 ", "지그"]] as const) {
				strictEqual(m.profile.readProfile(memoryStore({ [m.profile.AGENT_NAME_SETTING]: stored })).agentName, shown, stored);
			}
		});
	} },
	{ name: "server-startup-stores-the-agent-default-once-and-keeps-any-saved-name", run: (m) => {
		const store = memoryStore();
		inLanguage(m, "ko", () => m.profile.fixAgentName(store));
		strictEqual(store.settings.get(m.profile.AGENT_NAME_SETTING), "지그");
		inLanguage(m, "en", () => {
			m.profile.fixAgentName(store);
			strictEqual(m.profile.readProfile(store).agentName, "지그");
		});
		for (const blank of ["", "  "]) {
			const empty = memoryStore({ [m.profile.AGENT_NAME_SETTING]: blank });
			inLanguage(m, "en", () => m.profile.fixAgentName(empty));
			strictEqual(empty.settings.get(m.profile.AGENT_NAME_SETTING), "Zig", JSON.stringify(blank));
		}
		const own = memoryStore({ [m.profile.AGENT_NAME_SETTING]: "자비스" });
		inLanguage(m, "en", () => m.profile.fixAgentName(own));
		strictEqual(own.settings.get(m.profile.AGENT_NAME_SETTING), "자비스");
	} },
	{ name: "server-the-users-own-names-stay-in-every-language", run: (m) => {
		for (const lang of LANGS) inLanguage(m, lang, () => {
			const store = memoryStore({ [m.profile.NICKNAME_SETTING]: "Mia", [m.profile.AGENT_NAME_SETTING]: "자비스" });
			deepStrictEqual(m.profile.readProfile(store), { nickname: "Mia", agentName: "자비스" });
			const other = memoryStore({ [m.profile.NICKNAME_SETTING]: "나나", [m.profile.AGENT_NAME_SETTING]: "Zigzag" });
			deepStrictEqual(m.profile.readProfile(other), { nickname: "나나", agentName: "Zigzag" });
		});
	} },
	{ name: "server-a-saved-agent-name-is-fixed-and-only-the-nickname-default-follows-the-language", run: (m) => {
		for (const [nickname, agentName, fixed] of [["   ", "", "Zig"], ["Me", "Zig", "Zig"], ["나", "지그", "지그"]] as const) {
			const store = memoryStore({ [m.profile.NICKNAME_SETTING]: "Mia", [m.profile.AGENT_NAME_SETTING]: "봇" });
			inLanguage(m, "en", () => {
				deepStrictEqual(m.profile.saveProfile(store, { nickname, agentName }), { profile: { nickname: "Me", agentName: fixed } });
			});
			strictEqual(store.settings.get(m.profile.NICKNAME_SETTING), "");
			strictEqual(store.settings.get(m.profile.AGENT_NAME_SETTING), fixed);
			inLanguage(m, "ko", () => deepStrictEqual(m.profile.readProfile(store), { nickname: "나", agentName: fixed }));
		}
	} },
	{ name: "server-saving-an-own-name-stores-it-as-written-and-a-partial-save-keeps-the-other", run: (m) => {
		const store = memoryStore({ [m.profile.AGENT_NAME_SETTING]: "봇" });
		inLanguage(m, "ko", () => {
			deepStrictEqual(m.profile.saveProfile(store, { nickname: "  Mia   B " }), { profile: { nickname: "Mia B", agentName: "봇" } });
		});
		strictEqual(store.settings.get(m.profile.NICKNAME_SETTING), "Mia B");
		inLanguage(m, "en", () => {
			deepStrictEqual(m.profile.saveProfile(store, { agentName: " 자비스 " }), { profile: { nickname: "Mia B", agentName: "자비스" } });
		});
		strictEqual(store.settings.get(m.profile.AGENT_NAME_SETTING), "자비스");
	} },
	{ name: "server-bodies-without-a-usable-name-are-refused-and-write-nothing", run: (m) => {
		for (const [body, error] of [[null, "nickname_required"], ["x", "nickname_required"], [{}, "nickname_required"], [{ nickname: 7 }, "nickname_required"],
			[{ agentName: 7 }, "agent_name_required"], [{ nickname: "a", agentName: 7 }, "agent_name_required"]] as const) {
			const store = memoryStore({ [m.profile.NICKNAME_SETTING]: "Mia" });
			deepStrictEqual(m.profile.saveProfile(store, body), { error }, JSON.stringify(body));
			deepStrictEqual(Object.fromEntries(store.settings), { [m.profile.NICKNAME_SETTING]: "Mia" }, JSON.stringify(body));
		}
	} },
	{ name: "server-the-agent-name-width-rule-is-kept-for-defaults-and-own-names", run: (m) => {
		for (const lang of LANGS) inLanguage(m, lang, () => {
			const wide = memoryStore({ [m.profile.AGENT_NAME_SETTING]: "가".repeat(11) });
			strictEqual(m.profile.readProfile(wide).agentName, DEFAULTS[lang].agent);
			const fits = memoryStore({ [m.profile.AGENT_NAME_SETTING]: "가".repeat(10) });
			strictEqual(m.profile.readProfile(fits).agentName, "가".repeat(10));
			const store = memoryStore();
			deepStrictEqual(m.profile.saveProfile(store, { agentName: "가".repeat(11) }), { error: "agent_name_too_long" });
			strictEqual(store.settings.size, 0);
			strictEqual(m.profile.displayWidth("지그"), 4);
		});
	} },
	{ name: "web-defaults-follow-the-ui-language-as-live-bindings", run: (m) => {
		for (const lang of LANGS) inLanguage(m, lang, () => {
			strictEqual(m.web.DEFAULT_NICKNAME, DEFAULTS[lang].nickname);
			strictEqual(m.web.DEFAULT_AGENT_NAME, DEFAULTS[lang].agent);
			strictEqual(m.web.normalizeNickname("  "), DEFAULTS[lang].nickname);
			strictEqual(m.web.normalizeAgentName(" "), DEFAULTS[lang].agent);
			strictEqual(m.web.nicknameInitial(""), DEFAULTS[lang].nickname.toUpperCase().slice(0, 1));
		});
	} },
	{ name: "web-a-cached-nickname-default-reads-as-the-current-default-and-a-cached-agent-name-stays", run: (m) => {
		for (const lang of LANGS) inLanguage(m, lang, () => {
			for (const cached of [null, "", "  ", "Me", "나"]) {
				const storage = memoryStorage(cached === null ? {} : { [m.web.NICKNAME_KEY]: cached });
				strictEqual(m.web.readNickname(storage), DEFAULTS[lang].nickname, String(cached));
			}
			for (const cached of [null, "", "  "]) {
				const storage = memoryStorage(cached === null ? {} : { [m.web.AGENT_NAME_KEY]: cached });
				strictEqual(m.web.readAgentName(storage), DEFAULTS[lang].agent, String(cached));
			}
			for (const cached of ["Zig", "지그"]) strictEqual(m.web.readAgentName(memoryStorage({ [m.web.AGENT_NAME_KEY]: cached })), cached);
		});
	} },
	{ name: "web-the-users-own-cached-names-stay-and-an-overlong-agent-name-reads-as-the-default", run: (m) => {
		for (const lang of LANGS) inLanguage(m, lang, () => {
			strictEqual(m.web.readNickname(memoryStorage({ [m.web.NICKNAME_KEY]: "Mia" })), "Mia");
			strictEqual(m.web.readAgentName(memoryStorage({ [m.web.AGENT_NAME_KEY]: "자비스" })), "자비스");
			strictEqual(m.web.readAgentName(memoryStorage({ [m.web.AGENT_NAME_KEY]: "가".repeat(10) })), "가".repeat(10));
			strictEqual(m.web.readAgentName(memoryStorage({ [m.web.AGENT_NAME_KEY]: "가".repeat(11) })), DEFAULTS[lang].agent);
			strictEqual(m.web.agentNameFits("가".repeat(10)), true);
			strictEqual(m.web.agentNameFits("가".repeat(11)), false);
		});
	} },
	{ name: "web-writing-a-blank-or-a-default-caches-nothing-and-an-own-name-is-cached", run: (m) => {
		for (const lang of LANGS) inLanguage(m, lang, () => {
			for (const value of ["", "  "]) {
				const storage = memoryStorage({ [m.web.AGENT_NAME_KEY]: "봇" });
				strictEqual(m.web.writeAgentName(storage, value), DEFAULTS[lang].agent, value);
				strictEqual(storage.items.get(m.web.AGENT_NAME_KEY), DEFAULTS[lang].agent);
			}
			for (const value of ["Zig", " 지그 "]) {
				const storage = memoryStorage();
				strictEqual(m.web.writeAgentName(storage, value), value.trim(), value);
				strictEqual(storage.items.get(m.web.AGENT_NAME_KEY), value.trim());
			}
			for (const value of ["", "  ", "Me", "나"]) {
				const storage = memoryStorage({ [m.web.NICKNAME_KEY]: "Mia" });
				strictEqual(m.web.writeNickname(storage, value), DEFAULTS[lang].nickname, value);
				strictEqual(storage.items.get(m.web.NICKNAME_KEY), "");
			}
			const own = memoryStorage();
			strictEqual(m.web.writeAgentName(own, "  자비스  봇 "), "자비스 봇");
			strictEqual(own.items.get(m.web.AGENT_NAME_KEY), "자비스 봇");
			strictEqual(m.web.writeNickname(own, "  Mia   B "), "Mia B");
			strictEqual(own.items.get(m.web.NICKNAME_KEY), "Mia B");
			strictEqual([...m.web.normalizeNickname("가".repeat(m.web.NICKNAME_MAX + 5))].length, m.web.NICKNAME_MAX);
		});
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/profile.ts", anchor: "export const NICKNAME_DEFAULT" },
	{ file: "src/profile.ts", anchor: "export const AGENT_NAME_DEFAULT" },
	{ file: "src/profile.ts", anchor: "export function defaultNickname" },
	{ file: "src/profile.ts", anchor: "export function defaultAgentName" },
	{ file: "src/profile.ts", anchor: "function ownNickname" },
	{ file: "src/profile.ts", anchor: "function ownAgentName" },
	{ file: "src/profile.ts", anchor: "export function normalizeNickname" },
	{ file: "src/profile.ts", anchor: "export function normalizeAgentName" },
	{ file: "src/profile.ts", anchor: "function storedAgentName" },
	{ file: "src/profile.ts", anchor: "export function readProfile" },
	{ file: "src/profile.ts", anchor: "export function fixAgentName" },
	{ file: "src/profile.ts", anchor: "export function saveProfile" },
	{ file: "web/profile.js", anchor: "onLanguageChange(() => {" },
	{ file: "web/profile.js", anchor: "function isBuiltIn" },
	{ file: "web/profile.js", anchor: "function ownNickname" },
	{ file: "web/profile.js", anchor: "function ownAgentName" },
	{ file: "web/profile.js", anchor: "export function normalizeNickname" },
	{ file: "web/profile.js", anchor: "export function normalizeAgentName" },
	{ file: "web/profile.js", anchor: "export function readAgentName" },
	{ file: "web/profile.js", anchor: "export function writeAgentName" },
	{ file: "web/profile.js", anchor: "export function readNickname" },
	{ file: "web/profile.js", anchor: "export function writeNickname" },
];

/** Imports the profile modules from a mutant tree (copy: src and web), with the web language controls of that tree. */
export const load = async (src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "web/i18n.js")) as { setLanguage(lang: string): void; getLanguage(): string };
	return {
		profile: await import(join(src, "profile.ts")),
		text: await import(join(src, "server-text.ts")),
		web: await import(join(root, "web/profile.js")),
		setWebLanguage: (lang) => i18n.setLanguage(lang),
		webLanguage: () => i18n.getLanguage(),
	} as Modules;
};
