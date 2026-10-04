import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_NICKNAME, NICKNAME_MAX, readProfile, saveProfile } from "../../src/profile.ts";
import { Store } from "../../src/store.ts";

const dirs: string[] = [];
afterEach(() => {
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

test("the profile nickname is kept in the gateway store across a restart and blank or missing names are handled", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-profile-"));
	dirs.push(dir);
	const store = new Store(dir);
	expect(readProfile(store)).toEqual({ nickname: DEFAULT_NICKNAME });
	expect(saveProfile(store, { nickname: "  지그   마스터 " })).toEqual({ nickname: "지그 마스터" });
	expect(saveProfile(store, { nickname: 7 })).toBeNull();
	expect(saveProfile(store, null)).toBeNull();
	store.close();

	const reopened = new Store(dir);
	expect(readProfile(reopened)).toEqual({ nickname: "지그 마스터" });
	expect(saveProfile(reopened, { nickname: "   " })).toEqual({ nickname: DEFAULT_NICKNAME });
	expect([...(saveProfile(reopened, { nickname: "가".repeat(NICKNAME_MAX + 3) })?.nickname ?? "")]).toHaveLength(NICKNAME_MAX);
	reopened.close();
});
