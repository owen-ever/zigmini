import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as workId from "../../web/workid.js";
import { GUARDS, inside, menuEvent, recordingIo, WORK_ID } from "./work-id-copy-web.guards.ts";

for (const guard of GUARDS) test(`guard: ${guard.name}`, () => guard.run(workId));

test("the ContextMenu key or Shift+F10 on a focused card copies the same id as a right-click", async () => {
	// The keyboard menu event targets the focused card itself, not a child text element.
	const card = { closest: (selector: string) => selector === "g.ws-node" ? card : null, getAttribute: (name: string) => name === "data-key" ? `work:${WORK_ID}` : null };
	const { calls, io } = recordingIo("ok", true);
	const event = menuEvent(card);
	expect(await workId.onWorkCardMenu(event, io)).toEqual({ id: WORK_ID, ok: true });
	expect(event.prevented).toBe(1);
	expect(calls).toEqual([`clipboard:${WORK_ID}`]);
});

test("on plain http (no Clipboard API) the copy goes through the hidden textarea", async () => {
	const { calls, io } = recordingIo("missing", true);
	expect(await workId.onWorkCardMenu(menuEvent(inside(`work:${WORK_ID}`)), io)).toEqual({ id: WORK_ID, ok: true });
	expect(calls).toEqual([`exec:${WORK_ID}`]);
});

test("the web app wires the copy to the work status drawing, and the failure toast can be selected", () => {
	const root = join(import.meta.dir, "../..");
	const app = readFileSync(join(root, "web/app.js"), "utf8");
	expect(app).toContain('import { setupWorkIdCopy } from "./workid.js";');
	expect(app).toContain("setupWorkIdCopy(statusParts.graph);");
	expect(readFileSync(join(root, "web/style.css"), "utf8")).toMatch(/\.ws-id-toast\.error \{[^}]*pointer-events: auto;[^}]*user-select: text;/);
});
