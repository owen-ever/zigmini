import { expect, test } from "bun:test";
import { DEFAULT_NICKNAME, NICKNAME_KEY, NICKNAME_MAX, nicknameInitial, normalizeNickname, readNickname, writeNickname } from "../../web/profile.js";

test("the profile nickname survives a reload in the browser's storage and falls back to the default when blank", () => {
	const saved = new Map<string, string>();
	const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value) };
	expect(readNickname(storage)).toBe(DEFAULT_NICKNAME);
	expect(writeNickname(storage, "  지그   마스터 ")).toBe("지그 마스터");
	expect(saved.get(NICKNAME_KEY)).toBe("지그 마스터");
	expect(readNickname(storage)).toBe("지그 마스터");
	expect(writeNickname(storage, "   ")).toBe(DEFAULT_NICKNAME);
	expect([...normalizeNickname("가".repeat(NICKNAME_MAX + 5))]).toHaveLength(NICKNAME_MAX);
	expect(nicknameInitial("redacted")).toBe("J");
	expect(nicknameInitial("redacted")).toBe("자");
});
