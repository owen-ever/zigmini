import { expect, test } from "bun:test";
import { GUARDS } from "./chat-overflow-web.guards.ts";

// Bug 54: no chat content may widen the web chat column. The layout itself was checked in a browser at 390px and 1280px
// (.omo/evidence/bug54-chat-horizontal-scroll/); these tests pin the stylesheet rules that keep it so.

const css = await Bun.file(new URL("../../web/style.css", import.meta.url)).text();

for (const guard of GUARDS) test(`bug 54 guard: ${guard.name}`, () => guard.run(css));

test("the guards fail on the pre-fix stylesheet (no image rule)", () => {
	const before = css.replace(/^\.msg-text img \{[^}]*\}\n/m, "");
	expect(before).not.toBe(css);
	expect(() => GUARDS[0]!.run(before)).toThrow();
});
