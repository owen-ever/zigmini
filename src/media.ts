import { randomBytes } from "node:crypto";
import { lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Images the agent shares in chat (QR codes, screenshots), served as /api/media/<name> from one flat folder.
 * On the LAN port /api/* already requires an approved device cookie; this only limits what can be read:
 * a plain file name (no folders, no dot-files), raster image types only (no SVG, which can carry script),
 * no symlinks out of the folder, and a size cap. Responses cannot be sniffed or run as a page.
 */
const TYPES: Record<string, string> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
};
export const MEDIA_MAX_BYTES = 10 * 1024 * 1024;
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}\.([A-Za-z]{3,4})$/;

export function mediaFile(dir: string, name: string): { path: string; type: string } | null {
	const m = NAME.exec(name);
	const type = m ? TYPES[(m[1] as string).toLowerCase()] : undefined;
	if (!type) return null;
	const path = join(dir, name);
	try {
		const st = lstatSync(path);
		if (!st.isFile() || st.size > MEDIA_MAX_BYTES) return null;
	} catch {
		return null;
	}
	return { path, type };
}

/** Type from the file's first bytes; the client's claimed type and file name are never trusted. */
export function sniffImage(bytes: Uint8Array): { ext: string; type: string } | null {
	const b = (i: number) => bytes[i] ?? -1;
	if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return { ext: "png", type: "image/png" };
	if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return { ext: "jpg", type: "image/jpeg" };
	if (b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38) return { ext: "gif", type: "image/gif" };
	if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) {
		return { ext: "webp", type: "image/webp" };
	}
	return null;
}

export type UploadResult = { name: string; type: string } | { error: "unsupported_type" | "too_large" | "missing_file" };

/** Saves an image the user attached under a fresh random name (`up-<time>-<hex>.<ext>`) in the media folder. */
export function saveUpload(dir: string, bytes: Uint8Array, now = new Date()): UploadResult {
	if (bytes.length === 0) return { error: "missing_file" };
	if (bytes.length > MEDIA_MAX_BYTES) return { error: "too_large" };
	const kind = sniffImage(bytes);
	if (!kind) return { error: "unsupported_type" };
	mkdirSync(dir, { recursive: true });
	const stamp = now.toISOString().replace(/[-:]/g, "").slice(0, 15);
	const name = `up-${stamp}-${randomBytes(4).toString("hex")}.${kind.ext}`;
	writeFileSync(join(dir, name), bytes, { flag: "wx" });
	return { name, type: kind.type };
}

export function serveMedia(dir: string, name: string): Response {
	const file = mediaFile(dir, name);
	if (!file) return new Response("not found", { status: 404 });
	return new Response(Bun.file(file.path), {
		headers: {
			"content-type": file.type,
			"x-content-type-options": "nosniff",
			"content-security-policy": "default-src 'none'; sandbox",
			"cache-control": "private, max-age=300",
		},
	});
}
