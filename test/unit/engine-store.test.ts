import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as text from "../../src/server-text.ts";
import * as store from "../../src/update/engine-store.ts";
import { GUARDS } from "./engine-store.guards.ts";
import { inLanguage } from "./update-text.guards.ts";

const onMac = process.platform === "win32" ? test.skip : test;
/** Windows keeps no Unix file modes, and the text of ps and lsof with its Mac paths is read on a Mac only. */
const MAC_HOST = new Set([
	"the-copy-is-private-and-the-settings-come-back-with-their-own-file-mode",
	"the-process-and-open-file-lists-name-only-what-they-prove",
]);
// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) (MAC_HOST.has(guard.name) ? onMac : test)(`engine store copy guard: ${guard.name}`, () => guard.run({ store, text }));

test("a refused copy tells the reason in Korean, too", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-engine-store-"));
	try {
		const failing = store.engineStore({ folder: join(dir, "copies"), shownPath: (path) => path, settings: () => null, store: () => { throw Object.assign(new Error("x"), { code: "ENOSPC" }); },
			support: (engine) => engine === "old" ? 14 : 22, previousEngine: () => "old", holders: () => [], stop: async () => true, start: async () => null,
			log: () => {}, now: () => 0, sleep: async () => {} });
		await inLanguage({ text }, "ko", async () => {
			const old = { slot: "a", state: "active", port: 1, version: "1", snapshot: null, engine: "old", since: "" } as const;
			expect(await failing.copy(old, "new")).toBe("엔진의 공유 저장소를 복사하지 못해 새 엔진을 시작하지 않았습니다: 디스크 여유 공간이 부족합니다");
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
