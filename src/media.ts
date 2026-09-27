import { lstatSync } from "node:fs";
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
