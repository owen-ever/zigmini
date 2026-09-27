import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mediaFile, saveUpload, serveMedia, sniffImage } from "../../src/media.ts";

const root = mkdtempSync(join(tmpdir(), "zgw-media-"));
const dir = join(root, "media");
mkdirSync(dir);
writeFileSync(join(dir, "qr.png"), "png-bytes");
writeFileSync(join(dir, "logo.svg"), "<svg onload=alert(1)>");
writeFileSync(join(root, "secret.png"), "outside");
symlinkSync(join(root, "secret.png"), join(dir, "link.png"));
mkdirSync(join(dir, "sub.png"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("serves a plain raster image with headers that stop sniffing and script", async () => {
	const res = serveMedia(dir, "qr.png");
	expect(res.status).toBe(200);
	expect(res.headers.get("content-type")).toBe("image/png");
	expect(res.headers.get("x-content-type-options")).toBe("nosniff");
	expect(res.headers.get("content-security-policy")).toContain("sandbox");
	expect(await res.text()).toBe("png-bytes");
});

test("refuses traversal, hidden files, svg, symlinks, folders and missing files", () => {
	for (const name of ["../secret.png", "..%2Fsecret.png", ".qr.png", "logo.svg", "link.png", "sub.png", "none.png", "qr.png.txt", "qr"]) {
		expect(mediaFile(dir, name)).toBeNull();
	}
	expect(serveMedia(dir, "../secret.png").status).toBe(404);
});


const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1]);

test("an upload is typed by its bytes, saved under a fresh name, and served back", async () => {
	const up = join(root, "uploads");
	const saved = saveUpload(up, JPG, new Date("2026-09-28T01:15:00Z"));
	expect(saved).toMatchObject({ type: "image/jpeg" });
	const name = (saved as { name: string }).name;
	expect(name).toMatch(/^up-20260928T011500-[0-9a-f]{8}\.jpg$/);
	expect(new Uint8Array(await serveMedia(up, name).arrayBuffer())).toEqual(JPG);
	expect(sniffImage(PNG)?.ext).toBe("png");
	expect(sniffImage(WEBP)?.ext).toBe("webp");
	expect((saveUpload(up, PNG) as { name: string }).name).not.toBe(name);
});

test("uploads that are not images, empty, or too big are refused", () => {
	const up = join(root, "uploads2");
	expect(saveUpload(up, new TextEncoder().encode("<svg onload=alert(1)>"))).toEqual({ error: "unsupported_type" });
	expect(saveUpload(up, new Uint8Array(0))).toEqual({ error: "missing_file" });
	const big = new Uint8Array(10 * 1024 * 1024 + 1);
	big.set(JPG);
	expect(saveUpload(up, big)).toEqual({ error: "too_large" });
});
