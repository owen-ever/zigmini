import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as setup from "../../src/cli/setup.ts";
import * as consent from "../../src/consent/consent.ts";
import * as messages from "../../src/cli/messages.ts";
import { GUARDS } from "./windows-setup.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

const onMac = process.platform === "win32" ? test.skip : test;
/** These also check the Mac side, which needs a Mac's own links, file modes or path separators, so they run on a Mac only. */
const MAC_HOST = new Set([
	"the pinned engine is ready through a Windows junction and its script, on a Mac through the raw link and .bin/omo",
]);
for (const guard of GUARDS) (MAC_HOST.has(guard.name) ? onMac : test)(`windows setup: ${guard.name}`, () => guard.run({ setup, consent, messages }));

// A changed Mac notice makes every Mac user agree again: these pins hold both texts, the version and the gate sentence.
onMac("the Mac notice keeps its version, its Korean and English texts and the package.json copy", () => {
	const file = JSON.parse(readFileSync(join(ROOT, "assets/permission-notice.json"), "utf8"));
	expect(file.version).toBe(1);
	expect(sha256(file.text)).toBe("8150f4d9f79e4c51e3fd0ee2dbf9e4d8c22c99e78b899bee3b65aba6e9872503");
	const shipped = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).zigmini.permissionNotice;
	expect(shipped).toEqual({ version: 1, sha256: "8150f4d9f79e4c51e3fd0ee2dbf9e4d8c22c99e78b899bee3b65aba6e9872503", text: file.text });
	expect(messages.MESSAGES.permissionNotice.ko).toBe(file.text);
	expect(sha256(messages.MESSAGES.permissionNotice.en)).toBe("f535bd1a04ac18c8b1bdf2133274e4e2d5e4e427a09b7e540f2e66cdaecb0c11");
	expect(messages.localize(file.text, "en")).toBe(messages.MESSAGES.permissionNotice.en);
	expect(consent.gateMessage(1)).toBe("권한 동의가 없습니다(안내문 버전 1). 맥 터미널에서 `zigmini setup`(브라우저 설치 화면이 열립니다) 또는 `zigmini consent`를 실행하세요");
});

test("the Windows notice is shown in English through the same localize step as the Mac notice", () => {
	const windows = consent.loadNotice(undefined, "win32");
	const english = messages.localize(windows.text, "en");
	expect(english).not.toBe(windows.text);
	for (const point of ["full-access", "all files of this Windows account (desktop, documents and pictures included)"]) expect(english).toContain(point);
	expect(english).not.toContain("macOS");
});

onMac("a process that sees win32 loads the Windows notice by default", () => {
	const own = Object.getOwnPropertyDescriptor(process, "platform")!;
	Object.defineProperty(process, "platform", { ...own, value: "win32" });
	try {
		expect(consent.loadNotice()).toEqual(consent.loadNotice(consent.WINDOWS_NOTICE_FILE));
	} finally { Object.defineProperty(process, "platform", own); }
	expect(consent.loadNotice()).toEqual(consent.loadNotice(consent.NOTICE_FILE));
});
