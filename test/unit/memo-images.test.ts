import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memoUpdatedData, parseMemoPatch } from "../../src/memo-images.ts";

const dirs: string[] = [];

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function mediaDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-memo-images-"));
	dirs.push(dir);
	writeFileSync(join(dir, "up-first.png"), "first");
	writeFileSync(join(dir, "up-second.webp"), "second");
	writeFileSync(join(dir, "unsupported.svg"), "<svg/>");
	return dir;
}

test("two existing upload references are accepted exactly", () => {
	const parsed = parseMemoPatch({ images: ["up-first.png", "up-second.webp"] }, mediaDir());

	expect(parsed).toEqual({
		ok: true,
		patch: { images: ["up-first.png", "up-second.webp"] },
		clientId: null,
	});
});

test("more than two image references are rejected", () => {
	const dir = mediaDir();

	expect(parseMemoPatch({ images: ["up-first.png", "up-second.webp", "up-first.png"] }, dir)).toEqual({
		ok: false,
		error: "too_many_images",
		status: 400,
	});
});

test("malformed, missing, traversal, and unsupported image references are rejected", () => {
	const dir = mediaDir();

	for (const images of ["up-first.png", ["up-first.png", 1], ["missing.png"], ["../up-first.png"], ["unsupported.svg"]]) {
		expect(parseMemoPatch({ images }, dir)).toEqual({
			ok: false,
			error: "invalid_image_refs",
			status: 400,
		});
	}
});

test("omitted images stay out of the patch while an empty list is retained", () => {
	const dir = mediaDir();

	expect(parseMemoPatch({ text: "keep images" }, dir)).toEqual({
		ok: true,
		patch: { text: "keep images" },
		clientId: null,
	});
	expect(parseMemoPatch({ images: [] }, dir)).toEqual({
		ok: true,
		patch: { images: [] },
		clientId: null,
	});
});

test("text and layout parsing retains existing limits and client identity", () => {
	const parsed = parseMemoPatch(
		{ text: "memo", width: 99.5, height: 4_001, clientId: "android-1" },
		mediaDir(),
	);

	expect(parsed).toEqual({
		ok: true,
		patch: { text: "memo", width: 100, height: 4_000 },
		clientId: "android-1",
	});
	expect(parseMemoPatch({ text: "x".repeat(100_001) }, mediaDir())).toEqual({
		ok: false,
		error: "memo_too_long",
		status: 413,
	});
});

test("memo update broadcast data always contains the exact image list", () => {
	const data = memoUpdatedData(
		{
			text: "memo",
			width: 320,
			height: 240,
			images: ["up-first.png", "up-second.webp"],
			updatedAt: "2026-10-01T00:00:00.000Z",
		},
		"web-1",
	);

	expect(data).toEqual({
		text: "memo",
		width: 320,
		height: 240,
		images: ["up-first.png", "up-second.webp"],
		updatedAt: "2026-10-01T00:00:00.000Z",
		clientId: "web-1",
	});
});
