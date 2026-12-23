import { expect, test } from "bun:test";
import { insideFolder, isWindows, platformPath, platformSupported, unsupportedFeature } from "../../src/runtime/platform.ts";

test("only an Apple Silicon Mac and an x64 Windows PC are supported", () => {
	expect(platformSupported("darwin", "arm64")).toBe(true);
	expect(platformSupported("win32", "x64")).toBe(true);
	for (const [platform, arch] of [["darwin", "x64"], ["win32", "arm64"], ["linux", "x64"], ["linux", "arm64"]] as const) {
		expect(platformSupported(platform, arch)).toBe(false);
	}
});

test("a session path is absolute by the rules of its own platform", () => {
	expect(platformPath("win32").isAbsolute("C:\\u\\s.jsonl")).toBe(true);
	expect(platformPath("darwin").isAbsolute("C:\\u\\s.jsonl")).toBe(false);
	expect(platformPath("darwin").isAbsolute("/u/s.jsonl")).toBe(true);
	expect(platformPath("win32").delimiter).toBe(";");
	expect(platformPath("darwin").delimiter).toBe(":");
});

test("a feature is refused on Windows only", () => {
	expect(isWindows("win32")).toBe(true);
	expect(isWindows("darwin")).toBe(false);
	expect(unsupportedFeature("voice", "darwin")).toBeNull();
	expect(unsupportedFeature("voice", "win32")?.en).toContain("Windows");
});

test("a file is inside a folder by the rules of the platform, and a sibling with the same start is not", () => {
	expect(insideFolder("C:\\a\\x", "C:\\a\\x\\agent.md", "win32")).toBe(true);
	expect(insideFolder("/a/x", "/a/x/agent.md", "darwin")).toBe(true);
	for (const [folder, path, platform] of [["C:\\a\\x", "C:\\a\\xy\\agent.md", "win32"], ["C:\\a\\x", "C:\\a", "win32"], ["C:\\a\\x", "D:\\a\\x\\f", "win32"],
		["/a/x", "/a/xy/agent.md", "darwin"], ["/a/x", "/a", "darwin"], ["/a/x", "/a/y/f", "darwin"]] as const) expect(insideFolder(folder, path, platform)).toBe(false);
	expect(insideFolder("/a/x", "/a/x/..f", "darwin")).toBe(true);
});
