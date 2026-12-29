import { expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { buildWorkChatPage } from "../fixtures/work-chat-page/build.ts";
import { GUARDS, load } from "./workchat-web.guards.ts";

// Work 5417268e: the view of a work's own conversation and the page that connects it for a browser test. The cases are in
// workchat-web.guards.ts.
const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);

for (const guard of GUARDS) test(`work chat view: ${guard.name}`, () => guard.run(modules));

test("the page of the browser test is web/ with connect.js behind its app.js, in a folder of its own", () => {
	const app = readFileSync(join(ROOT, "web/app.js"), "utf8"), connect = readFileSync(join(ROOT, "test/fixtures/work-chat-page/connect.js"), "utf8");
	const dir = buildWorkChatPage();
	try {
		const built = readFileSync(join(dir, "app.js"), "utf8");
		expect(built).toBe(`${app}\n${connect}`);
		// The two texts are one module: a name that both declare, or a broken line, does not parse.
		expect(() => new Bun.Transpiler({ loader: "js" }).scan(built)).not.toThrow();
		expect(readFileSync(join(dir, "index.html"), "utf8")).toBe(readFileSync(join(ROOT, "web/index.html"), "utf8"));
		expect(["workchat.js", "workchat.css", "workchat-state.js", "i18n/workchat.js", "vendor"].filter((path) => !existsSync(join(dir, path)))).toEqual([]);
		// web/ itself is as it was: the view is connected in the copy only.
		expect(readFileSync(join(ROOT, "web/app.js"), "utf8")).toBe(app);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
