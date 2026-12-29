import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Work 5417268e: the page of a browser test of a work's own conversation. It is a copy of web/ whose app.js ends with connect.js, so the
 * view is connected there the way a page connects it later, while no file of web/ itself names the view. Returns the new folder: the
 * caller gives it to a gateway as its web folder (ZGW_WEB_DIR) and removes it when the test ends.
 */
export function buildWorkChatPage(webDir = join(import.meta.dir, "../../../web")): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-chat-page-"));
	try {
		cpSync(webDir, dir, { recursive: true });
		appendFileSync(join(dir, "app.js"), `\n${readFileSync(join(import.meta.dir, "connect.js"), "utf8")}`);
	} catch (error) {
		rmSync(dir, { recursive: true, force: true });
		throw error;
	}
	return dir;
}
