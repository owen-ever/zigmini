import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mediaFile, serveMedia } from "../../src/media.ts";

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
