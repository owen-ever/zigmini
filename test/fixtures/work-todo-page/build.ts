import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Work 5417268e: the page of a browser test of a work's to-do list. It is a copy of web/ whose app.js ends with connect.js, so the list
 * is the second tab of a work's detail there the way a page connects it later, and with one more page, work-todo.html, which shows the
 * list alone and takes the frames a test hands it. No file of web/ itself names the list. Returns the new folder: the caller serves it
 * (a gateway takes it as its web folder, ZGW_WEB_DIR) and removes it when the test ends.
 */
export function buildWorkTodoPage(webDir = join(import.meta.dir, "../../../web")): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-todo-page-"));
	try {
		cpSync(webDir, dir, { recursive: true });
		cpSync(join(import.meta.dir, "alone.html"), join(dir, "work-todo.html"));
		appendFileSync(join(dir, "app.js"), `\n${readFileSync(join(import.meta.dir, "connect.js"), "utf8")}`);
	} catch (error) {
		rmSync(dir, { recursive: true, force: true });
		throw error;
	}
	return dir;
}
