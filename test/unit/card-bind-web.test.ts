import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as cardBind from "../../web/cardbind.js";
import { GUARDS } from "./card-bind-web.guards.ts";

for (const guard of GUARDS) test(`bug 154 guard: ${guard.name}`, () => guard.run(cardBind));

const app = readFileSync(join(import.meta.dir, "../../web/app.js"), "utf8");

test("bug 154: the web app re-renders and reports to every card of a decision, not the first one", () => {
	expect(app).toContain("for (const card of cardsOf(decision))");
	expect(app).not.toContain("function cardOf(");
	expect(app).not.toContain("card?.isConnected) setCardState(card");
});
