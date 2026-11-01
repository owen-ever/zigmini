import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultAgentName, defaultNickname, NICKNAME_MAX, readProfile, saveProfile } from "../../src/profile.ts";
import { setServerLanguage } from "../../src/server-text.ts";
import { Store } from "../../src/store.ts";

const dirs: string[] = [];
afterEach(() => {
	setServerLanguage(() => "en");
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

test("the profile nickname is kept in the gateway store across a restart and blank or missing names are handled", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-profile-"));
	dirs.push(dir);
	const store = new Store(dir);
	expect(readProfile(store)).toEqual({ nickname: defaultNickname(), agentName: defaultAgentName() });
	expect(saveProfile(store, { nickname: "  지그   마스터 " })).toEqual({ profile: { nickname: "지그 마스터", agentName: defaultAgentName() } });
	expect(saveProfile(store, { nickname: 7 })).toEqual({ error: "nickname_required" });
	expect(saveProfile(store, null)).toEqual({ error: "nickname_required" });
	store.close();

	const reopened = new Store(dir);
	expect(readProfile(reopened).nickname).toBe("지그 마스터");
	const blank = saveProfile(reopened, { nickname: "   " });
	expect("profile" in blank && blank.profile.nickname).toBe(defaultNickname());
	const long = saveProfile(reopened, { nickname: "가".repeat(NICKNAME_MAX + 3) });
	expect([...("profile" in long ? long.profile.nickname : "")]).toHaveLength(NICKNAME_MAX);
	reopened.close();
});

test("the agent name is kept in the gateway store across a restart next to the nickname", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-profile-"));
	dirs.push(dir);
	const store = new Store(dir);
	expect(saveProfile(store, { agentName: " 자비스 " })).toEqual({ profile: { nickname: defaultNickname(), agentName: "자비스" } });
	store.close();
	const reopened = new Store(dir);
	expect(readProfile(reopened)).toEqual({ nickname: defaultNickname(), agentName: "자비스" });
	reopened.close();
});

test("the default names follow the saved language and a stored built-in default or a user's own name behaves as the design says", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-profile-"));
	dirs.push(dir);
	const store = new Store(dir);
	expect(readProfile(store)).toEqual({ nickname: "Me", agentName: "Zig" });
	setServerLanguage(() => "ko");
	expect(readProfile(store)).toEqual({ nickname: "나", agentName: "지그" });
	expect(saveProfile(store, { nickname: "Mia", agentName: "자비스" })).toEqual({ profile: { nickname: "Mia", agentName: "자비스" } });
	setServerLanguage(() => "en");
	expect(readProfile(store)).toEqual({ nickname: "Mia", agentName: "자비스" });
	expect(saveProfile(store, { nickname: "나", agentName: "Zig" })).toEqual({ profile: { nickname: "Me", agentName: "Zig" } });
	expect(store.getSetting("profile.nickname")).toBe("");
	expect(store.getSetting("profile.agentName")).toBe("");
	setServerLanguage(() => "ko");
	expect(readProfile(store)).toEqual({ nickname: "나", agentName: "지그" });
	store.close();
});
