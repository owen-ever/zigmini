import { expect, test } from "bun:test";
import { join } from "node:path";
import strings from "../../web/i18n/main.js";
import { RECEIPT_MS } from "../../web/outbox.js";
import { GUARDS, load } from "./outbox-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);

for (const guard of GUARDS) test(`bug 717 guard: ${guard.name}`, () => guard.run(modules));

test("a sent text waits 15 s for its receipt, and its states and actions have words in both languages", () => {
	expect(RECEIPT_MS).toBe(15_000);
	const keys = ["sending", "failed", "unknown", "retry", "remove"].map((key) => `outbox.${key}`);
	const words = (dict: Record<string, string>) => keys.map((key) => dict[key]);
	expect(words(strings.ko)).toEqual(["보내는 중", "전해지지 않음", "전해졌는지 모름", "다시 보내기", "지우기"]);
	expect(new Set(words(strings.en)).size).toBe(keys.length);
});
