import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_AGENT_NAME, DEFAULT_NICKNAME, NICKNAME_MAX, readProfile, saveProfile } from "../../src/profile.ts";
import { Store } from "../../src/store.ts";

const dirs: string[] = [];
afterEach(() => {
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

test("the profile nickname is kept in the gateway store across a restart and blank or missing names are handled", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-profile-"));
	dirs.push(dir);
	const store = new Store(dir);
	expect(readProfile(store)).toEqual({ nickname: DEFAULT_NICKNAME, agentName: DEFAULT_AGENT_NAME });
	expect(saveProfile(store, { nickname: "  지그   마스터 " })).toEqual({ profile: { nickname: "지그 마스터", agentName: DEFAULT_AGENT_NAME } });
	expect(saveProfile(store, { nickname: 7 })).toEqual({ error: "nickname_required" });
	expect(saveProfile(store, null)).toEqual({ error: "nickname_required" });
	store.close();

	const reopened = new Store(dir);
	expect(readProfile(reopened).nickname).toBe("지그 마스터");
	const blank = saveProfile(reopened, { nickname: "   " });
	expect("profile" in blank && blank.profile.nickname).toBe(DEFAULT_NICKNAME);
	const long = saveProfile(reopened, { nickname: "가".repeat(NICKNAME_MAX + 3) });
	expect([...("profile" in long ? long.profile.nickname : "")]).toHaveLength(NICKNAME_MAX);
	reopened.close();
});

test("the agent name is kept in the gateway store across a restart next to the nickname", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-profile-"));
	dirs.push(dir);
	const store = new Store(dir);
	expect(saveProfile(store, { agentName: " 자비스 " })).toEqual({ profile: { nickname: DEFAULT_NICKNAME, agentName: "자비스" } });
	store.close();
	const reopened = new Store(dir);
	expect(readProfile(reopened)).toEqual({ nickname: DEFAULT_NICKNAME, agentName: "자비스" });
	reopened.close();
});
